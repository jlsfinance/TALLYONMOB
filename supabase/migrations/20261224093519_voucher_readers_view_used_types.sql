-- Match the existing voucher read permission, restricted to types used in visible vouchers.
-- Owner and connector write policies remain unchanged.
create policy voucher_readers_view_used_types
on public.voucher_types for select to authenticated
using (
  public.user_has_company_permission(company_id, 'Vouchers', 'View')
  and exists (
    select 1 from public.vouchers v
    where v.company_id = voucher_types.company_id
      and v.voucher_type = voucher_types.name
      and v.is_deleted is not true
  )
);
