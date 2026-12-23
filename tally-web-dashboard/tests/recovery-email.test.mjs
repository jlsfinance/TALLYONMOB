import test from 'node:test';
import assert from 'node:assert/strict';
import {recoveryHandler} from '../api/_lib/recovery-email.js';

function fixture({unknown=false, mismatch=false, offline=false, limited=false, template, providerError}={}) {
    const sent=[], fallback=[], pending=[], attempted=[], keys=[];
    const handler=recoveryHandler({
        env:{SUPABASE_RECOVERY_TEMPLATE:template, MAIL_USER:'service@example.test',MAIL_PASS:'fake',SUPABASE_URL:'https://example.invalid',SUPABASE_SERVICE_ROLE_KEY:'fake-key'},
        defer:p=>pending.push(p),
        mail:()=>({verify:async()=>{if(offline) throw Error();}, sendMail:async m=>{sent.push(m);}}),
        connect:()=>({
            rpc:async (_,p)=>{keys.push(p.p_ip,p.p_recipient);return {data:limited?30:0};},
            auth:{
                resetPasswordForEmail:async email=>{fallback.push(email);return {error:providerError};},
                admin:{generateLink:async ({email,type})=>{
                    attempted.push(type);
                    if(unknown) return {error:{code:'user_not_found'}};
                    return {data:{user:{email:mismatch?'another@example.test':email,email_confirmed_at:'verified'},
                        properties:{email_otp:'013457',hashed_token:'private-token'}}};
                }}
            }
        })
    });
    return {sent,keys,attempted,fallback,async call(email,origin='https://tallyonmob.com'){
        const response={setHeader(){},status(s){this.statusCode=s;return this;},json(body){this.body=body;},end(){}};
        await handler({method:'POST',body:{email},headers:{host:'tallyonmob.com',origin,'content-type':'application/json'}},response);
        await Promise.all(pending);
        return [response.statusCode,response.body];
    }};
}

test('reset delivers the original OTP only to the verified address and never returns it to the browser',async()=>{
    const f=fixture();
    assert.deepEqual(await f.call(' Test@Example.test '),[202,{accepted:true,delivery:'code'}]);
    assert.deepEqual(f.attempted,['recovery']);
    assert.equal(f.sent.length,1);
    assert.equal(f.sent[0].to.address,'test@example.test');
    assert.match(f.sent[0].text,/013457/);
    assert.doesNotMatch(f.sent[0].html,/private-token/);
    assert.equal(new Set(f.keys).size,2);
    assert.equal((await f.call('test@example.test'))[0],429);
});
test('no account disclosure or misdirected messages',async()=>{
    for(const [index,flags] of [{unknown:true},{mismatch:true}].entries()) {
        const f=fixture(flags);
        assert.deepEqual(await f.call('missing'+index+'@example.test'),[202,{accepted:true,delivery:'code'}]);
        assert.deepEqual(f.sent,[]);
    }
});
test('invalid origins, multiple recipients and shared quota reject before code creation',async()=>{
    const f=fixture({limited:true});
    assert.equal((await f.call('test@example.test','https://other.test'))[0],403);
    assert.equal((await f.call('a@example.test,b@example.test'))[0],400);
    assert.equal((await f.call('blocked@example.test'))[0],429);
    assert.deepEqual(f.attempted,[]);
});
test('Android receives a standard recovery email when the code mailer is offline',async()=>{
    const f=fixture({offline:true});
    assert.equal((await f.call('android@example.test','https://localhost'))[0],202);
    assert.deepEqual(f.fallback,['android@example.test']);
    assert.deepEqual(f.attempted,[]);
});
test('the Supabase template controls the screen without relying on Gmail',async()=>{
    for (const delivery of ['link','code']) {
        const f=fixture({template:delivery});
        assert.deepEqual(await f.call(delivery+'@example.test'), [202,{accepted:true,delivery}]);
        assert.equal(f.fallback.length,1);
        assert.deepEqual(f.attempted,[]);
        assert.deepEqual(f.sent,[]);
    }
});
test('a failed or rate-limited reset does not show success or issue another request',async()=>{
    for (const status of [429,500]) {
        const f=fixture({offline:true,providerError:{status}});
        assert.equal((await f.call('error'+status+'@example.test'))[0], status===429?429:502);
        assert.equal(f.fallback.length,1);
        assert.deepEqual(f.attempted,[]);
    }
});
