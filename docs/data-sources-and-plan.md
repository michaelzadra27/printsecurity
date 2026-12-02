# PrintSecurity: data sources and build plan

Status: draft, 2026-12-01. Every source below was checked from a plain script (curl, no browser) on this date, unless the table says otherwise.

## 1. The short answer

- **Code can do the fetching. No AI or LLM is needed to find new advisories.**
  - Nearly every manufacturer we care about publishes in at least one format code can read: an RSS feed, a JSON API, or an official CVE record.
  - The CVE records are the strongest source. **HP, Canon, Xerox, Lexmark, Fujifilm and Toshiba each publish their own CVE records.** JPCERT/CC (Japan's national computer emergency response team) publishes them for the Japanese brands: Ricoh, Konica Minolta, Sharp, Kyocera, Brother and Epson.
- **The hard part is the detail inside each advisory: which models are affected and which firmware fixes them.**
  - Some sources publish this in a format code can read (the HP bulletin pages, Xerox and Brother CVE records, the Ricoh pages).
  - Many publish it only as a table in a PDF, or as "see the vendor's page".
  - Plan: fetch everything with code. Extract the affected models with a parser written for each vendor where the format is stable. Everything else goes to a review queue (behind login) where we confirm the mapping to ModelMaster models.
  - An LLM is an option later, and only for this step: it would draft the model and firmware list from a PDF, and a person approves it. It never publishes anything on its own.

## 2. Sources

### Tier 1: structured, safe to fetch every day

| Source | What it gives | Endpoint (checked 2026-12-01) | Notes |
|---|---|---|---|
| **CVE List** (CVEProject `cvelistV5`, plus the CVE Services API) | Every CVE with the issuing organization (CNA), affected vendor/product/version ranges, CVSS, and links to the vendor advisory | `https://cveawg.mitre.org/api/cve/{id}` → 200 JSON. Bulk data: GitHub `CVEProject/cvelistV5` releases, with hourly delta files | Filter by issuing organization (`hp`, `Canon`, `Canon_EMEA`, `Xerox`, `Lexmark`, `FB`, `Toshiba`, `jpcert`) and by `affected[].vendor`. Detail varies: Xerox CVE-2024-12510 lists 17 models with fixed versions, and Brother CVE-2024-51978 (issued by Rapid7) lists 605. Konica Minolta and Ricoh records via JPCERT just say "see the vendor's page". |
| **CISA KEV** (vulnerabilities known to be actively exploited) | Whether a CVE is being exploited in the wild | `cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json` → 200, 1.9 MB | Already used in score v2. No printer-firmware entries today. |
| **FIRST EPSS** (exploit prediction score) | Probability a CVE is exploited in the next 30 days | `api.first.org/data/v1/epss?cve=…` → 200 | Daily. Batch queries are supported. |
| **NVD API 2.0** | CVSS when the vendor's record has none; product identifiers (CPE) | `services.nvd.nist.gov/rest/json/cves/2.0` → 200 | Rate-limited. A free API key raises the limit. Use only as a fallback. |
| **HP bulletins API** | All HP bulletins from the last 2 years: ID, title, severity, CVEs, dates, link | `support.hp.com/wcc-services/kaas/us-en/security-bulletins?query=*&sortBy=bulletinUpdateDate&sortOrder=desc&authState=anonymous&template=SecurityBulletins` → 200 JSON, 197 bulletins | Printer bulletins have IDs starting `HPSBPI` (28 today). This is the endpoint behind HP's own page, not a documented API, so it could change without notice. |
| **HP printer RSS** | The same, printers only | `support.hp.com/wcc-widget-services/us-en/rss-feed?category=printers&id=268161584258236861743175748903686` → 200 | Fallback if the JSON endpoint changes. |
| **HP bulletin detail** | Affected models and fixed firmware | `support.hp.com/wcc-services/documents/metadata/us-en/{docId}` (JSON) and `…/documents/content` (HTML body) | The model tables are HTML inside the response, so they need an HP-specific parser. |
| **Xerox** | All bulletins, with a product category on each | RSS: `security.business.xerox.com/documents/bulletins/feed/` → 200. JSON: `security.business.xerox.com/wp-json/wp/v2/...` (WordPress REST API, with a `products` category) | Bulletins are PDFs. Xerox's CVE records are detailed, so they cover most of the model data. |
| **Ricoh** | Advisory list | `ricoh.com/products/security/vulnerabilities/rss` → 200 | Each detail page (`vul?id=ricoh-YYYY-NNNNNN`) is HTML with a model and firmware table. |
| **JVN / JVN iPedia** (JPCERT/CC and Japan's IPA) | Advisories for the Japanese makes, with links to the vendor's notice | `jvndb.jvn.jp/en/rss/jvndb.rdf` → 200; `jvn.jp/en/rss/jvn.rdf` → 200 | Covers Ricoh, Konica Minolta, Sharp, Kyocera, Brother, Epson, Toshiba Tec, Canon and Fujifilm. The MyJVN query API returned 404 on the URLs I tried, so use the feeds. |

### Tier 2: plain HTML pages, a small scraper per vendor

| Vendor | Page | Checked | Notes |
|---|---|---|---|
| Lexmark | `lexmark.com/en_us/solutions/security/lexmark-security-advisories/current-advisories.html` | 200, 57 CVEs on page | Links to one PDF per CVE. Lexmark's own CVE records give a firmware code range (e.g. `CXTLS.240.205`), which is what score v1 already matches on. |
| Konica Minolta | `konicaminolta.com/global-en/security/advisory/index.html` | 200 | Index of `km-YYYY-NNNN` PDFs. |
| Sharp | `global.sharp/corporate/info/product-security/advisory-list/` | 200 | Index of `/advisory-list/YYYY-NNN/` HTML pages. |
| Brother | `support.brother.com/g/s/security/en/` | 200 | Also on JVN. |
| Epson | `epson.com/support/epson-security-notifications` | 200 | Indexed by CVE. |
| Kyocera | `kyoceradocumentsolutions.eu/en/support/security-product-information.html` | 200 | Spread across regional sites. JVN is the more dependable feed. |
| Canon | `canon.ca/en/Contact-Support/Product-Advisories` | 200 | See Tier 3. |
| Fujifilm Business Innovation | `fujifilm.com/fb/company/news/notice` | 200 | Also on JVN and in its own CVE records. |
| Toshiba Tec | Notices at `toshibatec.com/information/YYYYMMDD_NN.html` | Individual pages | No index found. JVN and Toshiba's own CVE records cover it. |
| Zebra | No stable advisory page found | 404 | Covered by CVE records (e.g. CVE-2023-4957). |

### Tier 3: blocks scripts

- **Canon PSIRT** (`psirt.canon`), **Canon USA** and **Canon EMEA** returned **403** to a plain script.
- They need a real browser (headless Chrome), which works but is fragile.
- Plan: rely on Canon's own CVE records plus the Canon Canada page, which does load from a script. Revisit only if we find advisories missing.

### End of support (lifecycle)

There is no shared feed. Each vendor publishes its own way.

| Source | Form |
|---|---|
| UDCA "End of Life" column | Per device, arrives with each upload (already used by score v1/v2) |
| HP security report | HP end-of-support status per device |
| Lexmark service bulletin 25-004, "End of Service life 2025–2032" | PDF table. Separates full firmware support from security-fixes-only support. |
| Xerox end-of-service page, plus the Device and Data Security Reference Guide appendix | HTML and PDF |
| Others | Notices published one at a time |

Plan: keep a `model_lifecycle` table keyed by ModelMaster model key (MM key). Each row gets a date, a source link and a reviewed date. Load it from the Lexmark and Xerox documents first, and fill it out from UDCA end-of-life dates (the most common date seen per model).

## 3. How it fits together

```
fetch (Vercel Cron, daily)          normalize                 map to ModelMaster              score
──────────────────────────          ─────────                 ──────────────────              ─────
CVE List delta ─┐
KEV, EPSS ──────┤
HP API / RSS ───┤  → advisories ───→  advisory_products  ───→  lookup_models() → MM key   ──→ model security
Xerox, Ricoh ───┤     (one row per     (product text as         sure match: linked             (lifecycle +
JVN feeds ──────┤      vendor           published, firmware      unsure: review queue           vulnerability
Tier 2 scrapers ┘      advisory)        fixed, affected range)   (behind login)                 pillars)
```

- **Every fetch run is logged** (source, start, finish, new or changed items, error). The public site shows how fresh each source is.
- **Idempotent.** Each advisory has a key of vendor + vendor ID. A changed advisory gets a new revision. Its history is kept, never overwritten.
- **Writes go only through server-side functions** using a Supabase secret key. The public site reads with the anon key.

## 4. Database (ModelMaster's Supabase, new tables only)

All new tables start with `sec_`. The ModelMaster tables are only read, through the existing `lookup_models`, `model_by_key` and `model_catalog`. The migrations live in this repo under `supabase/migrations/` and are run by hand in the SQL editor, the same way as ReplaceTheBase.

| Table | Purpose |
|---|---|
| `sec_sources` | One row per feed: name, tier, URL, enabled |
| `sec_fetch_runs` | Log of every run: status, counts, error |
| `sec_advisories` | Vendor, vendor ID, title, URL, published/updated dates, severity, worst CVSS, revision, raw JSON, reviewed date |
| `sec_cves` | CVE, CVSS (with version and source), EPSS + date, KEV + date added |
| `sec_advisory_cves` | Advisory ↔ CVE |
| `sec_advisory_products` | Product text as the vendor wrote it, firmware range or fixed version, matched MM key, match confidence, status (auto / confirmed / rejected / pending) |
| `sec_model_lifecycle` | MM key, end-of-support date, type, source URL, reviewed date |
| `sec_model_security` (view) | Per MM key: advisory count, worst open CVSS, KEV/EPSS flags, lifecycle, model-level score |

Row-level security: anon users can read everything except pending review rows. Only signed-in users can write review decisions.

## 5. The app

**Proposed stack: Next.js on Vercel.**
- Server routes are needed for the cron fetchers and for vendor sites that block browser requests (cross-origin rules).
- Public pages render on the server, so they're fast and shareable.
- ReplaceTheBase's scoring code is already plain TypeScript and drops straight in.

**Public (anyone with the link):**
- **Home:** the latest advisories as a feed. Tiles: models with security data, advisories tracked, vendors covered, CVEs, and a "last updated" time for each source.
- **Models:** search all ModelMaster models. The detail page shows basic device info (manufacturer, line, category, channel, specs from the device spec sheets where we have them). It also shows the model-level security score, lifecycle, every advisory with its CVEs, the fixed firmware and the vendor's link.
- **Advisories:** filter by vendor, severity, date, KEV/EPSS.
- **Sources:** each feed and when it last ran successfully. This is the "how much should I trust this" page.
- **Methodology:** the score method, rendered from `SPEC.md` (score v2).

**Behind login (Supabase auth, the same accounts as ModelMaster):**
- **Customer report:**
  - Upload the UDCA usage report, plus the HP security device and vulnerability reports (either or both).
  - The app scores every device with score v2 (lifecycle, vulnerability, patch hygiene, configuration) and builds the customer report: PDF, plus Excel for internal use.
  - The questionnaire is optional and feeds the configuration pillar.
  - **Customer data is processed in memory only and never saved** (the ReplaceTheBase rule).
- **Review queue:** confirm or fix vendor-product → MM key matches and lifecycle rows.

**Model-level score vs device score:**
- The public site can only score what's known about a model: the lifecycle and vulnerability pillars.
- Patch hygiene and configuration need a specific device's firmware and settings, so they appear only in the customer report.

## 6. Build order

1. Scaffold: Next.js, Supabase clients (anon for reads, secret key on the server only), auth, Vercel project.
2. The `sec_` migration. Port the scoring code (score v2 + firmware parsers + bulletins table) from ReplaceTheBase into `src/score/`, with its tests.
3. Tier 1 fetchers: CVE List, KEV, EPSS, HP, Xerox, Ricoh, JVN. Fetch-run log. Vercel Cron.
4. Mapping to MM keys with `lookup_models`, plus the review queue.
5. Public pages: Home, Models + detail, Advisories, Sources.
6. Customer report (behind login): uploads → score v2 → PDF/Excel.
7. Tier 2 scrapers, one vendor at a time. Lifecycle data loads.
8. Later: an LLM-drafted extraction step for PDF-only advisories, if the review queue gets too big.

## 7. Open decisions

1. **Stack:** Next.js (proposed) or Vite + React like ModelMaster plus separate Vercel functions.
2. **Customer data:** in memory only, like ReplaceTheBase? Or save report history? Score v2 section 10 lists the options.
3. **Mapping review:** who confirms vendor-product → model matches? Until then, anything below "sure" stays off the public pages.
4. **Score v2 sign-off items** (k, caps, questionnaire weights): use the v2 draft as-is to start, as you said, and refine later.
