// Vendor product text → ModelMaster MM key, through ModelMaster's own lookup_models().
// Sure matches go live ("auto"); everything else waits in the review queue with the best guess.
import type { Store } from "./store";
import type { RunCounts } from "./sources";

/** Same bar ModelMaster uses for an automatic link: high confidence and a clear winner. */
export const AUTO_CONFIDENCE = 0.9;
export const AUTO_MARGIN = 0.05;

interface Lookup {
  idx: number;
  canonical_key: string | null;
  confidence: number | null;
  method: string | null;
  runner_up: number | null;
}

/** An exact model-number hit within the right make (ModelMaster scores these 0.85 without a known alias). */
export const AUTO_MODEL_NUMBER = 0.85;

export function decide(l: Pick<Lookup, "canonical_key" | "confidence" | "runner_up"> & { method?: string | null }): "auto" | "pending" {
  if (!l.canonical_key || l.confidence == null) return "pending";
  const margin = l.runner_up == null ? 1 : l.confidence - l.runner_up;
  if (l.confidence >= AUTO_CONFIDENCE && margin >= AUTO_MARGIN) return "auto";
  // Model-number matches only go live when nothing else came close (e.g. C5535 vs C5535 III).
  if (l.method === "model-number" && l.confidence >= AUTO_MODEL_NUMBER && margin >= 0.1) return "auto";
  return "pending";
}

export async function mapProducts(store: Store): Promise<RunCounts> {
  const c: RunCounts = { seen: 0, added: 0, updated: 0 };
  // Every pass marks what it read (match_method set), so the loop ends when nothing is left.
  for (let pass = 0; pass < 50; pass++) {
  const { data, error } = await store.db
    .from("sec_advisory_products")
    .select("id, product_text, product_vendor, advisory:sec_advisories(vendor)")
    .is("match_method", null)
    .limit(1000);
  if (error) throw error;
  if (!data.length) break;
  c.seen += data.length;
  for (let i = 0; i < data.length; i += 200) {
    const batch = data.slice(i, i + 200);
    const { data: res, error: e2 } = await store.db.rpc("lookup_models", {
      p_names: batch.map((r) => r.product_text),
      p_mfrs: batch.map((r) => r.product_vendor ?? (r.advisory as unknown as { vendor: string } | null)?.vendor ?? null),
    });
    if (e2) throw e2;
    for (const l of res as Lookup[]) {
      const row = batch[l.idx - 1];
      const status = decide(l);
      const { error: e3 } = await store.db
        .from("sec_advisory_products")
        .update({
          model_key: l.canonical_key,
          match_confidence: l.confidence,
          match_method: l.method ? `lookup:${l.method}` : "lookup:none",
          status,
        })
        .eq("id", row.id)
        .eq("status", "pending");
      if (e3) throw e3;
      if (status === "auto") c.added++;
      else c.updated++;
    }
  }
  }
  c.note = `${c.added} matched automatically, ${c.updated} sent to review`;
  return c;
}
