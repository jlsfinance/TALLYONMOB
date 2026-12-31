begin;
create or replace function public.wa_reserve_v1(p_phone text,p_hash text)
returns integer language plpgsql security invoker set search_path='' as $$
declare r public.whatsapp_login_otps; t timestamptz;
begin
 perform pg_advisory_xact_lock(hashtextextended(p_phone, 0));
 select * into r from public.whatsapp_login_otps where phone=p_phone for update;
 t := clock_timestamp();
 if r.last_sent_at > t - interval '30 seconds' then
   return ceil(extract(epoch from r.last_sent_at + interval '30 seconds' - t))::integer;
 end if;
 if r.window_start > t - interval '10 minutes' then
   if r.send_count >= 3 then return -1; end if;
 else
   r.window_start:=t; r.send_count:=0;
 end if;
 insert into public.whatsapp_login_otps(phone,otp_hash,expires_at,last_sent_at,window_start,send_count)
 values(p_phone,p_hash,t+interval '5 minutes',t,r.window_start,r.send_count+1)
 on conflict(phone) do update set otp_hash=excluded.otp_hash,expires_at=excluded.expires_at,
 last_sent_at=t,attempts=0,window_start=excluded.window_start,send_count=excluded.send_count;
 return 0;
end $$;

create or replace function public.wa_finish_v1(p_phone text,p_hash text,p_sent timestamptz,p_match boolean)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare r public.whatsapp_login_otps;
begin
 select * into r from public.whatsapp_login_otps where phone=p_phone and otp_hash=p_hash and last_sent_at=p_sent for update;
 if not found or r.expires_at<=clock_timestamp() or r.attempts>=5 then
   return jsonb_build_object('ok',false,'error','Request a new verification code.');
 end if;
 if p_match is not true then
   update public.whatsapp_login_otps set attempts=attempts+1 where phone=p_phone;
   return jsonb_build_object('ok',false,'error',case when r.attempts>=4 then 'Too many incorrect attempts. Request a new code.' else 'Incorrect code. Check the digits and try again.' end);
 end if;
 update public.whatsapp_login_otps set expires_at=clock_timestamp(),otp_hash='' where phone=p_phone;
 return jsonb_build_object('ok',true,'owner',(select user_id from public.whatsapp_identities where phone=p_phone));
end $$;
revoke all on function public.wa_reserve_v1(text,text),public.wa_finish_v1(text,text,timestamptz,boolean) from public, anon, authenticated;
grant execute on function public.wa_reserve_v1(text,text),public.wa_finish_v1(text,text,timestamptz,boolean) to service_role;
notify pgrst,'reload schema';
commit;
