-- PrintSecurity · 0002 the maker of each affected product
-- One CVE can list products from several makes (CVE-2024-51978 lists Brother, Fujifilm, Toshiba,
-- Ricoh and Konica Minolta units built on Brother engines). Matching must use the product's own
-- make, not the make of whichever advisory the row hangs off. Safe to re-run.

alter table sec_advisory_products add column if not exists product_vendor text;

-- sec_product_models selects p.*, so it and the views built on it are recreated to pick up the column.
drop view if exists sec_model_security, sec_feed, sec_product_models;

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

grant select on sec_product_models, sec_feed, sec_model_security to anon, authenticated;
