// CVE JSON 5.x record → what we store. Pure: no network, no database.
import { isPrintProduct, isVagueProduct, makeOf } from "./vendors";

export type Severity = "Critical" | "High" | "Medium" | "Low" | "None";

export interface CveRow {
  cve: string;
  assigner: string | null;
  vendor: string | null;
  title: string | null;
  description: string | null;
  published_at: string | null;
  updated_at: string | null;
  cvss: number | null;
  cvss_version: string | null;
  cvss_vector: string | null;
  severity: Severity | null;
  affected: unknown;
  refs: string[];
}

export interface CveProduct {
  product_text: string;
  /** The product's own make: one CVE can list several (Brother engines sold as Toshiba, Fujifilm...). */
  product_vendor: string | null;
  affected_versions: string | null;
  fixed_version: string | null;
}

export interface ParsedCve {
  row: CveRow;
  products: CveProduct[];
  /** True when the record names a print product from a tracked make. */
  inScope: boolean;
}

export function severityOf(score: number | null | undefined): Severity | null {
  if (score == null) return null;
  if (score >= 9) return "Critical";
  if (score >= 7) return "High";
  if (score >= 4) return "Medium";
  if (score > 0) return "Low";
  return "None";
}

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;

/** Best CVSS on the record: CNA first, then ADP (CISA Vulnrichment), newest CVSS version first. */
function bestCvss(containers: Json): { score: number; version: string; vector: string } | null {
  const sources = [containers?.cna, ...(containers?.adp ?? [])];
  for (const key of ["cvssV4_0", "cvssV3_1", "cvssV3_0", "cvssV2_0"]) {
    for (const s of sources) {
      for (const m of s?.metrics ?? []) {
        const c = m?.[key];
        if (c && typeof c.baseScore === "number") return { score: c.baseScore, version: c.version ?? key, vector: c.vectorString ?? "" };
      }
    }
  }
  return null;
}

function versionText(v: Json): { affected: string | null; fixed: string | null } {
  if (!v) return { affected: null, fixed: null };
  const fixedAt = (v.changes ?? []).find((c: Json) => c?.status === "unaffected")?.at;
  if (v.lessThan) return { affected: `< ${v.lessThan}`, fixed: fixedAt ?? v.lessThan };
  if (v.lessThanOrEqual) return { affected: `≤ ${v.lessThanOrEqual}`, fixed: fixedAt ?? null };
  return { affected: v.version ? String(v.version) : null, fixed: fixedAt ?? null };
}

const clean = (s: string) => s.replace(/\s*\((europe|us|usa|japan|asia|china|other regions?)\)\s*$/i, "").replace(/\s+/g, " ").trim();

export function parseCveRecord(rec: Json): ParsedCve | null {
  const id: string | undefined = rec?.cveMetadata?.cveId;
  if (!id || rec?.cveMetadata?.state === "REJECTED") return null;
  const cna = rec.containers?.cna ?? {};
  const affected: Json[] = cna.affected ?? [];
  const assigner: string | null = rec.cveMetadata.assignerShortName ?? null;
  const description: string | null = (cna.descriptions ?? []).find((d: Json) => /^en/i.test(d.lang ?? ""))?.value ?? null;

  const printEntries = affected.filter((a) => isPrintProduct(a.vendor, a.product, `${cna.title ?? ""} ${description ?? ""}`));
  const inScope = printEntries.length > 0;

  const vendor = makeOf(printEntries[0]?.vendor)?.name ?? null;
  const products: CveProduct[] = [];
  const seen = new Set<string>();
  for (const a of printEntries) {
    const text = clean(String(a.product ?? ""));
    if (!text || isVagueProduct(text) || seen.has(text.toLowerCase())) continue;
    seen.add(text.toLowerCase());
    const affectedVersions = (a.versions ?? []).filter((v: Json) => v.status === "affected");
    const vt = versionText(affectedVersions[0]);
    products.push({ product_text: text, product_vendor: makeOf(a.vendor)?.name ?? null, affected_versions: vt.affected, fixed_version: vt.fixed });
  }

  const cvss = bestCvss(rec.containers);
  return {
    inScope,
    products,
    row: {
      cve: id,
      assigner,
      vendor,
      title: cna.title ?? null,
      description,
      published_at: rec.cveMetadata.datePublished ?? null,
      updated_at: rec.cveMetadata.dateUpdated ?? null,
      cvss: cvss?.score ?? null,
      cvss_version: cvss?.version ?? null,
      cvss_vector: cvss?.vector ?? null,
      severity: severityOf(cvss?.score),
      affected: printEntries,
      refs: (cna.references ?? []).map((r: Json) => r.url).filter(Boolean).slice(0, 30),
    },
  };
}
