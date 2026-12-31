begin;
alter table public.tally_serial_bindings add column if not exists is_extra boolean not null default false;
create unique index if not exists single_extra_serial on public.tally_serial_bindings(user_id) where is_extra and retired_at is null;
create or replace function public.admin_tally_serials(p_user_id uuid,p_extra text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare sn text:=trim(p_extra); r jsonb; primary_sn text; extra_sn text;
begin
 if public.syncora_owner_exempt(auth.uid()) is not true then raise exception 'Not authorized' using errcode='42501'; end if;
 if p_user_id is null then raise exception 'Select a user'; end if;
 if sn is not null then
   if sn !~ '^[1-9][0-9]{0,19}$' then raise exception 'Invalid serial'; end if;
   perform pg_advisory_xact_lock(hashtextextended(sn,272));
 end if;
 perform pg_advisory_xact_lock(hashtextextended(p_user_id::text,273));
 r:=public.subscription_access_for_user(p_user_id);
 select tally_serial into primary_sn from public.tally_serial_bindings where user_id=p_user_id and not is_extra and retired_at is null order by updated_at desc limit 1;
 select tally_serial into extra_sn from public.tally_serial_bindings where user_id=p_user_id and is_extra and retired_at is null;
 if sn is not null then
   if public.syncora_owner_exempt(p_user_id) then raise exception 'This account already has unlimited serials'; end if;
   if (r->>'valid')::boolean is not true then raise exception 'An active subscription or trial is required'; end if;
   if primary_sn is null then raise exception 'Sync the first serial before adding another'; end if;
   if extra_sn is not null then raise exception 'Second serial already assigned'; end if;
   if exists(select from public.tally_serial_bindings where tally_serial=sn) or exists(select from public.user_licenses where tally_serial=sn) then
    raise exception 'Serial already assigned or reserved'; end if;
   insert into public.tally_serial_bindings(tally_serial,user_id,device_id,device_name,is_extra) values(sn,p_user_id,'admin','',true);
   insert into public.activity_logs(user_id,action,entity_type,entity_id,details)
   values(auth.uid(),'extra_tally_serial_assigned','user',p_user_id,jsonb_build_object('serial',sn));
   extra_sn:=sn;
 end if;
 return jsonb_build_object('primary',primary_sn,'extra',extra_sn,'unlimited',public.syncora_owner_exempt(p_user_id));
end $$;
revoke all on function public.admin_tally_serials(uuid,text) from public,anon;
grant execute on function public.admin_tally_serials(uuid,text) to authenticated;
create or replace function public.try_claim_tally_serial(p_tally_serial text,p_device_id text,p_device_name text default null)
returns table(claim_result text,bound_user uuid)
language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); sn text:=trim(p_tally_serial); r jsonb; owner uuid;
begin
 if uid is null then return query select 'no_auth',null::uuid; return; end if;
 if sn is null or sn !~ '^[1-9][0-9]{0,19}$' then return query select 'no_serial',null::uuid; return; end if;
 perform pg_advisory_xact_lock(hashtextextended(sn,272));
 r:=public.subscription_access_for_user(uid);
 if (r->>'valid')::boolean is not true then return query select 'invalid_license',null::uuid; return; end if;
 perform pg_advisory_xact_lock(hashtextextended(uid::text,273));
 if not public.syncora_owner_exempt(uid) and not exists (
   select from public.tally_serial_bindings where user_id=uid and is_extra and retired_at is null and tally_serial=sn
 ) and (
    nullif(r->>'tally_serial_bound','')<>sn or exists (
      select from public.tally_serial_bindings where user_id=uid and retired_at is null and not is_extra and tally_serial<>sn
    )) then return query select 'in_use',null::uuid; return; end if;
 insert into public.tally_serial_bindings as b(tally_serial,user_id,device_id,device_name)
 values(sn,uid,coalesce(nullif(trim(p_device_id),''),'unknown'),coalesce(p_device_name,''))
 on conflict(tally_serial) do update set device_id=excluded.device_id,device_name=excluded.device_name,updated_at=now()
 where b.user_id=uid and b.retired_at is null returning b.user_id into owner;
 if owner=uid then return query select 'owned',uid;
 else return query select 'in_use',null::uuid; end if;
end $$;
revoke execute on function public.try_claim_tally_serial(text,text,text) from public,anon;
grant execute on function public.try_claim_tally_serial(text,text,text) to authenticated;

create or replace function public.transfer_tally_serial(p_license_id uuid,p_new_tally_serial text,p_admin_id uuid,p_reason text default '')
returns jsonb language plpgsql security definer set search_path='' as $$
declare sn text:=trim(p_new_tally_serial); uid uuid;
begin
 if public.syncora_owner_exempt(auth.uid()) is not true or p_admin_id is distinct from auth.uid() then
 raise exception 'Not authorized' using errcode='42501'; end if;
 if sn is null or sn !~ '^[1-9][0-9]{0,19}$' then raise exception 'Invalid serial'; end if;
 perform pg_advisory_xact_lock(hashtextextended(sn,272));
 select user_id into strict uid from public.user_licenses where id=p_license_id for update;
 perform pg_advisory_xact_lock(hashtextextended(uid::text,273));
 insert into public.activity_logs(user_id,action,entity_type,entity_id,details)
 values(p_admin_id,'tally_serial_transferred','license',p_license_id,jsonb_build_object('new_serial',sn,'reason',p_reason,'previous_owner',(select user_id from public.tally_serial_bindings where tally_serial=sn),'new_owner',uid));
 if not public.syncora_owner_exempt(uid) then
   -- Keep replaced serials reserved so signup cannot reset their trial.
   update public.tally_serial_bindings set retired_at=now() where user_id=uid and not is_extra and tally_serial<>sn and retired_at is null;
   update public.user_licenses set tally_serial=sn,updated_at=now() where id=p_license_id;
 end if;

 insert into public.tally_serial_bindings(tally_serial,user_id,device_id,device_name) values(sn,uid,'transfer','')
 on conflict(tally_serial) do update set user_id=excluded.user_id,is_extra=false,retired_at=null,device_id='transfer',device_name='',updated_at=now();
 return jsonb_build_object('success',true,'message','Serial transferred');
end $$;
notify pgrst,'reload schema';
commit;
