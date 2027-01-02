import test from 'node:test';
import assert from 'node:assert/strict';
import {savedLineDiscount} from '../src/lib/voucherEditHydration.mjs';
import {computeItemDiscount, editPriceInput, editPrice} from '../src/lib/voucherEditTotals.mjs';

test('100 unrelated edits keep Tally amounts to the paise', () => {
    for (let i=0; i<100; i++) {
        const [qty,rate,amount,pct] = i===0 ? [4,167,665,0.45] : i===1 ? [6,199,1191,0.25]
            : [i,175,i*175-3, Math.round(30000/(i*175))/100];
        const saved=savedLineDiscount({},qty,rate,amount,pct);
        assert.equal(computeItemDiscount(qty,rate,saved.discount_type,saved.discount_value).amount,amount);
    }
});

test('explicit MRP reduction survives re-edit without double deduction',()=>{
    for(const [mrp,percent,rate] of [[218,13,189.66],[227,14,195.22],[258,13,224.46],[267,14,229.62]]){
        const raw_data={mrp_rate:mrp,mrp_discount_type:'PERCENTAGE',mrp_discount_value:percent};
        const saved=savedLineDiscount({raw_data},1,rate,rate,0);
        const price=editPrice(editPriceInput({rate,mrp_rate:mrp,...saved}));
        assert.equal(price.rate,rate);
        assert.equal(price.mrp_discount_value,percent);
        assert.equal(price.discount_value,0);
        assert.equal(savedLineDiscount({raw_data},1,100,100,0).mrp_discount_value,undefined);
    }
});
