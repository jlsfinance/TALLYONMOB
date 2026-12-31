begin;
-- Existing service-managed platform role, independent of company membership.
create or replace function public.is_platform_admin(p_user_id uuid default auth.uid())
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.user_profiles p join auth.users u on u.id=p.id
 where p.id=p_user_id and p.is_admin is true and p.is_active is true
 and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now()))
$$;
create or replace function public.current_platform_admin() returns boolean
language sql stable security definer set search_path='' as $$
 select public.is_platform_admin(auth.uid())
$$;
revoke all on function public.current_platform_admin() from public;
grant execute on function public.current_platform_admin() to anon,authenticated,service_role;
create or replace function public.syncora_owner_exempt(uid uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select public.is_platform_admin(uid)
$$;
create or replace function public.guard_user_profiles_is_admin() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if ((tg_op='INSERT' and new.is_admin is true) or
     (tg_op='UPDATE' and new.is_admin is distinct from old.is_admin))
    and auth.role() is distinct from 'service_role'
    and not (session_user in ('postgres','supabase_admin') and auth.uid() is null and auth.role() is null)
 then raise exception 'Platform roles are managed on the server' using errcode='42501'; end if;
 return new;
end $$;

-- Keep each function's existing business checks and each policy's owner branches.
do $m$
declare f record; definition text; pat text := $re$\(auth\.jwt\(\)\s*->>\s*'email'\)\s+is distinct from '[^']+@[^']+'$re$;
 p record; cond text; chk text;
 policy_pat text := $re$\(\( SELECT \(auth\.jwt\(\) ->> 'email'::text\)\) = '[^']+@[^']+'::text\)|\(\(auth\.jwt\(\) ->> 'email'::text\) = '[^']+@[^']+'::text\)$re$;
begin
 for f in select oid,proname from pg_proc where pronamespace='public'::regnamespace and
   (prosrc ~* pat or proname in ('transfer_tally_serial_impl','get_admin_stats','get_admin_recent_payments','get_admin_dashboard_stats','admin_list_temporary_licenses','admin_payment_users','bind_tally_serial','get_admin_users','update_license_status','assign_license','extend_license')) loop
  definition:=pg_get_functiondef(f.oid);
  definition:=regexp_replace(definition,pat,'not public.current_platform_admin()','gi');
  definition:=regexp_replace(definition,$re$admin_email != '[^']+@[^']+'$re$,'not public.current_platform_admin() or p_admin_id is distinct from auth.uid()','i');
  definition:=regexp_replace(definition,$re$SELECT up\.is_admin\s+FROM public\.user_profiles up\s+WHERE up\.id = auth\.uid\(\)$re$,'SELECT public.current_platform_admin()','gi');
  definition:=regexp_replace(definition,'up.id = auth\.uid\(\) AND up\.is_admin IS TRUE','up.id = auth.uid() AND public.current_platform_admin()','gi');
  if definition<>pg_get_functiondef(f.oid) then execute definition; end if;
 end loop;
 for p in select * from pg_policies where schemaname='public' and concat(qual,with_check) ~ policy_pat loop
  cond:=regexp_replace(p.qual,policy_pat,'(SELECT public.current_platform_admin())','g');
  chk:=regexp_replace(p.with_check,policy_pat,'(SELECT public.current_platform_admin())','g');
  execute format('alter policy %I on public.%I',p.policyname,p.tablename)
    ||coalesce(' using ('||cond||')','')||coalesce(' with check ('||chk||')','');
 end loop;
end $m$;
notify pgrst,'reload schema';
commit;
