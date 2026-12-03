// Public reads (anon key). Every function survives the sec_ schema not being installed yet, so the
// site renders "no data yet" instead of crashing.
import "server-only";
import { publicDb } from "./supabase";
import { scoreModel, type ModelScore } from "@/score/model";

export interface FeedItem {
  id: string;
  vendor: string;
  vendor_id: string;
  title: string;
  url: string | null;
  published_at: string | null;
  vendor_updated_at: string | null;
  first_seen_at: string;
  severity: string | null;
  cvss: number | null;
  cves: string[];
  models_mapped: number;
  kev: boolean;
  max_epss: number | null;
  source_id: string | null;
}

export interface CatalogModel {
  canonical_key: string;
  full_name: string | null;
  manufacturer: string | null;
  model: string | null;
  line: string | null;
  generation: string | null;
  family: string | null;
  category: string | null;
  device_type: string | null;
  device_class: string | null;
  color_capability: string | null;
  technology: string | null;
  speed_ppm: number | null;
  max_paper_size: string | null;
  intro_date: string | null;
  discontinued_date: string | null;
  manufacturing_status: string | null;
  estimated_end_of_support: string | null;
  has_spec: boolean | null;
  channel: string | null;
  fax_capable: boolean | null;
  has_wifi: boolean | null;
  has_nfc: boolean | null;
}

export interface ModelSecurityRow {
  model_key: string;
  advisories: number;
  worst_cvss: number | null;
  latest_advisory_at: string | null;
  kev: boolean;
  max_epss: number | null;
  end_of_support: string | null;
  end_of_support_basis?: "vendor" | "end_of_service" | null;
}

const CATALOG_COLS =
  "canonical_key,full_name,manufacturer,model,line,generation,family,category,device_type,device_class,color_capability,technology,speed_ppm,max_paper_size,intro_date,discontinued_date,manufacturing_status,estimated_end_of_support,has_spec,channel,fax_capable,has_wifi,has_nfc";

/** PostgREST error for a table/view that doesn't exist (schema not installed yet). */
const missing = (e: { code?: string; message?: string } | null) => !!e && (e.code === "42P01" || e.code === "PGRST205" || /does not exist|schema cache/i.test(e.message ?? ""));

export interface Result<T> {
  data: T;
  schemaMissing?: boolean;
  error?: string;
}

async function q<T>(p: PromiseLike<{ data: unknown; error: { code?: string; message?: string } | null; count?: number | null }>, empty: T): Promise<Result<T>> {
  const { data, error } = await p;
  if (missing(error)) return { data: empty, schemaMissing: true };
  if (error) return { data: empty, error: error.message };
  return { data: (data ?? empty) as T };
}

async function count(table: string, filter?: (b: ReturnType<ReturnType<typeof publicDb>["from"]>["select"]) => unknown): Promise<number | null> {
  let b = publicDb().from(table).select("*", { count: "exact", head: true });
  if (filter) b = filter(b as never) as typeof b;
  const { count: n, error } = await b;
  return error ? null : n;
}

/** Name to show: the spec-sheet name when we have one, else make + line + number + generation. */
export const displayName = (m: Pick<CatalogModel, "full_name" | "manufacturer" | "line" | "model" | "generation">) =>
  m.full_name ?? [m.manufacturer, m.line, m.model, m.generation].filter(Boolean).join(" ");

// ── Home ──
export async function latestFeed(limit = 40, vendor?: string, severity?: string): Promise<Result<FeedItem[]>> {
  let b = publicDb().from("sec_feed").select("*").order("published_at", { ascending: false, nullsFirst: false }).limit(limit);
  if (vendor) b = b.eq("vendor", vendor);
  if (severity) b = b.eq("severity", severity);
  return q(b, [] as FeedItem[]);
}

export interface Stats {
  catalogModels: number | null;
  modelsWithSecurity: number | null;
  advisories: number | null;
  cves: number | null;
  kevCves: number | null;
  vendors: { vendor: string; n: number }[];
  lastSuccess: string | null;
  schemaMissing: boolean;
}

export async function stats(): Promise<Stats> {
  const db = publicDb();
  const [catalogModels, modelsWithSecurity, advisories, cves, kevCves, vend, src] = await Promise.all([
    count("model_catalog"),
    count("sec_model_security"),
    count("sec_advisories"),
    count("sec_cves"),
    count("sec_cves", (b) => (b as unknown as { eq: (c: string, v: boolean) => unknown }).eq("kev", true)),
    db.from("sec_advisories").select("vendor").limit(5000),
    db.from("sec_sources").select("last_success_at").order("last_success_at", { ascending: false, nullsFirst: false }).limit(1),
  ]);
  const byVendor = new Map<string, number>();
  for (const r of (vend.data ?? []) as { vendor: string }[]) byVendor.set(r.vendor, (byVendor.get(r.vendor) ?? 0) + 1);
  return {
    catalogModels,
    modelsWithSecurity,
    advisories,
    cves,
    kevCves,
    vendors: [...byVendor].map(([vendor, n]) => ({ vendor, n })).sort((a, b) => b.n - a.n),
    lastSuccess: (src.data?.[0] as { last_success_at?: string } | undefined)?.last_success_at ?? null,
    schemaMissing: missing(vend.error),
  };
}

// ── Models ──
export async function searchModels(term: string, limit = 60): Promise<Result<CatalogModel[]>> {
  const t = term.trim().replace(/[%,()*]/g, " ").replace(/\s+/g, " ");
  if (!t) return { data: [] };
  // 1) ModelMaster's own matcher understands messy names ("bizhub c450i" → C450 + variant i).
  // 2) Plain text search: every word must appear in a name field ("canon 5535").
  let b = publicDb().from("model_catalog").select(CATALOG_COLS);
  for (const w of t.split(" ").slice(0, 5)) b = b.or(`full_name.ilike.*${w}*,model.ilike.*${w}*,line.ilike.*${w}*,family.ilike.*${w}*,manufacturer.ilike.*${w}*`);
  const [fuzzy, text] = await Promise.all([
    publicDb().rpc("lookup_model", { p_name: t, p_limit: 6 }),
    q(b.order("full_name").limit(limit), [] as CatalogModel[]),
  ]);
  const fuzzyKeys = ((fuzzy.data ?? []) as { canonical_key: string; confidence: number }[]).filter((r) => r.confidence >= 0.6).map((r) => r.canonical_key);
  const top = await modelsByKeys(fuzzyKeys.filter((k) => !text.data.some((m) => m.canonical_key === k)));
  const ordered = fuzzyKeys.map((k) => top.find((m) => m.canonical_key === k) ?? text.data.find((m) => m.canonical_key === k)).filter((m): m is CatalogModel => !!m);
  const seen = new Set(ordered.map((m) => m.canonical_key));
  return { ...text, data: [...ordered, ...text.data.filter((m) => !seen.has(m.canonical_key))].slice(0, limit) };
}

export async function modelsByKeys(keys: string[]): Promise<CatalogModel[]> {
  if (!keys.length) return [];
  const { data } = await publicDb().from("model_catalog").select(CATALOG_COLS).in("canonical_key", keys);
  return (data ?? []) as CatalogModel[];
}

export async function securityFor(keys: string[]): Promise<Map<string, ModelSecurityRow>> {
  if (!keys.length) return new Map();
  const { data } = await publicDb().from("sec_model_security").select("*").in("model_key", keys);
  return new Map(((data ?? []) as ModelSecurityRow[]).map((r) => [r.model_key, r]));
}

export async function mostAffectedModels(limit = 30): Promise<Result<ModelSecurityRow[]>> {
  return q(
    publicDb().from("sec_model_security").select("*").order("advisories", { ascending: false }).order("worst_cvss", { ascending: false, nullsFirst: false }).limit(limit),
    [] as ModelSecurityRow[],
  );
}

export async function modelByKey(key: string): Promise<CatalogModel | null> {
  const { data } = await publicDb().rpc("model_by_key", { p_key: key });
  const row = (Array.isArray(data) ? data[0] : data) as CatalogModel | undefined;
  return row ?? null;
}

export interface ModelAdvisoryRow extends FeedItem {
  product_text: string;
  affected_versions: string | null;
  fixed_version: string | null;
  match_status: string;
}

export async function advisoriesForModel(key: string): Promise<Result<ModelAdvisoryRow[]>> {
  const r = await q(
    publicDb()
      .from("sec_product_models")
      .select("product_text, affected_versions, fixed_version, status, advisory_id")
      .eq("live_key", key),
    [] as { product_text: string; affected_versions: string | null; fixed_version: string | null; status: string; advisory_id: string }[],
  );
  if (!r.data.length) return { data: [], schemaMissing: r.schemaMissing };
  const ids = [...new Set(r.data.map((p) => p.advisory_id))];
  const { data: feed } = await publicDb().from("sec_feed").select("*").in("id", ids);
  const byId = new Map(((feed ?? []) as FeedItem[]).map((f) => [f.id, f]));
  const rows = r.data
    .filter((p) => byId.has(p.advisory_id))
    .map((p) => ({ ...byId.get(p.advisory_id)!, product_text: p.product_text, affected_versions: p.affected_versions, fixed_version: p.fixed_version, match_status: p.status }));
  rows.sort((a, b) => (b.published_at ?? "").localeCompare(a.published_at ?? ""));
  return { data: rows };
}

export async function lifecycleFor(key: string) {
  const { data } = await publicDb().from("sec_model_lifecycle").select("kind, date, source_url, provenance, note").eq("model_key", key).order("date");
  return (data ?? []) as { kind: string; date: string; source_url: string | null; provenance: string; note: string | null }[];
}

/** Model score from what's public: lifecycle from our table, else the device-spec estimate. */
export function modelScore(m: Pick<CatalogModel, "estimated_end_of_support">, sec: ModelSecurityRow | undefined, advisories: Pick<FeedItem, "cvss" | "severity" | "kev" | "max_epss">[]): ModelScore & { lifecycleSource: string } {
  const eos = sec?.end_of_support ?? m.estimated_end_of_support ?? null;
  const s = scoreModel({
    endOfSupport: eos,
    advisories: advisories.map((a) => ({ cvss: a.cvss, severity: a.severity, kev: a.kev, epss: a.max_epss })),
  });
  return { ...s, lifecycleSource: sec?.end_of_support ? (sec.end_of_support_basis === "end_of_service" ? "UDCA end of life" : "vendor notice") : m.estimated_end_of_support ? "estimated from device specs" : "none" };
}

// ── Sources ──
export interface SourceRow {
  id: string;
  name: string;
  vendor: string | null;
  tier: number;
  url: string | null;
  enabled: boolean;
  notes: string | null;
  last_run_at: string | null;
  last_success_at: string | null;
  last_error: string | null;
}

export async function sources(): Promise<Result<SourceRow[]>> {
  return q(publicDb().from("sec_sources").select("id,name,vendor,tier,url,enabled,notes,last_run_at,last_success_at,last_error").order("tier").order("name"), [] as SourceRow[]);
}

export async function recentRuns(limit = 30) {
  return q(
    publicDb().from("sec_fetch_runs").select("id,source_id,started_at,finished_at,status,items_seen,items_new,items_updated,error,note").order("started_at", { ascending: false }).limit(limit),
    [] as { id: number; source_id: string; started_at: string; finished_at: string | null; status: string; items_seen: number; items_new: number; items_updated: number; error: string | null; note: string | null }[],
  );
}
