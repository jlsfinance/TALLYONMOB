import test from 'node:test';
import assert from 'node:assert/strict';
import {inferRounding} from '../src/lib/companyRounding.mjs';
import {calculateVoucherEdit} from '../src/lib/voucherEditTotals.mjs';
import {queuedDocument,buildQueuedPdf} from '../src/lib/queuedVoucherPdf.mjs';

test('invoice 2777 takes a signed bill discount once and rounds the resulting payable',()=>{
    const line={quantity:1,rate:100,discount:33,gst_rate:5};
    for(const billDiscount of [-6.38,6.38]){
        const v=calculateVoucherEdit([line,line],{billDiscount});
        assert.equal(v.taxable_amount,134);
        assert.equal(v.gst_amount,6.7);
        assert.equal(v.cgst_amount,3.35);
        assert.equal(v.sgst_amount,3.35);
        assert.equal(v.grand_total,134.32);
        const rounded=calculateVoucherEdit([line,line],{billDiscount,autoRound:true});
        assert.equal(rounded.round_off,-0.32);
        assert.equal(rounded.grand_total,134);
        const {invoice}=queuedDocument({...rounded,items:rounded.lines},'Pending');
        assert.equal(invoice.net_amount,134);
        assert.equal(invoice.adjustments[0].amount,-6.38);
    }
});
test('requires consistent posted rounding, distinguishes purchase signs and rejects sparse history',()=>{
    const infer=(deltas,family='Sales')=>inferRounding(deltas.map((_,id)=>({id,total_amount:100})),
        deltas.map((d,id)=>({voucher_id:id,ledger_name:'ROUND OFF',is_debit:d<0,amount:Math.abs(d)})),family);
    assert.deepEqual(infer([-.32,.45,-.16]),{ledger:'ROUND OFF',mode:'nearest'});
    assert.equal(infer([.76,.31,.1]).mode,'up');
    assert.equal(infer([.76,.31,.1],'Purchase').mode,'down');
    assert.equal(infer([.78,.05,-.6]),null);
    assert.equal(infer([.23]),null);
    assert.equal(infer([0,0,0]),null);
});

test('old inconsistent negative discounts cannot be shared as an inflated invoice',async()=>{
    await assert.rejects(buildQueuedPdf({taxable_amount:134,cgst_amount:3.35,sgst_amount:3.35,
        discount_amount:-6.38,grand_total:147.08},{},'Pending'),/discount does not match/);
});

test('percent is calculated after item discounts and GST, before charges and round off',()=>{
    const line={quantity:2,rate:100,discount:33,gst_rate:5};
    const calculate=percent=>calculateVoucherEdit([line],{billDiscountPercent:percent,freight:10,autoRound:true});
    assert.equal(calculate(5).discount_amount,7.04);
    assert.equal(calculate(5).grand_total,144);
    assert.equal(calculate(0).discount_amount,0);
    assert.equal(calculate(100).discount_amount,140.70);
    assert.throws(()=>calculate(100.01),/100%/);
    assert.equal(calculateVoucherEdit([{...line,rate:10.05,discount:0}],{billDiscountPercent:5}).discount_amount,1.06);
});

test('bill discount includes GST after the item discount',()=>{
    const items=[{quantity:1,rate:640,discount:33,gst_rate:5}];
    for(const taxMode of ['intra','inter']){
        const options={taxMode,billDiscountPercent:4.765};
        const bill=calculateVoucherEdit(items,options);
        assert.equal(bill.taxable_amount,428.80);
        assert.equal(bill.discount_amount,21.45);
        assert.equal(bill.gst_amount,21.44);
        assert.equal(bill.grand_total,428.79);
        const rounded=calculateVoucherEdit(items,{...options,autoRound:true});
        assert.equal(rounded.round_off,0.21);
        assert.equal(rounded.grand_total,429);
    }
});

test('equal CGST and SGST are included in the bill discount base',()=>{
    for(const [rate,base,half,discount,total] of [[93.38,31.75,0.79,1.59,31.74],[100,34,0.85,1.70,34]]) {
        const bill=calculateVoucherEdit([{quantity:1,rate,discount:66,gst_rate:5}],{billDiscountPercent:4.76});
        assert.deepEqual([bill.taxable_amount,bill.cgst_amount,bill.sgst_amount,bill.discount_amount,bill.grand_total],
            [base,half,half,discount,total]);
        assert.equal(bill.lines[0].gst_amount,half*2);
    }
    const row={quantity:1,rate:31.75,gst_rate:5};
    const bill=calculateVoucherEdit([row,{...row,gst_rate:18},row]);
    assert.equal(bill.cgst_amount,4.45);
    assert.equal(bill.sgst_amount,bill.cgst_amount);
    assert.ok(bill.lines.every(line=>line.cgst_amount===line.sgst_amount));
    assert.equal(calculateVoucherEdit([row],{taxMode:'inter'}).igst_amount,1.59);
});

test('4.76% of 1050 deducts 49.98 before optional rupee rounding',()=>{
    const items=[{quantity:1,rate:1000,gst_rate:5}];
    for (const taxMode of ['intra','inter']) {
        const options={taxMode,billDiscountPercent:4.76};
        const raw=calculateVoucherEdit(items,options);
        assert.deepEqual([raw.taxable_amount,raw.gst_amount,raw.discount_amount,raw.grand_total],[1000,50,49.98,1000.02]);
        const rounded=calculateVoucherEdit(items,{...options,autoRound:true});
        assert.deepEqual([rounded.round_off,rounded.grand_total],[-0.02,1000]);
    }
});
