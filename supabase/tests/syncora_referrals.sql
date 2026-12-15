-- Run against a disposable PostgreSQL database with the auth fixture and migration.
begin;
insert into auth.users(id,created_at,email_confirmed_at) values
 ('11111111-1111-4111-8111-111111111111',now(),now()),
 ('22222222-2222-4222-8222-222222222222',now(),now()),
 ('33333333-3333-4333-8333-333333333333',now(),null),
 ('44444444-4444-4444-8444-444444444444',now()-interval '3 days',now());
set local role authenticated;
do $$
declare first_code uuid;
begin
    perform set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
    first_code:=(public.syncora_referral_summary(true)->>'code')::uuid;
    assert first_code is not null;
    assert first_code=(public.syncora_referral_summary(true)->>'code')::uuid;
    assert not public.syncora_accept_referral(first_code), 'self referral';
    perform set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',true);
    assert not public.syncora_accept_referral(first_code), 'unverified signup';
    perform set_config('request.jwt.claim.sub','44444444-4444-4444-8444-444444444444',true);
    assert not public.syncora_accept_referral(first_code), 'existing account';
    perform set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true);
    assert not public.syncora_accept_referral(gen_random_uuid()), 'invalid invite';
    assert public.syncora_accept_referral(first_code);
    assert not public.syncora_accept_referral(first_code), 'duplicate';
    assert (public.syncora_referral_summary()->>'signups')::int=0;
    perform set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
    assert (public.syncora_referral_summary()->>'signups')::int=1;
    assert not has_table_privilege('authenticated','public.syncora_referrals','SELECT');
    assert not has_function_privilege('anon','public.syncora_referral_summary(boolean)','EXECUTE');
end $$;
rollback;
