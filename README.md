# Print Security

Part of the 2027 security initiative. This is a public hub for printer and MFP security: the latest
vendor advisories, model search with each model's security record, and the sources behind them. The
customer assessment (UDCA + HP security reports → customer report) sits behind sign-in. It isn't built yet.

- Research and plan: [docs/data-sources-and-plan.md](docs/data-sources-and-plan.md)
- Reviewed LLM extractions: [knowledge/README.md](knowledge/README.md)

## How it works

- **Database:** ModelMaster's Supabase project.
  - This app adds `sec_*` tables and views ([supabase/migrations](supabase/migrations)), run by hand in the SQL editor.
  - It only reads ModelMaster's own tables (`model_catalog`, `model_by_key`, `lookup_models`).
- **Daily fetch** ([src/fetchers](src/fetchers)): plain code, no LLM. Vercel Cron calls `/api/cron/fetch` at 09:00 UTC. The feeds, in order:
  1. HP bulletins API
  2. Xerox bulletin library
  3. Ricoh RSS
  4. JVN iPedia
  5. CVE List daily deltas
  6. CISA KEV
  7. FIRST EPSS
  8. Model matching through `lookup_models`. Sure matches go live; the rest wait for review.
- **Public pages:** Latest, Models (+ detail), Advisories, Sources, How we score. They read with the anon key, and row-level security hides unconfirmed matches.
- **Model score** ([src/score/model.ts](src/score/model.ts)): lifecycle + vulnerability pillars from ReplaceTheBase's score v2. Customer data is never stored.

## Run

```
npm install
cp .env.example .env.local        # SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SECRET_KEY, CRON_SECRET
npm run dev                        # http://127.0.0.1:3020
npm run fetch -- --dry             # try every feed into memory, no database
npm run fetch -- --backfill        # first load: JVN since 2018, Xerox library, NVD keyword search
npm run fetch                      # what the daily cron runs
npm run knowledge:load             # load reviewed knowledge files
npm test && npm run typecheck
```
