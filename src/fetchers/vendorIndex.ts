// Vendor advisory list pages: what each vendor says it has published. Stored as the yardstick the
// coverage page measures us against, and any device advisory we don't already have is added as an
// advisory of its own (title, link, CVEs, plus affected products from those CVE records), so nothing a
// vendor lists is invisible. Model lists that only live in a PDF still need a knowledge file.
// Parsers are pure (HTML in, entries out) so they can be tested on saved pages.
import { parseCveRecord, type ParsedCve } from "./cve";
import { get, getJson, getText, pool } from "./http";
import type { RunCounts } from "./sources";
import type { Store } from "./store";

export interface IndexEntry {
  vendor: string;
  ref: string;
  title: string;
  url: string;
  published_at: string | null;
  cves: string[];
  kind: "device" | "software" | "unclear";
}

const flat = (s: string) => s.replace(/\s+/g, " ");
const decode = (s: string) =>
  s.replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#039;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ");
const text = (html: string) => decode(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
const abs = (href: string, base: string) => new URL(decode(href), base).toString();
export const cvesIn = (s: string) => [...new Set(s.match(/CVE-\d{4}-\d{4,}/gi)?.map((c) => c.toUpperCase()) ?? [])];

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const ymd = (y: number, m: number, d: number) => (y > 1990 && m >= 1 && m <= 12 && d >= 1 && d <= 31 ? `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}` : null);
/** "September 30, 2026", "Sep. 30, 2026", "2026-1-29", "20260930". */
export function dateIn(s: string): string | null {
  let m = s.match(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})/i);
  if (m) return ymd(+m[3], MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()) + 1, +m[2]);
  m = s.match(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/);
  if (m) return ymd(+m[1], +m[2], +m[3]);
  m = s.match(/(?<!\d)(20\d{2})(\d{2})(\d{2})(?!\d)/);
  return m ? ymd(+m[1], +m[2], +m[3]) : null;
}

const DEVICE =
  /\b(printers?|mfps?|multi-?function|multifunctional|copiers?|devices|machines|peripherals?|bizhub|accurio|imagerunner|imageforce|imagepress|imageclass|imageprograf|i-sensys|lbp|satera|taskalfa|ecosys|e-studio|laser|inkjet|web connection|embedded web server|command center|firmware|scanners?)\b/i;
/** Software that runs on a PC, phone or server, even when the title also says "printer". */
const PC_SOFTWARE =
  /\b(drivers?|iprint&scan|mobile print|uniflow|prisma\w*|remote setup|bradmin|device manager|management software|for (windows|android|ios|mac)|windows software|dynabook|router|markvision|perceptive|service monitor|printer software|xls parsing)\b/i;
const SOFTWARE = /\b(drivers?|software|applications?|apps?|uniflow|prisma\w*|iprint&scan|tools?|utility|windows|android|ios|bradmin|remote setup|installer|mobile|cloud|portal|camera|eos)\b/i;
/** Device advisories are what this app is about; software ones are listed but don't count as gaps. */
export const kindOf = (title: string): IndexEntry["kind"] => (PC_SOFTWARE.test(title) ? "software" : DEVICE.test(title) ? "device" : SOFTWARE.test(title) ? "software" : "unclear");

const entry = (e: Omit<IndexEntry, "kind" | "cves"> & { cves?: string[]; kind?: IndexEntry["kind"] }): IndexEntry => ({
  ...e,
  cves: [...new Set([...(e.cves ?? []), ...cvesIn(e.title)])],
  kind: e.kind ?? kindOf(e.title),
});

// ── Konica Minolta: a table with id, title, CVEs and dates ─────────────────
export function parseKonicaMinolta(html: string, base: string): IndexEntry[] {
  return [...flat(html).matchAll(/<tr>(.*?)<\/tr>/g)].flatMap(([, row]) => {
    const ref = row.match(/\bkm-\d{4}-\d{4}\b/i)?.[0].toLowerCase();
    const a = row.match(/<a href="([^"]+)"[^>]*>(.*?)<\/a>/);
    if (!ref || !a) return [];
    const initial = row.match(/（([^）]+)）/)?.[1] ?? row;
    return [entry({ vendor: "Konica Minolta", ref, title: text(a[2]), url: abs(a[1], base), published_at: dateIn(initial), cves: cvesIn(row) })];
  });
}

// ── Canon (Canon Canada keeps the fullest English list, CPA/CP ids in the link text) ──
export function parseCanon(html: string, base: string): IndexEntry[] {
  // The page also carries service notices (reboot loops, camera firmware, website incidents): keep security ones.
  return [...flat(html).matchAll(/<a href="([^"]*\/Product-Advisories\/[^"]+\.html)"[^>]*>(.*?)<\/a>/g)]
    .filter(([, href, inner]) => /vulnerab|security|CVE-|CP[AE]?\d{4}-\d{3}/i.test(`${href} ${text(inner)}`) && !/powershot|image\.canon|websites?/i.test(text(inner)))
    .map(([, href, inner]) => {
    const title = text(inner);
    const ref = (title.match(/\bCP[AE]?\d{4}-\d{3}\b/i) ?? href.match(/CP[AE]?\d{4}-\d{3}/i))?.[0].toUpperCase() ?? href.split("/").pop()!.replace(/\.html$/, "");
    return entry({ vendor: "Canon", ref, title: title.replace(/\s*\[[^\]]*\]$/, ""), url: abs(href, base), published_at: dateIn(title) ?? dateIn(href.replace(/-/g, " ")) });
  });
}

// ── Lexmark: one PDF per CVE (some cover several: CVE-2019-9930_9932_9933.pdf) ─
export function parseLexmark(html: string, base: string): IndexEntry[] {
  const out = new Map<string, IndexEntry>();
  for (const [, href, , inner] of flat(html).matchAll(/<a [^>]*?href="([^"]*security-alerts\/([^"\/]+)\.pdf)"[^>]*>(.*?)<\/a>/g)) {
    const stem = href.split("/").pop()!.replace(/\.pdf$/i, "");
    const [first, ...more] = stem.split("_");
    const year = first.match(/^CVE-(\d{4})-/i)?.[1];
    const fileCves = year ? [first, ...more.filter((n) => /^\d{4,}$/.test(n)).map((n) => `CVE-${year}-${n}`)] : [];
    // Everything on Lexmark's list is Lexmark's; untitled-by-product ones are about its printers unless named software.
    const title = text(inner).replace(/^Lexmark Security Advisory:\s*/i, "") || stem;
    const kind = kindOf(title) === "software" ? "software" : "device";
    if (!out.has(stem)) out.set(stem, entry({ vendor: "Lexmark", ref: stem.toUpperCase(), title, url: abs(href, base), published_at: null, cves: fileCves.map((c) => c.toUpperCase()), kind }));
  }
  return [...out.values()];
}

// ── Kyocera: a paged list; only items under security-information/ are advisories ─
export function parseKyocera(html: string, base: string): IndexEntry[] {
  return [...flat(html).matchAll(/<a class="cmp-list__item-link"[^>]*href="([^"]*\/security-information\/(info_\d{8}[^"\/]*)\.html)"[^>]*>(.*?)<\/a>/g)].map(([, href, ref, inner]) =>
    entry({ vendor: "Kyocera", ref, title: text(inner), url: abs(href, base), published_at: dateIn(ref) }),
  );
}

// ── Sharp: table of advisories plus older copier notices ─────────────────────
export function parseSharp(html: string, base: string): IndexEntry[] {
  return [...flat(html).matchAll(/<tr>(.*?)<\/tr>/g)].flatMap(([, row]) => {
    const a = row.match(/<a href="([^"]*(?:advisory-list\/(\d{4}-\d{3})|info_security_([\d-]+))[^"]*)"[^>]*>(.*?)<\/a>/);
    if (!a) return [];
    const ref = a[2] ? `sharp-${a[2]}` : `sharp-info-${a[3]}`;
    const published = row.match(/Published:\s*([^<]+)/i)?.[1] ?? row;
    return [entry({ vendor: "Sharp", ref, title: text(a[4]), url: abs(a[1], base), published_at: dateIn(published) })];
  });
}

// ── Toshiba Tec: news-style list, one page per notice (20250625_01) ──────────
export function parseToshiba(html: string, base: string): IndexEntry[] {
  // The list mixes in company news; keep the security notices.
  return [...flat(html).matchAll(/<a href="([^"]*\/information\/(\d{8}_\d{2})\.html)"[^>]*>(.*?)<\/a>/g)]
    .filter(([, , , inner]) => /vulnerab|security|CVE-|attack/i.test(text(inner)))
    .map(([, href, ref, inner]) => entry({ vendor: "Toshiba", ref: `toshiba-${ref}`, title: text(inner), url: abs(href, base), published_at: dateIn(ref) }));
}

// ── Brother: one <li> per advisory. Either a single FAQ link with a (MM/DD/YYYY) date, or a title
// followed by one FAQ link per product type ("> Inkjet Printer / Laser Printer", "> Label Printer"). ──
export function parseBrother(html: string, base: string): IndexEntry[] {
  return [...flat(html).matchAll(/<li>(.*?)<\/li>/g)].flatMap(([, li]) => {
    const links = [...li.matchAll(/<a href="([^"]*faqid=([\w]+)[^"]*)"[^>]*>(.*?)<\/a>/g)];
    if (!links.length) return [];
    const lead = text(li.split("<a ")[0]);
    const [, href, ref, inner] = links[0];
    const title = lead || text(inner);
    const types = lead ? links.map((l) => text(l[3]).replace(/^>\s*/, "")).join(" / ") : "";
    const d = li.match(/\((\d{2})\/(\d{2})\/(\d{4})\)/);
    return [entry({ vendor: "Brother", ref, title, url: abs(href, base), published_at: d ? ymd(+d[3], +d[1], +d[2]) : null, kind: kindOf(`${title} ${types}`) })];
  });
}

interface IndexSource {
  vendor: string;
  pages: string[];
  parse: (html: string, base: string) => IndexEntry[];
  /** Read each new entry's page once for CVE ids (HTML detail pages only). */
  detail?: boolean;
}

export const INDEX_SOURCES: IndexSource[] = [
  { vendor: "Konica Minolta", pages: ["https://www.konicaminolta.com/global-en/security/advisory/index.html"], parse: parseKonicaMinolta },
  { vendor: "Canon", pages: ["https://www.canon.ca/en/Contact-Support/Product-Advisories"], parse: parseCanon, detail: true },
  {
    vendor: "Lexmark",
    pages: [
      "https://www.lexmark.com/en_us/solutions/security/lexmark-security-advisories/current-advisories.html",
      "https://www.lexmark.com/en_us/solutions/security/lexmark-security-advisories/advisories-archive.html",
    ],
    parse: parseLexmark,
  },
  {
    vendor: "Kyocera",
    pages: [1, 2, 3, 4, 5].map((n) => `https://www.kyoceradocumentsolutions.com/global/en/support-and-download/security-information${n === 1 ? "" : `.page.${n}`}.html`),
    parse: parseKyocera,
    detail: true,
  },
  { vendor: "Sharp", pages: ["https://global.sharp/corporate/info/product-security/advisory-list/"], parse: parseSharp, detail: true },
  { vendor: "Toshiba", pages: ["https://www.toshibatec.com/information/"], parse: parseToshiba, detail: true },
  { vendor: "Brother", pages: ["https://support.brother.com/g/s/security/en/index.html"], parse: parseBrother, detail: true },
];

export async function vendorIndexes(store: Store): Promise<RunCounts> {
  const c: RunCounts = { seen: 0, added: 0, updated: 0 };
  const failed: string[] = [];
  for (const src of INDEX_SOURCES) {
    const entries = new Map<string, IndexEntry>();
    for (const page of src.pages) {
      try {
        for (const e of src.parse(await getText(page), page)) if (!entries.has(e.ref)) entries.set(e.ref, e);
      } catch (e) {
        // Paged lists simply end (404); anything else on the first page is a real failure.
        if (page === src.pages[0]) failed.push(`${src.vendor}: ${e instanceof Error ? e.message : String(e)}`);
        break;
      }
    }
    if (!entries.size) {
      failed.push(`${src.vendor}: no entries parsed (page layout changed?)`);
      continue;
    }
    const { data: known, error } = await store.db.from("sec_vendor_index").select("ref, cves, detail_checked").eq("vendor", src.vendor);
    if (error) throw error;
    const prior = new Map((known ?? []).map((k) => [k.ref as string, k as { cves: string[]; detail_checked: boolean }]));
    const list = [...entries.values()];
    // CVE ids from each new entry's own page, read once.
    const details = src.detail
      ? await pool(list, 4, async (e) => (prior.get(e.ref)?.detail_checked ? prior.get(e.ref)!.cves : await get(e.url, { retries: 1 }).then((r) => r.text()).then(cvesIn).catch(() => null)))
      : list.map(() => null);
    const now = new Date().toISOString();
    const rows = list.map((e, i) => ({
      ...e,
      cves: [...new Set([...e.cves, ...(prior.get(e.ref)?.cves ?? []), ...(details[i] ?? [])])],
      detail_checked: !src.detail || details[i] !== null,
      last_seen_at: now,
    }));
    const { error: e2 } = await store.db.from("sec_vendor_index").upsert(rows, { onConflict: "vendor,ref" });
    if (e2) throw e2;
    c.seen += rows.length;
    c.added += rows.filter((r) => !prior.has(r.ref)).length;
    c.updated += await addMissing(store, src.vendor, rows);
  }
  if (failed.length) c.note = `failed: ${failed.join("; ")}`;
  if (failed.length === INDEX_SOURCES.length) throw new Error(c.note);
  return c;
}

/** Index entries with no advisory of ours (by vendor id, vendor ref, link or CVE) become advisories. */
async function addMissing(store: Store, vendor: string, rows: IndexEntry[]): Promise<number> {
  const { data, error } = await store.db.from("sec_advisories").select("vendor_id, url, cves, vendor_refs").eq("vendor", vendor);
  if (error) throw error;
  const refs = new Set<string>(), urls = new Set<string>(), cves = new Set<string>();
  for (const a of data ?? []) {
    refs.add(String(a.vendor_id).toLowerCase());
    for (const r of a.vendor_refs ?? []) refs.add(String(r).toLowerCase());
    if (a.url) urls.add(a.url);
    for (const cve of a.cves ?? []) cves.add(cve);
  }
  // Software-only advisories and notices with nothing to identify them (no CVE, not clearly a device) are left out.
  const missing = rows.filter(
    (r) => r.kind !== "software" && (r.cves.length || r.kind === "device") && !refs.has(r.ref.toLowerCase()) && !urls.has(r.url) && !r.cves.some((x) => cves.has(x)),
  );
  let added = 0;
  for (const r of missing) {
    const records = await pool(r.cves.slice(0, 60), 6, (id) => getJson(`https://cveawg.mitre.org/api/cve/${id}`, { retries: 1 }).catch(() => null));
    const parsed = records.map((x) => parseCveRecord(x)).filter((p): p is ParsedCve => !!p);
    await store.upsertCves(parsed.map((p) => p.row));
    const products = parsed.flatMap((p) => p.products).filter((p) => !p.product_vendor || p.product_vendor === vendor);
    const res = await store.upsertAdvisory({
      source_id: "vendor-index",
      vendor,
      vendor_id: r.ref,
      title: r.title,
      url: r.url,
      published_at: r.published_at ?? parsed.map((p) => p.row.published_at).filter((d): d is string => !!d).sort()[0] ?? null,
      cves: r.cves,
      products_text: products.map((p) => p.product_text).join("; ") || null,
    });
    if (products.length) await store.addProducts(res.id, products);
    added++;
  }
  return added;
}
