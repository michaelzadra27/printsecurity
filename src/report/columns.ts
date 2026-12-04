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
  /** Last time the monitoring tool heard from the device (YYYY-MM-DD), when the file says. */
  lastSeen: string | null;
  /** No reading for OFFLINE_DAYS or more before the file's latest date: probably unplugged, moved or gone. */
  offline: boolean;
}

/** A device the monitoring tool hasn't heard from in this many days is flagged "likely offline". */
export const OFFLINE_DAYS = 30;

type Field = Exclude<keyof Device, "row" | "lastSeen" | "offline"> | "mib" | "lastSeen" | "periodEnd";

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
  // UDCA: "End Reading Date" is the last meter read, i.e. the last time the device answered.
  lastSeen: /^(end reading date|last reading date|last read date|last seen|last contact|last contact date|last communication|last scan|last scan date|last reported|last report date|last check in|last checkin)$/,
  periodEnd: /^(end date|report end date|period end)$/,
};

/** "2026-12-02 02:06:11", "12/2/2026", "2026-12-02T…" → "2026-12-02". */
export function isoDate(s: string | null): string | null {
  if (!s) return null;
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
  if (m) return `${m[3].length === 2 ? "20" + m[3] : m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}`;
  return null;
}

export const daysBetween = (a: string, b: string) => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86_400_000);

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
  /** The file's own "now": its latest period end or reading. Offline is measured from here, not from today. */
  asOf: string | null;
  offline: number;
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
    const bySerial = new Map<string, number>();
    let duplicates = 0;
    const devices: Device[] = [];
    let asOf: string | null = null;
    const later = (d: string | null) => {
      if (d && (!asOf || d > asOf)) asOf = d;
    };
    for (let r = h + 1; r < rows.length; r++) {
      const row = rows[r] ?? [];
      const get = (f: Field) => (idx[f] == null ? null : text(row[idx[f]!]));
      const model = get("model") ?? get("mib");
      const serial = get("serial");
      if (!model && !serial && !get("make")) continue;
      const make = get("make") ?? makeFromText(model);
      const lastSeen = isoDate(get("lastSeen"));
      later(lastSeen);
      later(isoDate(get("periodEnd")));
      const d: Device = { row: r + 1, make, model, serial, firmware: get("firmware"), ip: get("ip"), hostname: get("hostname"), location: get("location"), asset: get("asset"), lastSeen, offline: false };
      if (serial) {
        const k = serial.toUpperCase();
        const at = bySerial.get(k);
        if (at != null) {
          // Same device listed twice (re-discovered, new IP): keep the record heard from most recently.
          duplicates++;
          if (lastSeen && (!devices[at].lastSeen || lastSeen > devices[at].lastSeen!)) devices[at] = d;
          continue;
        }
        bySerial.set(k, devices.length);
      }
      devices.push(d);
    }
    const ref = asOf as string | null;
    let offline = 0;
    if (ref)
      for (const d of devices)
        if (d.lastSeen && daysBetween(d.lastSeen, ref) >= OFFLINE_DAYS) {
          d.offline = true;
          offline++;
        }
    const columns = Object.fromEntries(Object.entries(idx).map(([f, i]) => [f, String(rows[h][i!] ?? "")]));
    return { sheet, headerRow: h + 1, columns, devices, duplicates, asOf: ref, offline };
  }
  return null;
}
