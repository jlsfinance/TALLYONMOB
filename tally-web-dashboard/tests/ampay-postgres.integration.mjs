// Run separately with @electric-sql/pglite installed in an isolated test directory.
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
const require = createRequire(resolve(process.env.AMPAY_TEST_MODULES || '.', 'package.json'));
const {PGlite}=require('@electric-sql/pglite');
test('delivery idempotence, late success, isolated test mode and atomic rollback',async()=>{
    const db=new PGlite();
    try {
        await db.exec(`
          create role anon; create role authenticated; create role service_role;
          create schema auth;
          create function auth.role() returns text language sql as $$select 'service_role'::text$$;
          create function subscription_access_for_user(uuid) returns jsonb language sql as $$select '{"status":"active","valid":false}'::jsonb$$;
          create function generate_license_key(text) returns text language sql as $$select 'fixture'::text$$;
          create table subscription_orders(id uuid primary key,user_id uuid default gen_random_uuid(),plan_id uuid,plan_slug text,
            duration_days int default 30,price numeric,discount numeric,coupon_id uuid,gateway_link_id text unique,
            gateway_payment_id text unique,checkout_url text,amount_paise bigint,status text default 'pending',license_id uuid);
          create table user_licenses(id uuid default gen_random_uuid(),user_id uuid,plan_id uuid,plan_slug text,license_key text,
            status text,activation_date timestamptz,starts_at timestamptz,expiry_date timestamptz,expires_at timestamptz,created_at timestamptz);
          create table payments(user_id uuid,plan_id uuid,plan_slug text,amount numeric,final_amount numeric,discount numeric,
            discount_amount numeric,total_amount numeric,status text,payment_method text,payment_gateway text,gateway_transaction_id text unique,
            paid_at timestamptz,license_id uuid,coupon_id uuid,coupon_code text);
          create table coupons(id uuid primary key,code text,used_count int);
          create table coupon_usage(coupon_id uuid,user_id uuid,order_amount numeric,discount_amount numeric,license_id uuid);
        `);
        await db.exec(readFileSync(new URL('../../supabase/migrations/20261224000000_ampay_subscriptions.sql',import.meta.url),'utf8'));
        const one=async(sql,params=[])=> (await db.query(sql,params)).rows[0];
        const counts=()=>one('select (select count(*) from user_licenses) licences,(select count(*) from payments) payments');
        const checkout=async mode=>{
            const {id}=await one("insert into subscription_orders(id,payment_provider,gateway_link_id,amount_paise) values(gen_random_uuid(),$1,gen_random_uuid()::text,14900) returning id",['ampay_'+mode]);
            return (delivery,status,late=false,amount=14900)=>one("select apply_ampay_event($1,$2,id,gateway_link_id,$3,'INR',$4,$5) as receipt from subscription_orders where id=$6",[mode,delivery,amount,status,late,id]);
        };
        const simulated=await checkout('test');
        await simulated('approve','paid');
        assert.deepEqual(await counts(),{licences:0,payments:0});
        let n=0;
        for(const outcome of ['expired','failed','cancelled']){
            const post=await checkout('live');
            await post(outcome,outcome);
            await assert.rejects(post('wrong-'+outcome,'paid',true,1));
            const delivery='late-'+outcome;
            await post(delivery,'paid',true);
            assert.equal((await post(delivery,'paid',true)).receipt.duplicate,true);
            await post(delivery+'-again','paid',true);
            await post(delivery+'-older','expired');
            n++;assert.deepEqual(await counts(),{licences:n,payments:n});
        }
        const retry=await checkout('live');
        await db.exec('alter table payments add constraint simulate_error check (false) not valid');
        await assert.rejects(retry('retry','paid'));
        assert.deepEqual(await counts(),{licences:3,payments:3});
        await db.exec('alter table payments drop constraint simulate_error');
        await retry('retry','paid');
        assert.deepEqual(await counts(),{licences:4,payments:4});
    } finally {await db.close();}
});
