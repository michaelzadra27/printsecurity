import { describe, expect, it } from "vitest";
import { expandProduct, productKind } from "@/fetchers/products";

describe("product text", () => {
  it("splits slash lists and keeps shared words", () => {
    expect(expandProduct("WorkCentre 5945/5955")).toEqual(["WorkCentre 5945", "WorkCentre 5955"]);
    expect(expandProduct("ColorQube 9301/9302/9303")).toEqual(["ColorQube 9301", "ColorQube 9302", "ColorQube 9303"]);
    expect(expandProduct("WorkCentre EC7836/EC7856")).toEqual(["WorkCentre EC7836", "WorkCentre EC7856"]);
  });
  it("keeps both ends of a short range", () => {
    expect(expandProduct("HP LaserJet MFP M232-M237 Printer Series")).toEqual(["HP LaserJet MFP M232 Printer Series", "HP LaserJet MFP M237 Printer Series"]);
    expect(expandProduct("HP LaserJet Pro M404-M405 series")).toEqual(["HP LaserJet Pro M404 series", "HP LaserJet Pro M405 series"]);
  });
  it("leaves single models alone", () => {
    expect(expandProduct("imageRUNNER ADVANCE DX C5840i")).toEqual(["imageRUNNER ADVANCE DX C5840i"]);
    expect(expandProduct("MFC-J1800DW")).toEqual(["MFC-J1800DW"]);
  });
  it("classifies software and families", () => {
    expect(productKind("PIXMA MG2500 Series CUPS Printer Driver for macOS")).toBe("software");
    expect(productKind("Perceptive Document Filters")).toBe("software");
    expect(productKind("HP inkjet printers")).toBe("family");
    expect(productKind("imageRUNNER ADVANCE C5535i")).toBe("device");
    expect(productKind("Satera MF640C Series")).toBe("device");
  });
});
