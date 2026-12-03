// Which makes we track, how their names appear in feeds, and which products count as print devices.

export interface Make {
  /** Display / stored name. Matches ModelMaster's manufacturer names where possible. */
  name: string;
  /** Vendor strings as they appear in CVE records, JVN CPE vendor attributes, etc. */
  match: RegExp;
  /** true when everything this vendor publishes is print-related (no product filter needed). */
  printOnly?: boolean;
}

export const MAKES: Make[] = [
  { name: "HP", match: /^(hp|hp,? inc\.?|hp inc|hewlett[- ]packard)\b/i },
  { name: "Xerox", match: /^xerox\b/i, printOnly: true },
  { name: "Lexmark", match: /^lexmark\b/i, printOnly: true },
  { name: "Canon", match: /^canon\b/i },
  { name: "Ricoh", match: /^ricoh\b/i },
  { name: "Konica Minolta", match: /^konica\s*minolta\b/i },
  { name: "Kyocera", match: /^kyocera\b/i },
  { name: "Sharp", match: /^sharp\b/i },
  { name: "Brother", match: /^brother\b/i },
  { name: "Epson", match: /^(seiko\s+)?epson\b/i },
  { name: "Toshiba", match: /^toshiba\s*tec\b/i, printOnly: true },
  { name: "Fujifilm", match: /^(fujifilm|fuji\s*xerox)\b/i },
  { name: "Zebra", match: /^zebra\b/i },
  { name: "Samsung", match: /^samsung\b/i },
  { name: "Dell", match: /^dell\b/i },
  { name: "OKI", match: /^oki\b/i },
  { name: "Pantum", match: /^pantum\b/i },
];

/** Product words that mean a printer, MFP, or the firmware/software on one. */
const PRINT_PRODUCT =
  /\b(print|printer|printers|mfp|mfps|multifunction|multi-function|copier|laserjet|officejet|pagewide|deskjet|designjet|envy|smart tank|neverstop|imagerunner|imageforce|imagepress|imageclass|i-sensys|satera|maxify|pixma|lbp|ir-?adv|bizhub|accurio|taskalfa|ecosys|e-studio|altalink|versalink|workcentre|phaser|colorqube|primelink|freeflow|apeos|docuprint|docucentre|(?:im|mp|sp) ?c?\d{3,}|aficio|web image monitor|mfc|dcp|hl-|workforce|ecotank|surecolor|zt\d|zd\d|link-?os|command center rx|kyocera command center|embedded web server|ews)\b/i;

/** Lines from mixed makes that are never print devices, even when the text mentions printing. */
const NOT_PRINT =
  /\b(alienware|awcc|omen|gaming|hp command center|supportassist|dell command|dell update|recoverpoint|avamar|powerpath|powerprotect|poweredge|powerstore|powerscale|powermax|unity xt|isilon|networker|data domain|optiplex|latitude|inspiron|vostro|wyse|bios|thunderbolt|monitor manager|peripheral manager)\b/i;

export function makeOf(vendor: string | undefined | null): Make | undefined {
  const v = (vendor ?? "").trim();
  return v ? MAKES.find((m) => m.match.test(v)) : undefined;
}

/** A vendor/product pair from a CVE record or feed that belongs in this app. */
export function isPrintProduct(vendor: string | undefined, product: string | undefined, context = ""): boolean {
  const make = makeOf(vendor);
  if (!make) return false;
  if (make.printOnly) return true;
  if (NOT_PRINT.test(product ?? "")) return false;
  return PRINT_PRODUCT.test(`${product ?? ""} ${context}`);
}

/** CVE Numbering Authorities whose records we read (short names in cveMetadata.assignerShortName). */
export const PRINT_CNAS = new Set(["hp", "Canon", "Canon_EMEA", "Xerox", "Lexmark", "FB", "Toshiba", "jpcert"]);

/** Product text that names nothing we can match to a model. */
export function isVagueProduct(text: string): boolean {
  return /^certain\b|multiple|various|see (the )?(information|vendor|hp|security bulletin)|^all\b|et\.? al\.?/i.test(text.trim());
}
