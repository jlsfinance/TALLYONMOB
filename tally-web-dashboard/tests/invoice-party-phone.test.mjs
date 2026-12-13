import test from 'node:test';
import assert from 'node:assert/strict';
import {invoicePartyPhone,invoicePhoneTarget,addMissingLedgerPhone} from '../src/lib/invoicePartyPhone.mjs';

const id='00000000-1234-1234-1234-123456789012';
const ledger={id,company_id:'A',name:'Sample Traders',phone:null,parent:'Sundry Debtors'};
const invoice={party_ledger_id:id,party_ledger_name:'Sample Traders',company_id:'A',party_ledger:ledger};
test('Only authorised users can add to the invoice party',()=>{
    assert.equal(invoicePhoneTarget(invoice,'A',true),ledger);
    assert.equal(invoicePhoneTarget(invoice,'A',false),null);
    assert.equal(invoicePhoneTarget(invoice,'B',true),null);
    assert.equal(invoicePhoneTarget({...invoice,ambiguousParty:true},'A',true),null);
    assert.equal(invoicePhoneTarget({...invoice,party_ledger_id:'other'},'A',true),null);
    for(const fields of [{company_id:'B'},{is_deleted:true},{name:'Other'},{parent:'Cash-in-Hand'},{parent:'Bank Accounts'}]){
        assert.equal(invoicePhoneTarget({...invoice,party_ledger:{...ledger,...fields}},'A',true),null);
    }
});
test('Existing contact numbers are preserved',()=>{
    for(const v of [{...invoice,party_mobile:'1234567890'},{...invoice,party_phone:'1234567890'},
        {...invoice,party_ledger:{...ledger,mobile:'1234567890'}},{...invoice,party_ledger:{...ledger,phone:' 1234567890 '}}]){
        assert.equal(invoicePartyPhone(v),'1234567890');
        assert.equal(invoicePhoneTarget(v,'A',true),null);
    }
});
function mock(data){
    const filters={};
    return {filters,from(table){assert.equal(table,'ledgers');return this;},
        update(fields){assert.deepEqual(fields,{phone:'1234567890'});return this;},
        eq(k,v){filters[k]=v;return this;},is(k,v){assert.equal(v,null);filters[k]=v;return this;},
        select(){return this;},async maybeSingle(){return {data}}};
}
test('Conditional phone add targets only an active party in this company',async()=>{
    for(const phone of [null,'','  ']){
        const db=mock({id});
        await addMissingLedgerPhone(db,'A',{...ledger,phone},'1234567890');
        assert.deepEqual(db.filters,{id,company_id:'A',name:ledger.name,is_deleted:false,phone});
    }
});
test('Reject changes to a ledger that was already updated elsewhere',async()=>{
    await assert.rejects(addMissingLedgerPhone(mock(null),'A',ledger,'1234567890'),/party has changed/);
    await assert.rejects(addMissingLedgerPhone(mock({id}),'A',{...ledger,phone:'9999999999'},'1234567890'),/Reload/);
});
