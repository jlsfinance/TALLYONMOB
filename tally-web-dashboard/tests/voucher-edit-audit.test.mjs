import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeEditAudit, revisePendingVoucher } from '../src/lib/voucherEditAudit.mjs';
test('audit records actual before and after amount without inventing unchanged changes', () => {
  const original = { voucher_type: 'Receipt', party_name: 'Party', total_amount: 10000 };
  const next = { voucher_type_name: 'Receipt', party_name: 'Party', amount: 1000 };
  const audit = makeEditAudit(original, next, 'tester');
  assert.deepEqual(audit.changes, [{ field: 'total_amount', label: 'Amount (INR)', before: '10000', after: '1000' }]);
});
test('revising pending edit preserves original identity and first snapshot', () => {
  const original = { total_amount: 10000 };
  const existing = { is_modification: true, original_voucher_id: 'original-row', tally_guid: 'tally-guid', tally_master_id: '77', edit_audit: makeEditAudit(original, { amount: 1000 }, 'tester') };
  const revised = revisePendingVoucher(existing, { amount: 500, total_amount: 500 }, 'tester');
  assert.equal(revised.tally_guid, 'tally-guid');
  assert.equal(revised.original_voucher_id, 'original-row');
  assert.equal(revised.tally_master_id, '77');
  assert.equal(revised.edit_audit.changes.find(c => c.field === 'total_amount').before, '10000');
  assert.equal(revised.edit_audit.changes.find(c => c.field === 'total_amount').after, '500');
});
test('inventory changes include quantity rate discount HSN and unit', () => {
  const audit = makeEditAudit({ inventory_entries: [{ stock_item_name: 'Shoe', quantity: 1, rate: 100, amount: 100 }] }, { inventory_entries: [{ stock_item: 'Shoe', quantity: 2, rate: 100, amount: 200, discount: 5, hsn_code: '6401', unit: 'pair' }] }, 'tester');
  assert.match(audit.changes.find(c => c.field === 'inventory_entries').after, /qty 2.*discount 5.*6401.*pair/);
});
test('sales ledger is not falsely reported as a changed cash/bank ledger', () => {
  const audit = makeEditAudit({ voucher_type: 'Sales', total_amount: 100, cash_bank_ledger: 'Sales account' }, { voucher_type_name: 'Sales', total_amount: 1000 }, 'tester');
  assert.deepEqual(audit.changes.map(c => c.field), ['total_amount']);
});
test('tracks freight, packing, place of supply, party GSTIN, address and Journal Dr/Cr changes', () => {
  const salesAudit = makeEditAudit(
    { voucher_type: 'Sales', freight_amount: 8, packing_amount: 2, place_of_supply: 'Rajasthan', party_gstin: '08AAAA0000A1Z5', party_address: 'Jaipur' },
    { voucher_type_name: 'Sales', freight_amount: 12, packing_amount: 2, place_of_supply: 'Gujarat', party_gstin: '24BBBB0000B1Z5', party_address: 'Surat' },
    'tester'
  );
  assert.deepEqual(salesAudit.changes.map(c => c.field), ['freight_amount', 'place_of_supply', 'party_gstin', 'party_address']);

  const journalAudit = makeEditAudit(
    { voucher_type: 'Journal', ledger_entries: [{ ledger_name: 'Rent', is_debit: true, amount: 500 }, { ledger_name: 'Cash', is_debit: false, amount: 500 }] },
    { voucher_type_name: 'Journal', ledger_entries: [{ ledger_name: 'Rent', type: 'Dr', amount: 600 }, { ledger_name: 'Cash', type: 'Cr', amount: 600 }] },
    'tester'
  );
  assert.equal(journalAudit.changes.length, 1);
  assert.match(journalAudit.changes[0].before, /Rent: Dr 500; Cash: Cr 500/);
  assert.match(journalAudit.changes[0].after, /Rent: Dr 600; Cash: Cr 600/);
});
