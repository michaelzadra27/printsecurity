import { describe, expect, it } from "vitest";
import { isoDate, OFFLINE_DAYS, parseRows } from "@/report/columns";

const head = ["Manufacturer", "Model", "Serial Number", "Firmware", "End Date", "End Reading Date"];

describe("likely offline", () => {
  it("flags devices with no reading in 30+ days before the file's latest date", () => {
    const p = parseRows("s", [
      head,
      ["HP", "LaserJet M607", "AAA1", "1", "2026-12-02", "2026-12-02 02:06:11"],
      ["HP", "LaserJet M607", "AAA2", "1", "2026-12-02", "2026-11-03 10:00:00"], // 29 days
      ["HP", "LaserJet M607", "AAA3", "1", "2026-12-02", "2026-11-02 10:00:00"], // 30 days
      ["Canon", "iR-ADV C357", "BBB1", "1", "2026-12-02", null],
    ])!;
    expect(OFFLINE_DAYS).toBe(30);
    expect(p.asOf).toBe("2026-12-02");
    expect(p.devices.map((d) => [d.serial, d.offline])).toEqual([
      ["AAA1", false],
      ["AAA2", false],
      ["AAA3", true],
      ["BBB1", false], // no reading date: not flagged
    ]);
    expect(p.offline).toBe(1);
  });

  it("keeps the most recently seen record when a serial repeats", () => {
    const p = parseRows("s", [
      head,
      ["HP", "LaserJet M607", "AAA1", "old", "2026-12-02", "2026-09-01"],
      ["HP", "LaserJet M607", "aaa1", "new", "2026-12-02", "2026-12-01"],
    ])!;
    expect(p.duplicates).toBe(1);
    expect(p.devices).toHaveLength(1);
    expect(p.devices[0].firmware).toBe("new");
    expect(p.devices[0].offline).toBe(false);
  });

  it("does nothing when the file has no reading dates", () => {
    const p = parseRows("s", [["Manufacturer", "Model", "Serial"], ["HP", "LaserJet M607", "AAA1"]])!;
    expect(p.asOf).toBeNull();
    expect(p.devices[0].offline).toBe(false);
  });

  it("reads the common date shapes", () => {
    expect(isoDate("2026-12-02 02:06:11")).toBe("2026-12-02");
    expect(isoDate("12/2/2026")).toBe("2026-12-02");
    expect(isoDate("12/2/26 3:04 PM")).toBe("2026-12-02");
    expect(isoDate("soon")).toBeNull();
  });
});
