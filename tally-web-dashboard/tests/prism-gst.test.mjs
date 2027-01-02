import test from 'node:test';
import assert from 'node:assert/strict';
import {getDocument} from 'pdfjs-dist/legacy/build/pdf.mjs';
import QRCode from 'qrcode';
import {buildVoucherPdf} from '../src/lib/buildVoucherPdf.mjs';
import {readFileSync} from 'node:fs';

const refs={irn:'1234'.repeat(11)+'abcd'.repeat(5),irn_ack_no:'123456789',irn_ack_date:'2026-12-01',
    irn_qr_code:'fake-qr',eway_bill_number:'987654321',eway_vehicle_number:'TEST123'};
async function generate(type,details,hidden=[],count=1) {
    const items=Array.from({length:count},(_,i)=>({stock_item_name:'Sample'+i,quantity:1,rate:10,amount:10,unit:'pcs'}));
    let calls=0;
    const doc=await buildVoucherPdf({invoice:{invoice_number:'INV-TEST',voucher_type:type,tally_invoice_details:details,net_amount:count*10},
        companyInfo:{name:'Test'},items,hidden,template:'prism-grid',generateQrDataUrl:async code=>{
            calls++; assert.equal(code,'fake-qr'); return QRCode.toDataURL(code);
        }});
    const pdf=await getDocument({data:new Uint8Array(doc.output('arraybuffer')),disableFontFace:true}).promise;
    const pages=[],layouts=[];
    try {
        for(let i=1;i<=pdf.numPages;i++){
            const page=await pdf.getPage(i);
            const {items:tokens}=await page.getTextContent();
            layouts.push(tokens);
            pages.push(tokens.map(item=>item.str).join(' '));
        }
    } finally { await pdf.destroy(); }
    return {pages,calls,layouts};
}
for(const type of ['Sales','Purchase']) test(type+' Prism GST refs repeat on continuation pages',async()=>{
    const {pages,calls}=await generate(type,refs,[],55);
    assert.ok(pages.length>1);
    assert.equal(calls,1);
    for(const text of pages) for(const value of [refs.irn,refs.irn_ack_no,refs.eway_bill_number,'TEST123'])
        assert.ok(text.replaceAll(' ','').includes(value),value);
    assert.ok(pages.join(' ').includes('Sample54'));
});
test('Prism respects hidden and absent references',async()=>{
    for(const result of [await generate('Sales',{}),await generate('Sales',refs,['irn','irnQr','ack','eway'])]){
        assert.equal(result.calls,0);
        assert.doesNotMatch(result.pages[0],/e-Invoice|e-Way Bill|TEST123|123456789|abcd/);
    }
});
test('WhatsApp sign-in and linking use OTP without legacy challenge',()=>{
    const source=path=>readFileSync(new URL('../src/'+path,import.meta.url),'utf8');
    for(const path of ['pages/LoginPage.tsx','components/login/InteractiveLogin.tsx','components/shared/LinkWhatsApp.tsx']){
        assert.match(source(path),/<WhatsAppLogin/);
        assert.doesNotMatch(source(path),/watchWhatsApp|authaction/i);
    }
    const login=source('components/WhatsAppLogin.tsx');
    assert.match(login,/auth.verifyOtp/);
    assert.match(login,/j.linked/);
});


test('Prism places GST references above company and e-way number beside invoice number',async()=>{
    const {layouts}=await generate('Sales',refs);
    assert.equal(layouts.length,1);
    const at=str=>layouts[0].find(t=>t.str===str).transform;
    const order=['IRN',refs.irn.slice(44),'Ack No.','Ack Date','Test'].map(label=>at(label)[5]);
    assert.ok(order.every((y,i)=>!i || y<order[i-1]));
    assert.ok(at('e-Invoice')[4]>at('Ack No.')[4]);
    assert.equal(at('INV-TEST')[5],at(refs.eway_bill_number)[5]);
    assert.ok(at('Invoice No.')[4]<at('e-Way Bill No.')[4] && at('e-Way Bill No.')[4]<at('Dated')[4]);
    const plain=await generate('Sales',{});
    const ewayOnly=await generate('Sales',{eway_bill_number:refs.eway_bill_number});
    const sellerY=result=>result.layouts[0].find(t=>t.str==='Test').transform[5];
    assert.equal(sellerY(plain),sellerY(ewayOnly));
    assert.equal(ewayOnly.pages.length,1);
});
