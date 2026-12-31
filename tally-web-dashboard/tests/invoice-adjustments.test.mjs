import {getDocument} from 'pdfjs-dist/legacy/build/pdf.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { extractVoucherAdjustments, invoiceAdjustments } from '../src/lib/invoiceAdjustments.mjs';

test('reconciles the posted Sales adjustments without adding the party, sale or GST', () => {
    const ledgerEntries = [
        { ledger_name: 'Freight Customer', amount: 223.70, is_debit: true },
        { ledger_name: 'Sales', amount: 190, is_debit: false },
        { ledger_name: 'CGST', amount: 17.10, is_debit: false },
        { ledger_name: 'SGST', amount: 17.10, is_debit: false },
        { ledger_name: 'Test Freight', amount: 8, is_debit: false },
        { ledger_name: 'Test Packing', amount: 2, is_debit: false },
        { ledger_name: 'Test Bill Discount', amount: 10, is_debit: true },
        { ledger_name: 'Test Round Off', amount: 0.50, is_debit: true },
    ];
    const { rows, roundOff } = invoiceAdjustments(ledgerEntries, 'Sales', 'freight customer');
    assert.deepEqual(rows, [
        { label: 'Test Freight', amount: 8 },
        { label: 'Test Packing', amount: 2 },
        { label: 'Test Bill Discount', amount: -10 },
    ]);
    assert.equal(roundOff, -0.5);
    const total = 190 + 17.10 + 17.10 + rows.reduce((sum, row) => sum + row.amount, 0) + roundOff;
    assert.equal(total.toFixed(2), '223.70');

    const extracted = extractVoucherAdjustments(ledgerEntries, 'Sales', 'freight customer');
    assert.deepEqual(extracted, {
        freight: 8,
        packing: 2,
        discount: -10,
        roundOff: -0.5,
        freightLedger: 'Test Freight',
        packingLedger: 'Test Packing',
        discountLedger: 'Test Bill Discount',
        roundOffLedger: 'Test Round Off',
    });
});

test('uses purchase and credit note polarity and retains signed legacy amounts', () => {
    const entries = [
        { ledger_name: 'Shipping', amount: 8, is_debit: 'true' },
        { ledger_name: 'Trade Discount', amount: 10, is_debit: 'false' },
        { ledger_name: 'Packaging Charges', amount: -2 },
        { ledger_name: 'Round-Off', amount: 0.25 },
    ];
    for (const type of ['Purchase', 'Credit Note']) {
        assert.deepEqual(invoiceAdjustments(entries, type), {
            rows: [
                { label: 'Shipping', amount: 8 },
                { label: 'Trade Discount', amount: -10 },
                { label: 'Packaging Charges', amount: -2 },
            ],
            roundOff: 0.25,
        });
    }
    assert.deepEqual(invoiceAdjustments([], 'Sales'), { rows: [], roundOff: null });
});

import {invoiceTaxBase} from '../src/lib/invoiceAdjustments.mjs';
import {buildVoucherPdf} from '../src/lib/buildVoucherPdf.mjs';

test('2926442311 preserves purchase ledgers, GST base and supplier signature', async () => {
    const supplier = 'SOMANY CERAMICS LIMITED 2';
    const entries = [[supplier,-253918],['Purchase',193685.76],['Freight Insurance',1936.86],
        ['Additional Fuel & Input Cost',19562.26],['IGST',38733.28],['Round Off',-0.16]]
        .map(([ledger_name,n])=>({ledger_name,amount:Math.abs(n),is_debit:n>0}));
    const {rows,roundOff} = invoiceAdjustments(entries,'Purchase',supplier,193685.76,21498.96);
    assert.deepEqual(rows,[{label:'Freight Insurance',amount:1936.86},{label:'Additional Fuel & Input Cost',amount:19562.26}]);
    const items = [{stock_item_name:'IVORY PRM',quantity:500,unit:'BOX',amount:193685.76,gst_rate:18,rate:387.37}];
    const charges = rows.reduce((n,r)=>n+r.amount,0);
    const base = invoiceTaxBase(items,193685.76,charges,38733.28);
    assert.equal(base,215184.88);
    assert.equal(invoiceTaxBase(items,193685.76,charges,34863.44),193685.76);
    assert.equal(base+38733.28+roundOff,253918);
    const invoice = {voucher_type:'Purchase',party_ledger_name:supplier,invoice_number:'2926442311',
        invoice_date:'2026-12-27',item_subtotal:193685.76,taxable_amount:base,adjustments:rows,
        igst_amount:38733.28,round_off:roundOff,net_amount:253918};
    const doc = await buildVoucherPdf({invoice,items,companyInfo:{name:'AMAN TRADERS'},template:'prism-grid'});
    const pdf = await getDocument({data:new Uint8Array(doc.output('arraybuffer')),disableFontFace:true}).promise;
        const content = (await (await pdf.getPage(1)).getTextContent()).items.map(item=>item.str).join(' ');
        await pdf.destroy();
    for (const value of ['for '+supplier,'Freight Insurance','Additional Fuel & Input Cost','1,93,685.76','2,15,184.88','2,53,918.00'])
        assert.ok(content.includes(value),value);
    assert.ok(!content.includes('for AMAN TRADERS'));
});

test('keeps repeated custom charges separate and excludes the stock posting only when present', () => {
    const charges = ['Freight A','Freight A','Processing Fee','Purchase Insurance'].map(ledger_name =>
        ({ledger_name,amount:5,is_debit:true}));
    for (const entries of [charges,[{ledger_name:'Goods',amount:100,is_debit:true},...charges]]) {
        const {rows} = invoiceAdjustments(entries,'Purchase','Supplier',100,20);
        assert.deepEqual(rows,charges.map(r=>({label:r.ledger_name,amount:5})));
    }
});
