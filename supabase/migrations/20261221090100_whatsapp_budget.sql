-- Private, short-lived counters. No phone numbers, session tokens or raw IPs.
create schema if not exists syncora_private;
create table if not exists syncora_private.wa_limits (
  fingerprint text not null,
  operation text not null,
  started timestamptz not null,
  hits int not null,
  primary key (fingerprint, operation)
);
create index if not exists wa_limits_expiry on syncora_private.wa_limits(started);
alter table syncora_private.wa_limits enable row level security;
revoke all on syncora_private.wa_limits from public, anon, authenticated, service_role;

create or replace function public.syncora_wa_budget(p_key text,p_action text)
returns integer language plpgsql security definer set search_path='' as $$
declare
  ceiling_hits integer;
  window_size constant interval := interval '15 minutes';
  t timestamptz := clock_timestamp();
  bucket syncora_private.wa_limits%rowtype;
begin
  if p_key is null or p_key !~ '^[a-f0-9]{64}$' or p_action is null or p_action not in ('start','status') then
    raise exception 'Invalid request budget' using errcode='22023';
  end if;
  ceiling_hits := case when p_action='start' then 10 else 600 end;
  if p_action='start' then
    delete from syncora_private.wa_limits where started < t - interval '1 hour';
  end if;
  insert into syncora_private.wa_limits as b values (p_key,p_action,t,1)
    on conflict (fingerprint,operation) do update set
      started=case when b.started <= t-window_size then t else b.started end,
      hits=case when b.started <= t-window_size then 1 else least(b.hits+1,ceiling_hits+1) end
    returning * into bucket;
  if bucket.hits <= ceiling_hits then return 0; end if;
  return greatest(1,ceil(extract(epoch from bucket.started+window_size-t))::integer);
end $$;
revoke all on function public.syncora_wa_budget(text,text) from public, anon, authenticated;
grant execute on function public.syncora_wa_budget(text,text) to service_role;
