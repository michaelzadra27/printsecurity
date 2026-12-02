import { describe, expect, it } from "vitest";
import { advisoryPoints, gradeOf, lifecyclePillar, scoreModel } from "@/score/model";

const today = "2026-12-02";

describe("model score", () => {
  it("clean, supported model scores 100", () => {
    const s = scoreModel({ endOfSupport: "2030-01-01", advisories: [], today });
    expect(s).toMatchObject({ score: 100, grade: "A", drivenBy: "none" });
  });

  it("out of support drags hard through the weakest link", () => {
    const s = scoreModel({ endOfSupport: "2024-06-30", advisories: [], today });
    expect(s.lifecycle).toBe(0);
    // 0.45 × 0 + 0.55 × (0.35×0 + 0.35×100)/0.7 = 27.5
    expect(s.score).toBe(28);
    expect(s.drivenBy).toBe("lifecycle");
  });

  it("KEV advisory zeroes vulnerability", () => {
    expect(advisoryPoints({ cvss: 5, severity: null, kev: true, epss: null })).toBe(100);
    const s = scoreModel({ advisories: [{ cvss: 5, severity: null, kev: true, epss: null }], today });
    expect(s.vulnerability).toBe(0);
    expect(s.lifecycle).toBeUndefined();
    expect(s.score).toBe(0);
  });

  it("EPSS scales the severity base", () => {
    expect(advisoryPoints({ cvss: 9.8, severity: null, kev: false, epss: 0.48 })).toBe(100);
    expect(advisoryPoints({ cvss: 7.5, severity: null, kev: false, epss: 0.001 })).toBe(45);
    expect(advisoryPoints({ cvss: null, severity: "High", kev: false, epss: null })).toBe(60);
  });

  it("lifecycle bands", () => {
    expect(lifecyclePillar("2027-06-01", today).value).toBe(60);
    expect(lifecyclePillar("2028-06-01", today).value).toBe(80);
    expect(lifecyclePillar(null, today).value).toBeUndefined();
  });

  it("grades are absolute", () => {
    expect([95, 85, 75, 65, 10].map(gradeOf)).toEqual(["A", "B", "C", "D", "F"]);
  });
});
