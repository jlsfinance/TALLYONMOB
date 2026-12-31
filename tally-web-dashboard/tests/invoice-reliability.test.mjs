import test from 'node:test';
import assert from 'node:assert/strict';
import {invoiceRead,recentPreview,verifyPreview} from '../src/lib/invoiceReliability.mjs';

test('network recovery, three retries with backoff',async()=>{
    const delays=[];
    let calls=0;
    const result=await invoiceRead('lines',async()=>{
        calls++;
        if(calls===1) throw new TypeError('Failed to fetch');
        if(calls<4) return {status:503,error:{message:'unavailable'}};
        return {data:42};
    },()=>true,ms=>delays.push(ms));
    assert.equal(result.data,42);
    assert.deepEqual(delays,[400,800,1600]);
});
test('stop after 3 retries, never retry permission errors',async()=>{
    for(const [status,expected] of [[429,4],[504,4],[401,1],[403,1],[404,1]]){
        let count=0;
        await assert.rejects(invoiceRead('company',async()=>{
            count++;return {status,error:{message:'failed'}};
        },()=>true,()=>{}));
        assert.equal(count,expected);
    }
});
test('changing invoice cancels scheduled retries',async()=>{
    let active=true,calls=0;
    await assert.rejects(invoiceRead('voucher',async()=>{
        calls++;throw new Error('offline');
    },()=>active,()=>{active=false}),{name:'AbortError'});
    assert.equal(calls,1);
});
test('expired or invalidated previews cannot be reused',()=>{
    const state={data:{id:42},dataUpdatedAt:1};
    assert.equal(recentPreview(state,500),state.data);
    assert.equal(recentPreview(state,300001),null);
    assert.equal(recentPreview({...state,isInvalidated:true},500),null);
});
test('reject incomplete invoices and partial accounting entries',()=>{
    const voucher={voucher_date:'2026-12-30',total_amount:100},company={name:'Test'};
    const item={quantity:1,rate:100,amount:100};
    verifyPreview(voucher,company,[item],[],false);
    for(const items of [[],[{...item,amount:NaN}],[{...item,stock_item_name:'Amount (details unavailable)'}]])
        assert.throws(()=>verifyPreview(voucher,company,items,[],false));
    assert.throws(()=>verifyPreview({...voucher,item_count:2},company,[item],[],false));
    assert.throws(()=>verifyPreview(voucher,company,[],[{ledger_name:'Cash',amount:100}],true));
});
