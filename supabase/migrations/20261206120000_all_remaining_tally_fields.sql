ALTER TABLE public.companies
  ADD COLUMN IF NOT EXISTS tally_company_details jsonb;

ALTER TABLE public.vouchers
  ADD COLUMN IF NOT EXISTS is_optional boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS is_post_dated boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS effective_date date;

NOTIFY pgrst, 'reload schema';
