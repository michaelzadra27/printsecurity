// Device-by-device findings and the roll-ups the report shows. Runs in the browser on data held in memory.
import type { Device } from "./columns";
import { verdict, type Verdict } from "./firmware";
import { deviceKind, KIND, type Kind } from "./kind";
import type { ModelAdvisory, ModelInfo } from "./types";

export type Status = "eos" | "update" | "check" | "ending" | "ok" | "unknown";

export const STATUS: Record<Status, { label: string; action: string; rank: number }> = {
  eos: { label: "End of support", action: "Replace", rank: 0 },
  update: { label: "Firmware update", action: "Update firmware", rank: 1 },
  check: { label: "Verify firmware", action: "Check firmware against vendor fix", rank: 2 },
  ending: { label: "Support ending", action: "Plan replacement", rank: 3 },
  ok: { label: "Current", action: "No action", rank: 4 },
  unknown: { label: "No data", action: "None known", rank: 5 },
};
export const STATUS_ORDER: Status[] = ["eos", "update", "check", "ending", "ok", "unknown"];

/** Support ending within this many months counts as "plan replacement". */
export const ENDING_MONTHS = 18;

export interface Finding {
  advisory: ModelAdvisory;
  verdict: Verdict;
  target: string | null;
}

export interface DeviceResult extends Device {
  key: string;
  modelName: string;
  modelMake: string | null;
  /** Printer, MFP, specialty or unknown. */
  kind: Kind;
  grade: string | null;
  endOfSupport: string | null;
  status: Status;
  /** Advisories not shown as fixed on this device (vulnerable + unknown). */
  open: Finding[];
  fixedCount: number;
  worstOpenCvss: number | null;
  exploited: boolean;
  /** Firmware to install, when we know it. */
  target: string | null;
  action: string;
}

export const addMonths = (iso: string, n: number) => {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 10);
};

/** Support ends after today but within ENDING_MONTHS, whatever else is wrong with the device. */
export const endingSoon = (eos: string | null, today: string) => !!eos && eos >= today && eos <= addMonths(today, ENDING_MONTHS);

export function analyzeDevice(d: Device, key: string, m: ModelInfo, today: string): DeviceResult {
  const findings: Finding[] = m.advisories.map((a) => ({ advisory: a, ...verdict(d.firmware, a.fixes) }));
  const open = findings.filter((f) => f.verdict !== "fixed").sort((a, b) => (b.advisory.cvss ?? 0) - (a.advisory.cvss ?? 0));
  const vulnerable = open.filter((f) => f.verdict === "vulnerable");
  const eos = m.endOfSupport;
  let status: Status;
  if (eos && eos < today) status = "eos";
  else if (vulnerable.length) status = "update";
  else if (open.length) status = "check";
  else if (eos && eos <= addMonths(today, ENDING_MONTHS)) status = "ending";
  else if (m.advisories.length || eos) status = "ok";
  else status = "unknown";

  // The newest fix among the open findings is the firmware to go to.
  const targets = vulnerable.map((f) => f.target).filter((t): t is string => !!t);
  const target = targets.sort().at(-1) ?? null;
  const action =
    status === "eos"
      ? `Replace: support ended ${eos}`
      : status === "update"
        ? `Update firmware${target ? ` to ${target} or later` : ""}`
        : status === "check"
          ? `Confirm firmware covers ${open.length} advisor${open.length === 1 ? "y" : "ies"}`
          : status === "ending"
            ? `Plan replacement before ${eos}`
            : STATUS[status].action;
  return {
    ...d,
    key,
    modelName: m.name,
    modelMake: m.make,
    kind: deviceKind([d.model, m.name], { category: m.category, deviceType: m.deviceType }),
    grade: m.grade,
    endOfSupport: eos,
    status,
    open,
    fixedCount: findings.length - open.length,
    worstOpenCvss: open.reduce<number | null>((w, f) => (f.advisory.cvss != null && (w == null || f.advisory.cvss > w) ? f.advisory.cvss : w), null),
    exploited: open.some((f) => f.advisory.kev),
    target,
    action,
  };
}

export const countBy = <T,>(xs: T[], k: (x: T) => string) => {
  const m = new Map<string, number>();
  for (const x of xs) m.set(k(x), (m.get(k(x)) ?? 0) + 1);
  return m;
};

export interface ModelRollup {
  key: string;
  name: string;
  make: string | null;
  kind: Kind;
  grade: string | null;
  endOfSupport: string | null;
  devices: DeviceResult[];
  statuses: Map<string, number>;
  open: number;
  worstCvss: number | null;
  target: string | null;
}

export function byModel(rs: DeviceResult[]): ModelRollup[] {
  const g = new Map<string, DeviceResult[]>();
  for (const r of rs) g.set(r.key, [...(g.get(r.key) ?? []), r]);
  return [...g.values()]
    .map((ds) => ({
      key: ds[0].key,
      name: ds[0].modelName,
      make: makeOf(ds[0]),
      // The file text can differ per device ("M227fdw" vs "MFP M227sdn"); the most common reading wins.
      kind: [...countBy(ds, (d) => d.kind)].sort((a, b) => b[1] - a[1] || KIND[a[0] as Kind].rank - KIND[b[0] as Kind].rank)[0][0] as Kind,
      grade: ds[0].grade,
      endOfSupport: ds[0].endOfSupport,
      devices: ds,
      statuses: countBy(ds, (d) => d.status),
      open: Math.max(...ds.map((d) => d.open.length)),
      worstCvss: ds.reduce<number | null>((w, d) => (d.worstOpenCvss != null && (w == null || d.worstOpenCvss > w) ? d.worstOpenCvss : w), null),
      target: ds.map((d) => d.target).filter((t): t is string => !!t).sort().at(-1) ?? null,
    }))
    .sort((a, b) => Math.min(...a.devices.map((d) => STATUS[d.status].rank)) - Math.min(...b.devices.map((d) => STATUS[d.status].rank)) || b.devices.length - a.devices.length);
}

export const makeOf = (d: DeviceResult) => d.modelMake ?? d.make ?? "Other";

/** Manufacturers ordered as the summary shows them: most devices first, then by name. */
export function makeRank(rs: DeviceResult[]): (make: string | null) => number {
  const order = [...countBy(rs, makeOf)].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([m]) => m);
  return (make) => {
    const i = order.indexOf(make ?? "Other");
    return i < 0 ? order.length : i;
  };
}

/** Report order for devices: manufacturer → printer / MFP / specialty → model → status → serial. */
export function fleetOrder(rs: DeviceResult[]) {
  const rank = makeRank(rs);
  return (a: DeviceResult, b: DeviceResult) =>
    rank(makeOf(a)) - rank(makeOf(b)) ||
    KIND[a.kind].rank - KIND[b.kind].rank ||
    a.modelName.localeCompare(b.modelName) ||
    STATUS[a.status].rank - STATUS[b.status].rank ||
    (a.serial ?? "").localeCompare(b.serial ?? "");
}

/** Same order for model rows (Actions): manufacturer → kind → model. */
export function modelOrder(rank: (make: string | null) => number) {
  return (a: ModelRollup, b: ModelRollup) => rank(a.make) - rank(b.make) || KIND[a.kind].rank - KIND[b.kind].rank || a.name.localeCompare(b.name);
}

export interface AdvisoryRollup {
  advisory: ModelAdvisory;
  vulnerable: DeviceResult[];
  unknown: DeviceResult[];
  models: Set<string>;
}

export function byAdvisory(rs: DeviceResult[]): AdvisoryRollup[] {
  const g = new Map<string, AdvisoryRollup>();
  for (const r of rs) {
    for (const a of r.open.map((f) => f.advisory)) if (!g.has(a.id)) g.set(a.id, { advisory: a, vulnerable: [], unknown: [], models: new Set() });
  }
  for (const r of rs) {
    for (const f of r.open) {
      const e = g.get(f.advisory.id)!;
      (f.verdict === "vulnerable" ? e.vulnerable : e.unknown).push(r);
      e.models.add(r.modelName);
    }
  }
  return [...g.values()].sort((a, b) => Number(b.advisory.kev) - Number(a.advisory.kev) || (b.advisory.cvss ?? 0) - (a.advisory.cvss ?? 0) || b.vulnerable.length + b.unknown.length - (a.vulnerable.length + a.unknown.length));
}
