// Find the device table in an uploaded sheet and pull out the few columns the report uses.
// Works on UDCA usage reports, HP's device lists, and most fleet exports: header names are matched loosely.
import { MAKES } from "@/fetchers/vendors";

export interface Device {
  /** Row number in the file, for the reviewer. */
  row: number;
  make: string | null;
  model: string | null;
  serial: string | null;
  firmware: string | null;
  ip: string | null;
  hostname: string | null;
  location: string | null;
  asset: string | null;
}

type Field = Exclude<keyof Device, "row"> | "mib";

const HEADERS: Record<Field, RegExp> = {
  make: /^(manufacturer|make|vendor|brand|mfr)$/,
  model: /^(model|model name|device model|product|product name|display name|printer model)$/,
  mib: /^(mib description|description|device description)$/,
  serial: /^(serial|serial number|serial no|sn|device serial)$/,
  firmware: /^(firmware|firmware version|fw|fw version|device fw ver|firmware ver)$/,
  ip: /^(ip|ip address|ipv4|ipv4 address)$/,
  hostname: /^(hostname|host name|host)$/,
  location: /^(location|device location|site)$/,
  asset: /^(asset|asset number|asset tag|sticker number|equipment number)$/,
};

const norm = (s: unknown) => String(s ?? "").trim().toLowerCase().replace(/[_\s]+/g, " ");
const text = (v: unknown) => {
  const s = String(v ?? "").trim();
  return s && s !== "?" && s.toLowerCase() !== "null" ? s : null;
};

export interface ParsedSheet {
  sheet: string;
  headerRow: number;
  columns: Partial<Record<Field, string>>;
  devices: Device[];
  duplicates: number;
}

/** Make from the model text when the file has no make column ("HP Color LaserJet…", "Canon iR-ADV…"). */
export function makeFromText(s: string | null): string | null {
  const t = (s ?? "").trim();
  return MAKES.find((m) => m.match.test(t))?.name ?? (/^(laserjet|officejet|pagewide|deskjet|designjet)\b/i.test(t) ? "HP" : null);
}

/** First table in the sheet with at least a model-ish column (and a make or serial next to it). */
export function parseRows(sheet: string, rows: unknown[][]): ParsedSheet | null {
  for (let h = 0; h < Math.min(rows.length, 30); h++) {
    const head = (rows[h] ?? []).map(norm);
    const idx: Partial<Record<Field, number>> = {};
    for (const [f, re] of Object.entries(HEADERS) as [Field, RegExp][]) {
      const i = head.findIndex((c) => re.test(c));
      if (i >= 0) idx[f] = i;
    }
    if (idx.model == null && idx.mib == null) continue;
    if (idx.make == null && idx.serial == null) continue;
    const seen = new Set<string>();
    let duplicates = 0;
    const devices: Device[] = [];
    for (let r = h + 1; r < rows.length; r++) {
      const row = rows[r] ?? [];
      const get = (f: Field) => (idx[f] == null ? null : text(row[idx[f]!]));
      const model = get("model") ?? get("mib");
      const serial = get("serial");
      if (!model && !serial && !get("make")) continue;
      const make = get("make") ?? makeFromText(model);
      if (serial) {
        const k = serial.toUpperCase();
        if (seen.has(k)) {
          duplicates++;
          continue;
        }
        seen.add(k);
      }
      devices.push({ row: r + 1, make, model, serial, firmware: get("firmware"), ip: get("ip"), hostname: get("hostname"), location: get("location"), asset: get("asset") });
    }
    const columns = Object.fromEntries(Object.entries(idx).map(([f, i]) => [f, String(rows[h][i!] ?? "")]));
    return { sheet, headerRow: h + 1, columns, devices, duplicates };
  }
  return null;
}
