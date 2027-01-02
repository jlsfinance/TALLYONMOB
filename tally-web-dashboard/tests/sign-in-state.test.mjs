import {test} from 'node:test';
import assert from 'node:assert/strict';
import {signInState} from '../src/lib/signInState.mjs';
const otp={id:'a',email:'wa919999999990@whatsapp.tallyonmob.com',email_confirmed_at:'now'};
const email={...otp,email:'person@example.invalid'};
const check=(user, data, error=null)=>signInState('a',{data:{user}},{data,error});
test('server-linked WhatsApp sign-ins go straight to the account',()=>{
 for(const user of [otp,email,{id:'a',email:'wa-'+'a'.repeat(48)+'@login.syncora.invalid',app_metadata:{syncora_login:'whatsapp'}}])
   assert.equal(check(user,'0010'),'ready');
});
test('email sign-in keeps verification for unlinked and unconfirmed accounts',()=>{
 assert.equal(check(email,null),'missing');
 assert.equal(check({...email,email_confirmed_at:null},'0010'),'email');
});
test('invalid data, wrong user or a profile hint cannot bypass the server',()=>{
 for(const data of [null,'',1234,'12345','xxxx',undefined]) assert.equal(check(otp,data),'error');
 assert.equal(check({...email,id:'b'},'1234'),'error');
 assert.equal(check({...otp,is_anonymous:true},'1234'),'error');
 assert.equal(check(email,'1234',new Error('offline')),'error');
 assert.equal(check({...email,user_metadata:{signup_method:'whatsapp'}},null),'missing');
});
