// One workbook with everything: Summary, Actions, Devices, Findings (device × advisory), Advisories.
// Built in the browser from what's in memory and handed straight to the download.
import * as XLSX from "xlsx";
import { OFFLINE_DAYS } from "@/report/columns";
import { byAdvisory, countBy, endingSoon, ENDING_MONTHS, STATUS, STATUS_ORDER, type DeviceResult, type ModelRollup, type Status } from "@/report/analyze";

interface Ctx {
  customer: string;
  results: DeviceResult[];
  excluded: number;
  asOf: string;
  today: string;
  fileName: string;
  models: ModelRollup[];
  advisories: ReturnType<typeof byAdvisory>;
}

type Cell = string | number | boolean | null;

function sheet(rows: Cell[][], widths: number[], filterFrom?: number) {
  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws["!cols"] = widths.map((wch) => ({ wch }));
  if (filterFrom != null && rows.length > filterFrom + 1) {
    ws["!autofilter"] = { ref: XLSX.utils.encode_range({ s: { r: filterFrom, c: 0 }, e: { r: rows.length - 1, c: rows[filterFrom].length - 1 } }) };
  }
  return ws;
}

export function exportWorkbook(c: Ctx) {
  const r = c.results;
  const counts = countBy(r, (d) => d.status);
  const wb = XLSX.utils.book_new();

  // Summary
  const sum: Cell[][] = [
    ["Fleet security report"],
    ["Customer", c.customer],
    ["Prepared", c.today],
    ["Security data as of", c.asOf.slice(0, 10)],
    ["Source file", c.fileName],
    ["Devices in report", r.length],
    ["Left out (no confirmed model)", c.excluded],
    ["Models", c.models.length],
    [],
    ["Status", "Devices", "Share", "What to do"],
    ...STATUS_ORDER.map((s): Cell[] => [STATUS[s].label, counts.get(s) ?? 0, r.length ? (counts.get(s) ?? 0) / r.length : 0, STATUS[s].action]),
    [],
    ["Exposed to exploited-in-the-wild flaws", r.filter((d) => d.exploited).length],
    ["Open critical (CVSS 9+)", r.filter((d) => (d.worstOpenCvss ?? 0) >= 9).length],
    [`Support ending within ${ENDING_MONTHS} months`, r.filter((d) => endingSoon(d.endOfSupport, c.today)).length],
    [`Likely offline (no reading in ${OFFLINE_DAYS}+ days)`, r.filter((d) => d.offline).length],
    [],
    ["Manufacturer", "Devices", ...STATUS_ORDER.map((s) => STATUS[s].label)],
    ...[...countBy(r, (d) => d.modelMake ?? d.make ?? "Other")]
      .sort((a, b) => b[1] - a[1])
      .map(([mk, n]): Cell[] => {
        const by = countBy(
          r.filter((d) => (d.modelMake ?? d.make ?? "Other") === mk),
          (d) => d.status,
        );
        return [mk, n, ...STATUS_ORDER.map((s) => by.get(s) ?? 0)];
      }),
    [],
    ["Model", "Model key", "Devices", "Grade", "End of support", "Open advisories", "Worst open CVSS", "Firmware target", ...STATUS_ORDER.map((s) => STATUS[s].label)],
    ...c.models.map((m): Cell[] => [m.name, m.key, m.devices.length, m.grade, m.endOfSupport, m.open, m.worstCvss, m.target, ...STATUS_ORDER.map((s) => m.statuses.get(s) ?? 0)]),
  ];
  const ws = sheet(sum, [34, 16, 10, 10, 14, 14, 14, 26, 14, 14, 14, 14]);
  for (let i = 0; i < STATUS_ORDER.length; i++) {
    const cell = ws[XLSX.utils.encode_cell({ r: 10 + i, c: 2 })];
    if (cell) cell.z = "0%";
  }
  XLSX.utils.book_append_sheet(wb, ws, "Summary");

  // Actions
  const order: Status[] = ["eos", "update", "check", "ending"];
  const act: Cell[][] = [["Action", "Model", "Devices", "Detail", "Serials"]];
  for (const s of order) {
    for (const m of c.models) {
      const ds = m.devices.filter((d) => d.status === s);
      if (!ds.length) continue;
      const detail =
        s === "update"
          ? `Install ${ds.map((d) => d.target).filter(Boolean).sort().at(-1)} or later`
          : s === "check"
            ? [...new Set(ds.flatMap((d) => d.open.map((f) => f.advisory.vendorId)))].join(", ")
            : `End of support ${m.endOfSupport ?? "—"}`;
      act.push([STATUS[s].action, m.name, ds.length, detail, ds.map((d) => (d.serial ?? `row ${d.row}`) + (d.offline ? " (offline)" : "")).join(", ")]);
    }
  }
  XLSX.utils.book_append_sheet(wb, sheet(act, [28, 40, 9, 60, 60], 0), "Actions");

  // Devices
  const dev: Cell[][] = [
    ["Status", "Action", "Serial", "Make", "Model (file)", "Matched model", "Model key", "Firmware", "Firmware target", "IP", "Hostname", "Location", "Asset", "Last seen", "Likely offline", "End of support", "Grade", "Open advisories", "Worst open CVSS", "Exploited", "Open advisory IDs", "File row"],
    ...[...r]
      .sort((a, b) => STATUS[a.status].rank - STATUS[b.status].rank || a.modelName.localeCompare(b.modelName))
      .map((d): Cell[] => [
        STATUS[d.status].label,
        d.action,
        d.serial,
        d.make,
        d.model,
        d.modelName,
        d.key,
        d.firmware,
        d.target,
        d.ip,
        d.hostname,
        d.location,
        d.asset,
        d.lastSeen,
        d.offline ? "Yes" : "",
        d.endOfSupport,
        d.grade,
        d.open.length,
        d.worstOpenCvss,
        d.exploited ? "Yes" : "",
        d.open.map((f) => f.advisory.vendorId).join(", "),
        d.row,
      ]),
  ];
  XLSX.utils.book_append_sheet(wb, sheet(dev, [16, 40, 16, 12, 30, 34, 11, 30, 26, 15, 18, 20, 12, 12, 9, 13, 7, 9, 9, 9, 40, 8], 0), "Devices");

  // Findings: one row per open advisory per device
  const fin: Cell[][] = [["Serial", "Model", "Firmware", "Likely offline", "Advisory", "Vendor", "Title", "CVSS", "Severity", "Exploited", "Finding", "Fixed in", "Link"]];
  for (const d of r) {
    for (const f of d.open) {
      fin.push([
        d.serial ?? `row ${d.row}`,
        d.modelName,
        d.firmware,
        d.offline ? "Yes" : "",
        f.advisory.vendorId,
        f.advisory.vendor,
        f.advisory.title,
        f.advisory.cvss,
        f.advisory.severity,
        f.advisory.kev ? "Yes" : "",
        f.verdict === "vulnerable" ? "Firmware older than fix" : "Verify firmware",
        f.target ?? f.advisory.fixes.map((x) => x.version).join(" or "),
        f.advisory.url,
      ]);
    }
  }
  XLSX.utils.book_append_sheet(wb, sheet(fin, [16, 34, 28, 9, 16, 10, 50, 7, 10, 9, 22, 30, 50], 0), "Findings");

  // Advisories
  const adv: Cell[][] = [
    ["Advisory", "Vendor", "Title", "CVSS", "Severity", "Exploited", "Published", "Devices needing update", "Devices to verify", "Models", "Link"],
    ...c.advisories.map((a): Cell[] => [
      a.advisory.vendorId,
      a.advisory.vendor,
      a.advisory.title,
      a.advisory.cvss,
      a.advisory.severity,
      a.advisory.kev ? "Yes" : "",
      a.advisory.published?.slice(0, 10) ?? null,
      a.vulnerable.length,
      a.unknown.length,
      [...a.models].join(", "),
      a.advisory.url,
    ]),
  ];
  XLSX.utils.book_append_sheet(wb, sheet(adv, [16, 10, 60, 7, 10, 9, 12, 12, 12, 50, 50], 0), "Advisories");

  const safe = c.customer.replace(/[\\/:*?"<>|]+/g, " ").trim() || "Customer";
  XLSX.writeFile(wb, `${safe} - Fleet security report - ${c.today}.xlsx`, { compression: true });
}
