// Adds advisory-affected models that ModelMaster does not know yet, the way ModelMaster's own
// "new model" lane does: identity = make + model number + generation + line (normalize.ts parse()),
// keys from next_model_keys(), each product name kept as a linked alias under one source.
//   npx tsx --env-file=.env.local scripts/add-missing-models.ts          dry run: counts + sample
//   npx tsx --env-file=.env.local scripts/add-missing-models.ts --write  write to ModelMaster
import { parse } from "../../ModelMaster/src/lib/normalize";
import { adminDb } from "../src/lib/supabase";

const SOURCE = "Security Advisories";
const write = process.argv.includes("--write");
const db = adminDb();

async function all<T>(q: (from: number) => PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await q(from);
    if (error) throw error;
    out.push(...(data ?? []));
    if ((data ?? []).length < 1000) return out;
  }
}

type Row = { product_text: string; product_vendor: string | null; match_method: string | null; match_confidence: number | null; advisory: { vendor: string } | null };
const rows = await all<Row>((f) =>
  db.from("sec_advisory_products").select("product_text, product_vendor, match_method, match_confidence, advisory:sec_advisories(vendor)").eq("status", "pending").range(f, f + 999) as never,
);
// Not in the catalog: no lookup hit at all, or only a weak lookalike.
const missing = rows.filter((r) => r.match_method === "lookup:none" || (r.match_method === "lookup:similar" && (r.match_confidence ?? 0) < 0.6));

// What ModelMaster already has, by identity, so nothing is created twice.
type M = { canonical_key: string; model: string; generation: string | null; line: string | null; manufacturers: { name: string } | null };
const models = await all<M>((f) => db.from("models").select("canonical_key, model, generation, line, manufacturers(name)").range(f, f + 999) as never);
const ident = (mfr: string, model: string, gen: string, line: string) => [mfr, model, gen, line].map((s) => (s ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "")).join("|");
const known = new Map(models.map((m) => [ident(m.manufacturers?.name ?? "", m.model, m.generation ?? "", m.line ?? ""), m.canonical_key]));

interface Group { mfr: string; model: string; gen: string; line: string; names: Set<string> }
const groups = new Map<string, Group>();
const skipped: string[] = [];
let existing = 0;
const seen = new Set<string>();
for (const r of missing) {
  const mfrHint = r.product_vendor ?? r.advisory?.vendor ?? "";
  const dedupe = `${mfrHint}|${r.product_text}`.toUpperCase();
  if (seen.has(dedupe)) continue;
  seen.add(dedupe);
  const p = parse(r.product_text, { mfr: mfrHint });
  if (!p.hasCore || !p.mfr || p.mfrConflict) {
    skipped.push(`${mfrHint}: ${r.product_text}${p.mfrConflict ? ` (name says ${p.mfr})` : ""}`);
    continue;
  }
  const id = ident(p.mfr, p.base, p.gen, p.line);
  if (known.has(id)) { existing++; continue; }
  const g = groups.get(id) ?? { mfr: p.mfr, model: p.base, gen: p.gen, line: p.line, names: new Set() };
  g.names.add(r.product_text);
  groups.set(id, g);
}

const list = [...groups.values()];
const byMfr: Record<string, number> = {};
for (const g of list) byMfr[g.mfr] = (byMfr[g.mfr] ?? 0) + 1;
console.log({ productRows: missing.length, uniqueNames: seen.size, newModels: list.length, alreadyInCatalog: existing, skipped: skipped.length, byMfr });
for (const g of list.filter((_, i) => i % Math.max(1, Math.floor(list.length / 40)) === 0))
  console.log(`  ${g.mfr} | ${g.line || "-"} | ${g.model}${g.gen ? " " + g.gen : ""}  ←  ${[...g.names].slice(0, 3).join("; ")}`);
console.log("skipped (no model number / unknown or conflicting make):");
for (const s of skipped.slice(0, 40)) console.log(`  ${s}`);

if (write) {
  const { data: keys, error: ek } = await db.rpc("next_model_keys", { p_count: list.length });
  if (ek) throw ek;
  const keyList = (keys as unknown[]).map((k) => (typeof k === "string" ? k : (k as { next_model_keys: string }).next_model_keys));
  // Reuse the catalog's own spelling of a make (FUJIFILM, not Fujifilm); add only makes it lacks.
  const { data: have, error: eh } = await db.from("manufacturers").select("id,name");
  if (eh) throw eh;
  const mfrId = new Map((have as { id: string; name: string }[]).map((r) => [r.name.toUpperCase(), r.id]));
  const add = [...new Set(list.map((g) => g.mfr))].filter((n) => !mfrId.has(n.toUpperCase()));
  if (add.length) {
    const { data: mrows, error: em } = await db.from("manufacturers").insert(add.map((name) => ({ name }))).select("id,name");
    if (em) throw em;
    for (const r of mrows as { id: string; name: string }[]) mfrId.set(r.name.toUpperCase(), r.id);
  }
  const modelRows = list.map((g, i) => ({
    canonical_key: keyList[i],
    manufacturer_id: mfrId.get(g.mfr.toUpperCase()) ?? null,
    model: g.model,
    generation: g.gen || null,
    line: g.line || null,
    family: `${g.mfr} ${g.model}`,
    notes: "Added from security advisories (PrintSecurity)",
  }));
  const modelId = new Map<string, string>();
  for (let i = 0; i < modelRows.length; i += 500) {
    const { data, error } = await db.from("models").upsert(modelRows.slice(i, i + 500), { onConflict: "canonical_key" }).select("id,canonical_key");
    if (error) throw error;
    for (const r of data as { id: string; canonical_key: string }[]) modelId.set(r.canonical_key, r.id);
  }
  const { data: src, error: es } = await db.from("sources").upsert({ name: SOURCE, is_master: false, column_roles: {}, last_imported_at: new Date().toISOString() }, { onConflict: "name" }).select("id").single();
  if (es) throw es;
  const aliases = list.flatMap((g, i) => [...g.names].map((raw_name) => ({ source_id: src.id, raw_name, model_id: modelId.get(keyList[i]), status: "linked", row_count: 1, attributes: { manufacturer: g.mfr } })));
  for (let i = 0; i < aliases.length; i += 500) {
    const { error } = await db.from("model_aliases").upsert(aliases.slice(i, i + 500), { onConflict: "source_id,raw_name" });
    if (error) throw error;
  }
  const today = new Date().toISOString().slice(0, 10);
  const log = list.flatMap((g, i) => [...g.names].map((raw_name) => ({ source: SOURCE, raw_name, decision: "created", model_key: keyList[i], decided_on: today })));
  for (let i = 0; i < log.length; i += 500) {
    const { error } = await db.from("review_log").insert(log.slice(i, i + 500));
    if (error) throw error;
  }
  console.log(`wrote ${modelRows.length} models (${keyList[0]}..${keyList.at(-1)}), ${aliases.length} aliases under "${SOURCE}"`);
}
