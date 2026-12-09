import { describe, expect, it } from "vitest";
import { deviceKind } from "../src/report/kind";

const k = (file: string, matched: string) => deviceKind([file, matched]);

describe("deviceKind", () => {
  it("reads MFP from the customer's file text when the catalog name drops it", () => {
    expect(k("LaserJet Pro MFP M227fdw", "HP LASERJET M227")).toBe("mfp");
    expect(k("Color LaserJet Pro MFP M182nw", "HP LASERJET M182")).toBe("mfp");
    expect(k("Color LaserJet Enterprise MFP M578f", "HP LASERJET M578")).toBe("mfp");
  });
  it("HP printers", () => {
    expect(k("LaserJet Pro M203dw", "HP LASERJET M203")).toBe("printer");
    expect(k("LaserJet Pro 3001dw", "HP LASERJET PRO-3001")).toBe("printer");
    expect(k("OfficeJet Pro 8210", "HP OFFICEJET PRO-8210")).toBe("printer");
    expect(k("OfficeJet Pro 9110b Wireless Printer", "HP OFFICEJET PRO-9110")).toBe("printer");
    expect(k("LaserJet Managed E60175dn", "HP LASERJET E60175")).toBe("printer");
  });
  it("HP OfficeJet all-in-ones", () => {
    expect(k("OfficeJet Pro 8710", "HP OfficeJet Pro 8710 All-in-One")).toBe("mfp");
    expect(k("OfficeJet Pro 8020", "HP OFFICEJET PRO-8020")).toBe("mfp");
    expect(k("HP OfficeJet 8010 series", "HP OFFICEJET 8010")).toBe("mfp");
    expect(k("OfficeJet Pro 9010", "HP OFFICEJET PRO-9010")).toBe("mfp");
  });
  it("copier-class MFPs from other makers", () => {
    expect(k("bizhub 360i", "Konica Minolta BIZHUB 360")).toBe("mfp");
    expect(k("TASKalfa 9003i", "Kyocera TASKALFA 9003")).toBe("mfp");
    expect(k("ECOSYS M2535dn", "Kyocera ECOSYS M2535")).toBe("mfp");
    expect(k("iR 1643i", "Canon IR 1643")).toBe("mfp");
    expect(k("iR ADVANCE DX C357i", "Canon IR C357")).toBe("mfp");
    expect(k("MFC-L8900CDW", "Brother MFC-L8900CDW")).toBe("mfp");
    expect(k("EcoTank ET-4800", "Epson ECOTANK ET4800")).toBe("mfp");
    expect(k("EPSON ET-2800 Series", "Epson ET2800")).toBe("mfp");
  });
  it("printers from other makers", () => {
    expect(k("Samsung ML-371x Series", "Samsung ML371")).toBe("printer");
    expect(k("HL-L2350DW", "Brother HL-L2350DW")).toBe("printer");
    expect(k("ECOSYS P3155dn", "Kyocera ECOSYS P3155dn")).toBe("printer");
  });
  it("label and wide-format", () => {
    expect(k("ZT411", "Zebra ZT411")).toBe("specialty");
    expect(k("PT-P950NW", "Brother P950")).toBe("specialty");
    expect(k("imagePROGRAF PRO-1100", "Canon IPF PRO-1100")).toBe("specialty");
    expect(k("EPSON SC-T3100 Series", "Epson T3100")).toBe("specialty");
  });
  it("catalog type wins over the name", () => {
    expect(deviceKind(["Some Model 100"], { deviceType: "mfp" })).toBe("mfp");
    expect(deviceKind(["Some Model 100"], { deviceType: "BW-SFP" })).toBe("printer");
    expect(deviceKind(["LaserJet Pro M203dw"], { category: "wide-format" })).toBe("specialty");
    expect(deviceKind(["Mystery 9"])).toBe("unknown");
    expect(deviceKind(["LaserJet Pro MFP M227fdw"], { deviceType: "printer" })).toBe("mfp");
  });
});
