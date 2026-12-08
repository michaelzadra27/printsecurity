import { describe, expect, it } from "vitest";
import { dateIn, kindOf, parseBrother, parseCanon, parseKonicaMinolta, parseKyocera, parseLexmark, parseSharp, parseToshiba } from "../src/fetchers/vendorIndex";
import { matchEntry, statusOf, type AdvisoryLite } from "../src/lib/coverage";

describe("vendor index parsers (markup as on the live pages, Dec 2026)", () => {
  it("Konica Minolta table", () => {
    const html = `<tr> <th>ID</th> </tr><tr> <td class="text-center">km-2025-0002</td> <td><a href="/global-en/security/advisory/pdf/km-2025-0002.pdf" target="_blank">Vulnerabilities affecting the Web Connection of Konica Minolta MFPs<img src="x.png" alt="PDF"></a></td> <td><span>Medium</span></td> <td>CVE-2025-5884<br> CVE-2025-5885</td> <td>2025-9-16+09:00（2025-6-30+09:00）</td> </tr>`;
    const [e] = parseKonicaMinolta(html, "https://www.konicaminolta.com/global-en/security/advisory/index.html");
    expect(e).toMatchObject({ vendor: "Konica Minolta", ref: "km-2025-0002", published_at: "2025-06-30", cves: ["CVE-2025-5884", "CVE-2025-5885"], kind: "device" });
    expect(e.url).toBe("https://www.konicaminolta.com/global-en/security/advisory/pdf/km-2025-0002.pdf");
  });

  it("Canon Canada list", () => {
    const html = `<span class="page "><a href="/Contact-Support/Product-Advisories/2026-April-23-CPA2026-003-Vulnerability-Mitigation.html">CPA2026-003: Vulnerability Mitigation/Remediation for Production Printers and Office Multifunction Printers [April 23, 2026]</a></span>`;
    const [e] = parseCanon(html, "https://www.canon.ca/en/Contact-Support/Product-Advisories");
    expect(e).toMatchObject({ ref: "CPA2026-003", published_at: "2026-04-23", kind: "device" });
    expect(e.title).not.toContain("[");
  });

  it("Lexmark: CVE ids from multi-CVE file names, de-duplicated", () => {
    const a = `<p><a href="https://publications.lexmark.com/publications/security-alerts/CVE-2019-9930_9932_9933.pdf" target="_blank">Embedded web server vulnerabilities</a></p>`;
    const es = parseLexmark(a + a, "https://www.lexmark.com/");
    expect(es).toHaveLength(1);
    expect(es[0]).toMatchObject({ ref: "CVE-2019-9930_9932_9933", cves: ["CVE-2019-9930", "CVE-2019-9932", "CVE-2019-9933"] });
  });

  it("Kyocera: only security-information items, date from the page name", () => {
    const html = `<a class="cmp-list__item-link" target="_self" href="/global/en/support-and-download/security-information/info_20261022.html"> PHP2Shell Vulnerabilities (Updated)</a>
      <a class="cmp-list__item-link" target="_self" href="/global/en/news/rls_2024/rls_20241216.html"> ISMS Certificate</a>`;
    expect(parseKyocera(html, "https://www.kyoceradocumentsolutions.com/")).toEqual([expect.objectContaining({ ref: "info_20261022", published_at: "2026-10-22" })]);
  });

  it("Sharp table", () => {
    const html = `<tr> <td> Revised: Sep. 30, 2026<br> Published: July 31, 2026 </td> <td> <a href="https://global.sharp/corporate/info/product-security/advisory-list/2026-004/">About Plural Security Vulnerabilities in SHARP Multifunctional Products (MFP)</a><br> </td> </tr>`;
    expect(parseSharp(html, "https://global.sharp/")[0]).toMatchObject({ ref: "sharp-2026-004", published_at: "2026-07-31", kind: "device" });
  });

  it("Toshiba keeps security notices, drops company news", () => {
    const html = `<h3 class="mod-news_title"><a href="/information/20260731_01.html">Response to vulnerability in some Toshiba Tec's digital multi-function peripherals</a></h3>
      <h3 class="mod-news_title"><a href="/information/20240311_01.html">Toshiba Tec starts joint project with Retail AI</a></h3>`;
    expect(parseToshiba(html, "https://www.toshibatec.com/information/")).toEqual([expect.objectContaining({ ref: "toshiba-20260731_01", published_at: "2026-07-31" })]);
  });

  it("Brother FAQ list with US dates", () => {
    const html = `<li><a href="/g/b/link.aspx?prod=group2&faqid=faq00100878_000">Impact of PHP vulnerabilities CVE-2026-109618 and CVE-2026-109619 on Brother machines</a> (12/04/2026)<br><br></li>`;
    expect(parseBrother(html, "https://support.brother.com/g/s/security/en/index.html")[0]).toMatchObject({
      ref: "faq00100878_000",
      published_at: "2026-12-04",
      cves: ["CVE-2026-109618", "CVE-2026-109619"],
      kind: "device",
    });
  });

  it("Brother: a titled <li> with one FAQ link per product type is one advisory", () => {
    const html = `<li>Impact of Apache Log4j Vulnerability CVE-2021-44228 on Brother Machines<br> <a href="/g/b/link.aspx?prod=group2&faqid=faq00100763_000">&gt; Inkjet Printer / Laser Printer / Document Scanner</a><br> <a href="/g/b/link.aspx?prod=lmgroup1&faqid=faqp00100489_003">&gt; Label Printer / Mobile Printer</a><br> <a href="/g/b/link.aspx?prod=hf_zz_ssinfo_esp&faqid=faqh00101589_000">&gt; Sewing &amp; Embroidery Machine / Cutting Machine</a> <br><br></li>`;
    const es = parseBrother(html, "https://support.brother.com/g/s/security/en/index.html");
    expect(es).toHaveLength(1);
    expect(es[0]).toMatchObject({ ref: "faq00100763_000", title: "Impact of Apache Log4j Vulnerability CVE-2021-44228 on Brother Machines", cves: ["CVE-2021-44228"], kind: "device" });
  });

  it("dates and kinds", () => {
    expect(dateIn("Sep. 30, 2026")).toBe("2026-09-30");
    expect(dateIn("info_20241226")).toBe("2024-12-26");
    expect(kindOf("Security Vulnerability in our printer driver KX Driver")).toBe("software");
    expect(kindOf("KYOCERA Command Center RX (CCRX) Security Vulnerability")).toBe("device");
    expect(kindOf("Brother iPrint&Scan for Windows - Security Vulnerabilities")).toBe("software");
    expect(kindOf("Critical Vulnerabilities in PHP")).toBe("unclear");
  });
});

describe("coverage matching", () => {
  const adv = (o: Partial<AdvisoryLite>): AdvisoryLite => ({ id: "x", vendor: "Konica Minolta", vendor_id: "JVNDB-2025-012659", url: null, cves: [], vendor_refs: [], models: 0, withFix: false, ...o });
  const e = { vendor: "Konica Minolta", ref: "km-2025-0004", url: "https://www.konicaminolta.com/global-en/security/advisory/pdf/km-2025-0004.pdf", cves: ["CVE-2025-54777"] };

  it("matches on a shared CVE, a vendor ref, the vendor id or the link; never across vendors", () => {
    expect(matchEntry(e, [adv({ cves: ["CVE-2025-54777"] })])).toHaveLength(1);
    expect(matchEntry({ ...e, cves: [] }, [adv({ vendor_refs: ["KM-2025-0004"] })])).toHaveLength(1);
    expect(matchEntry({ ...e, cves: [] }, [adv({ vendor_id: "km-2025-0004" })])).toHaveLength(1);
    expect(matchEntry({ ...e, cves: [] }, [adv({ url: "http://konicaminolta.com/global-en/security/advisory/pdf/km-2025-0004.pdf/" })])).toHaveLength(1);
    expect(matchEntry(e, [adv({ vendor: "Canon", cves: ["CVE-2025-54777"] })])).toHaveLength(0);
  });

  it("status: models beat listed beat missing", () => {
    expect(statusOf([])).toBe("missing");
    expect(statusOf([adv({})])).toBe("listed");
    expect(statusOf([adv({}), adv({ models: 12 })])).toBe("models");
  });
});
