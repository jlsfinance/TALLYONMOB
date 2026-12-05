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
        { label: 'Freight', amount: 8 },
        { label: 'Packing', amount: 2 },
        { label: 'Bill Discount', amount: -10 },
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
                { label: 'Freight', amount: 8 },
                { label: 'Packing', amount: -2 },
                { label: 'Bill Discount', amount: -10 },
            ],
            roundOff: 0.25,
        });
    }
    assert.deepEqual(invoiceAdjustments([], 'Sales'), { rows: [], roundOff: null });
});
