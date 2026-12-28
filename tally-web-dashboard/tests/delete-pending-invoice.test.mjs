import test from 'node:test';
import assert from 'node:assert/strict';
import {isPendingInvoice, deletePendingInvoice} from '../src/lib/deletePendingInvoice.mjs';

const row = {id:'q1', company_id:'A', transaction_type:'Sales', status:'pending',
    updated_at:'2026-12-28T12:00:00Z', synced_at:null, voucher_data:{invoiceNumber:'S-1'}};

test('only pending invoice creations for the selected company are eligible', async () => {
    assert.ok(isPendingInvoice(row,'A'));
    assert.ok(isPendingInvoice({...row,transaction_type:'Purchase'},'A'));
    assert.ok(isPendingInvoice({...row,transaction_type:'Retail',voucher_data:{syncora_series:'1',voucher_type_name:'Retail'}},'A'));
    for (const invalid of [
        {company_id:'B'}, {id:null}, {synced_at:'today'}, {tally_voucher_number:'10'},
        ...['synced','processing','failed','deleted'].map(status=>({status})),
        ...['LEDGER_CREATE','VOUCHER_EDIT','VOUCHER_DELETE','Receipt'].map(transaction_type=>({transaction_type})),
        {voucher_data:{is_modification:true}}, {voucher_data:{original_voucher_id:'t1'}},
    ]) assert.equal(await deletePendingInvoice(null,{...row,...invalid},'A'),false);
});

test('scoped delete only succeeds if the same pending version was actually removed', async () => {
    const filters = {};
    let response = {data:{id:'q1'}};
    const db = {
        from(table){assert.equal(table,'pending_transactions');return this},
        delete(){return this},
        eq(field,value){filters[field]=value;return this},
        is(field,value){return this.eq(field,value)},
        select(fields){assert.equal(fields,'id');return this},
        maybeSingle(){return response},
    };
    assert.ok(await deletePendingInvoice(db,row,'A'));
    const {voucher_data, ...expected} = row;
    assert.deepEqual(filters,expected);
    response={data:null};
    assert.equal(await deletePendingInvoice(db,row,'A'),false);
    response={error:new Error('permission denied')};
    await assert.rejects(deletePendingInvoice(db,row,'A'),/permission denied/);
});
