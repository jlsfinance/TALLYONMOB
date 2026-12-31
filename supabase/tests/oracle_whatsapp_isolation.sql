-- Run on a disposable database only.
begin;
do $test$
declare
  a uuid := gen_random_uuid();
  b uuid := gen_random_uuid();
  s text := repeat('a',43);
  k text := repeat('0',64);
begin
  insert into auth.users(id,email) values(a,a::text||'@example.invalid'),(b,b::text||'@example.invalid');
  if has_function_privilege('authenticated','public.syncora_whatsapp_identity(text,text,uuid)','execute')
     or has_function_privilege('anon','public.my_whatsapp_link()','execute')
     or has_function_privilege('authenticated','public.wa_reserve_v1(text,text)','execute')
     or not has_function_privilege('service_role','public.wa_reserve_v1(text,text)','execute')
     or not has_function_privilege('authenticated','public.my_whatsapp_link()','execute')
     or has_table_privilege('authenticated','syncora_private.whatsapp_links','select') then
    raise exception 'Unexpected access policy';
  end if;
  if public.syncora_whatsapp_identity(s,'+12025550123',a) is distinct from a then raise exception 'Link failed'; end if;
  if public.syncora_whatsapp_identity(s,'+12025550123') is distinct from a then raise exception 'Returning account changed'; end if;
  perform set_config('request.jwt.claim.sub',a::text,true);
  if public.my_whatsapp_link() is distinct from '0123' then raise exception 'Wrong account'; end if;
  perform set_config('request.jwt.claim.sub',b::text,true);
  if public.my_whatsapp_link() is not null then raise exception 'Cross-account link'; end if;
  begin
    perform public.syncora_whatsapp_identity(s,'+12025550123',b);
    raise exception 'Duplicate link accepted';
  exception when unique_violation then null;
  end;
  if public.wa_reserve_v1('12025550123',k)<>0 then raise exception 'Early throttle'; end if;
  if public.wa_reserve_v1('12025550123',k)<=0 then raise exception 'Missing cooldown'; end if;
  for i in 2..3 loop
    update public.whatsapp_login_otps set last_sent_at=now()-interval '31 seconds' where phone='12025550123';
    if public.wa_reserve_v1('12025550123',k)<>0 then raise exception 'Early throttle'; end if;
  end loop;
  update public.whatsapp_login_otps set last_sent_at=now()-interval '31 seconds' where phone='12025550123';
  if public.wa_reserve_v1('12025550123',k)<>-1 then raise exception 'Missing send limit'; end if;
  update public.whatsapp_login_otps set window_start=now()-interval '11 minutes' where phone='12025550123';
  if public.wa_reserve_v1('12025550123',k)<>0 then raise exception 'Budget not reset'; end if;
  delete from auth.users where id=a;
  if public.syncora_whatsapp_identity(s,'+12025550123') is not null then raise exception 'Orphan link'; end if;
end $test$;
rollback;
