# Knowledge files

Some vendors publish the model and firmware list only inside a PDF, or as "see the vendor's page". The
daily fetchers record that those advisories exist, but can't say which models they affect. The files
here fill that gap.

Once a month or once a quarter, Claude (in a Claude Code session) reads those PDFs and pages and writes
one JSON file per advisory. Someone reviews the file in git like any other change, and
`npm run knowledge:load` pushes the reviewed files into Supabase.

**Why git instead of writing straight to the database:**

- Every extracted model and firmware line can be checked against its source before it goes live, and git keeps the history of who approved what.
- A bad extraction is a revert, not a database cleanup.
- Re-running is cheap. The `source_sha256` field shows whether the PDF changed since the last extraction, so unchanged advisories are skipped.
- No API key or LLM runs in production. The site and the daily fetch stay pure code.

## Layout

```
knowledge/
  advisories/<vendor-slug>/<vendor_id>.json   one advisory, e.g. advisories/konica-minolta/km-2025-0004.json
  lifecycle/<vendor-slug>.json                end-of-support dates from vendor notices
```

## Advisory file

```json
{
  "vendor": "Konica Minolta",
  "vendor_id": "km-2025-0004",
  "title": "Multiple vulnerabilities in bizhub series",
  "url": "https://www.konicaminolta.com/global-en/security/advisory/pdf/km-2025-0004.pdf",
  "published": "2025-07-14",
  "cves": ["CVE-2025-54777"],
  "source_sha256": "…",
  "extracted": { "by": "llm", "model": "claude-opus-5-5", "at": "2026-12-02" },
  "reviewed": { "by": "initials", "at": "2026-12-03" },
  "products": [
    { "product": "bizhub C450i", "model_key": "MM-000123", "affected": "< GC7-30", "fixed": "GC7-30" }
  ],
  "notes": ""
}
```

- `reviewed` stays `null` until a person has checked the file. The loader skips files that aren't reviewed.
- `model_key` is filled in at extraction time with ModelMaster's `lookup_models`. It's left empty when the match isn't sure.
  - Products with a key load as **confirmed**.
  - Products without one load as **pending** and go to the review queue.
- `affected` and `fixed` are copied as the vendor writes them.
- **`fixed` formats the report can compare** against UDCA firmware (`src/report/firmware.ts`). A device only compares against a fix on its own firmware line. Anything else counts as "Verify firmware", never as fixed.

  | Vendor | `fixed` format | Example |
  |---|---|---|
  | HP | build code or date | `SHMNTOXXXN002.2626A.00`, `20200612` |
  | Lexmark | firmware code | `CXTLS.240.206` |
  | Canon | major.minor | `V43.06` |
  | Konica Minolta | build-revision, `or` between branches | `GC2-RE or G00-S7` |
  | Brother | letters or numbers | `Ver.ZC`, `Ver.1.17` |
  | Xerox VersaLink/Phaser/WorkCentre | System version | `System 37.82.71` |
  | Sharp | first two bundle groups | `06.16` |
  | Zebra | Link-OS version | `Link-OS 7.3` |

  Leave `fixed` out when the vendor has no fix or the UDCA can't show the fixed component. Examples: Ricoh's Web Support component, Brother's default-password issue, Xerox's mitigation-only XRX26-018.
- `vendor_refs` lists the vendor's own advisory ids the file covers (`km-2025-0004`, `CPA2026-003`, a Brother `faq…` id). The Coverage page uses them to match the vendor's advisory list to this file when the record itself is a JVN or CVE entry.
- **What to write next:** `/coverage` (or `npm run coverage`) lists every advisory on a vendor's own list that has no model list yet. The daily `vendor-index` step re-reads those lists, so a new vendor advisory shows up there as a gap.
- A file whose `vendor_id` matches an advisory a feed already loaded (a JVN or CVE record, a Xerox bulletin) adds products to that record instead of creating a second one.

## Lifecycle file

```json
[
  { "product": "CX725", "model_key": "MM-000456", "kind": "end_of_firmware", "date": "2029-12-31",
    "source_url": "https://support.lexmark.com/…/25-004-End-of-Service-life-2025-2032_EN.pdf" }
]
```

`kind` is one of `end_of_firmware`, `end_of_security_fixes`, `end_of_service`, `discontinued`.
