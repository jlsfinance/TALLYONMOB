import test from 'node:test';
import assert from 'node:assert/strict';
import {saleIssue,invoiceItems,canCorrectSale} from '../src/lib/saleChecks.mjs';
import {queueSale} from '../src/lib/invoiceEntry.mjs';
const line={stock_item_name:'Goods',quantity:100,unit:'BAG',rate:300,gst_rate:18,taxable_amount:30000};
const bill={voucher_type_name:'RETAIL INVOICE',sales_ledger:'Local',items:[line],inventory_entries:[],
    cgst_amount:2700,sgst_amount:2700,taxable_amount:30000,grand_total:30000,syncora_series:'1'};
test('empty inventory cannot hide saved items and mismatched GST stops before queue RPC',async()=>{
    assert.deepEqual(invoiceItems(bill),[line]);
    const issue=await queueSale({rpc:()=>assert.fail('must not queue')},'demo',bill,{});
    assert.match(issue,/35400/);
    assert.match(issue,/30000/);
    assert.equal(saleIssue({...bill,grand_total:35400}),'');
    assert.match(saleIssue({...bill,items:[line,{...line,quantity:0}]}),/Item 2.*quantity/);
    assert.equal(saleIssue({...bill,discount_amount:400,grand_total:35000}),'');
});
test('only explicit pre-import type failures permit correction',()=>{
    const row={voucher_data:bill,status:'failed',error_message:"Voucher type 'RETAIL INVOICE' Tally push ke liye supported nahi hai."};
    assert.ok(canCorrectSale(row));
    for(const patch of [{status:'processing'},{error_message:'Timeout'},{tally_voucher_number:'12'}])
        assert.ok(!canCorrectSale({...row,...patch}));
});
