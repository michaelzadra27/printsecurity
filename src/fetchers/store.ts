// Writes for the fetchers (secret key). Every write is an upsert keyed on the vendor's own id, so a
// run can be repeated safely; a changed advisory bumps its revision.
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { CveProduct, CveRow, Severity } from "./cve";
import { expandProduct, productKind } from "./products";

export interface AdvisoryInput {
  source_id: string;
  vendor: string;
  vendor_id: string;
  title: string;
  url?: string | null;
  summary?: string | null;
  published_at?: string | null;
  vendor_updated_at?: string | null;
  severity?: Severity | null;
  cvss?: number | null;
  cves?: string[];
  products_text?: string | null;
  raw?: unknown;
}

export interface UpsertResult {
  id: string;
  isNew: boolean;
  changed: boolean;
}

const hashOf = (a: AdvisoryInput) =>
  createHash("sha256")
    .update(JSON.stringify([a.title, a.url, a.published_at, a.vendor_updated_at, a.severity, a.cvss, [...(a.cves ?? [])].sort(), a.products_text]))
    .digest("hex")
    .slice(0, 32);

export class Store {
  constructor(readonly db: SupabaseClient) {}

  async upsertAdvisory(a: AdvisoryInput): Promise<UpsertResult> {
    const content_hash = hashOf(a);
    const { data: cur, error: e1 } = await this.db
      .from("sec_advisories")
      .select("id, content_hash, revision, cves")
      .eq("vendor", a.vendor)
      .eq("vendor_id", a.vendor_id)
      .maybeSingle();
    if (e1) throw e1;
    const now = new Date().toISOString();
    if (cur && cur.content_hash === content_hash) {
      await this.db.from("sec_advisories").update({ last_seen_at: now }).eq("id", cur.id);
      return { id: cur.id, isNew: false, changed: false };
    }
    // Never lose CVEs another source attached to this advisory.
    const cves = [...new Set([...(cur?.cves ?? []), ...(a.cves ?? [])])].sort();
    const row = { ...a, cves, content_hash, last_seen_at: now, revision: cur ? cur.revision + 1 : 1 };
    const { data, error } = await this.db.from("sec_advisories").upsert(row, { onConflict: "vendor,vendor_id" }).select("id").single();
    if (error) throw error;
    return { id: data.id, isNew: !cur, changed: !!cur };
  }

  async upsertCves(rows: CveRow[]): Promise<void> {
    for (let i = 0; i < rows.length; i += 200) {
      const batch = rows.slice(i, i + 200).map((r) => ({ ...r, fetched_at: new Date().toISOString() }));
      const { error } = await this.db.from("sec_cves").upsert(batch, { onConflict: "cve" });
      if (error) throw error;
    }
  }

  /** Adds product rows to an advisory; existing rows (and their review status) are left alone. */
  async addProducts(advisoryId: string, products: CveProduct[], provenance: "feed" | "parser" = "feed"): Promise<number> {
    if (!products.length) return 0;
    // One row per device name; software and model-less families are kept (for the record) but
    // marked rejected so they never reach matching or the review queue.
    const seen = new Set<string>();
    const rows = products.flatMap((p) => {
      const kind = productKind(p.product_text);
      const names = kind === "device" ? expandProduct(p.product_text) : [p.product_text];
      return names
        .filter((n) => !seen.has(n.toLowerCase()) && seen.add(n.toLowerCase()))
        .map((product_text) => ({
          advisory_id: advisoryId,
          ...p,
          product_text,
          provenance,
          // Every row carries the same keys: PostgREST rejects a bulk insert whose objects differ.
          status: kind === "device" ? "pending" : "rejected",
          match_method: kind === "device" ? null : `skip:${kind}`,
        }));
    });
    const { data, error } = await this.db
      .from("sec_advisory_products")
      .upsert(rows, { onConflict: "advisory_id,product_text", ignoreDuplicates: true })
      .select("id");
    if (error) throw error;
    return data?.length ?? 0;
  }

  /** Advisory (not CVE-only) already listing this CVE, if any. */
  async advisoryForCve(cve: string): Promise<string | undefined> {
    const { data, error } = await this.db
      .from("sec_advisories")
      .select("id, vendor_id")
      .contains("cves", [cve])
      .neq("vendor_id", cve)
      .limit(1);
    if (error) throw error;
    return data?.[0]?.id;
  }

  async knownCves(): Promise<string[]> {
    const out: string[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await this.db.from("sec_cves").select("cve").range(from, from + 999);
      if (error) throw error;
      out.push(...data.map((r) => r.cve as string));
      if (data.length < 1000) return out;
    }
  }

  // ── run log ──
  async startRun(sourceId: string): Promise<number> {
    const { data, error } = await this.db.from("sec_fetch_runs").insert({ source_id: sourceId }).select("id").single();
    if (error) throw error;
    await this.db.from("sec_sources").update({ last_run_at: new Date().toISOString() }).eq("id", sourceId);
    return data.id;
  }

  async finishRun(runId: number, sourceId: string, r: { status: "ok" | "partial" | "error"; seen: number; added: number; updated: number; error?: string; note?: string }) {
    const now = new Date().toISOString();
    await this.db
      .from("sec_fetch_runs")
      .update({ finished_at: now, status: r.status, items_seen: r.seen, items_new: r.added, items_updated: r.updated, error: r.error ?? null, note: r.note ?? null })
      .eq("id", runId);
    await this.db
      .from("sec_sources")
      .update(r.status === "error" ? { last_error: r.error ?? "error" } : { last_success_at: now, last_error: null })
      .eq("id", sourceId);
  }

  async cursor<T>(sourceId: string): Promise<T | undefined> {
    const { data } = await this.db.from("sec_sources").select("cursor").eq("id", sourceId).maybeSingle();
    return (data?.cursor ?? undefined) as T | undefined;
  }

  async setCursor(sourceId: string, cursor: unknown) {
    await this.db.from("sec_sources").update({ cursor }).eq("id", sourceId);
  }
}
