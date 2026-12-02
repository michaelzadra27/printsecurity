// npm run fetch                      daily run, writes to Supabase
// npm run fetch -- --backfill        pull history (JVN since 2018, Xerox library, NVD keyword search)
// npm run fetch -- --only=jvn,hp-bulletins
// npm run fetch -- --dry [--backfill] run the feeds into memory and print a summary (no database)
import { DryStore } from "../src/fetchers/dryStore";
import { runAll } from "../src/fetchers/run";
import { cveList, hpBulletins, jvn, ricohRss, xeroxBulletins, kev, epss, type RunOptions } from "../src/fetchers/sources";

const args = process.argv.slice(2);
const backfill = args.includes("--backfill");
const only = args.find((a) => a.startsWith("--only="))?.slice(7).split(",");
const log = (m: string) => console.log(`[${new Date().toISOString().slice(11, 19)}] ${m}`);

async function dry() {
  const s = new DryStore();
  const o: RunOptions = { backfill, log };
  const steps: [string, () => Promise<unknown>][] = [
    ["hp-bulletins", () => hpBulletins(s)],
    ["xerox-rss", () => xeroxBulletins(s, o)],
    ["ricoh-rss", () => ricohRss(s)],
    ["jvn", () => jvn(s, o)],
    ["cve-list", () => cveList(s, o)],
    ["cisa-kev", () => kev(s)],
    ["first-epss", () => epss(s)],
  ];
  for (const [id, fn] of steps) {
    if (only && !only.includes(id)) continue;
    try {
      log(`${id}: ${JSON.stringify(await fn())}`);
    } catch (e) {
      log(`${id}: ERROR ${e instanceof Error ? e.message : e}`);
    }
  }
  const byVendor: Record<string, number> = {};
  for (const a of s.advisories.values()) byVendor[a.vendor] = (byVendor[a.vendor] ?? 0) + 1;
  const products = [...s.products.values()].flat();
  console.log({ advisories: s.advisories.size, byVendor, cves: s.cves.size, productRows: products.length });
  console.log("sample advisories:", [...s.advisories.values()].slice(0, 4).map((a) => `${a.vendor} ${a.vendor_id}: ${a.title}`));
  console.log("sample products:", products.slice(0, 8));
}

(args.includes("--dry") ? dry() : runAll({ backfill, only, log }).then((r) => console.table(r.map(({ label, status, seen, added, updated, ms, error, note }) => ({ label, status, seen, added, updated, ms, note: error ?? note })))))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
