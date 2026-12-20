-- Run once on the preview project. Clients never receive access to the identity map.
begin;
create schema if not exists syncora_private;
revoke all on schema syncora_private from public, anon, authenticated;

create table if not exists syncora_private.whatsapp_links (
    user_id uuid primary key references auth.users(id) on delete cascade,
    subject text not null unique check (length(subject) = 43),
    phone text unique check (phone ~ '^[+][1-9][0-9]{7,14}$'),
    verified_at timestamptz
);
alter table syncora_private.whatsapp_links enable row level security;
revoke all on syncora_private.whatsapp_links from public, anon, authenticated;

-- Reserve identities created by the older WhatsApp-only flow. Only server-set
-- app metadata counts. Contact fields and user_metadata are never consulted.
insert into syncora_private.whatsapp_links (user_id, subject)
select id, raw_app_meta_data->>'authaction_subject' from auth.users
where length(raw_app_meta_data->>'authaction_subject') = 43
on conflict (user_id) do nothing;

create or replace function public.syncora_whatsapp_identity(
    p_subject text, p_phone text, p_user uuid default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
    owner_id uuid;
begin
    if p_subject is null or length(p_subject) <> 43 or p_phone is null
       or p_phone !~ '^[+][1-9][0-9]{7,14}$' then
        raise exception 'Invalid verified identity' using errcode = '22023';
    end if;
    -- p_user is derived from a validated Supabase bearer or a newly created
    -- WhatsApp user. A null p_user only resolves a provider-verified login.
    if p_user is not null then
        insert into syncora_private.whatsapp_links(user_id, subject, phone, verified_at)
        values(p_user, p_subject, p_phone, now())
        on conflict do nothing;
    end if;
    update syncora_private.whatsapp_links
        set phone = p_phone, verified_at = now()
        where subject = p_subject and phone is null and (p_user is null or user_id = p_user);
    select user_id into owner_id from syncora_private.whatsapp_links
        where subject = p_subject and phone = p_phone;
    if (p_user is not null and owner_id is distinct from p_user)
       or (owner_id is null and exists (
           select 1 from syncora_private.whatsapp_links where subject = p_subject or phone = p_phone
       )) then
        raise exception 'Identity already linked' using errcode = '23505';
    end if;
    return owner_id;
end;
$$;
revoke all on function public.syncora_whatsapp_identity(text,text,uuid) from public, anon, authenticated;
grant execute on function public.syncora_whatsapp_identity(text,text,uuid) to service_role;

create or replace function public.my_whatsapp_link()
returns text language sql stable security definer set search_path = '' as $$
    select right(phone, 4) from syncora_private.whatsapp_links where user_id = auth.uid()
$$;
revoke all on function public.my_whatsapp_link() from public, anon;
grant execute on function public.my_whatsapp_link() to authenticated;
notify pgrst, 'reload schema';
commit;
