import {jsPDF} from 'jspdf';
import QRCode from 'qrcode';
import {renderPersonalInvoice} from '../src/lib/personalInvoice.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {companyProfile,paymentKey,paymentCompany,paymentUri,matchesPayee,readPaymentProfile,savePaymentProfile} from '../src/lib/companyPayments.mjs';
import {invoiceUpiUri} from '../src/lib/invoiceUpi.mjs';

const company={id:'A',name:'Test & Co',upi_id:'legacy@test',bank_account:'old'};
const draft={upi_id:'merchant@test',account_number:'0012345',bank_name:'Test Bank',ifsc_code:'test0123456',qr_enabled:false};
function mock(result) {
    const calls=[];
    const db={calls,async maybeSingle(){return result;}};
    for(const m of ['from','select','eq','is','insert','update']) db[m]=(...args)=>{calls.push([m,...args]);return db;};
    return db;
}
test('payment cache isolates user and company, cleared values do not resurrect legacy data',()=>{
    assert.notDeepEqual(paymentKey('A',1),paymentKey('B',1));
    assert.notDeepEqual(paymentKey('A',1),paymentKey('A',2));
    const profile=companyProfile(company,{upi_id:'',account_number:null,qr_enabled:false});
    assert.equal(paymentCompany(company,profile).bank_account,'');
    assert.equal(paymentCompany(company,profile).upi_id,'');
    assert.equal(paymentCompany(company,null).upi_id,'');
    assert.equal(profile.qr_enabled,false);
});
test('company payee and amount match between invoice and link, no demo addresses',()=>{
    const p=companyProfile(company,draft);
    const uri=paymentUri(p,123.4,'One & two');
    const invoice=invoiceUpiUri({voucher_type:'Sales',net_amount:123.4},p.business_name,p.upi_id);
    for(const k of ['pa','pn','am','cu']) assert.equal(new URL(uri).searchParams.get(k),new URL(invoice).searchParams.get(k));
    assert.equal(new URL(uri).searchParams.get('tn'),'One & two');
    for(const upi_id of ['','business@upi','business@paytm','bad']) assert.equal(paymentUri({...p,upi_id},10),'');
    for(const amount of [-1,0,NaN,Infinity]) assert.equal(paymentUri(p,amount),'');
    assert.ok(matchesPayee({link_url:uri,amount:123.4},p));
    assert.ok(!matchesPayee({link_url:uri,amount:123.4},{...p,upi_id:'other@test'}));
    assert.ok(!matchesPayee({link_url:uri+'&pa=bad@test',amount:123.4},p));
    assert.ok(!matchesPayee({link_url:uri,amount:12},p));
});
test('profile read scoped to company and rejects mismatched result',async()=>{
    const db=mock({data:{company_id:'B'}});
    await assert.rejects(readPaymentProfile(db,'A'),/Unexpected/);
    assert.deepEqual(db.calls.at(-1),['eq','company_id','A']);
    assert.equal(await readPaymentProfile(mock({data:null}),'A'),null);
});
test('save preserves leading zeros, normalizes IFSC and checks version',async()=>{
    const row={...companyProfile(company,draft),company_id:'A',updated_at:'old'};
    const db=mock({data:row});
    await savePaymentProfile(db,company,draft,true,null);
    assert.equal(db.calls[1][0],'insert');
    assert.equal(db.calls[1][1].account_number,'0012345');
    assert.equal(db.calls[1][1].ifsc_code,'TEST0123456');
    assert.equal(db.calls[1][1].qr_enabled,false);
    await savePaymentProfile(db,company,draft,true,row);
    assert.deepEqual(db.calls.slice(-3,-1),[['eq','company_id','A'],['eq','updated_at','old']]);
});
test('permission, schema and concurrency failures cannot report success',async()=>{
    const db=mock({data:null});
    await assert.rejects(savePaymentProfile(db,company,draft,false),/permission/);
    await assert.rejects(savePaymentProfile(db,company,{...draft,upi_id:'bad'},true),/UPI/);
    assert.equal(db.calls.length,0);
    await assert.rejects(savePaymentProfile(db,company,draft,true,{company_id:'B'}),/Company changed/);
    await assert.rejects(savePaymentProfile(db,company,draft,true,{company_id:'A'}),/Reload/);
    await assert.rejects(savePaymentProfile(mock({error:{code:'42703'}}),company,draft,true),/migration/);
    await assert.rejects(savePaymentProfile(mock({data:{company_id:'A'}}),company,draft,true),/verify/);
});

for(const visible of [true,false]) {
    test('invoice QR preference '+(visible?'shows':'hides')+' only the payment code',async()=>{
        const doc=new jsPDF();
        const info=paymentCompany(company,companyProfile(company,{...draft,qr_enabled:true,business_name:'Test Payee'}));
        let calls=0;
        await renderPersonalInvoice(doc,{
            invoice:{voucher_type:'Sales',invoice_number:'TEST-6',invoice_date:'2026-12-09',party_ledger_name:'Buyer',net_amount:118},
            company:info,upiId:info.upi_id,items:[{stock_item_name:'Sample',amount:118}],hsnSummary:[],visibility:{},
            hidden:visible?[]:['upi'],qr:async uri=>{
                calls++;
                const params=new URL(uri).searchParams;
                assert.equal(params.get('pn'),'Test Payee');
                assert.equal(params.get('pa'),draft.upi_id);
                assert.equal(params.get('am'),'118.00');
                return QRCode.toDataURL(uri);
            }
        });
        const pdf=doc.output();
        assert.equal(calls,Number(visible));
        assert.equal(pdf.includes('Scan to pay'),visible);
        assert.ok(pdf.includes('TEST-6') && pdf.includes('Buyer') && pdf.includes('Test Bank'));
        assert.equal(info.qr_enabled,true);
    });
}
