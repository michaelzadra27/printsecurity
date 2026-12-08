import { describe, expect, it } from "vitest";
import { vendorVerdict, verdict } from "../src/report/firmware";

const v = (fw: string | null, fixes: string[]) => vendorVerdict(fw, fixes)?.verdict;

describe("vendorVerdict", () => {
  it("leaves HP-style fixes to the date logic", () => {
    expect(vendorVerdict("20200101", ["20200612"])).toBeNull();
    expect(vendorVerdict("x", ["SHMNTOXXXN002.2626A.00"])).toBeNull();
  });

  it("Lexmark compares within the device's own firmware code", () => {
    expect(v("CXTLS.240.205", ["CXTLS.240.206"])).toBe("vulnerable");
    expect(v("CXTLS.240.206", ["CXTLS.240.206"])).toBe("fixed");
    expect(v("CXTLS.250.001", ["CXTLS.240.206"])).toBe("fixed");
    expect(v("MXTLS.240.100", ["CXTLS.240.206"])).toBe("unknown");
    expect(v(null, ["CXTLS.240.206"])).toBe("unknown");
  });

  it("Canon compares major.minor", () => {
    expect(v("43.05", ["V43.06"])).toBe("vulnerable");
    expect(v("V43.06", ["V43.06"])).toBe("fixed");
    expect(v("V44.01", ["V43.06"])).toBe("fixed");
    expect(v("R5.10/P", ["V43.06"])).toBe("unknown");
  });

  it("Konica Minolta: mainline vs patch builds, G00-RF still affected", () => {
    const iSeries = ["GC2-RE", "G00-S7"];
    expect(v("AA2J0Y0-F231-G00-RE", iSeries)).toBe("vulnerable");
    expect(v("AA2J0Y0-F231-G00-RF", iSeries)).toBe("vulnerable");
    expect(v("AA2J0Y0-F231-G00-S7", iSeries)).toBe("fixed");
    expect(v("AA2J0Y0-F231-GC2-RE", iSeries)).toBe("fixed");
    expect(v("AA2J0Y0-F231-GC1-RE", iSeries)).toBe("vulnerable");
    const older = ["GCR-Y2", "G00-YE"];
    expect(v("A0ED0Y0-F000-GCQ-Y2", older)).toBe("vulnerable");
    expect(v("A0ED0Y0-F000-GCR-Y2", older)).toBe("fixed");
    expect(v("A0ED0Y0-F000-G00-YE", older)).toBe("fixed");
    expect(v("A0ED0Y0-F000-G00-Y1", older)).toBe("vulnerable");
    // km-2025-0003: only a patch build is published as fixed.
    expect(v("A7950Y0-F000-G00-YE", ["GG1-YE"])).toBe("vulnerable");
    expect(v("A7950Y0-F000-GG1-YE", ["GG1-YE"])).toBe("fixed");
    expect(v("A7950Y0-F000-GCP-Y2", ["GG1-YE"])).toBe("vulnerable");
  });

  it("Brother letters and numbers only compare within their kind", () => {
    expect(v("Firmware Ver.ZB", ["Ver.ZC"])).toBe("vulnerable");
    expect(v("Firmware Ver.ZD", ["Ver.ZC"])).toBe("fixed");
    expect(v("Firmware Ver.Z", ["Ver.ZC"])).toBe("vulnerable");
    expect(v("Firmware Ver.1.16 (24.01.01)", ["Ver.1.17"])).toBe("vulnerable");
    expect(v("Firmware Ver.1.20 (25.01.01)", ["Ver.1.17"])).toBe("fixed");
    expect(v("Firmware Ver.1.20", ["Ver.ZC"])).toBe("unknown");
  });

  it("Xerox compares only the same product number", () => {
    expect(v("System 37.80.10, Controller 1", ["System 37.82.71"])).toBe("vulnerable");
    expect(v("System 37.82.71, Controller 1", ["System 37.82.71"])).toBe("fixed");
    expect(v("System 38.10.10", ["System 37.82.71"])).toBe("unknown");
  });

  it("Sharp and Zebra", () => {
    expect(v("06.15.Z2.00", ["06.16"])).toBe("vulnerable");
    expect(v("06.16.Z2.00", ["06.16"])).toBe("fixed");
    expect(v("V93.21.39Z, Link-OS 7.2", ["Link-OS 7.3"])).toBe("vulnerable");
    expect(v("V93.21.39Z, Link-OS 7.4", ["Link-OS 7.3"])).toBe("fixed");
  });

  it("verdict() uses the vendor logic and reports the device's own fix as target", () => {
    expect(verdict("MXTGM.240.100", [{ version: "MXTGM.240.206", date: null }, { version: "CXTGM.240.206", date: null }])).toEqual({ verdict: "vulnerable", target: "MXTGM.240.206" });
  });
});
