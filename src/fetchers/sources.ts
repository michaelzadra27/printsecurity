// One function per feed. Each returns counts for the run log and never throws for a single bad item.
import JSZip from "jszip";
import { XMLParser } from "fast-xml-parser";
import { parseCveRecord, severityOf, type ParsedCve, type Severity } from "./cve";
import { get, getJson, getText, pool, sleep } from "./http";
import type { Store } from "./store";
import { isPrintProduct, makeOf, MAKES } from "./vendors";

export interface RunCounts {
  seen: number;
  added: number;
  updated: number;
  note?: string;
}

export interface RunOptions {
  /** Pull history instead of just what changed since the last run. */
  backfill?: boolean;
  log?: (msg: string) => void;
}

const xml = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "@", textNodeName: "#text" });
const arr = <T>(x: T | T[] | undefined): T[] => (x == null ? [] : Array.isArray(x) ? x : [x]);
const txt = (x: unknown): string => (typeof x === "object" && x ? String((x as { "#text"?: unknown })["#text"] ?? "") : String(x ?? "")).trim();
const cvesIn = (s: string) => [...new Set(s.match(/CVE-\d{4}-\d{4,}/gi)?.map((c) => c.toUpperCase()) ?? [])];
const decode = (s: string) =>
  s.replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#039;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
const normSeverity = (s: string | undefined): Severity | null => {
  const m = /critical|high|medium|moderate|low/i.exec(s ?? "")?.[0].toLowerCase();
  return m ? (({ critical: "Critical", high: "High", medium: "Medium", moderate: "Medium", low: "Low" }) as const)[m as "critical"] : null;
};
const tally = (c: RunCounts, r: { isNew: boolean; changed: boolean }) => {
  c.seen++;
  if (r.isNew) c.added++;
  else if (r.changed) c.updated++;
};

// ── HP ─────────────────────────────────────────────────────────────────────
interface HpBulletin {
  hpID: string;
  title: string;
  severity?: string;
  cve?: string[];
  creationDate?: string;
  bulletinUpdateDate?: string;
  redirectURL?: string;
}

export async function hpBulletins(store: Store): Promise<RunCounts> {
  const url =
    "https://support.hp.com/wcc-services/kaas/us-en/security-bulletins?query=*&sortBy=bulletinUpdateDate&sortOrder=desc&authState=anonymous&template=SecurityBulletins";
  const res = await getJson<{ data?: HpBulletin[] }>(url);
  const printer = (res.data ?? []).filter((b) => /^HPSBPI/i.test(b.hpID));
  const c: RunCounts = { seen: 0, added: 0, updated: 0 };
  for (const b of printer) {
    tally(
      c,
      await store.upsertAdvisory({
        source_id: "hp-bulletins",
        vendor: "HP",
        vendor_id: b.hpID.toUpperCase(),
        title: b.title.trim(),
        url: b.redirectURL ? `https://support.hp.com/${b.redirectURL.replace(/^\//, "")}` : null,
        published_at: b.creationDate ?? null,
        vendor_updated_at: b.bulletinUpdateDate ?? null,
        severity: normSeverity(b.severity),
        cves: (b.cve ?? []).map((x) => x.toUpperCase()),
        raw: b,
      }),
    );
  }
  return c;
}

// ── Xerox (WordPress media library: one PDF per bulletin revision) ────────────
interface WpMedia {
  date: string;
  modified: string;
  title: { rendered: string };
  source_url: string;
}

export async function xeroxBulletins(store: Store, o: RunOptions): Promise<RunCounts> {
  const base = "https://security.business.xerox.com/wp-json/wp/v2/media?search=Security%20Bulletin&mime_type=application/pdf&orderby=date&order=desc&_fields=date,modified,title,source_url";
  const pages = o.backfill ? 20 : 1;
  const media: WpMedia[] = [];
  for (let p = 1; p <= pages; p++) {
    const res = await get(`${base}&per_page=100&page=${p}`).catch((e) => (p > 1 ? null : Promise.reject(e)));
    if (!res) break;
    const batch = (await res.json()) as WpMedia[];
    media.push(...batch);
    if (batch.length < 100) break;
  }
  // Newest revision per bulletin id.
  const latest = new Map<string, WpMedia & { title_text: string }>();
  for (const m of media) {
    const title = decode(m.title.rendered);
    // "XRX26-018", "XRX24- 013", "XRX20L", and the newer "Bulletin 026-005" style.
    const mm = /XRX\s?(\d{2})[A-Z]?-\s?(\d{3})/i.exec(title) ?? /Bulletin\s+0?(\d{2})-(\d{3})\b/i.exec(title);
    const id = mm ? `XRX${mm[1]}-${mm[2]}` : undefined;
    if (!id) continue;
    const cur = latest.get(id);
    if (!cur || m.date > cur.date) latest.set(id, { ...m, title_text: title });
  }
  const c: RunCounts = { seen: 0, added: 0, updated: 0 };
  for (const [id, m] of latest) {
    const first = media.filter((x) => decode(x.title.rendered).replace(/\s/g, "").toUpperCase().includes(id.slice(3))).map((x) => x.date).sort()[0];
    const title = m.title_text.replace(/^Xerox\s+Security\s+Bulletin\s+/i, "").replace(/^(XRX\s?)?0?\d{2}[A-Z]?-\s?\d{3}\s*[-–:]?\s*/i, "").replace(/\s+v\d+(\.\d+)?$/i, "").replace(/^for\s+/i, "").trim();
    tally(
      c,
      await store.upsertAdvisory({
        source_id: "xerox-rss",
        vendor: "Xerox",
        vendor_id: id,
        title: title || m.title_text,
        url: m.source_url,
        published_at: first ?? m.date,
        vendor_updated_at: m.date,
        cves: cvesIn(m.title_text),
        products_text: title,
      }),
    );
  }
  return c;
}

// ── Ricoh (RSS; the full list page is rendered by script, JVN covers history) ──
export async function ricohRss(store: Store): Promise<RunCounts> {
  const feed = xml.parse(await getText("https://www.ricoh.com/products/security/vulnerabilities/rss"));
  const c: RunCounts = { seen: 0, added: 0, updated: 0 };
  for (const it of arr(feed?.rss?.channel?.item)) {
    const link = txt(it.link);
    const id = /id=(ricoh-\d{4}-\d+)/i.exec(link)?.[1];
    if (!id) continue;
    let cves: string[] = [];
    try {
      cves = cvesIn(await getText(link));
    } catch {
      /* detail page is optional */
    }
    tally(
      c,
      await store.upsertAdvisory({
        source_id: "ricoh-rss",
        vendor: "Ricoh",
        vendor_id: id,
        title: decode(txt(it.title)).replace(/　/g, " "),
        url: link,
        published_at: it.pubDate ? new Date(txt(it.pubDate)).toISOString() : null,
        cves,
      }),
    );
  }
  return c;
}

// ── JVN iPedia (JPCERT/CC + IPA) ────────────────────────────────────────────
export async function jvn(store: Store, o: RunOptions): Promise<RunCounts> {
  const urls = o.backfill
    ? Array.from({ length: new Date().getFullYear() - 2018 + 1 }, (_, i) => `https://jvndb.jvn.jp/en/rss/years/jvndb_${2018 + i}.rdf`)
    : ["https://jvndb.jvn.jp/en/rss/jvndb.rdf"];
  const c: RunCounts = { seen: 0, added: 0, updated: 0 };
  for (const u of urls) {
    const doc = xml.parse(await getText(u, { timeoutMs: 120_000 }));
    for (const it of arr(doc?.["rdf:RDF"]?.item)) {
      const cpes = arr(it["sec:cpe"]) as Record<string, string>[];
      const title = txt(it.title);
      const desc = decode(txt(it.description)).replace(/<[^>]+>/g, " ");
      const hit = cpes.find((p) => isPrintProduct(p["@vendor"], p["@product"], `${title} ${desc}`));
      if (!hit) continue;
      const make = makeOf(hit["@vendor"])!;
      const scores = arr(it["sec:cvss"]).map((s) => Number((s as Record<string, string>)["@score"])).filter((n) => !Number.isNaN(n));
      const cvss = scores.length ? Math.max(...scores) : null;
      const cves = arr(it["sec:references"])
        .filter((r) => (r as Record<string, string>)["@source"] === "CVE")
        .map((r) => String((r as Record<string, string>)["@id"]).toUpperCase());
      const products = [...new Set(cpes.filter((p) => makeOf(p["@vendor"])?.name === make.name).map((p) => p["@product"]))];
      tally(
        c,
        await store.upsertAdvisory({
          source_id: "jvn",
          vendor: make.name,
          vendor_id: txt(it["sec:identifier"]),
          title,
          url: txt(it.link),
          summary: desc.replace(/\s+/g, " ").trim().slice(0, 1200),
          published_at: txt(it["dcterms:issued"]) || null,
          vendor_updated_at: txt(it["dcterms:modified"]) || null,
          cvss,
          severity: severityOf(cvss),
          cves: cves.length ? cves : cvesIn(desc),
          products_text: products.join("; "),
        }),
      );
    }
    if (o.backfill) o.log?.(`jvn ${u.slice(-9)}: ${c.seen} print advisories so far`);
  }
  return c;
}

// ── CVE List ────────────────────────────────────────────────────────────────
interface Release {
  tag_name: string;
  published_at: string;
  assets: { name: string; browser_download_url: string }[];
}

/** Daily: the end-of-day delta zips since the last run (each holds every CVE changed that day). */
async function cveDeltaRecords(store: Store, o: RunOptions): Promise<unknown[]> {
  const cursor = (await store.cursor<{ lastDay?: string }>("cve-list")) ?? {};
  const releases = await getJson<Release[]>("https://api.github.com/repos/CVEProject/cvelistV5/releases?per_page=60", {
    headers: { Accept: "application/vnd.github+json" },
  });
  const today = new Date().toISOString().slice(0, 10);
  const since = cursor.lastDay ?? new Date(Date.now() - 2 * 86400_000).toISOString().slice(0, 10);
  const zips: { day: string; url: string }[] = [];
  for (const r of releases) {
    for (const a of r.assets) {
      const m = /^(\d{4}-\d{2}-\d{2})_delta_CVEs_at_end_of_day\.zip$/.exec(a.name);
      if (m && m[1] >= since && m[1] < today) zips.push({ day: m[1], url: a.browser_download_url });
    }
  }
  // Today so far: the newest hourly delta is cumulative since midnight UTC.
  const todays = releases.flatMap((r) => r.assets).find((a) => a.name.startsWith(`${today}_delta_CVEs_at_`) && !a.name.includes("end_of_day"));
  if (todays) zips.push({ day: today, url: todays.browser_download_url });

  const records: unknown[] = [];
  for (const z of zips.sort((a, b) => a.day.localeCompare(b.day))) {
    const buf = await (await get(z.url, { timeoutMs: 120_000 })).arrayBuffer();
    const zip = await JSZip.loadAsync(buf);
    for (const f of Object.values(zip.files)) {
      if (f.dir || !f.name.endsWith(".json")) continue;
      try {
        records.push(JSON.parse(await f.async("string")));
      } catch {
        /* skip a bad file */
      }
    }
    o.log?.(`cve-list: ${z.day} delta read (${records.length} records so far)`);
  }
  const lastFull = zips.filter((z) => z.day < today).map((z) => z.day).sort().at(-1);
  if (lastFull) await store.setCursor("cve-list", { lastDay: lastFull });
  return records;
}

/** Backfill: NVD keyword search per make/product line finds the CVE ids; the CVE API has the records. */
async function cveBackfillRecords(o: RunOptions): Promise<unknown[]> {
  const keywords = [
    ...MAKES.map((m) => m.name),
    "LaserJet", "OfficeJet", "PageWide", "imageRUNNER", "i-SENSYS", "imageCLASS", "bizhub", "TASKalfa", "ECOSYS",
    "e-STUDIO", "AltaLink", "VersaLink", "WorkCentre", "Phaser", "Apeos", "DocuCentre", "Web Image Monitor", "Command Center RX",
  ];
  const key = process.env.NVD_API_KEY;
  const ids = new Set<string>();
  for (const k of keywords) {
    for (let start = 0; ; start += 2000) {
      const url = `https://services.nvd.nist.gov/rest/json/cves/2.0?keywordSearch=${encodeURIComponent(k)}&resultsPerPage=2000&startIndex=${start}`;
      const page = await getJson<{ totalResults: number; vulnerabilities: { cve: { id: string } }[] }>(url, {
        headers: key ? { apiKey: key } : {},
        timeoutMs: 120_000,
        retries: 4,
      });
      page.vulnerabilities.forEach((v) => ids.add(v.cve.id));
      await sleep(key ? 700 : 6500); // NVD: 5 requests / 30 s without a key
      if (start + 2000 >= page.totalResults) break;
    }
    o.log?.(`cve-list backfill: "${k}" → ${ids.size} candidate ids`);
  }
  const list = [...ids];
  const records = await pool(list, 6, (id) => getJson(`https://cveawg.mitre.org/api/cve/${id}`, { retries: 3 }).catch(() => null));
  return records.filter(Boolean);
}

export async function cveList(store: Store, o: RunOptions): Promise<RunCounts> {
  const records = o.backfill ? await cveBackfillRecords(o) : await cveDeltaRecords(store, o);
  const parsed = records.map((r) => parseCveRecord(r)).filter((p): p is ParsedCve => !!p && p.inScope);
  await store.upsertCves(parsed.map((p) => p.row));
  const c: RunCounts = { seen: 0, added: 0, updated: 0, note: `${records.length} records scanned, ${parsed.length} print-related` };
  for (const p of parsed) {
    const existing = await store.advisoryForCve(p.row.cve);
    if (existing) {
      await store.addProducts(existing, p.products);
      c.seen++;
      continue;
    }
    // No vendor advisory lists this CVE yet: the CVE record stands in as the advisory.
    const vendorRef = p.row.refs.find((u) => !/cve\.org|nvd\.nist|github\.com\/CVEProject/i.test(u));
    const r = await store.upsertAdvisory({
      source_id: "cve-list",
      vendor: p.row.vendor ?? "Other",
      vendor_id: p.row.cve,
      title: p.row.title || (p.row.description ?? p.row.cve).split(/(?<=\.)\s/)[0].slice(0, 200),
      url: vendorRef ?? `https://www.cve.org/CVERecord?id=${p.row.cve}`,
      summary: p.row.description?.slice(0, 1200) ?? null,
      published_at: p.row.published_at,
      vendor_updated_at: p.row.updated_at,
      severity: p.row.severity,
      cvss: p.row.cvss,
      cves: [p.row.cve],
      products_text: p.products.map((x) => x.product_text).join("; ") || null,
    });
    await store.addProducts(r.id, p.products);
    tally(c, r);
  }
  return c;
}

/** Fill sec_cves for CVEs advisories mention but the CVE fetch hasn't stored (HP, Xerox, JVN ids). */
export async function cveDetails(store: Store): Promise<RunCounts> {
  const { data, error } = await store.db.from("sec_advisories").select("cves");
  if (error) throw error;
  const want = new Set(data.flatMap((r) => r.cves as string[]));
  for (const k of await store.knownCves()) want.delete(k);
  const records = await pool([...want], 6, (id) => getJson(`https://cveawg.mitre.org/api/cve/${id}`, { retries: 2 }).catch(() => null));
  const rows = records.map((r) => parseCveRecord(r)).filter((p): p is ParsedCve => !!p).map((p) => p.row);
  await store.upsertCves(rows);
  return { seen: want.size, added: rows.length, updated: 0 };
}

// ── CISA KEV and FIRST EPSS ─────────────────────────────────────────────────
export async function kev(store: Store): Promise<RunCounts> {
  const feed = await getJson<{ vulnerabilities: { cveID: string; dateAdded: string }[] }>(
    "https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json",
    { timeoutMs: 120_000 },
  );
  const known = new Set(await store.knownCves());
  const hits = feed.vulnerabilities.filter((v) => known.has(v.cveID));
  for (const h of hits) await store.db.from("sec_cves").update({ kev: true, kev_added: h.dateAdded }).eq("cve", h.cveID);
  return { seen: feed.vulnerabilities.length, added: hits.length, updated: 0, note: `${hits.length} of our CVEs are on KEV` };
}

export async function epss(store: Store): Promise<RunCounts> {
  const known = await store.knownCves();
  let updated = 0;
  for (let i = 0; i < known.length; i += 100) {
    const ids = known.slice(i, i + 100);
    const res = await getJson<{ data: { cve: string; epss: string; percentile: string; date: string }[] }>(
      `https://api.first.org/data/v1/epss?cve=${ids.join(",")}`,
    );
    for (const d of res.data) {
      await store.db.from("sec_cves").update({ epss: Number(d.epss), epss_percentile: Number(d.percentile), epss_date: d.date }).eq("cve", d.cve);
      updated++;
    }
  }
  return { seen: known.length, added: 0, updated };
}

/** Advisories that publish no score of their own (Xerox, Ricoh, HP-unrated) take their worst CVE's CVSS. */
export async function rollupSeverity(store: Store): Promise<RunCounts> {
  const { data, error } = await store.db.from("sec_advisories").select("id, cves, cvss, severity").is("cvss", null);
  if (error) throw error;
  const cveIds = [...new Set(data.flatMap((a) => a.cves as string[]))];
  const scores = new Map<string, number>();
  for (let i = 0; i < cveIds.length; i += 300) {
    const { data: rows, error: e2 } = await store.db.from("sec_cves").select("cve, cvss").in("cve", cveIds.slice(i, i + 300)).not("cvss", "is", null);
    if (e2) throw e2;
    for (const r of rows) scores.set(r.cve, Number(r.cvss));
  }
  let updated = 0;
  for (const a of data) {
    const vals = (a.cves as string[]).map((c) => scores.get(c)).filter((v): v is number => v != null);
    if (!vals.length) continue;
    const cvss = Math.max(...vals);
    await store.db.from("sec_advisories").update({ cvss, severity: a.severity ?? severityOf(cvss) }).eq("id", a.id);
    updated++;
  }
  return { seen: data.length, added: 0, updated, note: `${updated} advisories scored from their CVEs` };
}
