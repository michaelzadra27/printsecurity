import { describe, expect, it } from "vitest";
import { parseCveRecord } from "@/fetchers/cve";
import { decide } from "@/fetchers/mapping";
import { isPrintProduct, isVagueProduct } from "@/fetchers/vendors";

const rec = (affected: unknown[], extra: Record<string, unknown> = {}) => ({
  cveMetadata: { cveId: "CVE-2099-0001", assignerShortName: "Xerox", datePublished: "2099-01-01T00:00:00Z", state: "PUBLISHED" },
  containers: {
    cna: {
      affected,
      descriptions: [{ lang: "en", value: "A flaw." }],
      metrics: [{ cvssV3_1: { baseScore: 8.1, version: "3.1", vectorString: "CVSS:3.1/AV:N" } }],
      references: [{ url: "https://vendor.example/advisory" }],
      ...extra,
    },
  },
});

describe("CVE records", () => {
  it("keeps print products with version bounds", () => {
    const p = parseCveRecord(
      rec([
        { vendor: "Xerox", product: "VersaLink B405", versions: [{ status: "affected", version: "0", lessThan: "38.82.53" }] },
        { vendor: "Brother Industries, Ltd", product: "MFC-J1800DW (Europe)", versions: [{ status: "affected", version: "1.0", lessThanOrEqual: "1.13(H)" }] },
      ]),
    )!;
    expect(p.inScope).toBe(true);
    expect(p.row).toMatchObject({ vendor: "Xerox", cvss: 8.1, severity: "High" });
    expect(p.products).toEqual([
      { product_text: "VersaLink B405", product_vendor: "Xerox", affected_versions: "< 38.82.53", fixed_version: "38.82.53" },
      { product_text: "MFC-J1800DW", product_vendor: "Brother", affected_versions: "≤ 1.13(H)", fixed_version: null },
    ]);
  });

  it("ignores non-print products from mixed vendors", () => {
    expect(isPrintProduct("HP Inc.", "HP Hotkey UWP Service")).toBe(false);
    expect(isPrintProduct("HP Inc.", "HP LaserJet Pro M404")).toBe(true);
    expect(isPrintProduct("Canon Inc.", "EOS R5")).toBe(false);
    expect(isPrintProduct("Lexmark", "anything")).toBe(true);
    expect(isPrintProduct("Dell", "Alienware Command Center (AWCC)", "Dell Alienware Command Center 6.x")).toBe(false);
    expect(isPrintProduct("HP Inc.", "OMEN Gaming Hub and HP Command Center")).toBe(false);
    expect(isPrintProduct("Dell", "RecoverPoint for VMs", "Dell RecoverPoint 5.3.x, 6.0.SP1 contains a flaw")).toBe(false);
    expect(isPrintProduct("Dell", "Dell Multifunction Printer E525w Driver and Software Suite")).toBe(true);
    expect(isPrintProduct("Kyocera", "Command Center RX")).toBe(true);
    expect(isPrintProduct("Ricoh", "IM C3000")).toBe(true);
    expect(parseCveRecord(rec([{ vendor: "Linux", product: "Linux" }]))!.inScope).toBe(false);
  });

  it("drops vague product text", () => {
    expect(isVagueProduct("Multiple products in bizhub series")).toBe(true);
    expect(isVagueProduct("Certain HP LaserJet Pro printers")).toBe(true);
    expect(isVagueProduct("CX, XC, CS, MS, MX, XM, et. al.")).toBe(true);
    expect(isVagueProduct("imageRUNNER ADVANCE Series")).toBe(false);
  });

  it("skips rejected records", () => {
    const r = rec([]);
    r.cveMetadata.state = "REJECTED";
    expect(parseCveRecord(r)).toBeNull();
  });
});

describe("auto-match bar", () => {
  it("needs high confidence and a clear winner", () => {
    expect(decide({ canonical_key: "MM-1", confidence: 0.95, runner_up: null })).toBe("auto");
    expect(decide({ canonical_key: "MM-1", confidence: 0.95, runner_up: 0.93 })).toBe("pending");
    expect(decide({ canonical_key: "MM-1", confidence: 0.8, runner_up: null })).toBe("pending");
    expect(decide({ canonical_key: null, confidence: null, runner_up: null })).toBe("pending");
  });
});

describe("model-number matches", () => {
  it("go live at 0.85 only with a clear winner", () => {
    expect(decide({ canonical_key: "MM-1", confidence: 0.85, runner_up: null, method: "model-number" })).toBe("auto");
    expect(decide({ canonical_key: "MM-1", confidence: 0.85, runner_up: 0.8, method: "model-number" })).toBe("pending");
    expect(decide({ canonical_key: "MM-1", confidence: 0.85, runner_up: null, method: "similar" })).toBe("pending");
  });
});
