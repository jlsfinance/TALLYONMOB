-- Account-level invites. No Tally data, commissions or access to another account.
begin;
create table public.syncora_invites (
    owner_id uuid primary key references auth.users(id) on delete cascade,
    code uuid not null unique default gen_random_uuid(),
    created_at timestamptz not null default now()
);
create table public.syncora_referrals (
    signup_id uuid primary key references auth.users(id) on delete cascade,
    owner_id uuid not null references public.syncora_invites(owner_id) on delete cascade,
    created_at timestamptz not null default now(),
    check (signup_id <> owner_id)
);
create index syncora_referrals_by_owner on public.syncora_referrals(owner_id);
alter table public.syncora_invites enable row level security;
alter table public.syncora_referrals enable row level security;
revoke all on public.syncora_invites, public.syncora_referrals from public, anon, authenticated;

create function public.syncora_referral_summary(create_invite boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
    if me is null then raise exception 'Sign in first'; end if;
    if create_invite then
        insert into public.syncora_invites(owner_id) values(me) on conflict do nothing;
    end if;
    return jsonb_build_object('code',(select code from public.syncora_invites where owner_id=me),
        'signups',(select count(*) from public.syncora_referrals where owner_id=me));
end;
$$;

create function public.syncora_accept_referral(invite uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
    insert into public.syncora_referrals(signup_id,owner_id)
    select u.id,i.owner_id from auth.users u join public.syncora_invites i on i.code=invite
    where u.id=auth.uid() and u.email_confirmed_at is not null and u.id <> i.owner_id
      and u.created_at >= i.created_at and u.created_at > now() - interval '24 hours'
    on conflict(signup_id) do nothing;
    return found;
end;
$$;
revoke all on function public.syncora_referral_summary(boolean), public.syncora_accept_referral(uuid) from public, anon;
grant execute on function public.syncora_referral_summary(boolean), public.syncora_accept_referral(uuid) to authenticated;
commit;
