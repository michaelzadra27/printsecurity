import { describe, expect, it } from "vitest";
import { toIsoDate } from "@/fetchers/lifecycle";

describe("spreadsheet dates", () => {
  it("reads ISO, US and Excel serial dates", () => {
    expect(toIsoDate("2025-06-15")).toBe("2025-06-15");
    expect(toIsoDate("2025-06-15T00:00:00Z")).toBe("2025-06-15");
    expect(toIsoDate("6/15/2025")).toBe("2025-06-15");
    expect(toIsoDate(45823)).toBe("2025-06-15");
    expect(toIsoDate("")).toBeNull();
    expect(toIsoDate("soon")).toBeNull();
  });
});
