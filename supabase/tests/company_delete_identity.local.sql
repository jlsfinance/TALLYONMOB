-- Disposable local database only. No external data.
BEGIN;
CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE user_profiles(id uuid primary key, is_admin boolean);
INSERT INTO user_profiles SELECT gen_random_uuid(),i=1 FROM generate_series(1,3) i;
CREATE FUNCTION public.is_platform_admin(uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT is_admin FROM user_profiles WHERE id=$1 $$;
CREATE FUNCTION public.subscription_access_for_user(uuid) RETURNS jsonb LANGUAGE sql AS $$ SELECT '{"valid":true}'::jsonb $$;
CREATE FUNCTION public.has_subscription_access() RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
CREATE TABLE companies(id text primary key,name text,owner_id uuid,user_id uuid);
CREATE TABLE company_identities(supabase_company_id text REFERENCES companies(id) ON DELETE RESTRICT,owner_id uuid,tally_guid text,source_id text);
CREATE TABLE vouchers(id text primary key,company_id text references companies(id));
CREATE TABLE voucher_stock_entries(company_id text, voucher_id text references vouchers(id));
CREATE TABLE sync_history(company_id uuid);
CREATE TABLE ledgers(company_id text);
CREATE TABLE company_users(company_id text);

\ir ../migrations/20270101094500_delete_company_identity.sql
do $test$
declare 
 a uuid; b uuid; other uuid; x text:=gen_random_uuid()::text; y text:=gen_random_uuid()::text;
begin
 select id into strict a from public.user_profiles where is_admin and public.is_platform_admin(id) and (public.subscription_access_for_user(id)->>'valid')::boolean limit 1;
 select id into strict b from public.user_profiles where not public.is_platform_admin(id) limit 1;
 select id into strict other from public.user_profiles where not public.is_platform_admin(id) and id<>b limit 1;
 perform set_config('request.jwt.claim.sub',b::text,true);
 insert into public.companies(id,name,owner_id,user_id) values (x,'QA isolated '||x,b,b),(y,'QA isolated '||y,b,b);
 insert into public.company_identities(supabase_company_id,owner_id,tally_guid,source_id) values(x,b,x,x),(y,b,y,y);
 insert into vouchers values(x,x),(y,y);
 insert into voucher_stock_entries values(x,x),(y,y);
 insert into sync_history values(x::uuid),(y::uuid);
 insert into ledgers values(x),(y);
 insert into company_users values(x),(y);
 perform set_config('request.jwt.claim.sub',other::text,true);
 begin
  perform public.delete_company_data(x);
  raise exception 'unrelated user allowed';
 exception when insufficient_privilege then null; end;
 if not exists(select 1 from public.company_identities where supabase_company_id=x) then raise exception 'denied operation changed identity';end if;
 perform set_config('request.jwt.claim.sub',b::text,true);
 if not public.delete_company_data(x) then raise exception 'delete returned false'; end if;
 if exists(select 1 from public.company_identities where supabase_company_id=x) or not exists(select 1 from public.company_identities where supabase_company_id=y) then raise exception 'owner isolation';end if;
 if (select count(*) from vouchers where company_id=y)<>1 or (select count(*) from voucher_stock_entries where company_id=y)<>1 or exists(select 1 from ledgers where company_id=x) then raise exception 'unrelated records';end if;
 perform set_config('request.jwt.claim.sub',a::text,true);
 if not public.delete_company_data(y) then raise exception 'delete returned false'; end if;
 if exists(select 1 from public.company_identities where supabase_company_id=y) or exists(select 1 from public.companies where id in(x,y)) then raise exception 'admin cleanup';end if;
 if exists(select 1 from vouchers union all select 1 from voucher_stock_entries union all select 1 from sync_history union all select 1 from ledgers union all select 1 from company_users) then raise exception 'remaining company data';end if;
end $test$;select 'owner, admin, unauthorized, isolation passed' result;
ROLLBACK;

