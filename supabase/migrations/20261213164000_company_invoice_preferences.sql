create table public.company_invoice_preferences (
    company_id text not null references public.companies(id) on delete cascade,
    document_kind text not null check (document_kind in ('invoice', 'voucher')),
    style text not null check (length(style) between 1 and 64),
    hidden text[] not null default '{}' check (cardinality(hidden) <= 128 and octet_length(array_to_string(hidden, ',')) <= 4096),
    primary key (company_id, document_kind)
);
alter table public.company_invoice_preferences enable row level security;
revoke all on public.company_invoice_preferences from public, anon, authenticated;
grant select, insert, update on public.company_invoice_preferences to authenticated;
create policy read_pdf_defaults on public.company_invoice_preferences for select to authenticated
using (public.user_has_company_permission(company_id, 'Vouchers', 'View')
    or public.user_has_company_permission(company_id, 'Billing', 'View')
    or public.user_has_company_permission(company_id, 'Billing', 'Manage'));
create policy create_pdf_defaults on public.company_invoice_preferences for insert to authenticated
with check (public.user_has_company_permission(company_id, 'Billing', 'Manage'));
create policy edit_pdf_defaults on public.company_invoice_preferences for update to authenticated
using (public.user_has_company_permission(company_id, 'Billing', 'Manage'))
with check (public.user_has_company_permission(company_id, 'Billing', 'Manage'));
