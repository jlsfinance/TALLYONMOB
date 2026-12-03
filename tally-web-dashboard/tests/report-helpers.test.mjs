import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getGstMonthDateRange,
  calculatePartyAging,
  normalizePartyName,
  collectGroupHierarchy,
  isLedgerInPartyGroup,
} from '../src/lib/reportHelpers.mjs';

test('normalizePartyName trims, collapses spaces, and lowercases', () => {
  assert.equal(normalizePartyName('  ABC   Traders  '), 'abc traders');
  assert.equal(normalizePartyName('Satyam  General\tStore'), 'satyam general store');
  assert.equal(normalizePartyName(null), '');
});

test('collectGroupHierarchy resolves multi-level sub-groups and handles cycles safely', () => {
  const groups = [
    { name: 'Tour Sunday', parent_group: 'Sundry Debtors' },
    { name: 'Debtor Punasa', parent_group: 'Tour Sunday' },
    { name: 'Debtor Bhinmal', parent_group: 'Sundry Debtors' },
    { name: 'Sundry Creditors', parent_group: 'Current Liabilities' },
    { name: 'Cycle A', parent_group: 'Cycle B' },
    { name: 'Cycle B', parent_group: 'Cycle A' },
  ];

  const debtorsTree = collectGroupHierarchy(groups, 'Sundry Debtors');
  assert.equal(debtorsTree.has('sundry debtors'), true);
  assert.equal(debtorsTree.has('tour sunday'), true);
  assert.equal(debtorsTree.has('debtor punasa'), true);
  assert.equal(debtorsTree.has('debtor bhinmal'), true);
  assert.equal(debtorsTree.has('sundry creditors'), false);

  const cyclicTree = collectGroupHierarchy(groups, 'Cycle A');
  assert.equal(cyclicTree.has('cycle a'), true);
  assert.equal(cyclicTree.has('cycle b'), true);

  assert.equal(isLedgerInPartyGroup({ parent: 'Debtor Punasa' }, 'receivable', debtorsTree), true);
  assert.equal(isLedgerInPartyGroup({ parent: 'Sundry Creditors' }, 'receivable', debtorsTree), false);
  // Fallback when ledger_groups table has no child rows
  assert.equal(isLedgerInPartyGroup({ parent: 'DEBTOR BHINMAL' }, 'receivable', new Set(['sundry debtors'])), true);
  assert.equal(isLedgerInPartyGroup({ parent: 'Creditor Local' }, 'payable', new Set(['sundry creditors'])), true);
});

test('getGstMonthDateRange returns exact calendar boundaries without timezone shift', () => {
  assert.deepEqual(getGstMonthDateRange('2026-04'), {
    start: '2026-04-01',
    end: '2026-04-30',
  });
  assert.deepEqual(getGstMonthDateRange('2024-02'), {
    start: '2024-02-01',
    end: '2024-02-29',
  });
  assert.deepEqual(getGstMonthDateRange('2026-02'), {
    start: '2026-02-01',
    end: '2026-02-28',
  });
  assert.deepEqual(getGstMonthDateRange('2026-12'), {
    start: '2026-12-01',
    end: '2026-12-31',
  });
});

test('calculatePartyAging carries advance receipt before Sales invoice instead of dropping it', () => {
  const result = calculatePartyAging({
    ledger: { opening_balance: 0 },
    reportType: 'receivable',
    asOnDate: '2026-04-30',
    vouchers: [
      { id: '1', voucher_type: 'Receipt', voucher_date: '2026-04-01', total_amount: 4000 },
      { id: '2', voucher_type: 'Sales', voucher_date: '2026-04-10', total_amount: 10000 },
    ],
  });

  assert.equal(result.total, 6000);
  assert.equal(result.advance, 0);
  assert.equal(result.buckets.current, 6000);
});

test('calculatePartyAging carries excess receipt over current invoices forward to later invoices', () => {
  const result = calculatePartyAging({
    ledger: { opening_balance: 0 },
    reportType: 'receivable',
    asOnDate: '2026-05-15',
    vouchers: [
      { id: '1', voucher_type: 'Sales Invoice', voucher_date: '2026-03-01', total_amount: 3000 },
      { id: '2', voucher_type: 'RECEIPT', voucher_date: '2026-03-05', total_amount: 5000 },
      { id: '3', voucher_type: 'Sales', voucher_date: '2026-05-01', total_amount: 4500 },
    ],
  });

  assert.equal(result.total, 2500);
  assert.equal(result.advance, 0);
  assert.equal(result.buckets.current, 2500);
  assert.equal(result.buckets['61-90'], 0);
});

test('calculatePartyAging knocks off opening balance FIFO and supports Purchase Invoice for payables', () => {
  const rec = calculatePartyAging({
    ledger: { opening_balance: 5000 },
    reportType: 'receivable',
    asOnDate: '2026-05-01',
    vouchers: [
      { id: '1', voucher_type: 'Credit Note', voucher_date: '2026-04-10', total_amount: 5000 },
      { id: '2', voucher_type: 'Sales', voucher_date: '2026-04-20', total_amount: 1200 },
    ],
  });
  assert.equal(rec.total, 1200);
  assert.equal(rec.buckets['120+'], 0);
  assert.equal(rec.buckets.current, 1200);

  const pay = calculatePartyAging({
    ledger: { opening_balance: -2000 },
    reportType: 'payable',
    asOnDate: '2026-05-01',
    vouchers: [
      { id: '1', voucher_type: 'Purchase Invoice', voucher_date: '2026-04-25', total_amount: 3500 },
      { id: '2', voucher_type: 'Payment', voucher_date: '2026-04-26', total_amount: 2500 },
    ],
  });
  assert.equal(pay.total, 3000);
  assert.equal(pay.advance, 0);
  assert.equal(pay.buckets['120+'], 0);
  assert.equal(pay.buckets.current, 3000);

  const payAdv = calculatePartyAging({
    ledger: { opening_balance: 1500 },
    reportType: 'payable',
    asOnDate: '2026-05-01',
    vouchers: [
      { id: '1', voucher_type: 'Purchase Invoice', voucher_date: '2026-04-25', total_amount: 2000 },
    ],
  });
  assert.equal(payAdv.total, 500);
  assert.equal(payAdv.buckets.current, 500);
});
