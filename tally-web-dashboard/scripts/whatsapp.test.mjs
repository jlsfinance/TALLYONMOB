import test from 'node:test';
import assert from 'node:assert/strict';
import { makeHandler } from '../api/_lib/whatsapp.js';

function fixture(overrides = {}) {
    const env = {
        AUTHACTION_DOMAIN:'test.us.authaction.com', AUTHACTION_APPLICATION_ID:'app',
        AUTHACTION_CLIENT_ID:'client', AUTHACTION_CLIENT_SECRET:'dummy',
        SUPABASE_URL:'https://example.invalid', SUPABASE_SERVICE_ROLE_KEY:'dummy'
    };
    let identity, used = false, count = 0;
    const handler = makeHandler({
        env:overrides.env || env,
        async request(url, init) {
            count++;
            const route = url.split('/').pop();
            if (route === 'transaction' || route === 'verify')
                assert.equal(init.headers.Authorization, 'Bearer test-token');
            const replies = {
                token:{access_token:'test-token'},
                transaction:{transactionId:'private', webUrl:'https://wa.me/123', expiresAt:new Date(Date.now()+60000).toISOString()},
                status:{status:overrides.status || 'verified',nonce:'one-use'},
                verify:{verified:!used && !overrides.blocked, userId:'trusted-id',phoneNumber:'+919999999999'}
            };
            if (route === 'verify') {
                assert.deepEqual(JSON.parse(init.body), {nonce:'one-use'});
                used = true;
            }
            return Response.json(replies[route]);
        },
        adminFactory:()=>({
            async createUser(user) {
                identity = user;
                return {error:overrides.returning ? {code:'email_exists'} : null};
            },
            async generateLink({email}) {
                assert.equal(identity.email,email);
                return {data:{user:overrides.mismatch ? {} : identity,properties:{hashed_token:'session-code'}}};
            }
        })
    });
    return async function call(action, tx = {}, headers = {}) {
        const req = {
            method:action ? 'POST' : 'GET', body:{action,handle:tx.handle,nonce:'forged'},
            headers:{host:'test.invalid',origin:'https://test.invalid','content-type':'application/json',cookie:tx.cookie,...headers}
        };
        const res = {code:200, setHeader(k,v){this[k]=v;},status(n){this.code=n;return this;},
            json(body){this.body=body;},end(){}};
        await handler(req,res);
        return {...res.body,code:res.code,cookie:res['Set-Cookie'],count};
    };
}
test('missing configuration disables login',async()=>{
    assert.equal((await fixture({env:{}})()).enabled,false);
});
test('reject foreign origins and mismatched transactions before polling',async()=>{
    const call = fixture();
    assert.equal((await call('start',{}, {origin:'https://other.invalid'})).code,403);
    const tx = await call('start');
    assert.match(tx.cookie,/Secure; HttpOnly; SameSite=Strict/);
    for(const wrong of [{...tx,handle:'other'},{...tx,cookie:tx.cookie.replace('wa=','wa=x')},{}]) {
        const res = await call('status',wrong);
        assert.equal(res.status,'expired');
        assert.equal(res.count,tx.count);
    }
});
for (const state of ['pending','expired','blocked','mismatch','new','returning']) {
    test('WhatsApp '+state,async()=>{
        const call=fixture({status:['expired','pending'].includes(state)?state:undefined,[state]:true});
        const tx=await call('start');
        const result=await call('status',tx);
        if (['new','returning'].includes(state)) {
            assert.equal(result.tokenHash,'session-code');
            assert.equal((await call('status',tx)).tokenHash,undefined);
        } else {
            assert.equal(result.tokenHash,undefined);
            if (state==='pending'||state==='expired') assert.equal(result.status,state);
            else assert.ok(result.code>=400);
        }
    });
}

test('setup details only name missing settings in preview',async()=>{
    const env = {VERCEL_ENV:'preview',AUTHACTION_CLIENT_SECRET:'private-secret'};
    const preview = await fixture({env})('start');
    assert.equal(preview.code,503);
    assert.match(preview.setup,/AUTHACTION_DOMAIN/);
    assert.doesNotMatch(JSON.stringify(preview),/private-secret|AUTHACTION_CLIENT_SECRET/);
    assert.equal((await fixture({env:{...env,VERCEL_ENV:'production'}})('start')).setup,undefined);
});
test('accept tenant hosts with or without a region and reject unrelated hosts',async()=>{
    const env = {AUTHACTION_CLIENT_ID:'id',AUTHACTION_CLIENT_SECRET:'secret',
        AUTHACTION_APPLICATION_ID:'app',VITE_SUPABASE_URL:'https://example.invalid',SUPABASE_SERVICE_ROLE_KEY:'key'};
    for (const [host,enabled] of [['https://tenant.authaction.com/',true],['tenant.us.authaction.com',true],
        ['tenant.authaction.com.example.org',false],['tenant.authaction.com/path',false]]) {
        assert.equal((await fixture({env:{...env,AUTHACTION_DOMAIN:host}})()).enabled,enabled);
    }
});
