import test from 'node:test';
import assert from 'node:assert/strict';
import {queuedDocument,buildQueuedPdf} from '../src/lib/queuedVoucherPdf.mjs';
import {shareVoucherPdf} from '../src/lib/shareVoucherPdf.mjs';

import {getDocument} from 'pdfjs-dist/legacy/build/pdf.mjs';

// Embedded fonts encode text as glyph IDs in the PDF stream.
async function pageText(doc) {
    const pdf=await getDocument({data:new Uint8Array(doc.output('arraybuffer')),disableFontFace:true}).promise;
    try {
        const pages=[];
        for(let i=1;i<=pdf.numPages;i++) {
            const page=await pdf.getPage(i);
            const content=await page.getTextContent();
            pages.push(content.items.map(item=>item.str).join(' ').replace(/\s+/g,' '));
        }
        return pages;
    } finally {
        await pdf.destroy();
    }
}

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

test('web series sales use the tax invoice only while pending',async()=>{
    const sale={...base,voucher_type:'Retail GST',voucher_number:'GST-42',invoiceNumber:'GST-42',
        sales_ledger:'Sales',voucher_number_series:'Default',source:'mobile',items:[line],
        cgst_amount:2.5,sgst_amount:2.5,consignee_name:'Ship Party'};
    const render=async(v,state=status)=>{
        const {doc}=await buildQueuedPdf(v,{name:'Demo',bank_account_no:'SECRET'},state,
            {invoice:{...prefs,hidden:['account']},voucher:prefs});
        return pageText(doc);
    };
    const [page]=await render(sale);
    for(const value of ['Tax Invoice','Ship Party','Sample','GST-42','Pending queue','CGST','SGST','105.00'])
        assert.ok(page.includes(value),value);
    assert.doesNotMatch(page,/SECRET/);
    const pages=await render({...sale,items:Array(40).fill(line)});
    assert.equal(pages.length,2);
    assert.equal(pages.join(' ').match(/Sample/g).length,40);
    assert.ok(pages.every(p=>p.includes('Pending queue')));
    for(const state of ['Saved in Tally','Synced to Tally','Tally sync failed','Tally sync in progress'])
        assert.doesNotMatch((await render(sale,state)).join(' '),/City\/Port of Loading/);
});

test('pending sale prints rate and amount columns for local and interstate tax',async()=>{
    for(const inter of [true,false]) {
        const voucher={...base,voucher_type:'Sales',syncora_series:'1',grand_total:223,
            items:[line,{...line,gst_rate:18}],...(inter?{igst_amount:23}:{cgst_amount:11.5,sgst_amount:11.5})};
        const {doc}=await buildQueuedPdf(voucher,{name:'Demo'},status,{invoice:prefs});
        const text=(await pageText(doc)).join(' ');
        for(const key of ['Taxable','Value','Total','Tax Amount','Issuing Signatory','Designation','23.00',
            ...(inter?['IGST','5%','18%']:['SGST/UTGST','2.5%','9%'])]) assert.ok(text.includes(key),key);
    }
});

test('pending invoice separates item percentages, fixed discounts and bill discount',async()=>{
    const items=[{...line,discount_type:'PERCENTAGE',discount_value:10,taxable_amount:90},
        {...line,discount_type:'AMOUNT',discount_amount:12.5,taxable_amount:87.5}];
    const v={...base,voucher_type:'Sales',syncora_series:'1',items,discount_amount:3,grand_total:174.5};
    const {doc}=await buildQueuedPdf(v,{name:'Demo'},status,{invoice:prefs});
    const text=(await pageText(doc)).join(' ');
    for(const value of ['Discount','10%','12.50','-3.00','174.50']) assert.ok(text.includes(value),value);
});

test('pending web sale omits declarations below signatures and retains light page status',async()=>{
    const v={...base,voucher_type:'Sales',syncora_series:'1',items:[line]};
    const {doc}=await buildQueuedPdf(v,{name:'Demo',jurisdiction:'Etawah'},status,{invoice:prefs});
    const [page]=await pageText(doc);
    assert.doesNotMatch(page,/JURISDICTION|Computer Generated Invoice/i);
    assert.match(doc.internal.pages[1].join(' '),/0\.902 g/);
    assert.match(page,/Pending queue - Awaiting Tally sync \| 1 \/ 1/);
});
