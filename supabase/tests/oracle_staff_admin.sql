-- Disposable Oracle test database only. No message is sent.
begin;
do $$
declare a uuid; b uuid:=gen_random_uuid(); c text; i uuid; before_profile jsonb;
begin
 select owner_id,id into strict a,c from companies where name='Tyhu Oracle Test';
 insert into auth.users(id,email) values(b,b::text||'@example.invalid');
 perform set_config('request.jwt.claims','{"role":"service_role"}',true);
 update public.user_profiles set is_admin=true,is_active=true where id=b;
 perform public.syncora_whatsapp_identity(repeat('Z',43),'+919999999991',b);
 i:=(public.oracle_staff('send',c,'919999999991','viewer',null,a)->>'id')::uuid;
 perform public.oracle_staff('sent',p_id=>i);
 perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',b)::text,true);
 select to_jsonb(p) into before_profile from public.user_profiles p where p.id=b;
 execute 'set local role authenticated';
 if public.current_platform_admin() is not true then raise exception 'precheck failed';end if;
 raise notice 'before admin true';
 if public.oracle_staff('accept',p_id=>i) is distinct from 'true'::jsonb then raise exception 'accept failed';end if;
 if public.current_platform_admin() is not true then raise exception 'lost admin';end if;
 raise notice 'after admin true';
 execute 'reset role';
 if not exists(select 1 from company_users where company_id=c and user_id=b and role='viewer') then raise exception 'viewer missing';end if;
 if before_profile is distinct from (select to_jsonb(p) from public.user_profiles p where p.id=b) then raise exception 'profile changed';end if;
 raise notice 'viewer and unchanged profile confirmed';
end $$;
rollback;
