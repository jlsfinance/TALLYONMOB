import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {Readable} from 'node:stream';
import payments from '../api/_lib/subscriptionPayments.cjs';
import {createSubscriptionHandler,paymentDatabase} from '../api/subscription.js';

const env={SUBSCRIPTION_PROVIDER:'ampay',AMPAY_TEST_API_KEY:'fixture-only',
    AMPAY_TEST_WEBHOOK_SECRET:'whsec_fixture_only',AMPAY_TEST_CHECKOUT_ORIGIN:'https://checkout.invalid',
    AMPAY_TEST_REDIRECT_ORIGIN:'https://store.invalid',AMPAY_TEST_REDIRECT_URL:'https://store.invalid/subscription/payment-result'};
const order={id:'11111111-1111-4111-8111-111111111111',user_id:'user',plan_slug:'monthly',amount_paise:14900,
    expires_at:'2099-01-01',status:'pending',payment_provider:null,ampay_status:'pending'};
const tx={id:'6732f0c1a2b3c4d5e6f70812',mode:'test',source:'api',currency:'INR',amountPaise:14900,
    reference:order.id,status:'link_ready',paymentUrl:'https://checkout.invalid/pay/from-provider'};
function fixture(overrides={}) {
    const calls=[],writes=[],events=[];
    const db={from(table){
        let patch;
        const q={select:()=>q,eq:()=>q,is:()=>q,update(p){patch=p;return q;},maybeSingle(){
            if(table==='user_profiles')return {data:{is_admin:true,is_active:true}};
            writes.push(patch);return {data:{id:order.id}};
        }};
        return q;
    },rpc(name,args){assert.equal(name,'apply_ampay_event');events.push(args);return {abortSignal:async()=>({data:{success:true}})};}};
    const userClient=()=>({rpc:async()=>({data:{...order}})});
    const service=new payments.SubscriptionPayments({env,db,userClient,fetchImpl:async(url,init)=>{
        calls.push({url,init});return {ok:true,json:async()=>({success:true,data:{...tx,...overrides}})};
    }});
    const create=()=>service.create({id:'user'},'session',{planSlug:'monthly',requestId:order.id,amountPaise:1});
    return {service,calls,writes,create,events,db};
}
test('simulated checkout uses server quote, returned URL, same order key on retry, no secrets in client response',async()=>{
    const {create,calls,writes}=fixture();
    const result=await create();await create();
    assert.equal(result.checkoutUrl,tx.paymentUrl);
    assert.equal(result.testMode,true);
    assert.equal(JSON.stringify(result).includes(env.AMPAY_TEST_API_KEY),false);
    for(const {url,init} of calls){
        assert.equal(url,'https://dashboard.ampay.in/api/v1/payment/create');
        assert.equal(init.headers['Idempotency-Key'],order.id);
        assert.equal(init.headers.Authorization,'Bearer fixture-only');
        assert.equal(init.redirect,'error');
        assert.equal(JSON.parse(init.body).amountPaise,14900);
        assert.equal(new URL(JSON.parse(init.body).redirectUrl).searchParams.get('checkout'),order.id);
    }
    assert.equal(writes[0].payment_provider,'ampay_test');
    assert.equal(writes[1].gateway_link_id,tx.id);
});
test('mode, amount, currency, reference and checkout origin fail closed',async()=>{
    for(const change of [{mode:'live'},{amountPaise:1},{currency:'USD'},{reference:'bad'},{paymentUrl:'https://checkout.invalid.attacker.invalid/pay'}]){
        await assert.rejects(fixture(change).create());
    }
    const {service}=fixture();
    for(const change of [{AMPAY_MODE:'live'},{AMPAY_MODE:'typo'},{AMPAY_TEST_REDIRECT_ORIGIN:'https://other.invalid'},{AMPAY_TEST_API_KEY:''}]){
        service.env={...env,...change}; assert.equal(service.configured(),false);
    }
});
function signed(event,status,age=0){
    const t=Math.floor(Date.now()/1000)-age;
    const raw=Buffer.from(JSON.stringify({id:'event',event,mode:'test',data:{transaction:{...tx,status}}},null,2));
    const hash=createHmac('sha256',env.AMPAY_TEST_WEBHOOK_SECRET).update(t+'.').update(raw).digest('hex');
    return {raw,headers:{'x-mixpay-signature':'t='+t+',v1='+hash,'x-mixpay-event':event,'x-mixpay-delivery':'delivery-1'}};
}
for(const [action,event,status] of [['approve','payment.succeeded','paid'],['decline','payment.failed','failed'],
    ['timeout','payment.expired','expired'],['cancel','payment.cancelled','cancelled']]){
    test('simulated '+action+' via Vercel raw request',async()=>{
        const f=fixture(),{raw,headers}=signed(event,status);
        const req=Object.assign(Readable.from([raw.subarray(0,8),raw.subarray(8)]),{url:'/api/subscription?route=ampay-webhook-test',headers,method:'POST'});
        const res={setHeader(){},status(n){this.code=n;return this},json(data){this.data=data}};
        await createSubscriptionHandler(()=>f)(req,res);
        assert.equal(res.code,200);assert.equal(f.events[0].p_status,status);
        assert.equal(f.events[0].p_delivery,'delivery-1');assert.equal(f.calls.length,0);
    });
}
test('reject tamper, replay outside tolerance, missing delivery, forged header, wrong status, database failures',async()=>{
    const f=fixture();
    for(const age of [301,-310]){
        const {raw,headers}=signed('payment.succeeded','paid',age);
        await assert.rejects(f.service.ampayWebhook(raw,headers,'test'),{status:401});
    }
    const {raw,headers}=signed('payment.succeeded','paid');
    await assert.rejects(f.service.ampayWebhook(Buffer.concat([raw,Buffer.from(' ')]),headers,'test'),{status:401});
    for(const h of [{'x-mixpay-delivery':''},{'x-mixpay-event':'payment.failed'},{'x-mixpay-signature':'x'}]){
        await assert.rejects(f.service.ampayWebhook(raw,{...headers,...h},'test'));
    }
    const bad=signed('payment.succeeded','failed');
    await assert.rejects(f.service.ampayWebhook(bad.raw,bad.headers,'test'));
    assert.equal(f.events.length,0);
    f.db.rpc=()=>({abortSignal:async()=>({error:{}})});
    await assert.rejects(f.service.ampayWebhook(raw,headers,'test'),{status:503});
});
test('status reads only committed outcome, even after switching new checkouts back to Razorpay',async()=>{
    const {service,calls}=fixture();
    service.env={SUBSCRIPTION_PROVIDER:'razorpay'};
    for(const status of ['pending','expired','paid']){
        const actual=await service.reconcile({...order,payment_provider:'ampay_live',ampay_status:status});
        assert.equal(actual.status,status);
    }
    assert.equal(calls.length,0);
});

test('Am Pay Preview requires isolated auth and blocks live mode and production credentials',()=>{
    const config={...env,VERCEL_ENV:'preview',SUPABASE_SERVICE_ROLE_KEY:'prod-fixture',
        SUPABASE_URL:'https://pfqmqpboomwtxgyfqnsn.supabase.co'};
    assert.equal(paymentDatabase(config),null);
    const isolated={...config,AMPAY_STAGING_PROJECT_REF:'a'.repeat(20),AMPAY_STAGING_SERVICE_ROLE_KEY:'staging-fixture'};
    assert.equal(paymentDatabase(isolated).key,'staging-fixture');
    assert.equal(paymentDatabase({...isolated,AMPAY_MODE:'live'}),null);
    assert.equal(paymentDatabase({...isolated,AMPAY_STAGING_SERVICE_ROLE_KEY:'prod-fixture'}),null);
    assert.equal(paymentDatabase({...isolated,AMPAY_STAGING_PROJECT_REF:'pfqmqpboomwtxgyfqnsn'}),null);
});
