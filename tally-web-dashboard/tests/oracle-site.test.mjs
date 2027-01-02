import {test} from 'node:test';
import assert from 'node:assert/strict';
import {oracleSite,allowStaffPhone} from '../api/_lib/oracleSite.js';
const fake='919999999991';
test('test environment keeps approved phone only',()=>{
 const env={STAFF_TEST_PHONE:fake,SYNCORA_STAFF_DELIVERY:'enabled'};
 assert.equal(oracleSite(env),'https://test.tallyonmob.com');
 assert.equal(allowStaffPhone(fake,env),true);
 assert.equal(allowStaffPhone('919999999992',env),false);
});
test('live delivery requires separate activation',()=>{
 const env={SYNCORA_ORACLE_STAGE:'production'};
 assert.equal(oracleSite(env),'https://tallyonmob.com');
 assert.equal(allowStaffPhone(fake,env),false);
 env.SYNCORA_STAFF_DELIVERY='enabled';
 assert.equal(allowStaffPhone(fake,env),true);
 for(const x of [null,undefined,123,'+91','915999999991',fake+'1']) assert.equal(allowStaffPhone(x,env),false);
});
test('unknown stage cannot select an origin',()=>assert.throws(()=>oracleSite({SYNCORA_ORACLE_STAGE:'https://invalid.example'})));
for(const stage of ['test','production']) test('OTP only accepts '+stage+' web origin and native clients',async t=>{
 const old=process.env.SYNCORA_ORACLE_STAGE;
 process.env.SYNCORA_ORACLE_STAGE=stage;
 t.after(()=>{if(old===undefined)delete process.env.SYNCORA_ORACLE_STAGE;else process.env.SYNCORA_ORACLE_STAGE=old});
 const {otpServer}=await import('../oracle-otp.mjs?stage='+stage);
 const server=otpServer((_,res)=>res.status(200).json({ok:true}));
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>server.close());
 const site=oracleSite();
 for(const origin of ['https://test.tallyonmob.com','https://tallyonmob.com',site+'.invalid',undefined]){
  const r=await fetch('http://127.0.0.1:'+server.address().port+'/api/whatsapp-otp',{method:'POST',headers:{'content-type':'application/json',...(origin?{origin}:{})},body:'{"action":"send"}'});
  assert.equal(r.status,origin===site||!origin?200:403);
 }
});

import {validOracleBackend} from '../api/_lib/oracleSite.js';
test('production and test cannot use each other’s database gateway',()=>{
 for(const url of ['http://kong:8000','http://supabase-kong:8000','http://prod-kong:8000','https://test.tallyonmob.com',undefined]){
   assert.equal(validOracleBackend(url,{}),['http://kong:8000','http://supabase-kong:8000'].includes(url));
   assert.equal(validOracleBackend(url,{SYNCORA_ORACLE_STAGE:'production'}),url==='http://prod-kong:8000');
 }
});
