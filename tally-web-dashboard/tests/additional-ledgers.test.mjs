import assert from 'node:assert/strict';
import test from 'node:test';
import {calculateVoucherEdit} from '../src/lib/voucherEditTotals.mjs';
import {postedLedger,ledgerIssue} from '../src/lib/additionalLedgers.mjs';
import {hydratePendingVoucher,hydrateSyncedVoucher} from '../src/lib/voucherEditHydration.mjs';
import {resolveHsn} from '../src/lib/invoiceMasterFields.mjs';
const item={stock_item_name:'RTA',quantity:1,rate:1000,gst_rate:5,hsn_code:'11000'};
const rows=[postedLedger('Handling',100,18),postedLedger('Rebate',-20),{...postedLedger('Shipping',5),mode:'percent'}];
test('Tally group code survives display and editing',()=>{
    assert.equal(resolveHsn('11000'),'11000');
    assert.equal(resolveHsn('Stock Group'),'');
});
test('pending edits recalculate percentage and retain signs and GST',()=>{
    const first=calculateVoucherEdit([item],{additionalLedgers:rows});
    const saved=hydratePendingVoucher({voucher_data:{...first,stock_entries:first.lines}});
    const second=calculateVoucherEdit(saved.items,{additionalLedgers:saved.additionalLedgers});
    assert.equal(second.grand_total,1198);
    assert.equal(second.cgst_amount,34);
    assert.equal(second.sgst_amount,34);
    const changed=calculateVoucherEdit([{...item,quantity:2}],{taxMode:'inter',additionalLedgers:saved.additionalLedgers});
    assert.equal(changed.igst_amount,118);
    assert.equal(changed.grand_total,2298);
});
test('synced sales edit excludes the posting account and tax',()=>{
    const entries=[['Buyer',1080,true],['Local',1000,false],['IGST',50,false],['Delivery',40,false],['Rebate',10,true]]
        .map(([ledger_name,amount,is_debit])=>({ledger_name,amount,is_debit}));
    const saved=hydrateSyncedVoucher({voucher_type:'Sales',sales_ledger:'Local',party_name:'Buyer',total_amount:1080},
        entries,[{...item,amount:1000}],[],()=>5);
    assert.deepEqual(saved.additionalLedgers.map(r=>[r.ledger_name,r.deduct]),[['Delivery',false],['Rebate',true]]);
});
test('disallow a deleted, unknown, party or posting ledger',()=>{
    for(const name of ['Removed','Unknown','Buyer','Local'])
        assert.ok(ledgerIssue([postedLedger(name,5)],[{name:'Removed',is_deleted:true},{name:'Local'},{name:'Buyer'}],'Buyer','Local'));
});
