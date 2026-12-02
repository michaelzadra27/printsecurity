-- PrintSecurity · 0001 security schema
-- Lives in ModelMaster's Supabase. Adds sec_* tables and views only; ModelMaster's own tables are
-- read, never written. Run by hand in the Supabase SQL editor. Safe to re-run.
--
-- Models are referenced by their MM key (models.canonical_key, e.g. MM-001767), not by uuid, so a
-- merge in ModelMaster is followed through model_redirects instead of breaking rows here.

-- ── Sources and fetch runs ─────────────────────────────────────────────────
create table if not exists sec_sources (
  id              text primary key,                 -- 'cve-list', 'hp-bulletins', 'xerox-rss', ...
  name            text not null,
  vendor          text,                             -- null for cross-vendor feeds (CVE, KEV, EPSS)
  tier            int  not null default 1,          -- 1 structured feed, 2 HTML page, 3 knowledge file
  url             text,
  enabled         boolean not null default true,
  notes           text,
  last_run_at     timestamptz,
  last_success_at timestamptz,
  last_error      text,
  cursor          jsonb                              -- per-source resume point (e.g. last CVE delta release)
);

create table if not exists sec_fetch_runs (
  id            bigint generated always as identity primary key,
  source_id     text not null references sec_sources(id) on delete cascade,
  started_at    timestamptz not null default now(),
  finished_at   timestamptz,
  status        text not null default 'running' check (status in ('running','ok','partial','error')),
  items_seen    int not null default 0,
  items_new     int not null default 0,
  items_updated int not null default 0,
  error         text,
  note          text
);
alter table sec_fetch_runs add column if not exists note text;
create index if not exists sec_fetch_runs_source_idx on sec_fetch_runs (source_id, started_at desc);

-- ── CVEs (one row per CVE we care about) ───────────────────────────────────
create table if not exists sec_cves (
  cve           text primary key,                   -- CVE-2024-51978
  assigner      text,                               -- CNA short name: hp, Canon, Xerox, Lexmark, jpcert...
  vendor        text,                               -- normalized make (HP, Canon, Brother...)
  title         text,
  description   text,
  published_at  timestamptz,
  updated_at    timestamptz,
  cvss          numeric(3,1),
  cvss_version  text,
  cvss_vector   text,
  severity      text check (severity in ('Critical','High','Medium','Low','None')),
  affected      jsonb,                              -- the CNA record's affected[] (vendor/product/versions)
  refs          text[],
  kev           boolean not null default false,
  kev_added     date,
  epss          numeric(6,5),
  epss_percentile numeric(6,5),
  epss_date     date,
  fetched_at    timestamptz not null default now()
);
create index if not exists sec_cves_vendor_idx on sec_cves (vendor, published_at desc);

-- ── Vendor advisories (bulletins) ──────────────────────────────────────────
create table if not exists sec_advisories (
  id            uuid primary key default gen_random_uuid(),
  source_id     text references sec_sources(id),
  vendor        text not null,                      -- normalized make
  vendor_id     text not null,                      -- HPSBPI04152, XRX26-018, ricoh-2026-000005, km-2025-0004, CVE-... for CVE-only
  title         text not null,
  url           text,
  summary       text,
  published_at  timestamptz,
  vendor_updated_at timestamptz,
  severity      text check (severity in ('Critical','High','Medium','Low','None')),
  cvss          numeric(3,1),                       -- worst CVSS across its CVEs
  cves          text[] not null default '{}',
  products_text text,                               -- affected products as the vendor summarizes them
  content_hash  text,                               -- change detection
  revision      int not null default 1,
  raw           jsonb,
  first_seen_at timestamptz not null default now(),
  last_seen_at  timestamptz not null default now(),
  reviewed_at   timestamptz,                        -- set when a person (or a knowledge file) confirmed the product list
  unique (vendor, vendor_id)
);
create index if not exists sec_advisories_published_idx on sec_advisories (published_at desc);
create index if not exists sec_advisories_cves_idx on sec_advisories using gin (cves);

-- ── Advisory → model (the mapping the review queue works on) ───────────────
create table if not exists sec_advisory_products (
  id               uuid primary key default gen_random_uuid(),
  advisory_id      uuid not null references sec_advisories(id) on delete cascade,
  product_text     text not null,                  -- as published: "imageRUNNER ADVANCE DX C5840i"
  model_key        text,                           -- MM-######, null until matched
  match_confidence numeric(4,3),
  match_method     text,                           -- lookup_models method, or 'human'
  status           text not null default 'pending' check (status in ('auto','pending','confirmed','rejected')),
  affected_versions text,                          -- "≤ CXTLS.240.205", "all", "see vendor"
  fixed_version    text,                           -- first fixed firmware, when published
  firmware_rule    jsonb,                          -- machine-checkable rule for the customer report (parser + bounds)
  provenance       text not null default 'feed' check (provenance in ('feed','parser','llm','human')),
  knowledge_file   text,                           -- knowledge/advisories/... when loaded from the repo
  created_at       timestamptz not null default now(),
  reviewed_at      timestamptz,
  reviewed_by      uuid,
  unique (advisory_id, product_text)
);
create index if not exists sec_advisory_products_model_idx on sec_advisory_products (model_key);
create index if not exists sec_advisory_products_status_idx on sec_advisory_products (status);

-- ── Lifecycle (end of support) per model ───────────────────────────────────
create table if not exists sec_model_lifecycle (
  id            uuid primary key default gen_random_uuid(),
  model_key     text not null,
  kind          text not null check (kind in ('end_of_firmware','end_of_security_fixes','end_of_service','discontinued')),
  date          date not null,
  source_url    text,
  provenance    text not null default 'human' check (provenance in ('feed','parser','llm','human','udca')),
  note          text,
  knowledge_file text,
  reviewed_at   timestamptz,
  unique (model_key, kind, source_url)
);
create index if not exists sec_model_lifecycle_model_idx on sec_model_lifecycle (model_key);

-- ── Views ──────────────────────────────────────────────────────────────────
-- A stored MM key that ModelMaster later merged still resolves (resolve_key follows model_redirects).
-- models / model_redirects are authenticated-only in ModelMaster, so anon reads go through this narrow
-- security-definer helper instead of opening those tables.
create or replace function sec_live_key(p_key text)
returns text language sql stable security definer set search_path = public as $$
  select r.canonical_key from resolve_key(upper(trim(p_key))) r limit 1
$$;
grant execute on function sec_live_key(text) to anon, authenticated;

create or replace view sec_product_models as
select p.*, sec_live_key(p.model_key) as live_key
from sec_advisory_products p
where p.status in ('auto','confirmed');

-- Latest advisories with how many models we mapped: the home page feed.
create or replace view sec_feed as
select a.id, a.vendor, a.vendor_id, a.title, a.url, a.published_at, a.vendor_updated_at, a.severity, a.cvss,
       a.cves, a.first_seen_at, a.last_seen_at, a.source_id,
       (select count(distinct pm.live_key) from sec_product_models pm where pm.advisory_id = a.id) as models_mapped,
       exists (select 1 from sec_cves c where c.cve = any(a.cves) and c.kev) as kev,
       (select max(c.epss) from sec_cves c where c.cve = any(a.cves)) as max_epss
from sec_advisories a;

-- One row per model with any security data: the model search and the model score.
create or replace view sec_model_security as
with adv as (
  select pm.live_key as model_key, a.id, a.severity, a.cvss, a.cves, a.published_at
  from sec_product_models pm join sec_advisories a on a.id = pm.advisory_id
  where pm.live_key is not null
),
cv as (
  select adv.model_key, bool_or(c.kev) as kev, max(c.epss) as max_epss
  from adv join sec_cves c on c.cve = any(adv.cves)
  group by adv.model_key
),
lc as (
  select coalesce(sec_live_key(model_key), model_key) as model_key,
         min(date) filter (where kind in ('end_of_firmware','end_of_security_fixes')) as end_of_support
  from sec_model_lifecycle group by 1
)
select k.model_key,
       count(distinct adv.id)                              as advisories,
       max(adv.cvss)                                       as worst_cvss,
       max(adv.published_at)                               as latest_advisory_at,
       coalesce(cv.kev, false)                             as kev,
       cv.max_epss,
       lc.end_of_support
from (select model_key from adv union select model_key from lc) k
left join adv on adv.model_key = k.model_key
left join cv  on cv.model_key  = k.model_key
left join lc  on lc.model_key  = k.model_key
group by k.model_key, cv.kev, cv.max_epss, lc.end_of_support;

-- Views run with the caller's rights so the RLS below applies to them.
alter view sec_product_models set (security_invoker = true);
alter view sec_feed set (security_invoker = true);
alter view sec_model_security set (security_invoker = true);

-- ── Row-level security ─────────────────────────────────────────────────────
-- Public (anon) reads everything except mappings still pending or rejected. Signed-in users can
-- read the queue and record review decisions. The fetchers use the secret key (bypasses RLS).
do $$
declare t text;
begin
  foreach t in array array['sec_sources','sec_fetch_runs','sec_cves','sec_advisories','sec_advisory_products','sec_model_lifecycle']
  loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists "public read" on %I', t);
    execute format('drop policy if exists "signed-in read" on %I', t);
  end loop;
end $$;

create policy "public read" on sec_sources          for select to anon, authenticated using (true);
create policy "public read" on sec_fetch_runs       for select to anon, authenticated using (true);
create policy "public read" on sec_cves             for select to anon, authenticated using (true);
create policy "public read" on sec_advisories       for select to anon, authenticated using (true);
create policy "public read" on sec_model_lifecycle  for select to anon, authenticated using (true);
create policy "public read" on sec_advisory_products for select to anon using (status in ('auto','confirmed'));
create policy "signed-in read" on sec_advisory_products for select to authenticated using (true);

drop policy if exists "signed-in review" on sec_advisory_products;
create policy "signed-in review" on sec_advisory_products for update to authenticated using (true) with check (true);

grant select on sec_sources, sec_fetch_runs, sec_cves, sec_advisories, sec_advisory_products,
                 sec_model_lifecycle, sec_product_models, sec_feed, sec_model_security to anon, authenticated;
grant update on sec_advisory_products to authenticated;

-- ── Seed the source list ───────────────────────────────────────────────────
insert into sec_sources (id, name, vendor, tier, url, notes) values
  ('cve-list',      'CVE List (cvelistV5 daily delta)', null,     1, 'https://github.com/CVEProject/cvelistV5', 'Official CVE records; HP, Canon, Xerox, Lexmark, Fujifilm BI, Toshiba and JPCERT publish their own'),
  ('cisa-kev',      'CISA Known Exploited Vulnerabilities', null, 1, 'https://www.cisa.gov/known-exploited-vulnerabilities-catalog', null),
  ('first-epss',    'FIRST EPSS', null,                        1, 'https://www.first.org/epss/', 'Probability of exploitation in the next 30 days'),
  ('hp-bulletins',  'HP security bulletins', 'HP',             1, 'https://support.hp.com/us-en/security-bulletins', 'Printer bulletins (HPSBPI) only'),
  ('xerox-rss',     'Xerox security bulletins', 'Xerox',       1, 'https://security.business.xerox.com/documents/bulletins/', null),
  ('ricoh-rss',     'Ricoh vulnerability information', 'Ricoh', 1, 'https://www.ricoh.com/products/security/vulnerabilities', null),
  ('jvn',           'JVN iPedia (JPCERT/CC, IPA)', null,      1, 'https://jvndb.jvn.jp/en/', 'Japanese makes: Ricoh, Konica Minolta, Sharp, Kyocera, Brother, Epson, Toshiba Tec, Canon, Fujifilm'),
  ('model-mapping', 'Match products to ModelMaster models', null, 1, null, 'lookup_models(); sure matches go live, the rest wait for review'),
  ('knowledge',     'Reviewed knowledge files', null,          3, null, 'Model and firmware lists extracted from vendor PDFs and pages, reviewed in git')
on conflict (id) do update set name = excluded.name, vendor = excluded.vendor, tier = excluded.tier, url = excluded.url, notes = excluded.notes;
