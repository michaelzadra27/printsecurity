// In-memory Store for trying the fetchers without touching Supabase (`npm run fetch -- --dry`).
import type { SupabaseClient } from "@supabase/supabase-js";
import type { CveProduct, CveRow } from "./cve";
import { Store, type AdvisoryInput, type UpsertResult } from "./store";

export class DryStore extends Store {
  advisories = new Map<string, AdvisoryInput & { id: string }>();
  cves = new Map<string, CveRow>();
  products = new Map<string, CveProduct[]>();
  private cursors = new Map<string, unknown>();

  constructor() {
    super(null as unknown as SupabaseClient);
  }

  override async upsertAdvisory(a: AdvisoryInput): Promise<UpsertResult> {
    const key = `${a.vendor}|${a.vendor_id}`;
    const cur = this.advisories.get(key);
    const id = cur?.id ?? key;
    this.advisories.set(key, { ...a, cves: [...new Set([...(cur?.cves ?? []), ...(a.cves ?? [])])], id });
    return { id, isNew: !cur, changed: !!cur };
  }
  override async upsertCves(rows: CveRow[]) {
    rows.forEach((r) => this.cves.set(r.cve, r));
  }
  override async addProducts(advisoryId: string, products: CveProduct[]) {
    const cur = this.products.get(advisoryId) ?? [];
    const seen = new Set(cur.map((p) => p.product_text));
    const add = products.filter((p) => !seen.has(p.product_text));
    this.products.set(advisoryId, [...cur, ...add]);
    return add.length;
  }
  override async advisoryForCve(cve: string) {
    for (const a of this.advisories.values()) if (a.vendor_id !== cve && a.cves?.includes(cve)) return a.id;
    return undefined;
  }
  override async knownCves() {
    return [...this.cves.keys()];
  }
  override async startRun() {
    return 0;
  }
  override async finishRun() {}
  override async cursor<T>(id: string) {
    return this.cursors.get(id) as T | undefined;
  }
  override async setCursor(id: string, c: unknown) {
    this.cursors.set(id, c);
  }
}
