-- Follows the existing Billing View / Manage policies. No anonymous access.
begin;
alter table public.company_payment_settings
    add column if not exists bank_name text,
    add column if not exists account_number text,
    add column if not exists ifsc_code text,
    add column if not exists bank_branch text,
    add column if not exists qr_enabled boolean not null default true;
alter table public.company_payment_settings enable row level security;
drop policy if exists "Allow all for company_payment_settings" on public.company_payment_settings;
revoke all on public.company_payment_settings from public, anon;
commit;
