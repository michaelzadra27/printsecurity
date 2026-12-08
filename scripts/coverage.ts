// npm run coverage            per-vendor coverage and the list of gaps
// npm run coverage -- --strict exit 1 when any device advisory on a vendor's list is missing from our data
import { loadCoverage } from "../src/lib/coverage";
import { adminDb } from "../src/lib/supabase";

const cov = await loadCoverage(adminDb());
if (cov.indexMissing) {
  console.error("sec_vendor_index missing: run supabase/migrations/0005_vendor_index.sql, then npm run fetch -- --only=vendor-index");
  process.exit(2);
}
console.table(
  cov.vendors.map((v) => ({
    vendor: v.vendor,
    "vendor list": v.index?.device ?? "",
    "models linked": v.index?.models ?? "",
    "no models": v.index?.listed ?? "",
    missing: v.index?.missing ?? "",
    "our advisories": v.db.advisories,
    "with models": v.db.withModels,
    "with fix": v.db.withFix,
  })),
);
const gaps = cov.items.filter((i) => i.kind !== "software" && i.status !== "models");
for (const g of gaps) console.log(`${g.status.padEnd(8)} ${g.vendor.padEnd(15)} ${g.ref.padEnd(22)} ${g.published_at ?? "          "} ${g.title.slice(0, 80)}\n${" ".repeat(9)}${g.url}`);
console.log(`\n${gaps.length} gaps (${gaps.filter((g) => g.status === "missing").length} missing, ${gaps.filter((g) => g.status === "listed").length} without models)`);
if (process.argv.includes("--strict") && gaps.some((g) => g.status === "missing" && g.kind === "device")) process.exit(1);
