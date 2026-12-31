import {getDocument} from 'pdfjs-dist/legacy/build/pdf.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
    INVOICE_STYLES,
    resolveInvoiceStyleId,
    getInvoiceTheme,
    formatMoneyIN,
    companyMonogram,
    classifyVoucherDocument,
    buildThemeDocumentData,
} from '../src/lib/invoiceThemes.mjs';

test('INVOICE_STYLES exposes six original display names with stable preference IDs', () => {
    assert.deepEqual(
        INVOICE_STYLES.map((t) => t.id),
        ['classic', 'mybillbook', 'vyapar', 'busy', 'marg', 'prism-grid']
    );
    assert.equal(INVOICE_STYLES[0].name, 'Ledger Classic');
    assert.deepEqual(
        INVOICE_STYLES.slice(1).map((t) => t.appName),
        ['Indigo', 'Crimson', 'Steel', 'Emerald', 'Prism Grid']
    );
});

test('resolveInvoiceStyleId safely maps valid themes and falls back legacy IDs to classic', () => {
    assert.equal(resolveInvoiceStyleId('mybillbook'), 'mybillbook');
    assert.equal(resolveInvoiceStyleId(' VYAPAR '), 'vyapar');
    assert.equal(resolveInvoiceStyleId('Busy'), 'busy');
    assert.equal(resolveInvoiceStyleId('marg'), 'marg');

    for (const legacy of ['blue', 'green', 'gold', 'desi', 'retro', 'compact', '', null, undefined, 'unknown']) {
        assert.equal(resolveInvoiceStyleId(legacy), 'classic');
    }
    assert.equal(getInvoiceTheme('green').id, 'classic');
    assert.equal(getInvoiceTheme('marg').color, '#0f5c4d');
});

test('companyMonogram and formatMoneyIN format Indian values cleanly', () => {
    assert.equal(companyMonogram('Tyhu Traders'), 'TT');
    assert.equal(companyMonogram('Syncora'), 'SY');
    assert.equal(companyMonogram(''), 'CO');
    assert.equal(formatMoneyIN(123456.7), '1,23,456.70');
});

test('buildThemeDocumentData promotes Batch and Mfg/Exp columns only in Marg and computes Vyapar You Saved', () => {
    const company = {
        name: 'Tyhu Pharma & Trade',
        address: '12 Civil Lines, Jaipur',
        gstin: '08ABCDE1234F1Z5',
        phone: '9829011223',
    };
    const invoice = {
        voucher_type: 'Sales',
        invoice_number: 'INV-35',
        invoice_date: '2026-12-05',
        party_ledger_name: 'MedCare Chemists',
        net_amount: 1000,
        taxable_amount: 950,
        cgst_amount: 25,
        sgst_amount: 25,
        adjustments: [{ label: 'Cash Discount', amount: -50 }],
    };
    const items = [
        {
            stock_item_name: 'Paracetamol 650',
            hsn_code: '3004',
            batch_name: 'B-9901',
            mfg_date: '2026-01-15',
            expiry_date: '2028-01-14',
            godown_name: 'Main Store',
            quantity: 10,
            unit: 'Box',
            rate: 100,
            discount_percent: 10,
            discount_amount: 100,
            gst_rate: 5,
            amount: 900,
        },
    ];
    const visibility = { hasHSN: true, hasQty: true, hasUnit: true, hasRate: true, hasDiscount: true, hasGST: true };

    const margDoc = buildThemeDocumentData({ invoice, company, items, visibility, ext: {}, themeId: 'marg' });
    assert.deepEqual(
        margDoc.columns.map((c) => c.key),
        ['sno', 'name', 'hsn', 'batch', 'mfgExp', 'qty', 'unit', 'rate', 'discount', 'gst', 'amount']
    );
    assert.equal(margDoc.rows[0].batch, 'B-9901');
    assert.match(margDoc.rows[0].mfgExp, /M:15 Jan 2026 \/ E:14 Jan 2028/);
    assert.equal(margDoc.rows[0].sub.includes('Batch:'), false);
    assert.equal(margDoc.rows[0].sub.includes('Godown: Main Store'), true);

    const vyaparDoc = buildThemeDocumentData({ invoice, company, items, visibility, ext: {}, themeId: 'vyapar' });
    assert.equal(vyaparDoc.columns.some((c) => c.key === 'batch'), false);
    assert.equal(vyaparDoc.columns.find((c) => c.key === 'name').title, 'Item Name');
    assert.equal(vyaparDoc.columns.find((c) => c.key === 'rate').title, 'Price/Unit');
    assert.equal(vyaparDoc.totalSaved, 150);

    const busyDoc = buildThemeDocumentData({ invoice, company, items, visibility, ext: {}, themeId: 'busy' });
    assert.equal(busyDoc.columns.find((c) => c.key === 'name').title, 'Description of Goods');
    assert.equal(busyDoc.columns.find((c) => c.key === 'hsn').title, 'HSN/SAC');
});

test('buildThemeDocumentData swaps Purchase parties and supports Receipt/Payment/Contra/Journal accounting vouchers', () => {
    const company = { name: 'Tyhu Traders', gstin: '08ABCDE1234F1Z5' };
    const ext = { partyMailingName: 'Apollo Wholesalers', partyGstin: '08ZZZZZ1234Z1Z5' };

    const purchaseDoc = buildThemeDocumentData({
        invoice: { voucher_type: 'Purchase', net_amount: 5000 },
        company,
        items: [{ stock_item_name: 'Cable', quantity: 5, rate: 1000, amount: 5000 }],
        visibility: { hasQty: true, hasRate: true },
        ext,
        themeId: 'mybillbook',
    });
    assert.equal(purchaseDoc.parties.purchase, true);
    assert.equal(purchaseDoc.parties.seller.name, 'Apollo Wholesalers');
    assert.equal(purchaseDoc.parties.buyer.name, 'Tyhu Traders');
    assert.equal(purchaseDoc.docKind.heading, 'PURCHASE VOUCHER');

    const receiptDoc = buildThemeDocumentData({
        invoice: { voucher_type: 'Receipt', net_amount: 2500, payment_mode: 'UPI', party_ledger_name: 'Asha Kirana' },
        company,
        items: [],
        ledgerEntries: [
            { ledger_name: 'HDFC Bank', is_debit: true, amount: 2500 },
            { ledger_name: 'Asha Kirana', is_debit: false, amount: 2500 },
        ],
        visibility: {},
        ext: {},
        themeId: 'vyapar',
    });
    assert.equal(receiptDoc.docKind.isAccountingVoucher, true);
    assert.equal(receiptDoc.docKind.heading, 'RECEIPT VOUCHER');
    assert.equal(receiptDoc.drTotal, 2500);
    assert.equal(receiptDoc.crTotal, 2500);
    assert.equal(receiptDoc.ledgerRows[0].type, 'Dr');
    assert.equal(receiptDoc.ledgerRows[1].type, 'Cr');
    assert.match(receiptDoc.voucherStatement, /Received with thanks from Asha Kirana a sum of Rs\. 2,500\.00 via UPI\./);

    assert.equal(classifyVoucherDocument({ voucher_type: 'Contra' }, []).isAccountingVoucher, true);
    assert.equal(classifyVoucherDocument({ voucher_type: 'Journal' }, []).isAccountingVoucher, true);
    assert.equal(classifyVoucherDocument({ voucher_type: 'Journal' }, [{ stock_item_name: 'Adjust' }]).isAccountingVoucher, false);
});

import {buildVoucherPdf} from '../src/lib/buildVoucherPdf.mjs';
import {pdfDefaults} from '../src/lib/invoicePreferences.mjs';

for (const voucher_type of ['Sales','Purchase']) {
    test('Prism Grid renders saved '+voucher_type+' with correct parties and net values',async()=>{
        const {style:template,hidden}=pdfDefaults({style:'prism-grid',hidden:['partyGstin']},false);
        const invoice={voucher_type,party_ledger_name:'Trade Partner',party_gstin:'HIDDEN-GST',
            voucher_number:'DOC-55',voucher_date:'2026-12-25',grand_total:1062,
            taxable_amount:900,cgst_amount:81,sgst_amount:81,tally_invoice_details:{dispatch_through:'Road'}};
        const items=[{stock_item_name:'Item A',quantity:'10',unit:'BOX',rate:100,amount:1000,
            taxable_value:900,discount_percent:10,gst_rate:18}];
        const doc=await buildVoucherPdf({invoice,items,companyInfo:{name:'Local Firm',bank_account_no:'BANK-123'},
            hidden,template,ledgerLineEntries:[]});
        const pdf = await getDocument({data:new Uint8Array(doc.output('arraybuffer')),disableFontFace:true}).promise;
        const page = (await (await pdf.getPage(1)).getTextContent()).items.map(item=>item.str).join(' ');
        await pdf.destroy();
        for (const value of ['DOC-55','Item A','Road','Discount','10%','900.00','1,062.00','Local Firm','Trade Partner'])
            assert.ok(page.includes(value),value);
        assert.doesNotMatch(page,/Pending queue|Awaiting Tally|undefined|HIDDEN-GST|NaN/);
        const purchase=voucher_type==='Purchase';
        assert.equal(page.indexOf('Trade Partner')<page.indexOf('Local Firm'),purchase);
        assert.equal(page.includes('BANK-123'),!purchase);
        assert.ok(page.includes(purchase?'Purchase Voucher':'Tax Invoice'));
    });
}
