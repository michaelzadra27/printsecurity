// Vendor product text → the device names worth matching. Pure.
//
// Advisories list products loosely: several models in one cell ("WorkCentre 5945/5955",
// "LaserJet Pro M404-M405 series"), software that isn't a device ("CUPS Printer Driver"), or whole
// families with no model number ("HP inkjet printers"). Only device names go to model matching.

export type ProductKind = "device" | "software" | "family";

const SOFTWARE =
  /\b(driver|drivers|software|tool|utility|app|application|client|plug-?in|sdk|firmware update tool|filters?|manager|management|server|cloud|portal|scan(?:ner)? utility|ipp everywhere|universal print|docushare|freeflow|perceptive|iprint|mobile|web ?service|installer|agent|connector|hplip|hp advance|smart app)\b/i;

export function productKind(text: string): ProductKind {
  const t = text.trim();
  if (SOFTWARE.test(t)) return "software";
  if (!/\d/.test(t)) return "family";
  return "device";
}

/**
 * Expand one product cell into separate model names.
 *   "WorkCentre 5945/5955"            → ["WorkCentre 5945", "WorkCentre 5955"]
 *   "ColorQube 9301/9302/9303"        → three names
 *   "HP LaserJet MFP M232-M237 Printer Series" → ["… M232 …", "… M237 …"] (range ends only)
 */
export function expandProduct(text: string): string[] {
  const t = text.replace(/\s+/g, " ").trim();

  // Slash list of model numbers. Later items inherit the first item's letter prefix when they lack one.
  const slash = /^(.*?\b)([A-Z]{0,4}-?\d{2,5}[A-Z0-9()-]*)((?:\s*\/\s*[A-Z]{0,4}-?\d{2,5}[A-Z0-9()-]*)+)(.*)$/i.exec(t);
  if (slash) {
    const [, head, first, rest, tail] = slash;
    const prefix = /^[A-Z]+-?/i.exec(first)?.[0] ?? "";
    const items = [first, ...rest.split("/").map((s) => s.trim()).filter(Boolean)].map((x) => (/^\d/.test(x) && prefix ? prefix + x : x));
    return [...new Set(items.map((x) => `${head}${x}${tail}`.trim()))];
  }

  // Numeric range with the same letter prefix: keep both ends.
  const range = /^(.*?\b)([A-Z]{0,3})(\d{3,5})([A-Z]{0,3})\s*-\s*\2?(\d{3,5})\4?\b(.*)$/i.exec(t);
  if (range && range[3].length === range[5].length && Number(range[5]) > Number(range[3]) && Number(range[5]) - Number(range[3]) < 50) {
    const [, head, pre, a, suf, b, tail] = range;
    return [`${head}${pre}${a}${suf}${tail}`.trim(), `${head}${pre}${b}${suf}${tail}`.trim()];
  }
  return [t];
}
