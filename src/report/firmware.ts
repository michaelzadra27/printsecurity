// Is a device's firmware at or past the fix? Firmware version numbers don't sort across vendors or
// even across HP branches, but HP firmware strings carry a build date (or a YYWW code), and the HP
// report gives each fix a release date. So: compare dates, or YYWW codes within the same firmware family.

const iso = (y: number, m: number, d: number) =>
  y >= 1995 && y <= 2099 && m >= 1 && m <= 12 && d >= 1 && d <= 31 ? `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}` : null;

/** HP-style YYWW build code inside a version, e.g. STORMXXXXN002.2624A.00 → "2624A". */
export function buildCode(v: string | null | undefined): string | null {
  const m = String(v ?? "").match(/\.(\d{4})([A-Z]?)\.\d{2}\b/i);
  if (!m) return null;
  const wk = Number(m[1].slice(2));
  return wk >= 1 && wk <= 53 ? m[1] + m[2].toUpperCase() : null;
}

const codeDate = (code: string) => {
  const y = 2000 + Number(code.slice(0, 2));
  const d = new Date(Date.UTC(y, 0, 1 + (Number(code.slice(2, 4)) - 1) * 7));
  return d.toISOString().slice(0, 10);
};

/** Build date of a device's firmware, from "[20241216]", "[2026-06-08]", a bare "20180201", or a YYWW code. */
export function firmwareDate(fw: string | null | undefined): string | null {
  const s = String(fw ?? "").trim();
  if (!s) return null;
  let m = s.match(/\[(\d{4})-?(\d{2})-?(\d{2})\]/);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{4})(\d{2})(\d{2})\b/);
  if (m && !/^\d{7}_/.test(s)) return iso(+m[1], +m[2], +m[3]);
  const c = buildCode(s);
  return c ? codeDate(c) : null;
}

/** Firmware family: the part before the build code (SHMNTOXXXN002 vs SHMNT2XXXN002), null when there isn't one. */
export function family(v: string | null | undefined): string | null {
  const m = String(v ?? "").trim().match(/^([A-Z0-9]{6,})\.\d{4}[A-Z]?\.\d{2}/i);
  return m ? m[1].toUpperCase() : null;
}

export type Verdict = "fixed" | "vulnerable" | "unknown";

const DAY = 86400_000;
/** Build dates and release dates drift by days; a device built within a week of the fix counts as fixed. */
const TOLERANCE_DAYS = 7;

/**
 * fixed: firmware is at/after the fix · vulnerable: before it · unknown: no fix published, or firmware unreadable.
 * With several fixes (firmware branches), the one from the device's own family wins; otherwise the latest
 * fix date is used, which errs toward flagging.
 */
export function verdict(deviceFw: string | null | undefined, fixes: { version: string; date: string | null }[]): { verdict: Verdict; target: string | null } {
  if (!fixes.length) return { verdict: "unknown", target: null };
  const fam = family(deviceFw);
  const same = fam ? fixes.filter((f) => family(f.version) === fam) : [];
  const pool = same.length ? same : fixes;
  const target = pool.map((f) => f.version).join(" or ");

  // Same family on both sides: compare the build codes directly.
  const devCode = buildCode(deviceFw);
  if (same.length && devCode) {
    const codes = same.map((f) => buildCode(f.version)).filter((c): c is string => !!c).sort();
    if (codes.length) return { verdict: devCode >= codes.at(-1)! ? "fixed" : "vulnerable", target };
  }

  const dev = firmwareDate(deviceFw);
  const fixDates = pool.map((f) => f.date ?? firmwareDate(f.version)).filter((d): d is string => !!d).sort();
  if (!dev || !fixDates.length) return { verdict: "unknown", target };
  const fixed = Date.parse(dev) >= Date.parse(fixDates.at(-1)!) - TOLERANCE_DAYS * DAY;
  return { verdict: fixed ? "fixed" : "vulnerable", target };
}
