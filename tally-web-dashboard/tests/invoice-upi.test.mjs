import test from 'node:test';
import assert from 'node:assert/strict';
import {invoiceUpiUri,validUpi} from '../src/lib/invoiceUpi.mjs';
import {readPreferences,preferenceKey} from '../src/lib/invoicePreferences.mjs';
const bill = {voucher_type:'Sales',invoice_number:'S 21/25',net_amount:789.5};

test('payment QR links a single payee, current invoice and INR amount',()=>{
    const uri = invoiceUpiUri(bill,'Example & Co',' shop.1@bank ');
    assert.equal(new URL(uri).protocol,'upi:');
    assert.deepEqual(Object.fromEntries(new URL(uri).searchParams),
        {pa:'shop.1@bank',pn:'Example & Co',am:'789.50',cu:'INR',tn:'Inv S 21/25'});
    assert.equal(new URL(invoiceUpiUri({...bill,net_amount:6},'Example','shop@bank')).searchParams.get('am'),'6.00');
});
test('no collection QR for invalid addresses, non-sales or inactive invoices',()=>{
    for(const value of ['','@bank','user@','a@@b','a@b&am=1','user name@bank']) assert.equal(validUpi(value),false);
    for(const changes of [{voucher_type:'Purchase'},{voucher_type:'Receipt'},{voucher_type:'Payment'},{voucher_type:'Credit Note'},
        {is_optional:true},{is_cancelled:true},{net_amount:0},{net_amount:-3}]) assert.equal(invoiceUpiUri({...bill,...changes},'Company','shop@bank'),'');
});
test('save, hide and explicitly remove a UPI address per user and company',()=>{
    const key=preferenceKey('u','c',false);
    for(const upiId of ['shop@bank','']){
        const storage = {getItem:k=>k===key?JSON.stringify({style:'busy',hidden:['upi'],upiId}):null};
        assert.deepEqual(readPreferences(storage,key),{style:'busy',hidden:['upi'],upiId});
        assert.equal(readPreferences(storage,preferenceKey('u','c2',false)).upiId,undefined);
        assert.equal(readPreferences(storage,preferenceKey('u2','c',false)).upiId,undefined);
    }
});
