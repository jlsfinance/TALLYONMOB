import test from 'node:test';
import assert from 'node:assert/strict';
import {buildVoucherPdf} from '../src/lib/buildVoucherPdf.mjs';
import {getDocument} from 'pdfjs-dist/legacy/build/pdf.mjs';

const sale={voucher_type:'Sales',voucher_number:'T-1',voucher_date:'2027-01-01',party_ledger_name:'Test Buyer',total_amount:182.70,igst_amount:8.70};
const row={stock_item_name:'Test Shirt',unit:'pcs',quantity:2,rate:100,amount:174,discount_percent:13,hsn_code:'620444',gst_rate:5};
const fields={print_format:'rai-v1',print_design:'ABC123',print_size_cm:'16-22',print_net_rate:'87.00'};
async function text(raw_data){
    const doc=await buildVoucherPdf({invoice:sale,companyInfo:{name:'Test Seller'},items:[{...row,raw_data}],hidden:[],template:'prism-grid'});
    const pdf=await getDocument({data:new Uint8Array(doc.output('arraybuffer')),disableFontFace:true}).promise;
    try {return (await (await pdf.getPage(1)).getTextContent()).items.map(i=>i.str).join(' ');}
    finally {await pdf.destroy();}
}
test('Tally print fields on a matching synced line',async()=>{
    const t=await text(fields);
    for(const key of ['ABC123','16-22','87.00','174.00','182.70','Test Buyer','T-1']) assert.ok(t.includes(key),key+' missing '+t);
});
test('Normal and mismatched lines retain ordinary grid',async()=>{
    for(const raw of [{},{...fields,print_net_rate:'99.00'}]){
        const t=await text(raw);
        assert.match(t,/Test Shirt/);assert.doesNotMatch(t,/ABC123/);
    }
});

test('Validated RAI metadata also renders from the default sales and purchase paths',async()=>{
    for(const voucher_type of ['Sales','Purchase']){
        const doc=await buildVoucherPdf({invoice:{...sale,voucher_type},companyInfo:{name:'Test Seller'},
            items:[{...row,gst_rate:undefined,tax_rate:5,raw_data:fields}],hidden:[],template:'classic'});
        const pdf=await getDocument({data:new Uint8Array(doc.output('arraybuffer')),disableFontFace:true}).promise;
        try {
            const t=(await (await pdf.getPage(1)).getTextContent()).items.map(i=>i.str).join(' ');
            for(const key of ['ABC123','16-22','87.00','174.00','5 %']) assert.ok(t.includes(key),key+' missing '+t);
        } finally {await pdf.destroy();}
    }
});

test('AR keeps the posted tax and prints repeated product designs on separate pages',async()=>{
    const items=Array.from({length:27},(_,i)=>({...row,raw_data:{...fields,print_design:'STYLE-'+(i+1)}}));
    const invoice={...sale,igst_amount:234.92,round_off:0.08,total_amount:4933,no_of_bales:'3 - CASE',irn:'PRIVATE-IRN'};
    const doc=await buildVoucherPdf({invoice,items,companyInfo:{name:'Test Seller'},template:'ar',hidden:['irn']});
    const pdf=await getDocument({data:new Uint8Array(doc.output('arraybuffer')),disableFontFace:true}).promise;
    try {
        assert.equal(pdf.numPages,2);
        for(let page=1;page<=2;page++){
            const t=(await (await pdf.getPage(page)).getTextContent()).items.map(i=>i.str).join(' ');
            assert.ok(t.includes('3 - CASE'));
            assert.ok(!t.includes('PRIVATE-IRN'));
            if(page===1) assert.ok(t.includes('STYLE-26')&&!t.includes('STYLE-27'));
            else for(const s of ['STYLE-27','234.92','4,933.00','54.00'])assert.ok(t.includes(s),s);
        }
    } finally {await pdf.destroy();}
});

test('Classic recognises apparel design numbers without requiring size on every row',async()=>{
    for(const template of ['classic','ar']){
        const items=[{...row,stock_item_name:'Girls Frock Design AC - 60',raw_data:null,hsn_code:'',gst_rate:0},
            {...row,raw_data:{...fields,print_net_rate:'99.00'}}];
        const doc=await buildVoucherPdf({invoice:{...sale,total_amount:365.4,igst_amount:17.4},items,template,companyInfo:{name:'Test'}});
        const pdf=await getDocument({data:new Uint8Array(doc.output('arraybuffer')),disableFontFace:true}).promise;
        try{
            const strings=(await (await pdf.getPage(1)).getTextContent()).items.map(i=>i.str.trim());
            for(const value of ['Design No','Size in cm','AC - 60','ABC123','16-22','87.00','365.40'])assert.ok(strings.includes(value),value);
            assert.ok(!strings.includes('0 %')&&!strings.includes('99.00'));
        }finally{await pdf.destroy();}
    }
});
test('Ordinary Classic invoices stay on their original template',async()=>{
    const {usesArLayout}=await import('../src/lib/arInvoice.mjs');
    assert.equal(usesArLayout([row]),false);
    assert.equal(usesArLayout([{...row,stock_item_name:'Graphic Design 123'}]),false);
    assert.equal(usesArLayout([{...row,stock_item_name:'Girls Frock Design 925',unit:'kg'}]),false);
});
