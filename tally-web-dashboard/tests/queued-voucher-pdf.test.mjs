import test from 'node:test';
import assert from 'node:assert/strict';
import {queuedDocument,buildQueuedPdf} from '../src/lib/queuedVoucherPdf.mjs';
import {shareVoucherPdf} from '../src/lib/shareVoucherPdf.mjs';

const prefs = {style:'classic',hidden:[]};
const status = 'Pending queue · Awaiting Tally sync';
const base = {voucher_date:'2026-01-01',voucher_number:'MOBILE-000',grand_total:105,party_name:'Example Traders'};
const line = {stock_item_name:'Sample',quantity:1,rate:100,taxable_amount:100,amount:105,gst_rate:5,hsn_code:'6401'};
for(const voucher_type of ['Sales','Purchase','Credit Note','Debit Note','Receipt','Payment','Journal','Contra']) {
    test(voucher_type+' uses the saved snapshot and produces a marked PDF', async()=>{
        const v = {...base,voucher_type};
        if(['Journal','Contra'].includes(voucher_type)) {
            v.ledger_entries = [{ledger_name:'Cash',type:'Dr',amount:105},{ledger_name:'Bank',type:'Cr',amount:105}];
        } else if(['Receipt','Payment'].includes(voucher_type)) {
            v.cash_bank_ledger='Bank';
            assert.deepEqual(queuedDocument(v,status).ledgerLineEntries.map(x=>x.is_debit),[voucher_type==='Receipt',voucher_type==='Payment']);
        } else {
            Object.assign(v,{stock_entries:[line],inventory_entries:[line],sgst_amount:2.5,cgst_amount:2.5});
            const model=queuedDocument(v,status);
            assert.deepEqual(model.items.map(i=>i.amount),[100]);
            assert.equal(model.invoice.net_amount,105);
        }
        const {doc,filename}=await buildQueuedPdf(v,{name:'Demo Co'},status,{invoice:prefs,voucher:prefs});
        assert.match(filename,/\.pdf$/);
        const bytes=Buffer.from(doc.output('arraybuffer'));
        assert.equal(bytes.subarray(0,5).toString(),'%PDF-');
        assert.ok(bytes.length>1500);
        const content=doc.internal.pages.flat().join(' ');
        assert.match(content,/Pending queue/);
        assert.doesNotMatch(content,/MOBILE-000/);
        assert.match(content,v.ledger_entries || v.cash_bank_ledger ? /Bank/ : /Sample/);
    });
}
test('file-only web share and unsupported file fallback',async t=>{
    const v={...base,voucher_type:'Sales',items:[line]};
    const {doc,filename}=await buildQueuedPdf(v,{name:'Demo'},'Saved in Tally',{invoice:prefs});
    assert.doesNotMatch(doc.internal.pages.flat().join(' '),/Pending queue/);
    let payload;
    const nav={share:data=>{payload=data},canShare:()=>true};
    const prev=Object.getOwnPropertyDescriptor(globalThis,'navigator');
    Object.defineProperty(globalThis,'navigator',{value:nav,configurable:true});
    t.after(()=>prev?Object.defineProperty(globalThis,'navigator',prev):delete globalThis.navigator);
    assert.equal(await shareVoucherPdf(doc,filename),true);
    assert.equal(payload.text,undefined);
    assert.equal(payload.files[0].type,'application/pdf');
    assert.equal(await payload.files[0].slice(0,5).text(),'%PDF-');
    nav.canShare=()=>false;
    assert.equal(await shareVoucherPdf(doc,filename),false);
});
test('invoice discount, charges and failure state survive export',()=>{
    const model=queuedDocument({...base,voucher_type:'Sales',items:[{
        ...line,discount_type:'PERCENTAGE',discount_value:10,rate:100,taxable_amount:90
    }],freight_amount:15,packing_amount:2,discount_amount:2},'Tally sync failed');
    assert.equal(model.items[0].discount_percent,10);
    assert.equal(model.invoice.taxable_amount,90);
    assert.equal(model.invoice.status,'failed');
    assert.deepEqual(model.invoice.adjustments.map(row=>row.amount),[15,2,-2]);
});
