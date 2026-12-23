-- Recovery throttling shared across server instances. Only keyed fingerprints are retained.
create schema if not exists syncora_private;
create table if not exists syncora_private.recovery_limits (
    fingerprint text primary key,
    started timestamptz not null,
    last_allowed timestamptz not null,
    hits integer not null
);
alter table syncora_private.recovery_limits enable row level security;
revoke all on syncora_private.recovery_limits from public, anon, authenticated, service_role;
create index if not exists recovery_limits_expiry on syncora_private.recovery_limits(started);

create or replace function public.syncora_recovery_budget(p_ip text, p_recipient text)
returns integer language plpgsql security definer set search_path = '' as $$
declare
    t timestamptz := clock_timestamp();
    k text;
    budget syncora_private.recovery_limits%rowtype;
begin
    if p_ip is null or p_recipient is null or p_ip !~ '^[a-f0-9]{64}$' or p_recipient !~ '^[a-f0-9]{64}$' then
        raise exception 'Invalid recovery request';
    end if;
    delete from syncora_private.recovery_limits where started < t - interval '1 hour';
    foreach k in array array[p_ip,p_recipient] loop
        insert into syncora_private.recovery_limits values (k,t,t - interval '1 minute',0)
            on conflict do nothing;
        select * into budget from syncora_private.recovery_limits where fingerprint=k for update;
        if budget.started <= t - interval '15 minutes' then
            budget.started := t;
            budget.hits := 0;
        end if;
        if budget.hits >= (case when k=p_ip then 10 else 4 end) then
            return greatest(1,ceil(extract(epoch from budget.started+interval '15 minutes'-t))::integer);
        end if;
        if k=p_recipient and budget.last_allowed > t - interval '1 minute' then
            return greatest(1,ceil(extract(epoch from budget.last_allowed+interval '1 minute'-t))::integer);
        end if;
        update syncora_private.recovery_limits set hits=budget.hits+1, started=budget.started, last_allowed=t where fingerprint=k;
    end loop;
    return 0;
end $$;
revoke all on function public.syncora_recovery_budget(text,text) from public, anon, authenticated;
grant execute on function public.syncora_recovery_budget(text,text) to service_role;
