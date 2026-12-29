import test from 'node:test';
import assert from 'node:assert/strict';
import {ledgerNoteTotals} from '../src/lib/createNote.mjs';
import {queuedDocument,buildQueuedPdf} from '../src/lib/queuedVoucherPdf.mjs';
import {noteLines} from '../src/lib/noteLines.mjs';

const status='Pending queue · Awaiting Tally sync';
const prefs={invoice:{style:'classic',hidden:[]}};
const ledger='CD ON CEMENT WITH GST@18%';
for (const [type,account,base,tax,total] of [['Credit Note','sales_ledger',338.98,30.51,400],['Debit Note','purchase_ledger',147.09,13.24,173.57]]) {
    test(type+' queues no stock for a ledger note, prints original reference and reconciles posted amounts',async()=>{
        const t=ledgerNoteTotals(base,'18',{taxMode:'intra'});
        assert.deepEqual([t.lines,t.cgst_amount,t.sgst_amount,t.grand_total],[[],tax,tax,total]);
        const v={...t,total_amount:t.taxable_amount,stock_entries:t.lines,inventory_entries:t.lines,
            voucher_type:type,[account]:ledger,note_gst_rate:18,party_name:'ACC LIMITED',
            voucher_date:'2026-10-08',original_invoice_number:'OLD-443',original_invoice_date:'2026-09-01'};
        const {doc}=await buildQueuedPdf(v,{name:'AMAN TRADERS'},status,prefs);
        const output=doc.internal.pages.flat().join(' ');
        for(const val of [ledger,type+' No.','OLD-443',base.toFixed(2),total.toFixed(2)]) assert.ok(output.includes(val),val);
        const entries=[[ledger,base],['CGST',tax],['SGST',tax],['ACC LIMITED',total]].map(([ledger_name,amount],i)=>({ledger_name,amount,is_debit:(i<3)===(type==='Credit Note')}));
        const read=noteLines([],entries,type,v.party_name,total,tax*2);
        assert.equal(read.items[0].stock_item_name,ledger);
        assert.equal(read.items[0].amount,base);
        v.stock_entries=[{stock_item_name:'Cement',quantity:2,rate:100,gst_rate:18}];
        assert.deepEqual(queuedDocument(v,status).items.map(i=>i.stock_item_name),['Cement']);
    });
}
test('blank GST and invalid amounts are rejected, explicit zero and inter-state tax work',()=>{
    assert.throws(()=>ledgerNoteTotals(100,'',{}));
    assert.throws(()=>ledgerNoteTotals(0,18,{}));
    assert.equal(ledgerNoteTotals(100,'0',{}).grand_total,100);
    assert.equal(ledgerNoteTotals(100,'18',{taxMode:'inter'}).igst_amount,18);
});
test('queued purchase prints supplier and distinct posted charge names',async()=>{
    const v={voucher_type:'Purchase',voucher_date:'2026-12-27',party_name:'SOMANY CERAMICS',grand_total:115,
        stock_entries:[{stock_item_name:'IVORY',quantity:1,rate:100}],freight_amount:5,packing_amount:10,
        freight_ledger:'Freight Insurance',packing_ledger:'Additional Fuel & Input Cost'};
    const {doc}=await buildQueuedPdf(v,{name:'AMAN TRADERS'},status,prefs);
    const text=doc.internal.pages.flat().join(' ');
    for (const piece of ['for SOMANY CERAMICS','Freight Insurance','Additional Fuel & Input Cost','115.00']) assert.ok(text.includes(piece),piece);
});

import {taxOnCharges} from '../src/lib/createNote.mjs';
import {calculateVoucherEdit} from '../src/lib/voucherEditTotals.mjs';
test('taxable purchase charges keep the stock base separate from the GST base',()=>{
    const options={taxMode:'inter',freight:1936.86,packing:19562.26,roundOff:-0.16};
    const t=taxOnCharges(calculateVoucherEdit([{quantity:500,rate:387.37152,gst_rate:18}],options),options);
    assert.deepEqual([t.subtotal,t.taxable_amount,t.igst_amount,t.grand_total],[193685.76,215184.88,38733.28,253918]);
    assert.throws(()=>taxOnCharges({...t,lines:[{gst_rate:5},{gst_rate:18}]},options));
});
