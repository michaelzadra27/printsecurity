-- PrintSecurity · 0004 release date of the fixed firmware
-- Lets the customer report compare a device's firmware date against the fix (HP firmware strings carry a date,
-- the version numbers don't sort across branches). Safe to re-run.

alter table sec_advisory_products add column if not exists fixed_date date;
comment on column sec_advisory_products.fixed_date is 'Release date of fixed_version (latest of the listed fixes), when known';
