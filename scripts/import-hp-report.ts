// HP Security report (Vulnerabilities sheet) â†’ knowledge/advisories/hp/<bulletin>.json
// Keeps model-level facts only: bulletin, link, CVSS, affected model, fixed firmware.
// Never reads or writes device rows (serials, IPs, locations, device firmware, counts).
//   npx tsx scripts/import-hp-report.ts "<path to HP Security report.xlsx>"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import * as XLSX from "xlsx";

const file = process.argv[2];
if (!file) throw new Error("usage: import-hp-report.ts <report.xlsx>");

const wb = XLSX.read(readFileSync(file));
const sheet = wb.Sheets["Vulnerabilities"];
if (!sheet) throw new Error("No Vulnerabilities sheet");
type Row = { prod_model?: string; security_doc?: string; security_doc_url?: string; cvss_base_score?: number; resolved_fw_ver?: string; resolved_fw_ver_date?: string | number };
const rows = XLSX.utils.sheet_to_json<Row>(sheet, { defval: null });

/** HPSBPI03810_9 â†’ HPSBPI03810; HPBSPI03596 (typo in the report) â†’ HPSBPI03596. */
const bulletinId = (s: string) => s.trim().toUpperCase().replace(/^HPBS/, "HPSB").replace(/_[\d.]+$/, "");
const ymd = (v: unknown) => {
  const m = String(v ?? "").match(/^(\d{4})(\d{2})(\d{2})$/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
};

interface Doc { url: string | null; cvss: number | null; firstFix: string | null; models: Map<string, Map<string, number>>; fixDates: Map<string, string> }
const docs = new Map<string, Doc>();
for (const r of rows) {
  if (!r.security_doc || !r.prod_model) continue;
  const id = bulletinId(r.security_doc);
  const d = docs.get(id) ?? { url: r.security_doc_url ?? null, cvss: r.cvss_base_score ?? null, firstFix: null, models: new Map(), fixDates: new Map() };
  const fixDate = ymd(r.resolved_fw_ver_date);
  if (fixDate && (!d.firstFix || fixDate < d.firstFix)) d.firstFix = fixDate;
  const model = String(r.prod_model).trim();
  const fw = d.models.get(model) ?? new Map<string, number>();
  if (r.resolved_fw_ver) {
    fw.set(r.resolved_fw_ver, (fw.get(r.resolved_fw_ver) ?? 0) + 1);
    const prev = d.fixDates.get(r.resolved_fw_ver);
    if (fixDate && (!prev || fixDate < prev)) d.fixDates.set(r.resolved_fw_ver, fixDate);
  }
  d.models.set(model, fw);
  docs.set(id, d);
}

const today = new Date().toISOString().slice(0, 10);
const out = path.resolve(import.meta.dirname, "../knowledge/advisories/hp");
mkdirSync(out, { recursive: true });
let pairs = 0;
for (const [id, d] of [...docs].sort()) {
  const products = [...d.models]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([product, fw]) => {
      // Most common fix first; several when the model has more than one firmware branch.
      const fixes = [...fw].sort((a, b) => b[1] - a[1]).map(([v]) => v).slice(0, 3);
      // Conservative: firmware counts as fixed only when dated on/after the latest of the listed fixes.
      const dates = fixes.map((v) => d.fixDates.get(v)).filter((x): x is string => !!x).sort();
      return { product, fixed: fixes.join(" or ") || undefined, fixed_date: dates.at(-1) };
    });
  pairs += products.length;
  writeFileSync(
    path.join(out, `${id}.json`),
    JSON.stringify(
      {
        vendor: "HP",
        vendor_id: id,
        title: `HP printer security bulletin ${id}`,
        url: d.url,
        published: d.firstFix,
        published_note: "Earliest fixed-firmware date in the HP Security report, not the bulletin's own date",
        cvss: d.cvss,
        cves: [],
        reviewed: { by: "HP Security report (model level)", at: today },
        extracted: { by: "report", at: today, source: path.basename(file) },
        products,
      },
      null,
      2,
    ) + "\n",
  );
}
console.log(`${docs.size} bulletins, ${pairs} model links â†’ knowledge/advisories/hp/`);
