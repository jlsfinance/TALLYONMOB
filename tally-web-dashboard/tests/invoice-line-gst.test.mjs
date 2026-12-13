import test from 'node:test';
import assert from 'node:assert/strict';
import {jsPDF} from 'jspdf';
import {gstDisabled, invoiceLineGst, invoiceGstSummary} from '../src/lib/invoiceLineGst.mjs';
import {buildThemeDocumentData} from '../src/lib/invoiceThemes.mjs';
import {renderPersonalInvoice} from '../src/lib/personalInvoice.mjs';

const invoice = {voucher_type:'Sales', invoice_number:'TEST-12', invoice_date:'2026-12-09',
    party_ledger_name:'Sample Buyer', taxable_amount:200, net_amount:212, cgst_amount:6, sgst_amount:6};
const company = {name:'Sample Business', business_name:'Sample Business'};
const visibility = {hasGST:true, hasHSN:true, hasQty:true, hasRate:true};
const mixed = (hsn_code) => [
    {stock_item_name:'Bairathi Raja Bond', gst_rate:12, amount:100, rate:100, quantity:1, hsn_code},
    {stock_item_name:'Untaxed item', gst_rate:0, amount:100, rate:100, quantity:1, hsn_code}
];

test('GST off and explicit zero override rates, missing line rates stay blank', () => {
    assert.equal(gstDisabled({gstEnabled:false}), true);
    assert.equal(gstDisabled({gst_enabled:'0'}), true);
    assert.equal(invoiceLineGst({gstEnabled:false, gstRate:12}), 0);
    assert.equal(invoiceLineGst({gst_rate:0, tax_rate:12}), 0);
    assert.equal(invoiceLineGst({stock_item_name:'Bairathi Raja Bond', tax_rate:null}), 0);
    assert.equal(invoiceLineGst({tax_rate:0}), 0);
    assert.equal(invoiceLineGst({tax_entries:[{ledger_name:'Cess', rate:12}]}), 0);
});

test('positive rates belong to the line that carries them', () => {
    assert.equal(invoiceLineGst({tax_rate:12}), 12);
    assert.equal(invoiceLineGst({tax_rate:9}), 18);
    assert.equal(invoiceLineGst({tax_rate:9}, true), 9);
    assert.equal(invoiceLineGst({tax_entries:[{ledger_name:'CGST', rate:6},{ledger_name:'SGST', rate:6}]}), 12);
    assert.equal(invoiceLineGst({tax_entries:{LedgerName:'IGST', RatePercent:18}}), 18);
});

test('HSN totals exclude untaxed items and never spread unmatched ledger tax', () => {
    const items = mixed('6403');
    assert.deepEqual(invoiceGstSummary(items,invoice), [
        {hsn:'6403',gst_rate:12,taxable:100,cgst:6,sgst:6,igst:0,total:112}
    ]);
    assert.deepEqual(invoiceGstSummary(items,{igst_amount:24}), []);
    assert.deepEqual(invoiceGstSummary([items[1]],invoice), []);
    assert.deepEqual(invoiceGstSummary([...items,{...items[1],gst_rate:5}],{igst_amount:17})
        .map(x=>[x.gst_rate,x.igst]), [[12,12],[5,5]]);
});

test('styled previews keep untaxed lines blank for identical and missing HSN in either order', () => {
    for (const hsn of ['', '6403']) {
        const pair = mixed(hsn);
        for (const items of [pair,[...pair].reverse()]) {
            const hsnSummary = invoiceGstSummary(items, invoice);
            for (const themeId of ['vyapar','busy','marg','mybillbook']) {
                const {rows} = buildThemeDocumentData({invoice,company,items,visibility,hsnSummary,themeId,ledgerEntries:[],ext:{}});
                assert.deepEqual(rows.map(r=>r.gst),items.map(i=>i.gst_rate ? '12%' : ''));
            }
        }
    }
});

test('classic PDF prints 12% once on a mixed invoice and never with GST rate hidden', async () => {
    for (const hidden of [[],['gst']]) {
        const doc = new jsPDF();
        const items = mixed('6403');
        await renderPersonalInvoice(doc, {invoice,company,items,visibility,hidden,
            hsnSummary:invoiceGstSummary(items, invoice),qr:async()=>''});
        const pdf = doc.output();
        assert.equal((pdf.match(/\(12%\)/g) || []).length, hidden.length ? 0 : 1);
        assert.equal(pdf.includes('(6%)'), !hidden.length);
        if (process.env.WRITE_PDF_FIXTURE) doc.save('.local-preview/gst-'+(hidden.length?'hidden':'mixed')+'.pdf');
    }
});
