import { describe, expect, it } from "vitest";
import { buildCode, family, firmwareDate, verdict } from "../src/report/firmware";

describe("firmwareDate", () => {
  it("reads HP formats", () => {
    expect(firmwareDate("2508402_000116 [20241216]")).toBe("2024-12-16");
    expect(firmwareDate("STORMXXXXN002.2624A.00 [2026-06-08]")).toBe("2026-06-08");
    expect(firmwareDate("20180201")).toBe("2018-02-01");
    expect(firmwareDate("SHMNTOXXXN002.2208A.00")).toBe("2022-02-19");
  });
  it("gives up on formats without a date", () => {
    expect(firmwareDate("45.07")).toBeNull();
    expect(firmwareDate("2XF_S000.003.510")).toBeNull();
    expect(firmwareDate("Firmware Ver.1.00")).toBeNull();
    expect(firmwareDate("")).toBeNull();
  });
});

describe("family / buildCode", () => {
  it("splits SoC firmware", () => {
    expect(family("SHMNTOXXXN002.2626A.00 [2026-06-25]")).toBe("SHMNTOXXXN002");
    expect(buildCode("SHMNTOXXXN002.2626A.00")).toBe("2626A");
    expect(family("2509515_000463")).toBeNull();
  });
});

describe("verdict", () => {
  const soc = [{ version: "SHMNTOXXXN002.2208A.00", date: "2022-02-16" }];
  it("compares build codes within a family", () => {
    expect(verdict("SHMNTOXXXN002.2626A.00 [2026-06-25]", soc).verdict).toBe("fixed");
    expect(verdict("SHMNTOXXXN002.2104A.00 [2021-01-25]", soc).verdict).toBe("vulnerable");
    expect(verdict("SHMNTOXXXN002.2208A.00", soc).verdict).toBe("fixed");
  });
  it("uses dates for FutureSmart and old Pro firmware", () => {
    const fs = [{ version: "2509515_000463", date: "2026-03-11" }];
    expect(verdict("2505701_000872 [20221111]", fs).verdict).toBe("vulnerable");
    expect(verdict("2510156_069219 [20260829]", fs).verdict).toBe("fixed");
    expect(verdict("20180201", [{ version: "20200605", date: "2020-06-05" }]).verdict).toBe("vulnerable");
    // Date-style fix version with no release date recorded: the version is the date.
    expect(verdict("20230822", [{ version: "20200605", date: null }]).verdict).toBe("fixed");
  });
  it("is unknown without a fix or a readable firmware", () => {
    expect(verdict("45.07", [{ version: "x", date: "2020-01-01" }]).verdict).toBe("unknown");
    expect(verdict("20240101", []).verdict).toBe("unknown");
  });
  it("prefers the device's own branch", () => {
    const two = [
      { version: "SHMNT2XXXN002.2208A.00", date: "2022-02-16" },
      { version: "SHMNTOXXXN002.2310A.00", date: "2023-03-01" },
    ];
    expect(verdict("SHMNT2XXXN002.2210A.00", two)).toEqual({ verdict: "fixed", target: "SHMNT2XXXN002.2208A.00" });
  });
});
