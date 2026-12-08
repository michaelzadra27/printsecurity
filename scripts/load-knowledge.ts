// npm run knowledge:load          load reviewed knowledge files into Supabase
// npm run knowledge:load -- --dry list what would load
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { adminDb } from "../src/lib/supabase";
import { Store } from "../src/fetchers/store";
import { severityOf } from "../src/fetchers/cve";

interface AdvisoryFile {
  vendor: string;
  vendor_id: string;
  title: string;
  url?: string;
  published?: string;
  cvss?: number | null;
  cves?: string[];
  /** Vendor advisory ids this file covers when it attaches to another record (e.g. km-2025-0004 on a JVN entry). */
  vendor_refs?: string[];
  reviewed: { by: string; at: string } | null;
  extracted?: { by: "llm" | "human" | "report"; model?: string; at: string; source?: string };
  products: { product: string; model_key?: string; affected?: string; fixed?: string; fixed_date?: string }[];
}

interface LifecycleRow {
  product: string;
  model_key?: string;
  kind: string;
  date: string;
  source_url?: string;
  note?: string;
}

const root = path.resolve(import.meta.dirname, "../knowledge");
const dry = process.argv.includes("--dry");

function walk(dir: string): string[] {
  try {
    return readdirSync(dir).flatMap((f) => {
      const p = path.join(dir, f);
      return statSync(p).isDirectory() ? walk(p) : p.endsWith(".json") ? [p] : [];
    });
  } catch {
    return [];
  }
}

async function main() {
  const store = dry ? undefined : new Store(adminDb());
  let loaded = 0, skipped = 0, products = 0, lifecycle = 0;

  for (const file of walk(path.join(root, "advisories"))) {
    const rel = path.relative(path.resolve(root, ".."), file).replace(/\\/g, "/");
    const a = JSON.parse(readFileSync(file, "utf8")) as AdvisoryFile;
    if (!a.reviewed) {
      skipped++;
      console.log(`skip (not reviewed) ${rel}`);
      continue;
    }
    loaded++;
    products += a.products.length;
    if (!store) {
      console.log(`would load ${rel}: ${a.products.length} products`);
      continue;
    }
    // A bulletin a live feed already carries keeps the feed's title, dates and severity; the file only adds products.
    const { data: live } = await store.db.from("sec_advisories").select("id, source_id").eq("vendor", a.vendor).eq("vendor_id", a.vendor_id).maybeSingle();
    const id =
      live && live.source_id !== "knowledge"
        ? live.id
        : (
            await store.upsertAdvisory({
              source_id: "knowledge",
              vendor: a.vendor,
              vendor_id: a.vendor_id,
              title: a.title,
              url: a.url ?? null,
              published_at: a.published ?? null,
              cvss: a.cvss ?? null,
              severity: severityOf(a.cvss),
              cves: a.cves ?? [],
              products_text: a.products.map((p) => p.product).join("; "),
            })
          ).id;
    const provenance = a.extracted?.by === "human" ? "human" : a.extracted?.by === "report" ? "parser" : "llm";
    const reviewedAt = a.reviewed.at;
    // Keep matches already made for the same product text, so a reload doesn't send everything back through mapping.
    const { data: prior } = await store.db
      .from("sec_advisory_products")
      .select("product_text, model_key, status, match_method, match_confidence, reviewed_at")
      .eq("advisory_id", id);
    const kept = new Map((prior ?? []).filter((r) => r.match_method).map((r) => [r.product_text, r]));
    const rows = a.products.map((p) => ({
      advisory_id: id,
      product_text: p.product,
      product_vendor: a.vendor,
      model_key: p.model_key ?? null,
      affected_versions: p.affected ?? null,
      fixed_version: p.fixed ?? null,
      fixed_date: p.fixed_date ?? null,
      provenance,
      knowledge_file: rel,
      status: p.model_key ? "confirmed" : "pending",
      match_method: p.model_key ? "knowledge" : null,
      match_confidence: null as number | null,
      reviewed_at: p.model_key ? reviewedAt : null,
      ...(!p.model_key && kept.has(p.product)
        ? (({ model_key, status, match_method, match_confidence, reviewed_at }) => ({ model_key, status, match_method, match_confidence, reviewed_at }))(kept.get(p.product)!)
        : {}),
    }));
    // The reviewed file wins over what a feed guessed for the same product text.
    const { error } = await store.db.from("sec_advisory_products").upsert(rows, { onConflict: "advisory_id,product_text" });
    if (error) throw error;
    await store.db.from("sec_advisories").update({ reviewed_at: reviewedAt }).eq("id", id);
    if (a.vendor_refs?.length) {
      // Column from migration 0005; skipped (with a note) until it's run.
      const { data: cur, error: e4 } = await store.db.from("sec_advisories").select("vendor_refs").eq("id", id).single();
      if (e4) console.log(`vendor_refs not saved for ${rel} (run migration 0005)`);
      else await store.db.from("sec_advisories").update({ vendor_refs: [...new Set([...(cur.vendor_refs ?? []), ...a.vendor_refs])] }).eq("id", id);
    }
  }

  for (const file of walk(path.join(root, "lifecycle"))) {
    const rel = path.relative(path.resolve(root, ".."), file).replace(/\\/g, "/");
    const rows = (JSON.parse(readFileSync(file, "utf8")) as LifecycleRow[]).filter((r) => r.model_key);
    lifecycle += rows.length;
    if (!store || !rows.length) continue;
    const { error } = await store.db.from("sec_model_lifecycle").upsert(
      rows.map((r) => ({ model_key: r.model_key, kind: r.kind, date: r.date, source_url: r.source_url ?? null, note: r.note ?? r.product, provenance: "llm", knowledge_file: rel })),
      { onConflict: "model_key,kind,source_url" },
    );
    if (error) throw error;
  }

  console.log({ loaded, skipped, products, lifecycle, dry });
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
