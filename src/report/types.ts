// Shapes shared by the report API and the in-browser report. Customer device rows never leave the browser:
// the API only ever sees make + model names.

export interface LookupItem {
  make: string | null;
  model: string;
}

export interface Fix {
  version: string;
  date: string | null;
}

export interface ModelAdvisory {
  id: string;
  vendor: string;
  vendorId: string;
  title: string;
  url: string | null;
  published: string | null;
  cvss: number | null;
  severity: string | null;
  kev: boolean;
  epss: number | null;
  /** Firmware that fixes it on this model, when the vendor published one. */
  fixes: Fix[];
}

export interface ModelInfo {
  key: string;
  name: string;
  make: string | null;
  grade: string | null;
  score: number | null;
  endOfSupport: string | null;
  /** Where the end-of-support date came from. */
  eosSource: string;
  /** ModelMaster category ("standard", "label", "wide-format"…) and device type, when known; for printer vs MFP. */
  category?: string | null;
  deviceType?: string | null;
  advisories: ModelAdvisory[];
}

export interface LookupMatch {
  key: string | null;
  confidence: number | null;
  method: string | null;
  /** auto = sure match; pending = best guess for the reviewer to confirm. */
  status: "auto" | "pending";
}

export interface LookupResponse {
  matches: LookupMatch[];
  models: Record<string, ModelInfo>;
  asOf: string;
}
