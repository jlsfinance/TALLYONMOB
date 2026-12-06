import test from 'node:test';
import assert from 'node:assert/strict';
import {
    extractPartyDetails,
    extractVoucherExtendedDetails,
    buildInvoiceMetaPairs,
    extractItemDescription,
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
