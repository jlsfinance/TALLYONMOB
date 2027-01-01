-- Read-only internal report. Review exclusions before any public use.
-- Counts company files, not distinct legal entities, paying customers or devices.
-- Sales is a conservative count of standard sales types, excluding custom names.
WITH active AS (
  SELECT id,owner_id
  FROM public.companies
  WHERE last_sync_at BETWEEN now() - interval '30 days' AND now()
    AND owner_id IS NOT NULL
    AND name !~* '\m(test|demo|sample|training|sandbox|dummy)\M'
), posted AS (
  SELECT v.company_id, v.master_id, bool_or(lower(trim(v.voucher_type)) IN
    ('sales','sales voucher','sales invoice')) AS sale
  FROM public.vouchers v JOIN active a ON a.id=v.company_id
  WHERE nullif(trim(v.master_id::text),'') IS NOT NULL
    AND v.is_deleted IS NOT TRUE AND v.is_cancelled IS NOT TRUE AND v.is_optional IS NOT TRUE
  GROUP BY v.company_id,v.master_id
)
SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date AS as_of_ist,
  count(DISTINCT a.owner_id) AS active_owner_accounts,
  count(DISTINCT a.id) AS company_files_with_recent_sync,
  count(*) AS posted_vouchers_in_these_files,
  count(*) FILTER (WHERE p.sale) AS standard_sales_vouchers
FROM posted p JOIN active a ON a.id=p.company_id;
