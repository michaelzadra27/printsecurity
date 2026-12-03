-- PrintSecurity · 0003 lifecycle from ModelMaster (UDCA End of Life)
-- End of support for the score = the vendor's end of firmware / security fixes when we have it,
-- else the end-of-service date (UDCA "End of Life"). Also says which one was used. Safe to re-run.

insert into sec_sources (id, name, vendor, tier, url, notes) values
  ('modelmaster-lifecycle', 'Lifecycle dates from ModelMaster', null, 1, null, 'UDCA End of Life (UsageReport import) and discontinued dates from device specs')
on conflict (id) do update set name = excluded.name, tier = excluded.tier, notes = excluded.notes;

drop view if exists sec_model_security;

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
         min(date) filter (where kind in ('end_of_firmware','end_of_security_fixes')) as vendor_eos,
         min(date) filter (where kind = 'end_of_service') as service_eos
  from sec_model_lifecycle group by 1
)
select k.model_key,
       count(distinct adv.id)                              as advisories,
       max(adv.cvss)                                       as worst_cvss,
       max(adv.published_at)                               as latest_advisory_at,
       coalesce(cv.kev, false)                             as kev,
       cv.max_epss,
       coalesce(lc.vendor_eos, lc.service_eos)             as end_of_support,
       case when lc.vendor_eos is not null then 'vendor'
            when lc.service_eos is not null then 'end_of_service' end as end_of_support_basis
from (select model_key from adv union select model_key from lc) k
left join adv on adv.model_key = k.model_key
left join cv  on cv.model_key  = k.model_key
left join lc  on lc.model_key  = k.model_key
group by k.model_key, cv.kev, cv.max_epss, lc.vendor_eos, lc.service_eos;

alter view sec_model_security set (security_invoker = true);
grant select on sec_model_security to anon, authenticated;
