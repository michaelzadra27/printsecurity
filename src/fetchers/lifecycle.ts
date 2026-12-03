// Lifecycle dates that already live in ModelMaster, copied into sec_model_lifecycle so the score uses them.
//  - End of Life from the UDCA usage report import (a column kept on each name in model_aliases.attributes)
//  - discontinued_date on the model itself (from the BLI spec import)
// Re-run daily: a new UsageReport import in ModelMaster flows through on its own.
import type { Store } from "./store";
import type { RunCounts } from "./sources";

/** ModelMaster source (sheet) names and the column holding the date. */
const UDCA_SOURCES = ["UsageReport"];
const EOL_COLUMN = /^end\s*of\s*life$/i;

const UDCA_REF = "modelmaster:UsageReport";
const SPEC_REF = "modelmaster:models.discontinued_date";

/** ISO date from what a spreadsheet import leaves behind: ISO text, US m/d/yyyy, or an Excel serial. */
export function toIsoDate(v: unknown): string | null {
  if (v == null || v === "") return null;
  if (typeof v === "number" || /^\d{5}(\.\d+)?$/.test(String(v))) {
    const d = new Date(Date.UTC(1899, 11, 30) + Number(v) * 86400_000);
    return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
  }
  const s = String(v).trim();
  let m = s.match(/^(\d{4})-(\d{1,2})(?:-(\d{1,2}))?/);
  if (m) return `${m[1]}-${m[2].padStart(2, "0")}-${(m[3] ?? "01").padStart(2, "0")}`;
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (m) return `${m[3].length === 2 ? "20" + m[3] : m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}`;
  return null;
}

type Row = { model_key: string; kind: string; date: string; source_url: string; provenance: string; note: string };

async function replaceSet(store: Store, ref: string, rows: Row[]): Promise<{ added: number; removed: number }> {
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await store.db.from("sec_model_lifecycle").upsert(rows.slice(i, i + 500), { onConflict: "model_key,kind,source_url" });
    if (error) throw error;
  }
  // Dates that disappeared from ModelMaster disappear here too.
  const { data: old, error } = await store.db.from("sec_model_lifecycle").select("id, model_key").eq("source_url", ref);
  if (error) throw error;
  const keep = new Set(rows.map((r) => r.model_key));
  const gone = (old ?? []).filter((r) => !keep.has(r.model_key)).map((r) => r.id);
  for (let i = 0; i < gone.length; i += 200) {
    const { error: e } = await store.db.from("sec_model_lifecycle").delete().in("id", gone.slice(i, i + 200));
    if (e) throw e;
  }
  return { added: rows.length, removed: gone.length };
}

export async function modelmasterLifecycle(store: Store): Promise<RunCounts> {
  const db = store.db;
  const c: RunCounts = { seen: 0, added: 0, updated: 0 };

  // 1) UDCA End of Life, earliest date per model when names disagree.
  const { data: srcs, error: es } = await db.from("sources").select("id, name").in("name", UDCA_SOURCES);
  if (es) throw es;
  const eol = new Map<string, { date: string; names: Set<string> }>();
  for (const src of srcs ?? []) {
    for (let from = 0; ; from += 1000) {
      const { data, error } = await db
        .from("model_aliases")
        .select("raw_name, attributes, models(canonical_key)")
        .eq("source_id", src.id)
        .eq("status", "linked")
        .range(from, from + 999);
      if (error) throw error;
      for (const r of data ?? []) {
        c.seen++;
        const key = (r.models as unknown as { canonical_key: string } | null)?.canonical_key;
        const col = Object.keys(r.attributes ?? {}).find((k) => EOL_COLUMN.test(k));
        const date = col ? toIsoDate((r.attributes as Record<string, unknown>)[col]) : null;
        if (!key || !date) continue;
        const e = eol.get(key);
        if (!e) eol.set(key, { date, names: new Set([r.raw_name]) });
        else {
          e.names.add(r.raw_name);
          if (date < e.date) e.date = date;
        }
      }
      if ((data ?? []).length < 1000) break;
    }
  }
  const udca = await replaceSet(
    store,
    UDCA_REF,
    [...eol].map(([model_key, e]) => ({
      model_key,
      kind: "end_of_service",
      date: e.date,
      source_url: UDCA_REF,
      provenance: "udca",
      note: `UDCA End of Life (${[...e.names].slice(0, 3).join("; ")})`,
    })),
  );

  // 2) Discontinued dates from the spec import.
  const disc: Row[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from("models").select("canonical_key, discontinued_date").not("discontinued_date", "is", null).range(from, from + 999);
    if (error) throw error;
    for (const m of data ?? []) {
      const date = toIsoDate(m.discontinued_date);
      if (date) disc.push({ model_key: m.canonical_key, kind: "discontinued", date, source_url: SPEC_REF, provenance: "parser", note: "Discontinued (ModelMaster device specs)" });
    }
    if ((data ?? []).length < 1000) break;
  }
  const spec = await replaceSet(store, SPEC_REF, disc);

  c.added = udca.added + spec.added;
  c.updated = udca.removed + spec.removed;
  c.note = `${udca.added} end-of-life dates from UDCA, ${spec.added} discontinued dates; ${udca.removed + spec.removed} removed`;
  return c;
}
