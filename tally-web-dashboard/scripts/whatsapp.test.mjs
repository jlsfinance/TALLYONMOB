import test from 'node:test';
import assert from 'node:assert/strict';
import { makeHandler } from '../api/_lib/whatsapp.js';

let clientId = 0;
function fixture(overrides = {}) {
    const ip = "192.0.2." + (++clientId);
    const env = {
        AUTHACTION_DOMAIN:'test.us.authaction.com', AUTHACTION_APPLICATION_ID:'app',
        AUTHACTION_CLIENT_ID:'client', AUTHACTION_CLIENT_SECRET:'dummy',
        SUPABASE_URL:'https://example.invalid', SUPABASE_SERVICE_ROLE_KEY:'dummy'
    };
    let used = false, count = 0;
    const links = overrides.links || new Map();
    const existing = {id:'original',email:'owner@example.invalid',email_confirmed_at:'2026-01-01'};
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
            return Response.json(overrides.wrapped && route !== 'token'
                ? {data:replies[route]} : replies[route]);
        },
        clientFactory:()=>({
            async rpc(name, {p_subject,p_phone,p_user}) {
                assert.equal(name,'syncora_whatsapp_identity');
                const key=p_subject + p_phone;
                if (overrides.dbFailure) return {error:{code:'PGRST202'}};
                if (p_user && links.has(key) && links.get(key)!==p_user) return {error:{code:'23505'}};
                if (p_user) links.set(key,p_user);
                return {data:links.get(key)||null};
            },
            auth:{
                async getUser(token) {
                    return {data:{user:token==='invalid'?null:{...existing,id:token,email:overrides.alias?'wa-test@login.syncora.invalid':existing.email,email_confirmed_at:overrides.unconfirmed?null:existing.email_confirmed_at}}};
                },
                admin:{
                    async getUserById(id) {
                        assert.equal(id,existing.id);
                        return {data:{user:existing}};
                    },
                    async generateLink({email}) {
                        assert.equal(email,existing.email);
                        return {data:{user:overrides.mismatch ? {id:'other'} : existing,properties:{hashed_token:'session-code'}}};
                    }
                }
            }
        })
    });
    return async function call(action, tx = {}, headers = {}, fields = {}) {
        const req = {
            method:action ? 'POST' : 'GET', body:{action,handle:tx.handle,nonce:'forged',...fields},
            headers:{"x-forwarded-for":ip,host:'test.invalid',origin:'https://test.invalid','content-type':'application/json',cookie:tx.cookie,...headers}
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
for (const state of ['pending','expired','blocked','new']) {
    test('WhatsApp '+state,async()=>{
        const call=fixture({status:['expired','pending'].includes(state)?state:undefined,[state]:true});
        const tx=await call('start');
        const result=await call('status',tx);
        if (state === 'new') {
            assert.equal(result.status,'email_required');
            assert.equal(result.tokenHash,undefined);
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

const link = {purpose:'link',phone:'+919999999999',userId:'untrusted'};
const original = {authorization:'Bearer original'};
const other = {authorization:'Bearer other'};
test('link is authenticated, bound to the initiating account and cannot issue a login token',async()=>{
    const call=fixture();
    assert.equal((await call('start',{}, {}, link)).code,401);
    assert.equal((await call('start',{}, {authorization:'Bearer invalid'}, link)).code,401);
    const tx=await call('start',{},original,link);
    assert.equal((await call('status',tx,other,link)).status,'expired');
    assert.equal((await call('status',tx)).status,'expired');
    const login=await call('start');
    assert.equal((await call('status',login,original,link)).status,'expired');
});
test('matching verified phone links once, and login always targets the original user',async()=>{
    const links = new Map();
    const call=fixture({links,mustPreserve:true});
    const tx=await call('start',{},original,link);
    const res=await call('status',tx,original,link);
    assert.equal(res.status,'linked');
    assert.equal(res.tokenHash,undefined);
    assert.deepEqual([...links.values()],['original']);
    const conflict=fixture({links});
    const tx2=await conflict('start',{},other,link);
    assert.equal((await conflict('status',tx2,other,link)).code,409);
    const login=fixture({links,mustPreserve:true});
    assert.equal((await login('status',await login('start'))).tokenHash,'session-code');
    const mismatch=fixture({links,mustPreserve:true,mismatch:true});
    assert.equal((await mismatch('status',await mismatch('start'))).tokenHash,undefined);
});
test('wrong sender and failed identity lookup never create a session',async()=>{
    const links=new Map();
    const call=fixture({links});
    const tx=await call('start',{},original,{...link,phone:'+919999991234'});
    assert.equal((await call('status',tx,original,link)).error,'number_mismatch');
    assert.equal(links.size,0);
    const failed=fixture({dbFailure:true});
    assert.equal((await failed('status',await failed('start'))).code,503);
});

test('AuthAction data envelopes support polling and verified sign-in',async()=>{
    for (const status of ['pending','verified']) {
        const links = new Map();
        const seed = fixture({links});
        await seed('status',await seed('start',{},original,link),original,link);
        const call = fixture({wrapped:true,status,links});
        const tx = await call('start');
        assert.equal(tx.url,'https://wa.me/123');
        const result = await call('status',tx);
        assert.equal(result.status,status);
        assert.equal(result.tokenHash,status === 'verified' ? 'session-code' : undefined);
    }
});

test('WhatsApp first needs a verified email and a matching signup proof',async()=>{
    const links = new Map();
    const call = fixture({links});
    const proof = await call('status',await call('start'));
    const fields = {purpose:'link',last4:proof.last4};
    assert.equal(proof.status,'email_required');
    assert.equal(proof.tokenHash,undefined);
    assert.equal((await call('finish',proof,{},fields)).code,401);
    for (const overrides of [{alias:true},{unconfirmed:true}]) {
        assert.equal((await fixture(overrides)('finish',proof,original,fields)).code,401);
    }
    for (const bad of [{...proof,handle:'wrong'},{...proof,cookie:''},{...proof,cookie:proof.cookie.replace('wa=','wa=y')}])
        assert.equal((await call('finish',bad,original,fields)).status,'expired');
    assert.equal((await call('finish',proof,original,{...fields,last4:'0321'})).status,'expired');
    assert.equal(links.size,0);
    const result = await call('finish',proof,original,fields);
    assert.equal(result.status,'linked');
    assert.equal(result.tokenHash,undefined);
    assert.equal((await call('finish',proof,other,fields)).code,409);
    const login = fixture({links});
    assert.equal((await login('status',await login('start'))).tokenHash,'session-code');
});

test('protected API requires both verified email and server-side WhatsApp link',async()=>{
    const {requireSupabaseUser} = await import('../api/_lib/auth.js');
    for (const [emailConfirmed,link,status] of [
        [false,'1234',403],[true,null,403],[true,'',403],[true,'error',503],[true,'0123',200]
    ]) {
        const req={headers:{authorization:'Bearer session'}};
        const res={code:200,status(n){this.code=n;return this;},json(){}};
        const result = await requireSupabaseUser(req,res,{
            config:{url:'https://test.invalid',apiKey:'dummy'},
            fetchImpl:async(url,opts)=>{
                assert.equal(opts.headers.Authorization,'Bearer session');
                if (url.endsWith('/auth/v1/user')) return Response.json({
                    id:'original',email:'owner@example.com',email_confirmed_at:emailConfirmed?'2026-01-01':null,
                    user_metadata:{contact_mobile:'+919999999999'}
                });
                assert.equal(url,'https://test.invalid/rest/v1/rpc/my_whatsapp_link');
                return Response.json(link,{status:link==='error'?500:200});
            }
        });
        assert.equal(res.code,status);
        assert.equal(Boolean(result),status===200);
    }
});
