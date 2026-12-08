-- PrintSecurity · 0005 vendor advisory indexes and coverage
-- What each vendor says it has published (scraped daily from their advisory list pages), so we can
-- measure what we've loaded against it. Safe to re-run.

create table if not exists sec_vendor_index (
  vendor          text not null,                   -- normalized make
  ref             text not null,                   -- vendor's own id: km-2025-0004, CPA2026-003, CVE-2025-1127, faq00100878_000
  title           text not null,
  url             text not null,
  published_at    date,
  cves            text[] not null default '{}',
  kind            text not null default 'device' check (kind in ('device','software','unclear')),
  detail_checked  boolean not null default false,  -- detail page read once for CVE ids
  first_seen_at   timestamptz not null default now(),
  last_seen_at    timestamptz not null default now(),
  primary key (vendor, ref)
);
create index if not exists sec_vendor_index_cves_idx on sec_vendor_index using gin (cves);

-- Vendor advisory ids a knowledge file covers when it attaches to another record (e.g. km-2025-0004 on a JVN entry).
alter table sec_advisories add column if not exists vendor_refs text[] not null default '{}';

alter table sec_vendor_index enable row level security;
drop policy if exists "public read" on sec_vendor_index;
create policy "public read" on sec_vendor_index for select to anon, authenticated using (true);
grant select on sec_vendor_index to anon, authenticated;

insert into sec_sources (id, name, vendor, tier, url, notes) values
  ('vendor-index', 'Vendor advisory indexes', null, 2, null,
   'Advisory list pages for Konica Minolta, Canon, Lexmark, Kyocera, Sharp, Toshiba and Brother: the yardstick for coverage')
on conflict (id) do nothing;
