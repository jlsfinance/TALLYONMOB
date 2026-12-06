import test from 'node:test';
import assert from 'node:assert/strict';
import {
    extractPartyDetails,
    extractVoucherExtendedDetails,
    buildInvoiceMetaPairs,
    extractItemDescription,
    extractItemMeta,
    formatItemSubLine,
    extractStockItemDetails,
} from '../src/lib/tallyDetails.mjs';

test('extractPartyDetails merges top-level columns and tally_party_details JSON', () => {
    const out = extractPartyDetails({
        name: 'SYNCORA FULL DEMO PARTY',
        alias: 'DEMO-ALL-01',
        phone: '9829012345',
        email: 'rajesh.demo@syncoratest.in',
        gstin: '08AABCS1234F1Z5',
        pan: 'AABCS1234F',
        credit_period: 30,
        credit_limit: 250000,
        tally_party_details: {
            mailing_name: 'Syncora Full Demo Enterprises Pvt Ltd',
            contact_person: 'Rajesh Sharma',
            landline_phone: '0141-2771234',
            fax: '0141-2771235',
            email_cc: 'accounts.demo@syncoratest.in',
            website: 'https://demo.syncoratest.in',
            pincode: '302022',
            credit_period_text: '30 Days',
            bank_name: 'HDFC Bank',
            bank_account_number: '50200012345678',
            bank_ifsc: 'HDFC0001234',
            notes: 'Demo party notes',
        },
    });
    assert.equal(out.alias, 'DEMO-ALL-01');
    assert.equal(out.email, 'rajesh.demo@syncoratest.in');
    assert.equal(out.pan, 'AABCS1234F');
    assert.equal(out.creditLimit, 250000);
    assert.equal(out.creditPeriodText, '30 Days');
    assert.equal(out.hasBankDetails, true);
    assert.equal(out.bank.ifsc, 'HDFC0001234');
    assert.equal(out.notes, 'Demo party notes');
});

test('extractVoucherExtendedDetails and buildInvoiceMetaPairs return only populated fields', () => {
    const populated = extractVoucherExtendedDetails({
        reference_number: 'REF-01',
        reference_date: '2026-12-06',
        eway_bill_number: '181002345678',
        vehicle_number: 'RJ14GA9988',
        irn: 'irn-64-hash',
        irn_ack_no: '11261009988',
        irn_ack_date: '2026-12-06',
        irn_qr_code: 'qr-jwt-token',
        tally_invoice_details: {
            consignee_name: 'Warehouse Jaipur',
            consignee_address: 'VKI Area',
            buyers_order_number: 'PO-555',
            payment_terms: '30 Days Credit',
            bill_allocations: [{ bill_name: 'DEMO-BILL-001', bill_type: 'New Ref', amount: 61660 }],
        },
    });
    assert.equal(populated.hasConsignee, true);
    assert.equal(populated.hasEwayBill, true);
    assert.equal(populated.hasEInvoice, true);
    assert.equal(populated.billAllocations.length, 1);

    const meta = buildInvoiceMetaPairs(populated);
    assert.ok(meta.some((p) => p.label === 'Reference No.' && p.value.includes('REF-01')));
    assert.ok(meta.some((p) => p.label === 'Mode / Terms' && p.value === '30 Days Credit'));

    const bare = extractVoucherExtendedDetails({ party_name: 'Walk-in' });
    assert.equal(bare.hasConsignee, false);
    assert.equal(bare.hasEwayBill, false);
    assert.equal(bare.hasEInvoice, false);
    assert.deepEqual(buildInvoiceMetaPairs(bare), []);
    assert.equal(extractItemDescription({ raw_data: { description: 'Size 9' } }), 'Size 9');
});

test('extractVoucherExtendedDetails handles export, RCM, origin, bank, cost centre and stock metadata', () => {
    const party = extractPartyDetails({
        tally_party_details: {
            udyam_number: 'UDYAM-RJ-17-0012345',
            msme_type: 'Small',
            bank_name: 'SBI',
            bank_branch: 'Sitapura',
            swift_code: 'SBININBB123',
            bsr_code: '0001234',
        },
    });
    assert.equal(party.udyamNumber, 'UDYAM-RJ-17-0012345');
    assert.equal(party.bank.branch, 'Sitapura');
    assert.equal(party.bank.swiftCode, 'SBININBB123');

    const full = extractVoucherExtendedDetails({
        voucher_date: '2026-12-06',
        effective_date: '2026-12-07',
        is_optional: true,
        bank_name: 'HDFC Bank',
        bank_instrument_number: 'CHQ-100',
        tally_invoice_details: {
            original_invoice_number: 'SLS-OLD-1',
            original_invoice_date: '2026-11-25',
            gst_nature_of_return: '01-Sales Return',
            is_reverse_charge: true,
            ecommerce_gstin: '29ABCDE1234F1Z2',
            shipping_bill_no: 'SB-99',
            port_code: 'INNSA1',
            bank_allocations: [{ transaction_type: 'Cheque', instrument_number: 'CHQ-100', bank_name: 'HDFC Bank' }],
            cost_centre_allocations: [{ category: 'Primary', cost_centre: 'Jaipur Branch', amount: 5000 }],
        },
    });
    assert.equal(full.isOptional, true);
    assert.equal(full.hasStatusBadges, true);
    assert.equal(full.hasOriginalInvoice, true);
    assert.equal(full.hasExportImport, true);
    assert.equal(full.hasBankAllocations, true);
    assert.equal(full.hasCostCentres, true);

    const pairs = buildInvoiceMetaPairs(full);
    assert.ok(pairs.some((p) => p.label === 'Original Invoice No.' && p.value.includes('SLS-OLD-1')));
    assert.ok(pairs.some((p) => p.label === 'Reverse Charge (RCM)' && p.value === 'Applicable'));

    const sub = formatItemSubLine({
        batch_name: 'B1',
        raw_data: { description: 'Desc', mfg_date: '2026-12-01', expiry_date: '2027-12-01', cost_centre: 'Branch A' },
    });
    assert.ok(sub.includes('Desc'));
    assert.ok(sub.includes('Batch: B1'));
    assert.ok(sub.includes('CC: Branch A'));

    const stock = extractStockItemDetails({
        alias: 'ITEM-AL',
        stock_category: 'Footwear',
        additional_unit: 'box',
        alternate_unit_conversion: 12,
        raw_data: { part_no: 'PN-1', mrp_rate: 1499, is_batch_wise: true },
    });
    assert.equal(stock.alias, 'ITEM-AL');
    assert.equal(stock.partNo, 'PN-1');
    assert.equal(stock.mrpRate, 1499);
    assert.equal(stock.isBatchWise, true);
});
