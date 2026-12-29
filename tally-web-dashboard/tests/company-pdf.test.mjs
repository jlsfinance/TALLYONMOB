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

test('Obsolete MRP settings cannot copy selling rates or current master prices to invoices',async()=>{
    const {mrpValues}=await import('../src/lib/pdfMrp.mjs');
    const {pdfDefaults}=await import('../src/lib/invoicePreferences.mjs');
    const items=[{rate:289,discount_percent:33,master_mrp:320},{rate:80,discount_amount:5}];
    for(const flag of ['showRateAsMrp','discountedMrp','actualMrp','hideMrp']){
        assert.deepEqual(pdfDefaults({hidden:[flag,'hsn']},false).hidden,['hsn']);
        assert.deepEqual(mrpValues(items,[flag]),[]);
        assert.deepEqual(mrpValues([...items,{raw_data:{mrp_rate:'219'}}],[flag]),[null,null,219]);
    }
    assert.deepEqual(mrpValues([{rate:90,raw_data:{line_index:'0'}}]),[null]);
    assert.deepEqual(mrpValues([{rate:90,mrp_modified:false}]),[null]);
});

test('Default PDF keeps the MRP column and separate prices for repeated stock across companies',async()=>{
    const {orderedStockLines}=await import('../src/lib/itemMrp.mjs');
    for (const company of ['First','Second']) {
        const items=orderedStockLines([
            {stock_item_name:'Th',quantity:100,rate:10,amount:1000,master_mrp:209,raw_data:{line_index:'2',mrp_rate:'219.00'}},
            {stock_item_name:'Other',quantity:1,rate:7770,amount:7770,master_mrp:999,raw_data:{line_index:'0'}},
            {stock_item_name:'Th',quantity:1,rate:100,amount:100,master_mrp:209,raw_data:{line_index:'1',mrp_rate:'209.00'}}
        ]);
        const doc=new jsPDF();
        await renderPersonalInvoice(doc,{invoice:{voucher_type:'Sales',invoice_number:'104',invoice_date:'2026-12-24',taxable_amount:8870,net_amount:8870},
            company:{name:company},items,visibility:{hasQty:true,hasRate:true},hidden:[],hsnSummary:[]});
        const pdf=doc.output();
        assert.ok(pdf.includes('(MRP)') && pdf.includes('(209.00)'));
        assert.ok(pdf.indexOf('(219.00)')>pdf.indexOf('(209.00)'));
        assert.ok(!pdf.includes('(999.00)') && /8,?870\.00/.test(pdf));
    }
});
