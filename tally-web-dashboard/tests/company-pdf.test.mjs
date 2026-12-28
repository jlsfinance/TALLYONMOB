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

test('MRP copies each pre-discount rate only for opted-in invoice PDFs',async()=>{
    for(const hidden of [[],['showRateAsMrp'],['showRateAsMrp','rate']]){
        const doc=new jsPDF();
        await renderPersonalInvoice(doc,{
            invoice:{voucher_type:'Sales',invoice_number:'TEST',invoice_date:'2026-12-26',taxable_amount:1697.8,net_amount:1697.8},
            company:{name:'Sample'},hsnSummary:[],hidden,
            visibility:{hasRate:true,hasQty:true,hasDiscount:true,hasUnit:true,hasHSN:true},
            items:[319,329].map((rate,i)=>({stock_item_name:'20014',rate,quantity:i?6:2,unit:'PAIR',discount_percent:35,amount:i?1283.10:414.70}))
        });
        const pdf=doc.output();
        assert.equal(pdf.includes('(MRP)'),hidden.length===1);
        for(const rate of ['319.00','329.00'])
            assert.equal(pdf.split('('+rate+')').length-1,[1,2,0][hidden.length]);
        assert.ok(pdf.includes('1,697.80') || pdf.includes('1697.80'));
    }
});

test('MRP selection survives company preferences and omits missing prices',async()=>{
    const {mrpValues,setMrpMode}=await import('../src/lib/pdfMrp.mjs');
    const {pdfDefaults}=await import('../src/lib/invoicePreferences.mjs');
    const items=[{rate:289,discount_percent:33,raw_data:{mrp_rate:310},master_mrp:320},
        {rate:80,discount_amount:5},{rate:70,master_mrp:95},{rate:99}];
    const flags=mode=>pdfDefaults({hidden:setMrpMode(['showRateAsMrp'],mode)},false).hidden;
    assert.deepEqual(mrpValues(items,flags('discountedMrp')),[289,80,null,null]);
    assert.deepEqual(mrpValues(items.slice(2),flags('discountedMrp')),[]);
    assert.deepEqual(mrpValues(items,flags('actualMrp')),[310,null,95,null]);
    assert.deepEqual(mrpValues(items.slice(3),flags('actualMrp')),[]);
    assert.deepEqual(mrpValues(items,flags('')),[]);
    for(const [mode,rows,header,price] of [['discountedMrp',items,true,'289.00'],['actualMrp',items,true,'310.00'],['discountedMrp',items.slice(2),false,'']]){
        const doc=new jsPDF();
        await renderPersonalInvoice(doc,{invoice:{voucher_type:'Sales',invoice_number:'Test',invoice_date:'2026-12-26'},company:{name:'Test'},
            items:rows,visibility:{hasRate:true},hidden:flags(mode),hsnSummary:[]});
        const pdf=doc.output();
        assert.equal(pdf.includes('(MRP)'),header);
        if(price) assert.ok(pdf.includes('('+price+')'));
        assert.equal(pdf.split('(99.00)').length-1,1);
    }
});
