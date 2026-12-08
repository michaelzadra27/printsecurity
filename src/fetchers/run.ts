// Runs every feed in order, logging each to sec_fetch_runs. Vendor feeds go first so CVE records can
// attach their product lists to an existing vendor advisory instead of creating a CVE-only one.
import { adminDb } from "@/lib/supabase";
import { modelmasterLifecycle } from "./lifecycle";
import { mapProducts } from "./mapping";
import { vendorIndexes } from "./vendorIndex";
import { cveDetails, rollupSeverity, cveList, epss, hpBulletins, jvn, kev, ricohRss, xeroxBulletins, type RunCounts, type RunOptions } from "./sources";
import { Store } from "./store";

type Step = { source: string; label: string; run: (s: Store, o: RunOptions) => Promise<RunCounts> };

export const STEPS: Step[] = [
  { source: "hp-bulletins", label: "HP bulletins", run: (s) => hpBulletins(s) },
  { source: "xerox-rss", label: "Xerox bulletins", run: xeroxBulletins },
  { source: "ricoh-rss", label: "Ricoh RSS", run: (s) => ricohRss(s) },
  { source: "jvn", label: "JVN iPedia", run: jvn },
  { source: "cve-list", label: "CVE List", run: cveList },
  { source: "vendor-index", label: "Vendor advisory indexes", run: (s) => vendorIndexes(s) },
  { source: "cve-list", label: "CVE details for advisories", run: (s) => cveDetails(s) },
  { source: "cve-list", label: "Score advisories from CVEs", run: (s) => rollupSeverity(s) },
  { source: "cisa-kev", label: "CISA KEV", run: (s) => kev(s) },
  { source: "first-epss", label: "FIRST EPSS", run: (s) => epss(s) },
  { source: "model-mapping", label: "Map products to models", run: (s) => mapProducts(s) },
  { source: "modelmaster-lifecycle", label: "Lifecycle dates from ModelMaster", run: (s) => modelmasterLifecycle(s) },
];

export interface StepResult extends Partial<RunCounts> {
  label: string;
  status: "ok" | "error";
  error?: string;
  ms: number;
}

export async function runAll(o: RunOptions & { only?: string[] } = {}): Promise<StepResult[]> {
  const store = new Store(adminDb());
  const out: StepResult[] = [];
  for (const step of STEPS) {
    if (o.only?.length && !o.only.includes(step.source)) continue;
    const t0 = Date.now();
    const runId = await store.startRun(step.source);
    try {
      const r = await step.run(store, o);
      await store.finishRun(runId, step.source, { status: "ok", seen: r.seen, added: r.added, updated: r.updated, note: r.note });
      out.push({ label: step.label, status: "ok", ...r, ms: Date.now() - t0 });
    } catch (e) {
      const msg = e instanceof Error ? e.message : typeof e === "object" && e ? ((e as { message?: string }).message ?? JSON.stringify(e)) : String(e);
      await store.finishRun(runId, step.source, { status: "error", seen: 0, added: 0, updated: 0, error: msg });
      out.push({ label: step.label, status: "error", error: msg, ms: Date.now() - t0 });
    }
    o.log?.(`${step.label}: ${JSON.stringify(out.at(-1))}`);
  }
  return out;
}
