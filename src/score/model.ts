// Model-level security score: the part of score v2 (ReplaceTheBase docs/security-score-v2.md) that can
// be judged from the model alone. Lifecycle (L) and Vulnerability (V) only: patch hygiene and
// configuration need a real device's firmware and settings, so they live in the customer report.
//
// V here is "exposure if the firmware was never updated": we don't know any one device's firmware,
// so every advisory on the model counts as open. The page says so next to the number.

export const METHOD = "v2.0-model";

export type Grade = "A" | "B" | "C" | "D" | "F";
export const gradeOf = (s: number): Grade => (s >= 90 ? "A" : s >= 80 ? "B" : s >= 70 ? "C" : s >= 60 ? "D" : "F");

/** Severity base points (v2 §5.2). */
export function basePoints(cvss: number | null | undefined, severity?: string | null): number {
  const s = cvss ?? ({ Critical: 9, High: 7, Medium: 5, Low: 2 } as Record<string, number>)[severity ?? ""] ?? null;
  if (s == null) return 35; // unknown severity: treat as Medium
  if (s >= 9) return 80;
  if (s >= 7) return 60;
  if (s >= 4) return 35;
  return 10;
}

/** Exploitation factor (v2 §5.2). KEV is handled by the caller (finding = 100 points). */
export function exploitFactor(epss: number | null | undefined): number {
  if (epss == null) return 1;
  if (epss >= 0.1) return 1.25;
  if (epss < 0.01) return 0.75;
  return 1;
}

export interface ModelAdvisory {
  cvss: number | null;
  severity: string | null;
  kev: boolean;
  epss: number | null;
}

export interface ModelScoreInput {
  /** End of firmware / security-fix support, ISO date. */
  endOfSupport?: string | null;
  advisories: ModelAdvisory[];
  today?: string;
}

export interface ModelScore {
  method: string;
  lifecycle?: number;
  vulnerability: number;
  score: number;
  grade: Grade;
  /** False when we know nothing about the model (no advisories, no end-of-support date): show no grade. */
  rated: boolean;
  /** Which pillar pulled the score down most. */
  drivenBy: "lifecycle" | "vulnerability" | "none";
  lifecycleNote: string;
}

const K = 0.45; // weakest-link weight (v2 proposal)
const W = { L: 0.35, V: 0.35 };

export function lifecyclePillar(endOfSupport: string | null | undefined, today: string): { value?: number; note: string } {
  if (!endOfSupport) return { note: "No end-of-support date on file" };
  const months = (Date.parse(endOfSupport) - Date.parse(today)) / (30.44 * 86400_000);
  if (months < 0) return { value: 0, note: `Out of support since ${endOfSupport.slice(0, 10)}` };
  if (months < 12) return { value: 60, note: `Support ends ${endOfSupport.slice(0, 10)} (within a year)` };
  if (months < 24) return { value: 80, note: `Support ends ${endOfSupport.slice(0, 10)}` };
  return { value: 100, note: `Supported until ${endOfSupport.slice(0, 10)}` };
}

export function advisoryPoints(a: ModelAdvisory): number {
  if (a.kev) return 100;
  return Math.min(100, basePoints(a.cvss, a.severity) * exploitFactor(a.epss));
}

export function scoreModel(i: ModelScoreInput): ModelScore {
  const today = i.today ?? new Date().toISOString().slice(0, 10);
  const L = lifecyclePillar(i.endOfSupport, today);
  const worst = i.advisories.reduce((m, a) => Math.max(m, advisoryPoints(a)), 0);
  const V = Math.round(100 - worst);

  const pillars: [number, number][] = [[V, W.V]];
  if (L.value !== undefined) pillars.push([L.value, W.L]);
  const mean = pillars.reduce((s, [v, w]) => s + v * w, 0) / pillars.reduce((s, [, w]) => s + w, 0);
  const min = Math.min(...pillars.map(([v]) => v));
  const score = Math.round(K * min + (1 - K) * mean);

  const drivenBy = min >= 100 ? "none" : L.value !== undefined && L.value <= V ? "lifecycle" : "vulnerability";
  const rated = i.advisories.length > 0 || L.value !== undefined;
  return { method: METHOD, lifecycle: L.value, vulnerability: V, score, grade: gradeOf(score), rated, drivenBy, lifecycleNote: L.note };
}
