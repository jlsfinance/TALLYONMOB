begin;
do $verify$
declare rec record;
begin
 for rec in
  select user_id, right(phone,4) as suffix from syncora_private.whatsapp_links
  union all
  select w.user_id,right(w.phone,4) from public.whatsapp_identities w
  where not exists (select from syncora_private.whatsapp_links l where l.user_id=w.user_id)
  union all select gen_random_uuid(),null::text
 loop
  perform set_config('request.jwt.claim.sub',rec.user_id::text,true);
  if public.my_whatsapp_link() is distinct from rec.suffix then raise exception 'Owner link mismatch';end if;
 end loop;
end $verify$;
rollback;
