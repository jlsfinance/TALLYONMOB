begin;
create table public.platform_role_challenges(
 actor uuid primary key, target uuid not null, granting boolean not null, phone text not null,
 digest text, sent timestamptz not null, attempts int not null default 0,
 window_start timestamptz not null, sends int not null
);
create table public.platform_role_events(
 id uuid primary key default gen_random_uuid(), actor uuid not null, target uuid not null,
 granted boolean not null, happened_at timestamptz not null default now()
);
alter table public.platform_role_challenges enable row level security;
alter table public.platform_role_events enable row level security;
revoke all on public.platform_role_challenges,public.platform_role_events from public,anon,authenticated;
create or replace function public.platform_role_console(p_actor uuid,p_action text,p_target uuid default null,
 p_grant boolean default null,p_digest text default null,p_search text default '')
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 c public.platform_role_challenges; ph text; account text; lookup text:=lower(trim(p_search));
begin
 if auth.role() is distinct from 'service_role' or not public.is_platform_admin(p_actor) then
  raise exception 'Not authorized' using errcode='42501';
 end if;
 if p_action='list' then
  return jsonb_build_object('admins',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'email',u.email,'active',public.is_platform_admin(p.id)) order by u.email)
   from public.user_profiles p join auth.users u on u.id=p.id where p.is_admin),'[]'::jsonb),
   'history',coalesce((select jsonb_agg(x order by x.happened_at desc) from
    (select e.happened_at,e.granted,coalesce(a.email,e.actor::text) as actor,coalesce(t.email,e.target::text) as target
     from public.platform_role_events e left join auth.users a on a.id=e.actor left join auth.users t on t.id=e.target
     order by e.happened_at desc limit 100) x),'[]'::jsonb));
 end if;
 if p_action='find' then
  select u.email,u.id into account,p_target from auth.users u join public.user_profiles p on p.id=u.id
  where (lower(u.email)=lookup or (lookup ~ '^[0-9]{10}$' and exists(select from public.whatsapp_identities w where w.user_id=u.id and right(w.phone,10)=lookup)))
  and p.is_active and not coalesce(p.is_admin,false) and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now());
  if p_target is null then return jsonb_build_object('error','No eligible account found.'); end if;
  return jsonb_build_object('id',p_target,'email',account);
 end if;
 if p_action not in ('send','confirm') or p_action is null or p_target is null or p_grant is null
 or p_digest is null or p_digest !~ '^[0-9a-f]{64}$' then raise exception 'Invalid request'; end if;
 perform pg_advisory_xact_lock(284917632);
 if not public.is_platform_admin(p_actor) then raise exception 'Not authorized' using errcode='42501'; end if;
 select phone into ph from public.whatsapp_identities where user_id=p_actor;
 if ph is null then return jsonb_build_object('error','Link your WhatsApp number first.');end if;
 select u.email into account from public.user_profiles p join auth.users u on u.id=p.id where p.id=p_target
 and coalesce(p.is_admin,false)<>p_grant and (not p_grant or (p.is_active and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now())))
 for update of p;
 if not found then return jsonb_build_object('error','Account or role changed. Refresh the list.');end if;
 if not p_grant and not exists(select from public.user_profiles where is_admin and id<>p_target and public.is_platform_admin(id)) then
  return jsonb_build_object('error','The last active admin cannot be removed.'); end if;
 if p_grant and not exists(select from public.whatsapp_identities where user_id=p_target) then
  return jsonb_build_object('error','The new admin must link WhatsApp first.'); end if;
 select * into c from public.platform_role_challenges where actor=p_actor for update;
 if p_action='send' then
  if c.sent>now()-interval '30 seconds' or (c.window_start>now()-interval '10 minutes' and c.sends>=3) then
   return jsonb_build_object('error','Please wait before requesting another code.');end if;
  if c.window_start is null or c.window_start<=now()-interval '10 minutes' then c.window_start:=now();c.sends:=0;end if;
  delete from public.platform_role_challenges where actor=p_actor;
  insert into public.platform_role_challenges values(p_actor,p_target,p_grant,ph,p_digest,now(),0,c.window_start,c.sends+1);
  return jsonb_build_object('phone',ph,'email',account);
 end if;
 if c.digest is null or c.target<>p_target or c.granting<>p_grant or c.phone<>ph or c.sent<=now()-interval '5 minutes' or c.attempts>=5 then
  return jsonb_build_object('error','Request a new code.');end if;
 if c.digest<>p_digest then
  update public.platform_role_challenges set attempts=attempts+1 where actor=p_actor;
  return jsonb_build_object('error','Incorrect code.');end if;
 update public.platform_role_challenges set digest=null where actor in (p_actor,p_target) or target=p_target;
 update public.user_profiles set is_admin=p_grant where id=p_target;
 insert into public.platform_role_events(actor,target,granted) values(p_actor,p_target,p_grant);
 return jsonb_build_object('ok',true);
end $$;
revoke all on function public.platform_role_console(uuid,text,uuid,boolean,text,text) from public,anon,authenticated;
grant execute on function public.platform_role_console(uuid,text,uuid,boolean,text,text) to service_role;
notify pgrst,'reload schema';
commit;
