begin;
-- Oracle test. Only the verified platform owner has unlimited companies.
create or replace function public.syncora_owner_exempt(uid uuid) returns boolean
language sql stable security definer set search_path='' as $$
select uid='9c198011-a538-4ef1-91d1-ba29e20bf585'::uuid and exists
(select from public.user_profiles where id=uid and is_admin and is_active)
$$;
revoke all on function public.syncora_owner_exempt(uuid) from public,anon,authenticated;
create or replace function public.syncora_company_cap() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if tg_op='UPDATE' and new.owner_id is not distinct from old.owner_id then return new; end if;
 if new.owner_id is null then raise exception 'Company owner required'; end if;
 if public.syncora_owner_exempt(new.owner_id) then return new; end if;
 perform pg_advisory_xact_lock(hashtextextended(new.owner_id::text,271));
 if (select count(*) from public.companies where owner_id=new.owner_id)>3 then
   raise exception 'Company limit reached. Each account can own up to 3 companies.' using errcode='P0001';
 end if;
 return new;
end $$;
drop trigger if exists syncora_company_cap on public.companies;
create trigger syncora_company_cap after insert or update on public.companies
for each row execute function public.syncora_company_cap();

create or replace function public.get_subscription_access() returns jsonb
language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); r jsonb;
begin
 if uid is null then raise exception 'Sign in required' using errcode='42501'; end if;
 r:=public.subscription_access_for_user(uid);
 return r || jsonb_build_object('company_limit',case when public.syncora_owner_exempt(uid) then -1 else 3 end,
 'linked_serials',case when r->>'status'<>'blocked' then
 (select coalesce(jsonb_agg(tally_serial order by updated_at desc),'[]'::jsonb) from public.tally_serial_bindings where user_id=uid) end);
end $$;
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
 if nullif(r->>'tally_serial_bound','')<>sn then return query select 'in_use',null::uuid; return; end if;
 insert into public.tally_serial_bindings as b(tally_serial,user_id,device_id,device_name)
 values(sn,uid,coalesce(nullif(trim(p_device_id),''),'unknown'),coalesce(p_device_name,''))
 on conflict(tally_serial) do update set device_id=excluded.device_id,device_name=excluded.device_name,updated_at=now()
 where b.user_id=uid returning b.user_id into owner;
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
 insert into public.activity_logs(user_id,action,entity_type,entity_id,details)
 values(p_admin_id,'tally_serial_transferred','license',p_license_id,jsonb_build_object('new_serial',sn,'reason',p_reason,'previous_owner',(select user_id from public.tally_serial_bindings where tally_serial=sn),'new_owner',uid));
 update public.user_licenses set tally_serial=sn,updated_at=now() where id=p_license_id;

 insert into public.tally_serial_bindings(tally_serial,user_id,device_id,device_name) values(sn,uid,'transfer','')
 on conflict(tally_serial) do update set user_id=excluded.user_id,device_id='transfer',device_name='',updated_at=now();
 return jsonb_build_object('success',true,'message','Serial transferred');
end $$;
notify pgrst,'reload schema';
commit;
