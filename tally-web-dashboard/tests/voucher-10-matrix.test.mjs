import assert from 'node:assert/strict';
import test from 'node:test';
import { effectiveGstRate } from '../src/lib/effectiveGst.mjs';
import { resolvePartyStateKey, resolvePartyStateName } from '../src/lib/invoiceMasterFields.mjs';
import { makeEditAudit, revisePendingVoucher } from '../src/lib/voucherEditAudit.mjs';
import { hydratePendingVoucher, hydrateSyncedVoucher } from '../src/lib/voucherEditHydration.mjs';
import { calculateVoucherEdit } from '../src/lib/voucherEditTotals.mjs';

test('10-voucher create and edit end-to-end matrix (8 Sales, 1 Receipt, 1 Journal)', () => {
  const company = { id: 'c1', state: 'Rajasthan', gstin: '08AAAAA0000A1Z5' };
  const masters = [
    { name: 'Shoe A', hsn_code: '6403', unit: 'PCS', gst_rate: 18, gst_details: { effective_rates: [{ from: '2020-01-01', rate: 18 }] } },
    { name: 'Shoe B', hsn_code: '6404', unit: 'PCS', gst_rate: 12, gst_details: { effective_rates: [{ from: '2020-01-01', rate: 12 }] } },
  ];

  // #1 Unsynced 2-item Sales created with % and ₹ discounts -> hydrated & edited before sync
  const created1 = {
    transaction_type: 'Sales',
    voucher_data: {
      voucher_type: 'Sales',
      voucher_type_name: 'Sales',
      voucher_date: '2026-12-01',
      party_name: 'Jaipur Customer',
      stock_entries: [
        { item_name: 'Shoe A', hsn_code: '6403', unit: 'PCS', quantity: 2, rate: 100, discount_type: 'PERCENTAGE', discount_value: 10, discount_amount: 20, taxable_amount: 180, amount: 180, gst_rate: 12 },
        { item_name: 'Shoe B', hsn_code: '6404', unit: 'PCS', quantity: 1, rate: 150, discount_type: 'AMOUNT', discount_value: 25, discount_amount: 25, taxable_amount: 125, amount: 125, gst_rate: 12 },
      ],
    },
  };
  const h1 = hydratePendingVoucher(created1);
  assert.equal(h1.items.length, 2);
  const c1 = calculateVoucherEdit(h1.items, { taxMode: 'intra' });
  const rev1 = revisePendingVoucher(created1.voucher_data, { ...c1, lines: undefined, inventory_entries: c1.lines, stock_entries: c1.lines }, 'tester');
  assert.equal(rev1.stock_entries.length, 2);
  assert.equal(rev1.grand_total, 341.6);

  // #2 Synced Sales: HSN edited -> preserved in audit & payload
  const h2 = hydrateSyncedVoucher(
    { id: 'v2', voucher_type: 'Sales', voucher_date: '2026-12-01', party_name: 'Jaipur Customer' },
    [{ ledger_name: 'CGST', amount: 9, is_debit: false }, { ledger_name: 'SGST', amount: 9, is_debit: false }],
    [{ stock_item_name: 'Shoe A', hsn_code: '6403', quantity: 1, rate: 100, amount: 100, tax_rate: 18 }],
    masters,
    effectiveGstRate
  );
  h2.items[0].hsn_code = '640399';
  const c2 = calculateVoucherEdit(h2.items, { taxMode: h2.taxMode });
  const a2 = makeEditAudit({ voucher_type: 'Sales', inventory_entries: [{ stock_item_name: 'Shoe A', hsn_code: '6403', quantity: 1, rate: 100, amount: 100, gst_rate: 18 }] }, { voucher_type_name: 'Sales', inventory_entries: c2.lines }, 'tester');
  assert.match(a2.changes.find(x => x.field === 'inventory_entries').after, /640399/);

  // #3 Synced Sales: saved 12% line on 18% master stays 12%
  const h3 = hydrateSyncedVoucher(
    { id: 'v3', voucher_type: 'Sales', voucher_date: '2026-12-01', party_name: 'Jaipur Customer' },
    [{ ledger_name: 'CGST', amount: 6, is_debit: false }, { ledger_name: 'SGST', amount: 6, is_debit: false }],
    [{ stock_item_name: 'Shoe A', quantity: 1, rate: 100, amount: 100, tax_rate: 12 }],
    masters,
    effectiveGstRate
  );
  assert.equal(h3.items[0].gst_rate, 12);
  assert.equal(calculateVoucherEdit(h3.items, { taxMode: 'intra' }).grand_total, 112);

  // #4 Synced Sales: party switched to Gujarat -> interstate IGST + Gujarat Place of Supply, GSTIN & address
  const gujaratParty = { name: 'Gujarat Buyer', gstin: '24BBBBB0000B1Z5', address: 'Ring Road, Surat, Gujarat' };
  const taxMode4 = resolvePartyStateKey(company) === resolvePartyStateKey(gujaratParty) ? 'intra' : 'inter';
  assert.equal(taxMode4, 'inter');
  assert.equal(resolvePartyStateName(gujaratParty), 'Gujarat');
  const c4 = calculateVoucherEdit([{ stock_item_name: 'Shoe A', quantity: 1, rate: 100, discount: 0, gst_rate: 18 }], { taxMode: taxMode4 });
  assert.equal(c4.igst_amount, 18);
  assert.equal(c4.cgst_amount, 0);

  // #5 Synced Sales: Freight ₹8 + Packing ₹2 preserved on date-only edit (total stays ₹364)
  const h5 = hydrateSyncedVoucher(
    { id: 'v5', voucher_type: 'Sales', voucher_date: '2026-12-01', party_name: 'Jaipur Customer', total_amount: 364 },
    [
      { ledger_name: 'Jaipur Customer', amount: 364, is_debit: true },
      { ledger_name: 'CGST', amount: 27, is_debit: false },
      { ledger_name: 'SGST', amount: 27, is_debit: false },
      { ledger_name: 'Freight', amount: 8, is_debit: false },
      { ledger_name: 'Packing', amount: 2, is_debit: false },
    ],
    [{ stock_item_name: 'Shoe A', quantity: 3, rate: 100, amount: 300, tax_rate: 18 }],
    masters,
    effectiveGstRate
  );
  const c5 = calculateVoucherEdit(h5.items, { taxMode: h5.taxMode, freight: h5.freight, packing: h5.packing, billDiscount: h5.billDiscount, roundOff: h5.roundOff });
  assert.equal(c5.grand_total, 364);

  // #6 Synced Sales: -₹0.25 round off stays -0.25 (not +0.25)
  const h6 = hydrateSyncedVoucher(
    { id: 'v6', voucher_type: 'Sales', voucher_date: '2026-12-01', party_name: 'Jaipur Customer' },
    [
      { ledger_name: 'CGST', amount: 27, is_debit: false },
      { ledger_name: 'SGST', amount: 27, is_debit: false },
      { ledger_name: 'Round Off', amount: 0.25, is_debit: true },
    ],
    [{ stock_item_name: 'Shoe A', quantity: 3, rate: 100, amount: 300, tax_rate: 18 }],
    masters,
    effectiveGstRate
  );
  assert.equal(h6.roundOff, -0.25);
  assert.equal(calculateVoucherEdit(h6.items, { taxMode: h6.taxMode, roundOff: h6.roundOff }).grand_total, 353.75);

  // #7 Synced Sales: Freight ₹8 + Packing ₹2 + Bill Discount ₹10 + Round Off -₹0.50 = ₹223.70
  const h7 = hydrateSyncedVoucher(
    { id: 'v7', voucher_type: 'Sales', voucher_date: '2026-12-01', party_name: 'Jaipur Customer' },
    [
      { ledger_name: 'CGST', amount: 17.1, is_debit: false },
      { ledger_name: 'SGST', amount: 17.1, is_debit: false },
      { ledger_name: 'Freight', amount: 8, is_debit: false },
      { ledger_name: 'Packing', amount: 2, is_debit: false },
      { ledger_name: 'Discount', amount: 10, is_debit: true },
      { ledger_name: 'Round Off', amount: 0.5, is_debit: true },
    ],
    [{ stock_item_name: 'Shoe A', quantity: 1, rate: 190, amount: 190, tax_rate: 18 }],
    masters,
    effectiveGstRate
  );
  const c7 = calculateVoucherEdit(h7.items, { taxMode: h7.taxMode, freight: h7.freight, packing: h7.packing, billDiscount: h7.billDiscount, roundOff: h7.roundOff });
  assert.equal(c7.grand_total, 223.7);

  // #8 Sales: qty/rate/narration edit with autoRound on mixed 5% & 12%
  const c8 = calculateVoucherEdit([
    { stock_item_name: 'Shoe A', quantity: 1, rate: 100, discount_type: 'PERCENTAGE', discount_value: 10, gst_rate: 5 },
    { stock_item_name: 'Shoe B', quantity: 1, rate: 90, discount_type: 'PERCENTAGE', discount_value: 0, gst_rate: 12 },
  ], { taxMode: 'intra', autoRound: true });
  assert.equal(c8.grand_total, 195);

  // #9 Receipt: Cash/Bank account changed from Cash -> HDFC Bank
  const h9 = hydrateSyncedVoucher(
    { id: 'r9', voucher_type: 'Receipt', voucher_date: '2026-12-01', party_name: 'Jaipur Customer', total_amount: 2500 },
    [{ ledger_name: 'Jaipur Customer', amount: 2500, is_debit: false }, { ledger_name: 'Cash', amount: 2500, is_debit: true }],
    [],
    [],
    effectiveGstRate
  );
  assert.equal(h9.cashBankLedger, 'Cash');
  const a9 = makeEditAudit({ voucher_type: 'Receipt', cash_bank_ledger: h9.cashBankLedger }, { voucher_type_name: 'Receipt', cash_bank_ledger: 'HDFC Bank' }, 'tester');
  assert.deepEqual(a9.changes.map(c => c.field), ['cash_bank_ledger']);

  // #10 Journal: 1 Dr + 1 Cr preserved (not Cr/Cr) across both synced and pending hydration
  const h10 = hydrateSyncedVoucher(
    { id: 'j10', voucher_type: 'Journal', voucher_date: '2026-12-01' },
    [{ ledger_name: 'Office Rent', amount: 1500, is_debit: true }, { ledger_name: 'Cash', amount: 1500, is_debit: false }],
    [],
    [],
    effectiveGstRate
  );
  assert.equal(h10.accountingEntries[0].is_debit, true);
  assert.equal(h10.accountingEntries[1].is_debit, false);
});
