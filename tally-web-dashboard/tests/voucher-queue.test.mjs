import test from 'node:test';
import assert from 'node:assert/strict';
import {mergeVoucherQueue} from '../src/lib/voucherQueue.mjs';
const fy={start:'2026-04-01',end:'2027-03-31'};
const date='2026-12-23';
const queued={id:'queued',transaction_type:'Sales',status:'pending',voucher_data:{voucher_date:date,grand_total:105}};
test('queue renders without FY pages and stays first on same date',()=>{
    assert.equal(mergeVoucherQueue([], [queued], fy)[0].total_amount,105);
    const rows=Array.from({length:5062},(_,id)=>({id,voucher_date:date,created_at:date+'T19:00:00'}));
    const merged=mergeVoucherQueue(rows,[queued],fy);
    assert.equal(merged.length,5063);
    assert.equal(merged[0].id,'queued');
});
test('pending edit updates once, keeps GST inclusive amount and leaves cached original intact',()=>{
    const row=Object.freeze({id:'one',voucher_date:date,total_amount:10});
    const edit={...queued,transaction_type:'VOUCHER_EDIT',voucher_data:{voucher_id:'one',grand_total:105,total_amount:100}};
    const merged=mergeVoucherQueue([row],[edit,edit],fy);
    assert.equal(merged.length,1);
    assert.equal(merged[0].total_amount,105);
    assert.equal(mergeVoucherQueue([row],[],fy)[0].total_amount,10);
});
test('filter out deleted, non-voucher and other financial year rows',()=>{
    assert.deepEqual(mergeVoucherQueue([],[
        {...queued,transaction_type:'VOUCHER_DELETE'}, {...queued,transaction_type:'LEDGER_CREATE'},
        {...queued,voucher_data:{voucher_date:'2025-04-01'}}],fy),[]);
});
