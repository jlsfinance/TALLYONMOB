-- Restrict direct Data API access without changing service-role access.
begin;

alter table public.company_payment_settings enable row level security;
drop policy if exists "Allow all for company_payment_settings" on public.company_payment_settings;
revoke all on table public.company_payment_settings from public, anon, authenticated;
grant select, insert, update, delete on table public.company_payment_settings to authenticated;

create policy company_payment_settings_billing_select
    on public.company_payment_settings for select to authenticated
    using (
        public.user_has_company_permission(company_id::text, 'Billing', 'View')
        or public.user_has_company_permission(company_id::text, 'Billing', 'Manage')
    );

create policy company_payment_settings_billing_manage
    on public.company_payment_settings for all to authenticated
    using (public.user_has_company_permission(company_id::text, 'Billing', 'Manage'))
    with check (public.user_has_company_permission(company_id::text, 'Billing', 'Manage'));

alter table public.user_activity_logs enable row level security;
drop policy if exists auth_all_activity_logs on public.user_activity_logs;
revoke all on table public.user_activity_logs from public, anon, authenticated;
grant select, insert on table public.user_activity_logs to authenticated;

create policy user_activity_logs_insert_own
    on public.user_activity_logs for insert to authenticated
    with check (
        user_id = (select auth.uid())
        and (company_id is null or public.sync_user_can_access_company(company_id))
    );

create policy user_activity_logs_platform_admin_select
    on public.user_activity_logs for select to authenticated
    using ((select public.is_platform_admin(auth.uid())));

alter table public.device_tokens enable row level security;
drop policy if exists "anon_insert device_tokens" on public.device_tokens;
drop policy if exists "auth_all device_tokens" on public.device_tokens;
drop policy if exists device_tokens_own_select on public.device_tokens;
drop policy if exists device_tokens_own_modify on public.device_tokens;
revoke all on table public.device_tokens from public, anon, authenticated;
grant select, insert, update, delete on table public.device_tokens to authenticated;

create policy device_tokens_select_own
    on public.device_tokens for select to authenticated
    using (user_id = (select auth.uid()));

create policy device_tokens_insert_own_company
    on public.device_tokens for insert to authenticated
    with check (
        user_id = (select auth.uid())
        and public.sync_user_can_access_company(company_id)
    );

create policy device_tokens_update_own_company
    on public.device_tokens for update to authenticated
    using (user_id = (select auth.uid()))
    with check (
        user_id = (select auth.uid())
        and public.sync_user_can_access_company(company_id)
    );

create policy device_tokens_delete_own
    on public.device_tokens for delete to authenticated
    using (user_id = (select auth.uid()));

commit;
