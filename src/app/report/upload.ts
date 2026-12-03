// Read an uploaded fleet file in the browser. The file is never sent anywhere.
import { parseRows, type ParsedSheet } from "@/report/columns";

export async function readFleetFile(file: File): Promise<ParsedSheet> {
  const XLSX = await import("xlsx");
  const wb = XLSX.read(await file.arrayBuffer(), { cellDates: false });
  let best: ParsedSheet | null = null;
  for (const name of wb.SheetNames) {
    const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name], { header: 1, defval: null, raw: false });
    const p = parseRows(name, rows);
    if (p && (!best || p.devices.length > best.devices.length)) best = p;
  }
  if (!best || !best.devices.length) throw new Error("Couldn't find a device table. The file needs a Model (or Product / Display Name) column and a Manufacturer or Serial Number column.");
  return best;
}
