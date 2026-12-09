// Printer, MFP or specialty device, for ordering the report (manufacturer → kind → model).
// ModelMaster's device_type is filled for only a minority of models, so the catalog value wins when present and
// the model names (the customer's file text, which often says "MFP", and the matched catalog name) fill the gap.

export type Kind = "printer" | "mfp" | "specialty" | "unknown";

export const KIND: Record<Kind, { label: string; plural: string; rank: number }> = {
  printer: { label: "Printer", plural: "Printers", rank: 0 },
  mfp: { label: "MFP", plural: "MFPs", rank: 1 },
  specialty: { label: "Specialty", plural: "Specialty (label, wide-format, production)", rank: 2 },
  unknown: { label: "Unknown", plural: "Type unknown", rank: 3 },
};

/** Catalog fields as ModelMaster stores them: category ("standard", "label", "wide-format"…), device_type / device_class. */
export interface CatalogType {
  category?: string | null;
  deviceType?: string | null;
}

const SPECIALTY = /\b(zt\d|zd\d|zq\d|zt\d{3}|gk\d|gx\d|pt-?p?\d|p-?touch|ql-\d|td-\d|imageprograf|ipf|sc-?t\d|surecolor|designjet|plotter|label)/i;
const MFP =
  /\b(mfp|mfc|dcp|all-?in-?one|aio|multi-?function|copier|bizhub|taskalfa|ecosys m|imagerunner|ir[- ]?adv(?:ance)?|ir[- ]?c?\d{3,4}|imageclass mf|i-sensys mf|mf\d{3}|workcentre|altalink|versalink [bc]\d{2}5|e-studio|ecotank|et-?\d{4}|im c?\d{3,4}|mp c?\d{3,4}|apeos|docucentre|mx-[a-z]?\d|bp-\d|maxify|pixma)/i;
// HP OfficeJet (Pro) 3800/6900/7700/8000/8600/8700/9000 lines are all-in-ones; 8210/8216/9110 etc. are printers.
const HP_OJ_AIO = /\bofficejet(?: pro)?[ -]?(38\d\d|69\d\d|77\d\d|80[0-3]\d|86\d\d|87\d\d|90[0-2]\d)\b/i;
const PRINTER = /\b(printer|laserjet|officejet|pagewide|hl-|ecosys p|lbp|phaser|versalink [bc]\d{2}0|sp c?\d{3}|ml-?\d|ms\d{3}|cs\d{3}|b\d{4}|c\d{4}dw)/i;

export function deviceKind(names: (string | null | undefined)[], cat: CatalogType = {}): Kind {
  const category = cat.category?.toLowerCase() ?? "";
  const type = cat.deviceType?.toLowerCase() ?? "";
  const text = names.filter(Boolean).join(" | ");
  if (category === "label" || category === "wide-format" || type === "production") return "specialty";
  // An explicit "MFP" / "All-in-One" in the names beats a catalog type, which is sometimes the series' base model.
  if (/\b(mfp|all-?in-?one)\b/i.test(text)) return "mfp";
  if (/mfp|copier|fax/.test(type)) return "mfp";
  if (/printer|sfp/.test(type)) return "printer";
  if (!text) return "unknown";
  if (SPECIALTY.test(text)) return "specialty";
  if (MFP.test(text) || HP_OJ_AIO.test(text)) return "mfp";
  if (PRINTER.test(text)) return "printer";
  return "unknown";
}
