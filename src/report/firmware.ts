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
  const vendor = vendorVerdict(deviceFw, fixes.map((f) => f.version));
  if (vendor) return vendor;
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

// ---- Non-HP vendors ----
// Their knowledge files record the fix in the vendor's own version format, and the UDCA reports
// firmware in that same format, so the two compare directly. A device only compares against a fix
// on its own firmware line (Lexmark code, KM branch, Xerox product number, Brother letter/number);
// with no fix on its line, or firmware we can't read, the verdict is unknown, never fixed.

const cmp = (a: number[], b: number[]) => {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d) return d;
  }
  return 0;
};

/** Lexmark (incl. XC/XM/C/M/B OEM-coded models): "CXTLS.240.205" → code + [240, 205]. */
const lexmark = (s: string) => {
  const m = s.match(/\b([A-Z]{5})\.(\d{3})\.(\d{3})\b/);
  return m ? { line: m[1], v: [+m[2], +m[3]] } : null;
};
/** Canon office firmware: "V36.08" or "36.08". */
const canon = (s: string) => {
  const m = s.trim().match(/^V?(\d{1,2})\.(\d{2})$/i);
  return m ? { line: "canon", v: [+m[1], +m[2]] } : null;
};
/** Konica Minolta: "AA2J0Y0-F231-G00-RE" or a fix "GC2-RE". Mainline (G00) and patch builds (GCx) are separate lines;
 * within a line the revision orders first, then the build ("RE"/"GC2" < "RE"/"GC3" < "RF"/…). */
const km = (s: string) => {
  const m = s.trim().match(/(?:^|-)(G[0-9A-Z]{2})-([0-9A-Z]{2})$/i);
  if (!m) return null;
  const build = m[1].toUpperCase(), rev = m[2].toUpperCase();
  const code = (x: string) => [...x].map((c) => c.charCodeAt(0));
  return { line: build === "G00" ? "km-main" : "km-patch", v: [...code(rev), ...code(build)] };
};
/** Brother: "Ver.ZC" (letters A..Z, ZA..ZZ) or "Ver.1.17"; the two kinds don't compare. */
const brother = (s: string) => {
  const t = s.match(/Ver\.?\s*(.+)$/i)?.[1].trim();
  if (!t) return null;
  const num = t.match(/^(\d+)\.(\d+)/);
  if (num) return { line: "brother-number", v: [+num[1], +num[2]] };
  const l = t.match(/^([A-Z]{1,3})\b/)?.[1];
  return l ? { line: "brother-letter", v: [l.length, ...[...l].map((c) => c.charCodeAt(0))] } : null;
};
/** Xerox VersaLink / Phaser / WorkCentre: "System 37.82.71"; the first number identifies the product. */
const xerox = (s: string) => {
  const m = s.match(/System (\d+)\.(\d+)\.(\d+)/);
  return m ? { line: `xerox-${m[1]}`, v: [+m[2], +m[3]] } : null;
};
/** Sharp: bundle "06.16.Z2.00", fix "06.16". */
const sharp = (s: string, fix: boolean) => {
  const m = s.trim().match(fix ? /^(\d{2})\.(\d{2})$/ : /^(\d{2})\.(\d{2})\.[0-9A-Z]{2}\.[0-9A-Z]{2}$/i);
  return m ? { line: "sharp", v: [+m[1], +m[2]] } : null;
};
/** Zebra: "V93.21.39Z, Link-OS 7.4". */
const zebra = (s: string) => {
  const m = s.match(/Link-OS (\d+)\.(\d+)/i);
  return m ? { line: "zebra", v: [+m[1], +m[2]] } : null;
};

type Parsed = { line: string; v: number[] } | null;
/** crossLine: with no fix on the device's own line, compare against the other lines' fixes (KM publishes some fixes
 * only as a patch build, e.g. km-2025-0003 "G00-YE or earlier / GG1-YE or later"; G00 sorts below any GCx/GGx build). */
const FORMATS: { fix: (s: string) => Parsed; device: (s: string) => Parsed; crossLine?: boolean }[] = [
  { fix: (s) => (/^[A-Z]{5}\.\d{3}\.\d{3}$/.test(s) ? lexmark(s) : null), device: lexmark },
  { fix: (s) => (/^V\d{1,2}\.\d{2}$/.test(s) ? canon(s) : null), device: canon },
  { fix: (s) => (/^G[0-9A-Z]{2}-[0-9A-Z]{2}$/.test(s) ? km(s) : null), device: km, crossLine: true },
  { fix: (s) => (/^Ver\./.test(s) ? brother(s) : null), device: brother },
  { fix: (s) => (/^System \d+\.\d+\.\d+$/.test(s) ? xerox(s) : null), device: xerox },
  { fix: (s) => sharp(s, true), device: (s) => sharp(s, false) },
  { fix: (s) => (/^Link-OS /.test(s) ? zebra(s) : null), device: zebra },
];

/** Verdict for fixes written in a non-HP vendor format; null when the fixes aren't in one (HP logic applies). */
export function vendorVerdict(deviceFw: string | null | undefined, fixes: string[]): { verdict: Verdict; target: string | null } | null {
  const fmt = FORMATS.find((f) => fixes.every((x) => f.fix(x)));
  if (!fmt) return null;
  const dev = deviceFw ? fmt.device(deviceFw) : null;
  const own = dev ? fixes.filter((x) => fmt.fix(x)!.line === dev.line) : [];
  const mine = own.length || !fmt.crossLine ? own : dev ? fixes : [];
  if (!dev || !mine.length) return { verdict: "unknown", target: fixes.join(" or ") };
  // Several fixes on one line are alternative "or later" builds: reaching the lowest is enough.
  const fixed = mine.some((x) => cmp(dev.v, fmt.fix(x)!.v) >= 0);
  return { verdict: fixed ? "fixed" : "vulnerable", target: mine.join(" or ") };
}
