import test from 'node:test';
import assert from 'node:assert/strict';
import {
  round2,
  resolvePrimaryGroup,
  computeTrialBalance,
  computeProfitAndLoss,
  computeBalanceSheet,
} from '../src/lib/financialStatements.mjs';

const sampleGroups = [
  { name: 'Tour Friday', parent_group: 'Sundry Debtors', is_revenue: false, affects_gross_profit: false },
  { name: 'DEBTOR BAGODA', parent_group: 'Tour Friday', is_revenue: false, affects_gross_profit: false },
  { name: 'Salary', parent_group: 'Indirect Expenses', is_revenue: true, affects_gross_profit: false },
  { name: 'Custom Cyclic A', parent_group: 'Custom Cyclic B', is_revenue: false, affects_gross_profit: false },
  { name: 'Custom Cyclic B', parent_group: 'Custom Cyclic A', is_revenue: false, affects_gross_profit: false },
];

test('resolvePrimaryGroup traverses nested ledger_groups hierarchy and handles cycles', () => {
  const debtor = resolvePrimaryGroup('DEBTOR BAGODA', sampleGroups, false);
  assert.equal(debtor.statement, 'bs');
  assert.equal(debtor.primaryGroup, 'Sundry Debtors');
  assert.equal(debtor.bsBucket, 'currentAssets');

  const salary = resolvePrimaryGroup('Salary', sampleGroups, false);
  assert.equal(salary.statement, 'pl');
  assert.equal(salary.primaryGroup, 'Indirect Expenses');
  assert.equal(salary.plBucket, 'indirectExpenses');

  const cyclic = resolvePrimaryGroup('Custom Cyclic A', sampleGroups, false);
  assert.equal(cyclic.statement, 'bs');
  assert.equal(cyclic.bsBucket, 'other');

  const revenueFallback = resolvePrimaryGroup('Misc Fee Group', sampleGroups, true, -250);
  assert.equal(revenueFallback.statement, 'pl');
  assert.equal(revenueFallback.plBucket, 'indirectIncomes');
});

test('multi-FY Trial Balance anchors BS ledgers backward from master_current and resets P&L per FY', () => {
  const rows = [
    {
      ledger_id: 'l-debtor',
      ledger_name: 'Party A',
      parent_group: 'DEBTOR BAGODA',
      is_revenue: false,
      master_opening: 960.08, // Latest FY opening (NOT FY24-25 opening)
      master_current: 1102.86,
      period_debit: 551.5,
      period_credit: 164.92,
      fy_before_from_net: 0,
      from_onward_net: 529.36, // 386.58 (FY24-25) + 142.78 (FY25-26)
      after_to_net: 142.78,
    },
    {
      ledger_id: 'l-cash',
      ledger_name: 'Cash',
      parent_group: 'Cash-in-Hand',
      is_revenue: false,
      master_opening: 64.92,
      master_current: 114.92,
      period_debit: 164.92,
      period_credit: 100.0,
      fy_before_from_net: 0,
      from_onward_net: 114.92, // 64.92 + 50.00
      after_to_net: 50.0,
    },
    {
      ledger_id: 'l-sales',
      ledger_name: 'GST Sales',
      parent_group: 'Sales Accounts',
      is_revenue: true,
      master_opening: 0,
      master_current: -39293.0,
      period_debit: 100.0,
      period_credit: 551.5,
      fy_before_from_net: 0,
      from_onward_net: -39744.5,
      after_to_net: -39293.0,
    },
    {
      ledger_id: 'l-cap',
      ledger_name: 'Owner Capital',
      parent_group: 'Capital Account',
      is_revenue: false,
      master_opening: -573.5,
      master_current: -766.28,
      period_debit: 0,
      period_credit: 0,
      fy_before_from_net: 0,
      from_onward_net: -192.78,
      after_to_net: -192.78,
    },
    {
      ledger_id: 'l-zero',
      ledger_name: 'Dormant Ledger',
      parent_group: 'Indirect Expenses',
      is_revenue: true,
      master_opening: 0,
      master_current: 0,
      period_debit: 0,
      period_credit: 0,
      fy_before_from_net: 0,
      from_onward_net: 0,
      after_to_net: 0,
    },
  ];

  const tb = computeTrialBalance(rows, sampleGroups);
  assert.equal(tb.ledgers.length, 4); // Dormant filtered out
  const debtor = tb.ledgers.find((l) => l.name === 'Party A');
  assert.equal(debtor.openingDr, 573.5);
  assert.equal(debtor.closingDr, 960.08);

  const sales = tb.ledgers.find((l) => l.name === 'GST Sales');
  assert.equal(sales.openingSigned, 0);
  assert.equal(sales.periodDr, 100);
  assert.equal(sales.periodCr, 551.5);
  assert.equal(sales.closingCr, 451.5);

  assert.equal(tb.totals.openingDr, 573.5);
  assert.equal(tb.totals.openingCr, 573.5);
  assert.equal(tb.totals.periodDr, round2(551.5 + 164.92 + 100.0));
  assert.equal(tb.totals.periodCr, round2(164.92 + 100.0 + 551.5));
  assert.equal(tb.totals.closingDr, 1025);
  assert.equal(tb.totals.closingCr, 1025);
  assert.equal(tb.totals.isBalanced, true);
});

test('mid-year Trial Balance uses fy_before_from_net for P&L opening balances', () => {
  const rows = [
    {
      ledger_id: 'l-sales',
      ledger_name: 'Sales',
      parent_group: 'Sales Accounts',
      is_revenue: true,
      period_debit: 0,
      period_credit: 400,
      fy_before_from_net: -600,
    },
    {
      ledger_id: 'l-bank',
      ledger_name: 'HDFC Bank',
      parent_group: 'Bank Accounts',
      is_revenue: false,
      master_current: 1000,
      period_debit: 400,
      period_credit: 0,
      from_onward_net: 400,
      after_to_net: 0,
    },
  ];
  const tb = computeTrialBalance(rows, sampleGroups);
  const sales = tb.ledgers.find((l) => l.name === 'Sales');
  assert.equal(sales.openingCr, 600);
  assert.equal(sales.closingCr, 1000);
  assert.equal(tb.totals.isBalanced, true);
});

test('Profit & Loss uses period movement with signed returns and reconstructed historical stock', () => {
  const rows = [
    {
      ledger_id: 'l-sales',
      ledger_name: 'Local Sales',
      parent_group: 'Sales Accounts',
      is_revenue: true,
      period_debit: 0,
      period_credit: 10000,
    },
    {
      ledger_id: 'l-sales-ret',
      ledger_name: 'Sales Return',
      parent_group: 'Sales Accounts',
      is_revenue: true,
      period_debit: 1500,
      period_credit: 0,
    },
    {
      ledger_id: 'l-pur',
      ledger_name: 'Local Purchase',
      parent_group: 'Purchase Accounts',
      is_revenue: true,
      period_debit: 6000,
      period_credit: 0,
    },
    {
      ledger_id: 'l-pur-ret',
      ledger_name: 'Purchase Return',
      parent_group: 'Purchase Accounts',
      is_revenue: true,
      period_debit: 0,
      period_credit: 500,
    },
    {
      ledger_id: 'l-sal',
      ledger_name: 'Staff Salary',
      parent_group: 'Salary',
      is_revenue: true,
      period_debit: 1200,
      period_credit: 0,
    },
  ];
  const stockSummary = {
    snapshot_opening_value: 9999,
    snapshot_closing_value: 8888,
    reconstructed_opening_value: 1000,
    reconstructed_closing_value: 2000,
    has_movements_after_to: true,
  };

  const pl = computeProfitAndLoss(rows, sampleGroups, stockSummary);
  assert.equal(pl.stockSource, 'reconstructed');
  assert.equal(pl.openingStock, 1000);
  assert.equal(pl.closingStock, 2000);
  assert.equal(pl.salesAccounts.total, 8500);
  assert.equal(pl.purchaseAccounts.total, 5500);
  assert.equal(pl.grossProfitCo, 4000);
  assert.equal(pl.nettProfit, 2800);
  assert.equal(pl.nettLoss, 0);
});

test('Balance Sheet ties Assets and Liabilities with historical balances and Current Period Profit', () => {
  const rows = [
    { ledger_id: '1', ledger_name: 'Capital', parent_group: 'Capital Account', master_current: -15000, after_to_net: -5000, period_debit: 0, period_credit: 0 },
    { ledger_id: '2', ledger_name: 'Cash', parent_group: 'Cash-in-Hand', master_current: 12300, after_to_net: 5000, period_debit: 4000, period_credit: 6700 },
    { ledger_id: '3', ledger_name: 'Alpha Traders', parent_group: 'DEBTOR BAGODA', master_current: 4500, after_to_net: 0, period_debit: 4500, period_credit: 0 },
    { ledger_id: '4', ledger_name: 'Sales', parent_group: 'Sales Accounts', is_revenue: true, period_debit: 0, period_credit: 8500 },
    { ledger_id: '5', ledger_name: 'Purchases', parent_group: 'Purchase Accounts', is_revenue: true, period_debit: 5500, period_credit: 0 },
    { ledger_id: '6', ledger_name: 'Staff Salary', parent_group: 'Salary', is_revenue: true, period_debit: 1200, period_credit: 0 },
  ];
  const stockSummary = {
    snapshot_opening_value: 0,
    snapshot_closing_value: 9000,
    reconstructed_opening_value: 0,
    reconstructed_closing_value: 2000,
    has_movements_after_to: true,
  };

  const pl = computeProfitAndLoss(rows, sampleGroups, stockSummary);
  assert.equal(pl.nettProfit, 3800);

  const bs = computeBalanceSheet(rows, sampleGroups, stockSummary, pl);
  assert.equal(bs.assets.cashInHand.total, 7300);
  assert.equal(bs.assets.currentAssets.total, 6500);
  assert.equal(bs.assets.totalAssets, 13800);
  assert.equal(bs.liabilities.capital.total, 13800);
  assert.equal(bs.liabilities.totalLiabilities, 13800);
  assert.equal(bs.difference, 0);
});
