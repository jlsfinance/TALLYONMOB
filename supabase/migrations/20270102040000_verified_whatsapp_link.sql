-- Preserve existing ACLs and the legacy link. New OTP identities are service-managed.
do $guard$
begin
 if not exists (select from pg_class where oid='public.whatsapp_identities'::regclass and relrowsecurity)
    or exists (select from pg_policies where schemaname='public' and tablename='whatsapp_identities' and cmd in ('INSERT','UPDATE','ALL'))
    or has_function_privilege('anon','public.my_whatsapp_link()','execute')
    or not has_function_privilege('authenticated','public.my_whatsapp_link()','execute')
 then raise exception 'Check WhatsApp identity permissions'; end if;
end $guard$;
create or replace function public.my_whatsapp_link() returns text
language sql stable security definer set search_path = ''
as $fn$
 select coalesce(
    (select right(l.phone,4) from syncora_private.whatsapp_links l where l.user_id=auth.uid() limit 1),
    (select right(w.phone,4) from public.whatsapp_identities w
      where w.user_id=auth.uid() and w.phone ~ '^[+]?[0-9]{10,15}$'
        and not exists (select from syncora_private.whatsapp_links other
          where ltrim(other.phone,'+')=ltrim(w.phone,'+') and other.user_id<>w.user_id))
 )
$fn$;
