import {test} from 'node:test';
import assert from 'node:assert/strict';
import {roleAction} from '../api/_lib/roleAction.js';
test('only authenticated actor, server phone and action-bound codes',async()=>{
 const id='00000000-0000-0000-0000-000000000001';
 const body={op:'send',grant:true,target:id,actor:'fake',phone:'fake'};
 let output,challenge,code;
 const res={status(n){this.code=n;return this},json(v){output=v}};
 const admin={auth:{getUser:async()=>({data:{user:{id}}})},rpc:async(_,args)=>{
  assert.equal(args.p_actor,id);
  challenge=args.p_digest;return {data:{phone:'919999900001',email:'test@example.invalid'}};
 }};
 const fake=async(_,options)=>{
  const data=JSON.parse(options.body);
  assert.equal(data.phone,'919999900001');
  code=data.text.match(/Code (\d{6})/)[1];return {ok:true};
 };
 const headers={authorization:'Bearer fixture'};
 await roleAction({headers:{},body},res,admin,fake);
 assert.equal(res.code,401);
 await roleAction({headers,body},res,admin,fake);
 assert.deepEqual(output,{last4:'0001'});
 const saved=challenge;
 await roleAction({headers,body:{...body,op:'confirm',otp:code}},res,admin,fake);
 assert.equal(challenge,saved);
 await roleAction({headers,body:{...body,op:'confirm',otp:code,grant:false}},res,admin,fake);
 assert.notEqual(challenge,saved);
});
