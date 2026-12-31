begin;
grant select,insert,update(phone,verified_at) on syncora_private.whatsapp_links to postgres;
revoke execute on function public.rbac_invite_member(text[],text,text,text),public.rbac_resend_invitation(uuid) from public,authenticated,anon;
create table if not exists syncora_private.phone_invites(
 id uuid primary key default gen_random_uuid(),company_id text not null references public.companies(id) on delete cascade,
 inviter uuid not null references auth.users(id) on delete cascade,phone text not null,staff_role text not null,staff_name text,
 created_at timestamptz not null default now(),status text not null default 'queued');
alter table syncora_private.phone_invites enable row level security;
revoke all on syncora_private.phone_invites from public,anon,authenticated;
create or replace function public.oracle_staff(p_action text,p_company text default null,p_phone text default null,p_role text default null,p_name text default null,p_id uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); v syncora_private.phone_invites; n text; r jsonb;
begin
 if p_action='preview' and auth.role()='service_role' then
 select jsonb_build_object('company',c.name,'role',i.staff_role,
  'inviter',case when nullif(trim(p.full_name),'') is null or p.full_name like '%@%' then 'Company manager' else left(p.full_name,70) end,
  'last',right(i.phone,4)) into r
 from syncora_private.phone_invites i join public.companies c on c.id=i.company_id
 join public.user_profiles p on p.id=i.inviter
 where i.id=p_id and i.status='sent' and i.created_at>now()-interval '2 days'
 and public.user_has_company_permission(i.company_id,'Settings','Manage Users',i.inviter) is true;
 return r;
 end if;
 if p_action in ('sent','failed') and auth.role()='service_role' then
 update syncora_private.phone_invites set status=p_action where id=p_id and status='queued'; return 'true'; end if;
 if p_action='send' then
 if auth.role() is distinct from 'service_role' then raise exception 'Server only';end if;
 u:=p_id;
 end if;
 if u is null then raise exception 'Login required';end if;
 if p_action in ('send','list','cancel') then
 if public.user_has_company_permission(p_company,'Settings','Manage Users',u) is not true then raise exception 'Manage Users required';end if;
 if p_action='list' then select jsonb_agg(jsonb_build_object('id',id,'phone',phone,'role',staff_role,'status',status)) into r from syncora_private.phone_invites where company_id=p_company and status in ('sent','queued','failed') and created_at>now()-interval '2 days';return coalesce(r,'[]');end if;
 if p_action='cancel' then update syncora_private.phone_invites set status='cancelled' where id=p_id and company_id=p_company and status in ('sent','queued','failed');return 'true';end if;
 if not exists(select 1 from public.companies where id=p_company) or p_phone is null or p_phone !~ '^91[6-9][0-9]{9}$' or p_role is null or p_role in ('admin','owner','super_admin','platform_admin') or not exists(select 1 from public.user_roles where name=p_role and regexp_replace(lower(trim(name)),'[[:space:]-]+','_','g') not in ('admin','super_admin','owner','platform_admin')) then raise exception 'Check mobile number and staff role';end if;
 perform pg_advisory_xact_lock(hashtext('staff:'||u::text));
 perform pg_advisory_xact_lock(hashtext('phone:'||p_phone));
 if exists(select 1 from syncora_private.phone_invites where phone=p_phone and created_at>now()-interval '1 minute') or (select count(*) from syncora_private.phone_invites where inviter=u and created_at>now()-interval '1 hour')>=10 then raise exception 'Please wait before inviting again';end if;
 update syncora_private.phone_invites set status='cancelled' where phone=p_phone and company_id=p_company and status in ('sent','queued','failed');
 insert into syncora_private.phone_invites(company_id,inviter,phone,staff_role,staff_name) values(p_company,u,p_phone,p_role,left(p_name,100)) returning * into v;
 return jsonb_build_object('id',v.id);
 end if;
 select substring(phone from 2) into n from syncora_private.whatsapp_links where user_id=u and verified_at is not null;
 if n is null then select phone into n from public.whatsapp_identities where user_id=u;end if;
 if n is null or exists(select 1 from syncora_private.whatsapp_links where phone='+'||n and user_id<>u) or exists(select 1 from public.whatsapp_identities where phone=n and user_id<>u) then
 if p_action='pending' then return '[]';end if;
 raise exception 'Verified WhatsApp number required' using errcode='42501';
 end if;
 if p_action='pending' then select jsonb_agg(jsonb_build_object('id',i.id,'company',c.name,'role',i.staff_role)) into r from syncora_private.phone_invites i join public.companies c on c.id=i.company_id where i.id=p_id and i.phone=n and i.status='sent' and i.created_at>now()-interval '2 days';return coalesce(r,'[]');end if;
 select * into strict v from syncora_private.phone_invites where id=p_id and phone=n and status='sent' and created_at>now()-interval '2 days' for update;
 if p_action='decline' then update syncora_private.phone_invites set status='declined' where id=v.id;return 'true';end if;
 if p_action is distinct from 'accept' or public.user_has_company_permission(v.company_id,'Settings','Manage Users',v.inviter) is not true or not exists(select 1 from public.user_roles where name=v.staff_role and lower(trim(name)) not in ('admin','super_admin','owner','platform_admin')) then raise exception 'Invitation no longer valid';end if;
 insert into public.company_users(company_id,user_id,role,status,can_sync,invited_by) values(v.company_id,u,v.staff_role,'active',false,v.inviter);
 update syncora_private.phone_invites set status='accepted' where id=v.id;
 perform public._write_rbac_audit_log(v.company_id,'staff_accepted','rbac',u::text,'WhatsApp',jsonb_build_object('role',v.staff_role));
 return 'true';
end $$;
revoke all on function public.oracle_staff(text,text,text,text,text,uuid) from public,anon;
grant execute on function public.oracle_staff(text,text,text,text,text,uuid) to authenticated,service_role;
notify pgrst,'reload schema';
commit;
