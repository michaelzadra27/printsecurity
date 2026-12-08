// Coverage: every advisory a vendor lists on its own index page, checked against what we've loaded.
// "Models" = we can tell which models it hits; "Listed" = we have the advisory but no model list (needs a
// knowledge file); "Missing" = we don't have it at all. Software-only advisories are shown, not counted.
import type { SupabaseClient } from "@supabase/supabase-js";

export interface IndexRow {
  vendor: string;
  ref: string;
  title: string;
  url: string;
  published_at: string | null;
  cves: string[];
  kind: "device" | "software" | "unclear";
  last_seen_at: string;
}

export interface AdvisoryLite {
  id: string;
  vendor: string;
  vendor_id: string;
  url: string | null;
  cves: string[];
  vendor_refs: string[];
  models: number;
  withFix: boolean;
}

export type CoverageStatus = "models" | "listed" | "missing";

export interface CoverageItem extends IndexRow {
  status: CoverageStatus;
  matched: AdvisoryLite[];
}

const norm = (s: string | null | undefined) => (s ?? "").trim().toLowerCase().replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");

/** Our advisories that are the same thing as a vendor's index entry: same vendor id, same link, or a shared CVE. */
export function matchEntry(e: Pick<IndexRow, "vendor" | "ref" | "url" | "cves">, advisories: AdvisoryLite[]): AdvisoryLite[] {
  const ref = e.ref.toLowerCase();
  const cves = new Set(e.cves.map((c) => c.toUpperCase()));
  const url = norm(e.url);
  return advisories.filter(
    (a) =>
      a.vendor === e.vendor &&
      (a.vendor_id.toLowerCase() === ref || a.vendor_refs.some((r) => r.toLowerCase() === ref) || (url && norm(a.url) === url) || a.cves.some((c) => cves.has(c.toUpperCase()))),
  );
}

export const statusOf = (matched: AdvisoryLite[]): CoverageStatus => (matched.some((a) => a.models > 0) ? "models" : matched.length ? "listed" : "missing");

export interface VendorCoverage {
  vendor: string;
  /** From the vendor's index page (null when we don't scrape one). */
  index: { device: number; models: number; listed: number; missing: number; software: number; newest: string | null } | null;
  /** From our database, all sources. */
  db: { advisories: number; withModels: number; withFix: number; newest: string | null };
}

export interface Coverage {
  vendors: VendorCoverage[];
  items: CoverageItem[];
  indexMissing: boolean;
}

async function all<T>(q: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await q(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if ((data ?? []).length < 1000) return out;
  }
}

export async function loadCoverage(db: SupabaseClient): Promise<Coverage> {
  const idx = await db.from("sec_vendor_index").select("vendor, ref, title, url, published_at, cves, kind, last_seen_at").order("published_at", { ascending: false, nullsFirst: false });
  const indexMissing = !!idx.error;
  const index = (idx.data ?? []) as IndexRow[];

  const feed = await all<{ id: string; vendor: string; vendor_id: string; url: string | null; cves: string[]; models_mapped: number; published_at: string | null }>((f, t) =>
    db.from("sec_feed").select("id, vendor, vendor_id, url, cves, models_mapped, published_at").range(f, t),
  );
  // vendor_refs arrives with migration 0005; without it everything else still works.
  const refs = new Map<string, string[]>();
  if (!indexMissing) {
    for (const r of await all<{ id: string; vendor_refs: string[] }>((f, t) => db.from("sec_advisories").select("id, vendor_refs").neq("vendor_refs", "{}").range(f, t))) refs.set(r.id, r.vendor_refs);
  }
  const withFix = new Set((await all<{ advisory_id: string }>((f, t) => db.from("sec_product_models").select("advisory_id").not("fixed_version", "is", null).range(f, t))).map((r) => r.advisory_id));

  const advisories: AdvisoryLite[] = feed.map((a) => ({ id: a.id, vendor: a.vendor, vendor_id: a.vendor_id, url: a.url, cves: a.cves ?? [], vendor_refs: refs.get(a.id) ?? [], models: a.models_mapped, withFix: withFix.has(a.id) }));
  const items: CoverageItem[] = index.map((e) => {
    const matched = matchEntry(e, advisories);
    return { ...e, matched, status: statusOf(matched) };
  });

  const names = [...new Set([...feed.map((a) => a.vendor), ...index.map((e) => e.vendor)])].filter((v) => v && v !== "Other");
  const vendors: VendorCoverage[] = names
    .map((vendor) => {
      const mine = feed.filter((a) => a.vendor === vendor);
      const its = items.filter((i) => i.vendor === vendor);
      const counted = its.filter((i) => i.kind !== "software");
      return {
        vendor,
        index: its.length
          ? {
              device: counted.length,
              models: counted.filter((i) => i.status === "models").length,
              listed: counted.filter((i) => i.status === "listed").length,
              missing: counted.filter((i) => i.status === "missing").length,
              software: its.length - counted.length,
              newest: its.map((i) => i.published_at).filter((d): d is string => !!d).sort().at(-1) ?? null,
            }
          : null,
        db: {
          advisories: mine.length,
          withModels: mine.filter((a) => a.models_mapped > 0).length,
          withFix: mine.filter((a) => withFix.has(a.id)).length,
          newest: mine.map((a) => a.published_at?.slice(0, 10)).filter((d): d is string => !!d).sort().at(-1) ?? null,
        },
      };
    })
    .sort((a, b) => b.db.advisories - a.db.advisories);
  return { vendors, items, indexMissing };
}
