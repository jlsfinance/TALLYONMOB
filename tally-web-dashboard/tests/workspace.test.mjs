import test from 'node:test';
import assert from 'node:assert/strict';
import {jsPDF} from 'jspdf';
import {readAllPages} from '../src/lib/readAllPages.mjs';
import {salesFigures,uniqueLedgers} from '../src/lib/bookLists.mjs';
import {preferenceKey,readPreferences,invoiceSections,voucherSections} from '../src/lib/invoicePreferences.mjs';
import {renderPersonalInvoice} from '../src/lib/personalInvoice.mjs';
import {renderAccountingVoucher} from '../src/lib/accountingVoucher.mjs';

test('full register uses all pages and counts posted sales once in paise',async()=>{
    const rows=Array.from({length:2501},(_,id)=>({id,name:'Party '+id,voucher_type:'Sales',grand_total:-0.11}));
    const {data}=await readAllPages(()=>({range:(from,to)=>({data:rows.slice(from,to+1)})}));
    assert.equal(uniqueLedgers(data).length,2501);
    const ignored=[{is_optional:true},{is_cancelled:true},{is_deleted:true},{sync_status:'pending'},{sync_status:'processing'},{sync_status:'failed'},{voucher_type:'Purchase'}];
    assert.deepEqual(salesFigures([...data,...ignored.map(v=>({...rows[0],...v}))]),{count:2501,total:275.11});
});
test('party names collapse case and spacing but retain conflicting GST registrations',()=>{
    const a={id:1,name:'ABC  Works'},b={id:2,name:' abc works ',master_id:99,gstin:'A'};
    assert.deepEqual(uniqueLedgers([a,b]),[b]);
    assert.equal(uniqueLedgers([b,{...b,gstin:'B'}]).length,2);
});
test('preferences are isolated and identity fields cannot be hidden',()=>{
    const key=preferenceKey('u','c',false);
    const storage={getItem:k=>k===key?JSON.stringify({hidden:['phone','date','party','invoice_number']}):null};
    assert.deepEqual(readPreferences(storage,key).hidden,['phone']);
    for(const k of [preferenceKey('x','c',false),preferenceKey('u','d',false),preferenceKey('u','c',true)])assert.deepEqual(readPreferences(storage,k).hidden,[]);
});
const invoice={voucher_type:'Sales',voucher_number:'QA-909',voucher_date:'2026-12-09',party_ledger_name:'PartySample',net_amount:1789,narration:'PrivateNotes',party_phone:'9988123456'};
const company={name:'CompanySample',phone:'8888777766'};
const allKeys=sections=>sections.flatMap(([,fields])=>Object.keys(fields));
for(const type of ['Sales','Purchase','Receipt','Payment','Journal','Contra']){
    test(type+' exported PDF preserves identity and excludes hidden content',async()=>{
        const doc=new jsPDF();
        const opts={company,invoice:{...invoice,voucher_type:type},ledgerEntries:[],items:[{name:'PrivateItem',amount:1789}],visibility:{},hsnSummary:[]};
        if(['Sales','Purchase'].includes(type))await renderPersonalInvoice(doc,{...opts,hidden:allKeys(invoiceSections)});
        else renderAccountingVoucher(doc,{...opts,hidden:allKeys(voucherSections)});
        const bytes=doc.output();
        for(const value of ['PartySample','QA-909','2026'])assert.ok(bytes.includes(value),value);
        for(const value of ['CompanySample','PrivateItem','PrivateNotes','8888777766','9988123456','1,789'])assert.ok(!bytes.includes(value),value);
    });
}

test('hiding contact details keeps the original Classic grid, invoice number and tax table',async()=>{
    const doc=new jsPDF();
    const source={...invoice,invoice_number:2426,invoice_date:'2026-12-09',net_amount:118,taxable_amount:100};
    await renderPersonalInvoice(doc,{invoice:source,company,items:[{stock_item_name:'Sample',quantity:2,amount:100,rate:50}],
        visibility:{hasQty:true,hasRate:true,hasHSN:true,hasGST:true},hsnSummary:[{hsn:'1234',taxable:100,cgst:9,sgst:9,total:118}],
        hidden:['phone','partyPhone']});
    const bytes=doc.output();
    for (const field of ['Invoice No.','2426','TAX INVOICE','PartySample','Description of Goods','Tax Analysis:','Authorized Signatory']) assert.ok(bytes.includes(field),field);
    assert.ok(!bytes.includes(company.phone) && !bytes.includes(source.party_phone));
    assert.equal(source.party_phone,'9988123456');
});
