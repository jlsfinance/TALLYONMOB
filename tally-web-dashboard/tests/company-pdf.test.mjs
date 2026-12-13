import {test} from 'node:test';
import assert from 'node:assert/strict';
import {jsPDF} from 'jspdf';
import QRCode from 'qrcode';
import {createInvoicePdf} from '../src/lib/invoicePdfDocument.mjs';
import {renderPersonalInvoice} from '../src/lib/personalInvoice.mjs';
import {savePdfDefaults,fetchPdfDefaults} from '../src/lib/invoicePreferences.mjs';

test('company defaults isolate invoice and accounting formats, exclude payment data and locked fields',async()=>{
    const rows = new Map();
    const db = {from(table){
        assert.equal(table,'company_invoice_preferences');
        return {
            upsert(row,opts){
                assert.equal(opts.onConflict,'company_id,document_kind');
                assert.deepEqual(Object.keys(row).sort(),['company_id','document_kind','hidden','style']);
                rows.set(row.company_id+row.document_kind,row);
                return {select:()=>({single:()=>({data:row})})};
            },
            select:()=>({eq:(key,id)=>({data:[...rows.values()].filter(r=>r[key]===id)})})
        };
    }};
    await savePdfDefaults(db,'A','invoice',{hidden:['phone','date','partyName','number','phone'],upiId:'example@test'});
    await savePdfDefaults(db,'A','voucher',{hidden:['ledger']});
    const a=await fetchPdfDefaults(db,'A');
    assert.deepEqual(a.invoice.hidden,['phone']);
    assert.deepEqual(a.voucher.hidden,['ledger']);
    assert.deepEqual(await fetchPdfDefaults(db,'B'),{});
    await assert.rejects(fetchPdfDefaults({from:()=>({select:()=>({eq:()=>({error:Error('offline')})})})},'A'),/offline/);
});

test('compress the same A4 invoice and full-resolution UPI QR',async()=>{
    const sizes=[];
    for(const doc of [new jsPDF(),createInvoicePdf()]){
        await renderPersonalInvoice(doc,{
            invoice:{voucher_type:'Sales',invoice_number:'TEST-6',invoice_date:'2026-12-09',party_ledger_name:'Sample Buyer',taxable_amount:118,net_amount:118},
            company:{name:'Sample Business',business_name:'Sample Business',upi_id:'example@test',qr_enabled:true},upiId:'example@test',
            items:[{stock_item_name:'Sample',amount:118,quantity:2,rate:59}],hsnSummary:[],visibility:{},
            hidden:[],qr:(uri,width)=>QRCode.toDataURL(uri,{width,margin:4,errorCorrectionLevel:'M',color:{dark:'#0f172a',light:'#ffffff'}})
        });
        sizes.push(doc.output('arraybuffer').byteLength);
        assert.equal(doc.getNumberOfPages(),1);
        if(process.env.WRITE_PDF_FIXTURE) doc.save('.local-preview/sample-'+sizes.length+'.pdf');
    }
    console.log('Invoice bytes before and after',sizes);
    assert.ok(sizes[1]<sizes[0]/2);
});
