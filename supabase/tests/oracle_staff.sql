begin;
do $$
declare a uuid; b uuid:=gen_random_uuid(); c text; i uuid;
begin
 select owner_id,id into strict a,c from companies where name='Tyhu Oracle Test';
 insert into auth.users(id,email) values(b,b::text||'@example.invalid');
 perform set_config('request.jwt.claims','{"role":"service_role"}',true);
 begin
 perform public.oracle_staff('send',c,'919999999991','owner',null,a);
 raise exception 'owner permitted';
 exception when others then if sqlerrm <> 'Check mobile number and staff role' then raise;end if;end;
 begin
 perform public.oracle_staff('send',c,'919999999991','viewer',null,b);
 raise exception 'unauthorized sender';
 exception when others then if sqlerrm <> 'Manage Users required' then raise;end if;end;
 i:=(public.oracle_staff('send',c,'919999999991','viewer',null,a)->>'id')::uuid;
 perform public.oracle_staff('sent',p_id=>i);
 if public.oracle_staff('preview',p_id=>i)->>'role' is distinct from 'viewer' then raise exception 'bad preview'; end if;
 perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',b)::text,true);
 if public.oracle_staff('pending',p_id=>i) <> '[]'::jsonb then raise exception 'wrong recipient';end if;
 begin
 perform public.oracle_staff('accept',p_id=>i);
 raise exception 'wrong user accepted';
 exception when insufficient_privilege then null;end;
 begin
 perform public.oracle_staff('sent',p_id=>i);
 raise exception 'forged status';
 exception when others then if sqlerrm='forged status' then raise;end if;end;
 perform public.syncora_whatsapp_identity(repeat('Z',43),'+919999999991',b);
 if public.oracle_staff('pending') <> '[]'::jsonb then raise exception 'normal signup affected';end if;
 if public.oracle_staff('pending',p_id=>i)->0->>'id' is distinct from i::text then raise exception 'missing';end if;
 update syncora_private.phone_invites set created_at=now()-interval '49 hours' where id=i;
 begin
 perform public.oracle_staff('accept',p_id=>i);
 raise exception 'expired accepted';
 exception when no_data_found then null;end;
 update syncora_private.phone_invites set created_at=now() where id=i;
 perform public.oracle_staff('accept',p_id=>i);
 begin
 perform public.oracle_staff('accept',p_id=>i);
 raise exception 'replay accepted';
 exception when no_data_found then null;end;
 if not exists(select 1 from company_users where company_id=c and user_id=b and role='viewer' and not can_sync) then raise exception 'wrong membership';end if;
 if public.oracle_staff('pending',p_id=>i) <> '[]'::jsonb then raise exception 'replay';end if;
 raise notice 'passed';
end $$;
rollback;
