create table public.invoice_field_preferences (
    user_id uuid not null references auth.users(id) on delete cascade,
    company_id text not null references public.companies(id) on delete cascade,
    hidden text[] not null default '{}' check (cardinality(hidden) <= 512),
    primary key (user_id, company_id)
);
alter table public.invoice_field_preferences enable row level security;
revoke all on public.invoice_field_preferences from public, anon, authenticated;
grant select, insert, update on public.invoice_field_preferences to authenticated;
create policy own_invoice_fields on public.invoice_field_preferences
for all to authenticated
using (user_id = (select auth.uid()) and public.sync_user_can_access_company(company_id))
with check (user_id = (select auth.uid()) and public.sync_user_can_access_company(company_id));
notify pgrst, 'reload schema';
