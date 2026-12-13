import { readAllPages } from './readAllPages.mjs';

export function round2(value) {
  const num = Number(value) || 0;
  const rounded = Math.round((num + Number.EPSILON) * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export function normalizeGroupName(name) {
  return String(name || '')
    .replace(/\u0004/g, '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

const CANONICAL_PL_GROUPS = new Map([
  ['sales accounts', { primaryGroup: 'Sales Accounts', plBucket: 'salesAccounts' }],
  ['sales account', { primaryGroup: 'Sales Accounts', plBucket: 'salesAccounts' }],
  ['purchase accounts', { primaryGroup: 'Purchase Accounts', plBucket: 'purchaseAccounts' }],
  ['purchase account', { primaryGroup: 'Purchase Accounts', plBucket: 'purchaseAccounts' }],
  ['direct expenses', { primaryGroup: 'Direct Expenses', plBucket: 'directExpenses' }],
  ['expenses (direct)', { primaryGroup: 'Direct Expenses', plBucket: 'directExpenses' }],
  ['direct incomes', { primaryGroup: 'Direct Incomes', plBucket: 'directIncomes' }],
  ['income (direct)', { primaryGroup: 'Direct Incomes', plBucket: 'directIncomes' }],
  ['indirect expenses', { primaryGroup: 'Indirect Expenses', plBucket: 'indirectExpenses' }],
  ['expenses (indirect)', { primaryGroup: 'Indirect Expenses', plBucket: 'indirectExpenses' }],
  ['indirect incomes', { primaryGroup: 'Indirect Incomes', plBucket: 'indirectIncomes' }],
  ['income (indirect)', { primaryGroup: 'Indirect Incomes', plBucket: 'indirectIncomes' }],
]);

const CANONICAL_BS_GROUPS = new Map([
  ['capital account', { primaryGroup: 'Capital Account', bsBucket: 'capital' }],
  ['reserves & surplus', { primaryGroup: 'Reserves & Surplus', bsBucket: 'capital' }],
  ['reserves and surplus', { primaryGroup: 'Reserves & Surplus', bsBucket: 'capital' }],
  ['retained earnings', { primaryGroup: 'Reserves & Surplus', bsBucket: 'capital' }],
  ['share capital', { primaryGroup: 'Capital Account', bsBucket: 'capital' }],
  ["partner's capital account", { primaryGroup: 'Capital Account', bsBucket: 'capital' }],
  ['loans (liability)', { primaryGroup: 'Loans (Liability)', bsBucket: 'loans' }],
  ['bank od a/c', { primaryGroup: 'Bank OD A/c', bsBucket: 'loans' }],
  ['bank occ a/c', { primaryGroup: 'Bank OCC A/c', bsBucket: 'loans' }],
  ['secured loans', { primaryGroup: 'Secured Loans', bsBucket: 'loans' }],
  ['unsecured loans', { primaryGroup: 'Unsecured Loans', bsBucket: 'loans' }],
  ['bank loans', { primaryGroup: 'Loans (Liability)', bsBucket: 'loans' }],
  ['current liabilities', { primaryGroup: 'Current Liabilities', bsBucket: 'currentLiabilities' }],
  ['duties & taxes', { primaryGroup: 'Duties & Taxes', bsBucket: 'currentLiabilities' }],
  ['provisions', { primaryGroup: 'Provisions', bsBucket: 'currentLiabilities' }],
  ['sundry creditors', { primaryGroup: 'Sundry Creditors', bsBucket: 'sundryCreditors' }],
  ['trade payables', { primaryGroup: 'Sundry Creditors', bsBucket: 'sundryCreditors' }],
  ['fixed assets', { primaryGroup: 'Fixed Assets', bsBucket: 'fixedAssets' }],
  ['plant and machinery', { primaryGroup: 'Fixed Assets', bsBucket: 'fixedAssets' }],
  ['investments', { primaryGroup: 'Investments', bsBucket: 'investments' }],
  ['stock-in-hand', { primaryGroup: 'Stock-in-Hand', bsBucket: 'stockInHand' }],
  ['stock in hand', { primaryGroup: 'Stock-in-Hand', bsBucket: 'stockInHand' }],
  ['closing stock', { primaryGroup: 'Stock-in-Hand', bsBucket: 'stockInHand' }],
  ['bank accounts', { primaryGroup: 'Bank Accounts', bsBucket: 'bankAccounts' }],
  ['cash-in-hand', { primaryGroup: 'Cash-in-Hand', bsBucket: 'cashInHand' }],
  ['cash', { primaryGroup: 'Cash-in-Hand', bsBucket: 'cashInHand' }],
  ['current assets', { primaryGroup: 'Current Assets', bsBucket: 'currentAssets' }],
  ['sundry debtors', { primaryGroup: 'Sundry Debtors', bsBucket: 'currentAssets' }],
  ['trade receivables', { primaryGroup: 'Sundry Debtors', bsBucket: 'currentAssets' }],
  ['deposits (asset)', { primaryGroup: 'Deposits (Asset)', bsBucket: 'currentAssets' }],
  ['loans & advances (asset)', { primaryGroup: 'Loans & Advances (Asset)', bsBucket: 'currentAssets' }],
  ['loans and advances (asset)', { primaryGroup: 'Loans & Advances (Asset)', bsBucket: 'currentAssets' }],
  ['loans (asset)', { primaryGroup: 'Loans & Advances (Asset)', bsBucket: 'currentAssets' }],
  ['secured loans (asset)', { primaryGroup: 'Fixed Assets', bsBucket: 'fixedAssets' }],
  ['misc. expenses (asset)', { primaryGroup: 'Misc. Expenses (ASSET)', bsBucket: 'currentAssets' }],
  ['suspense a/c', { primaryGroup: 'Suspense A/c', bsBucket: 'other' }],
  ['branch / divisions', { primaryGroup: 'Branch / Divisions', bsBucket: 'other' }],
]);

function buildGroupLookup(ledgerGroups = []) {
  const map = new Map();
  for (const g of ledgerGroups || []) {
    const key = normalizeGroupName(g?.name);
    if (!key) continue;
    map.set(key, {
      name: String(g.name || '').trim(),
      parentNorm: normalizeGroupName(g.parent_group),
      isRevenue: Boolean(g.is_revenue),
      affectsGrossProfit: Boolean(g.affects_gross_profit),
    });
  }
  return map;
}

function classifyByKeyword(text) {
  if (!text) return null;
  if (text.includes('sales')) return { statement: 'pl', primaryGroup: 'Sales Accounts', plBucket: 'salesAccounts', bsBucket: null };
  if (text.includes('purchase')) return { statement: 'pl', primaryGroup: 'Purchase Accounts', plBucket: 'purchaseAccounts', bsBucket: null };
  if (text.includes('direct exp') || text.includes('expenses (direct)')) {
    return { statement: 'pl', primaryGroup: 'Direct Expenses', plBucket: 'directExpenses', bsBucket: null };
  }
  if (text.includes('indirect exp') || text.includes('expenses (indirect)')) {
    return { statement: 'pl', primaryGroup: 'Indirect Expenses', plBucket: 'indirectExpenses', bsBucket: null };
  }
  if (text.includes('direct inc') || text.includes('income (direct)')) {
    return { statement: 'pl', primaryGroup: 'Direct Incomes', plBucket: 'directIncomes', bsBucket: null };
  }
  if (text.includes('indirect inc') || text.includes('income (indirect)')) {
    return { statement: 'pl', primaryGroup: 'Indirect Incomes', plBucket: 'indirectIncomes', bsBucket: null };
  }
  if (text.includes('creditor') || text.includes('payable')) {
    return { statement: 'bs', primaryGroup: 'Sundry Creditors', plBucket: null, bsBucket: 'sundryCreditors' };
  }
  if (text.includes('debtor') || text.includes('receivable')) {
    return { statement: 'bs', primaryGroup: 'Sundry Debtors', plBucket: null, bsBucket: 'currentAssets' };
  }
  if (text.includes('stock')) {
    return { statement: 'bs', primaryGroup: 'Stock-in-Hand', plBucket: null, bsBucket: 'stockInHand' };
  }
  if (text.includes('bank od') || text.includes('bank occ')) {
    return { statement: 'bs', primaryGroup: 'Bank OD A/c', plBucket: null, bsBucket: 'loans' };
  }
  if (text.includes('bank')) {
    return { statement: 'bs', primaryGroup: 'Bank Accounts', plBucket: null, bsBucket: 'bankAccounts' };
  }
  if (text.includes('cash')) {
    return { statement: 'bs', primaryGroup: 'Cash-in-Hand', plBucket: null, bsBucket: 'cashInHand' };
  }
  if (text.includes('capital') || text.includes('reserve')) {
    return { statement: 'bs', primaryGroup: 'Capital Account', plBucket: null, bsBucket: 'capital' };
  }
  if (text.includes('loan (asset)') || text.includes('loans (asset)') || text.includes('advance')) {
    return { statement: 'bs', primaryGroup: 'Loans & Advances (Asset)', plBucket: null, bsBucket: 'currentAssets' };
  }
  if (text.includes('loan')) {
    return { statement: 'bs', primaryGroup: 'Loans (Liability)', plBucket: null, bsBucket: 'loans' };
  }
  if (text.includes('fixed asset') || text.includes('machinery')) {
    return { statement: 'bs', primaryGroup: 'Fixed Assets', plBucket: null, bsBucket: 'fixedAssets' };
  }
  if (text.includes('investment')) {
    return { statement: 'bs', primaryGroup: 'Investments', plBucket: null, bsBucket: 'investments' };
  }
  if (text.includes('duties') || text.includes('taxes') || text.includes('provision') || text.includes('liabilit')) {
    return { statement: 'bs', primaryGroup: 'Current Liabilities', plBucket: null, bsBucket: 'currentLiabilities' };
  }
  if (text.includes('current asset') || text.includes('deposit')) {
    return { statement: 'bs', primaryGroup: 'Current Assets', plBucket: null, bsBucket: 'currentAssets' };
  }
  return null;
}

export function resolvePrimaryGroup(parentGroup, groupInput = [], isRevenueFlag = false, netMovementHint = 0) {
  const groupMap = groupInput instanceof Map ? groupInput : buildGroupLookup(groupInput);
  const immediateGroup = String(parentGroup || '').replace(/\u0004/g, '').trim();
  const startNorm = normalizeGroupName(immediateGroup);

  const visited = new Set();
  const chain = [];
  let cursor = startNorm;
  let revenueDetected = Boolean(isRevenueFlag);
  let grossProfitDetected = false;

  for (let hop = 0; hop < 15 && cursor && cursor !== 'primary' && !visited.has(cursor); hop++) {
    visited.add(cursor);
    chain.push(cursor);

    const plMatch = CANONICAL_PL_GROUPS.get(cursor);
    if (plMatch) {
      return {
        statement: 'pl',
        primaryGroup: plMatch.primaryGroup,
        plBucket: plMatch.plBucket,
        bsBucket: null,
        immediateGroup: immediateGroup || plMatch.primaryGroup,
      };
    }

    const bsMatch = CANONICAL_BS_GROUPS.get(cursor);
    if (bsMatch) {
      return {
        statement: 'bs',
        primaryGroup: bsMatch.primaryGroup,
        plBucket: null,
        bsBucket: bsMatch.bsBucket,
        immediateGroup: immediateGroup || bsMatch.primaryGroup,
      };
    }

    const meta = groupMap.get(cursor);
    if (!meta) break;
    if (meta.isRevenue) revenueDetected = true;
    if (meta.affectsGrossProfit) grossProfitDetected = true;
    cursor = meta.parentNorm;
  }

  for (const node of chain) {
    const keywordMatch = classifyByKeyword(node);
    if (keywordMatch) {
      return {
        ...keywordMatch,
        immediateGroup: immediateGroup || keywordMatch.primaryGroup,
      };
    }
  }

  if (revenueDetected) {
    const isCreditNature = Number(netMovementHint) < 0;
    if (grossProfitDetected) {
      return isCreditNature
        ? { statement: 'pl', primaryGroup: 'Direct Incomes', plBucket: 'directIncomes', bsBucket: null, immediateGroup: immediateGroup || 'Direct Incomes' }
        : { statement: 'pl', primaryGroup: 'Direct Expenses', plBucket: 'directExpenses', bsBucket: null, immediateGroup: immediateGroup || 'Direct Expenses' };
    }
    return isCreditNature
      ? { statement: 'pl', primaryGroup: 'Indirect Incomes', plBucket: 'indirectIncomes', bsBucket: null, immediateGroup: immediateGroup || 'Indirect Incomes' }
      : { statement: 'pl', primaryGroup: 'Indirect Expenses', plBucket: 'indirectExpenses', bsBucket: null, immediateGroup: immediateGroup || 'Indirect Expenses' };
  }

  return {
    statement: 'bs',
    primaryGroup: immediateGroup || 'Unclassified',
    plBucket: null,
    bsBucket: 'other',
    immediateGroup: immediateGroup || 'Unclassified',
  };
}

export function computeTrialBalance(summaryRows = [], ledgerGroups = [], options = {}) {
  const { includeZero = false } = options || {};
  const groupMap = buildGroupLookup(ledgerGroups);
  const rows = [];
  const groupAcc = new Map();

  for (const row of summaryRows || []) {
    const periodDr = round2(row.period_debit);
    const periodCr = round2(row.period_credit);
    const resolved = resolvePrimaryGroup(row.parent_group, groupMap, row.is_revenue, periodDr - periodCr);
    const isPL = resolved.statement === 'pl';

    const masterCurrent = Number(row.master_current ?? row.current_balance ?? row.closing_balance ?? row.opening_balance ?? 0);
    const fromOnwardNet = Number(row.from_onward_net ?? 0);

    const openingSigned = isPL
      ? round2(row.fy_before_from_net)
      : round2(masterCurrent - fromOnwardNet);
    const closingSigned = round2(openingSigned + periodDr - periodCr);

    if (!includeZero && openingSigned === 0 && periodDr === 0 && periodCr === 0 && closingSigned === 0) {
      continue;
    }

    const openingDr = openingSigned > 0 ? openingSigned : 0;
    const openingCr = openingSigned < 0 ? round2(-openingSigned) : 0;
    const closingDr = closingSigned > 0 ? closingSigned : 0;
    const closingCr = closingSigned < 0 ? round2(-closingSigned) : 0;

    const entry = {
      id: row.ledger_id || null,
      name: row.ledger_name || 'Unnamed Ledger',
      immediateGroup: resolved.immediateGroup,
      primaryGroup: resolved.primaryGroup,
      statement: resolved.statement,
      openingSigned,
      openingDr,
      openingCr,
      periodDr,
      periodCr,
      closingSigned,
      closingDr,
      closingCr,
    };
    rows.push(entry);

    let grp = groupAcc.get(resolved.primaryGroup);
    if (!grp) {
      grp = {
        groupName: resolved.primaryGroup,
        statement: resolved.statement,
        ledgers: [],
        openingDr: 0,
        openingCr: 0,
        periodDr: 0,
        periodCr: 0,
        closingDr: 0,
        closingCr: 0,
        netClosing: 0,
      };
      groupAcc.set(resolved.primaryGroup, grp);
    }
    grp.ledgers.push(entry);
    grp.openingDr = round2(grp.openingDr + openingDr);
    grp.openingCr = round2(grp.openingCr + openingCr);
    grp.periodDr = round2(grp.periodDr + periodDr);
    grp.periodCr = round2(grp.periodCr + periodCr);
    grp.closingDr = round2(grp.closingDr + closingDr);
    grp.closingCr = round2(grp.closingCr + closingCr);
    grp.netClosing = round2(grp.netClosing + closingSigned);
  }

  rows.sort((a, b) => a.name.localeCompare(b.name));
  const groups = [...groupAcc.values()]
    .map((grp) => {
      grp.ledgers.sort((a, b) => a.name.localeCompare(b.name));
      return grp;
    })
    .sort((a, b) => a.groupName.localeCompare(b.groupName));

  const totals = rows.reduce(
    (acc, r) => {
      acc.openingDr = round2(acc.openingDr + r.openingDr);
      acc.openingCr = round2(acc.openingCr + r.openingCr);
      acc.periodDr = round2(acc.periodDr + r.periodDr);
      acc.periodCr = round2(acc.periodCr + r.periodCr);
      acc.closingDr = round2(acc.closingDr + r.closingDr);
      acc.closingCr = round2(acc.closingCr + r.closingCr);
      return acc;
    },
    { openingDr: 0, openingCr: 0, periodDr: 0, periodCr: 0, closingDr: 0, closingCr: 0 }
  );

  const openingDiff = round2(totals.openingDr - totals.openingCr);
  const periodDiff = round2(totals.periodDr - totals.periodCr);
  const closingDiff = round2(totals.closingDr - totals.closingCr);

  return {
    ledgers: rows,
    groups,
    totals: {
      ...totals,
      openingDiff,
      periodDiff,
      closingDiff,
      isBalanced: Math.abs(closingDiff) < 0.01,
    },
  };
}

export function computeProfitAndLoss(summaryRows = [], ledgerGroups = [], stockSummary = null) {
  const groupMap = buildGroupLookup(ledgerGroups);
  const buckets = {
    salesAccounts: { total: 0, ledgers: [] },
    purchaseAccounts: { total: 0, ledgers: [] },
    directExpenses: { total: 0, ledgers: [] },
    directIncomes: { total: 0, ledgers: [] },
    indirectExpenses: { total: 0, ledgers: [] },
    indirectIncomes: { total: 0, ledgers: [] },
  };

  let stockLedgersOpening = 0;
  let stockLedgersClosing = 0;
  let hasStockLedger = false;

  for (const row of summaryRows || []) {
    const periodDr = round2(row.period_debit);
    const periodCr = round2(row.period_credit);
    const resolved = resolvePrimaryGroup(row.parent_group, groupMap, row.is_revenue, periodDr - periodCr);

    if (resolved.bsBucket === 'stockInHand') {
      const masterCurrent = Number(row.master_current ?? row.current_balance ?? row.closing_balance ?? row.opening_balance ?? 0);
      const op = round2(masterCurrent - (Number(row.from_onward_net) || 0));
      const cl = round2(masterCurrent - (Number(row.after_to_net) || 0));
      stockLedgersOpening = round2(stockLedgersOpening + op);
      stockLedgersClosing = round2(stockLedgersClosing + cl);
      if (op !== 0 || cl !== 0) hasStockLedger = true;
      continue;
    }

    if (resolved.statement !== 'pl' || !resolved.plBucket) continue;

    const isCreditNature =
      resolved.plBucket === 'salesAccounts' ||
      resolved.plBucket === 'directIncomes' ||
      resolved.plBucket === 'indirectIncomes';

    const amount = isCreditNature ? round2(periodCr - periodDr) : round2(periodDr - periodCr);
    if (amount === 0) continue;

    const target = buckets[resolved.plBucket];
    target.total = round2(target.total + amount);
    target.ledgers.push({
      id: row.ledger_id || null,
      name: row.ledger_name || 'Unnamed Ledger',
      amount,
      group: resolved.immediateGroup,
    });
  }

  for (const key of Object.keys(buckets)) {
    buckets[key].ledgers.sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount));
  }

  let openingStock = 0;
  let closingStock = 0;
  let stockSource = 'none';

  if (hasStockLedger) {
    openingStock = round2(stockLedgersOpening);
    closingStock = round2(stockLedgersClosing);
    stockSource = 'ledger';
  } else if (stockSummary) {
    if (stockSummary.has_movements_after_to) {
      openingStock = round2(stockSummary.reconstructed_opening_value);
      closingStock = round2(stockSummary.reconstructed_closing_value);
      stockSource = 'reconstructed';
    } else {
      const snapOp = round2(stockSummary.snapshot_opening_value);
      const snapCl = round2(stockSummary.snapshot_closing_value);
      openingStock = !stockSummary.midPeriod && snapOp !== 0 ? snapOp : round2(stockSummary.reconstructed_opening_value);
      closingStock = snapCl !== 0 ? snapCl : round2(stockSummary.reconstructed_closing_value);
      stockSource = stockSummary.midPeriod ? 'reconstructed' : 'snapshot';
    }
  }

  const tradingCredit = round2(buckets.salesAccounts.total + buckets.directIncomes.total + closingStock);
  const tradingDebit = round2(openingStock + buckets.purchaseAccounts.total + buckets.directExpenses.total);

  let grossProfitCo = 0;
  let grossLossCo = 0;
  if (tradingCredit >= tradingDebit) {
    grossProfitCo = round2(tradingCredit - tradingDebit);
  } else {
    grossLossCo = round2(tradingDebit - tradingCredit);
  }
  const grossProfitBf = grossProfitCo;
  const grossLossBf = grossLossCo;

  const plCredit = round2(grossProfitBf + buckets.indirectIncomes.total);
  const plDebit = round2(grossLossBf + buckets.indirectExpenses.total);

  let nettProfit = 0;
  let nettLoss = 0;
  if (plCredit >= plDebit) {
    nettProfit = round2(plCredit - plDebit);
  } else {
    nettLoss = round2(plDebit - plCredit);
  }

  return {
    openingStock,
    closingStock,
    stockSource,
    purchaseAccounts: buckets.purchaseAccounts,
    directExpenses: buckets.directExpenses,
    indirectExpenses: buckets.indirectExpenses,
    salesAccounts: buckets.salesAccounts,
    directIncomes: buckets.directIncomes,
    indirectIncomes: buckets.indirectIncomes,
    grossProfitCo,
    grossProfitBf,
    grossLossCo,
    grossLossBf,
    nettProfit,
    nettLoss,
    tradingDebitTotal: round2(tradingDebit + grossProfitCo),
    tradingCreditTotal: round2(tradingCredit + grossLossCo),
    plDebitTotal: round2(plDebit + nettProfit),
    plCreditTotal: round2(plCredit + nettLoss),
  };
}

export function computeBalanceSheet(summaryRows = [], ledgerGroups = [], stockSummary = null, plResult = null) {
  const groupMap = buildGroupLookup(ledgerGroups);
  const assetGroups = {
    fixedAssets: { ledgers: [], total: 0 },
    investments: { ledgers: [], total: 0 },
    currentAssets: { ledgers: [], total: 0 },
    bankAccounts: { ledgers: [], total: 0 },
    cashInHand: { ledgers: [], total: 0 },
    otherAssets: { ledgers: [], total: 0 },
  };
  const liabilityGroups = {
    capital: { ledgers: [], total: 0 },
    loans: { ledgers: [], total: 0 },
    currentLiabilities: { ledgers: [], total: 0 },
    sundryCreditors: { ledgers: [], total: 0 },
    otherLiabilities: { ledgers: [], total: 0 },
  };

  const stockLedgerRows = [];
  let hasExplicitPLLedger = false;

  for (const row of summaryRows || []) {
    const periodDr = round2(row.period_debit);
    const periodCr = round2(row.period_credit);
    const resolved = resolvePrimaryGroup(row.parent_group, groupMap, row.is_revenue, periodDr - periodCr);
    if (resolved.statement !== 'bs') continue;

    const masterCurrent = Number(row.master_current ?? row.current_balance ?? row.closing_balance ?? row.opening_balance ?? 0);
    const closingSigned = round2(masterCurrent - (Number(row.after_to_net) || 0));
    if (closingSigned === 0) continue;

    const lowerName = normalizeGroupName(row.ledger_name);
    if (lowerName === 'profit & loss a/c' || lowerName === 'profit and loss a/c') {
      hasExplicitPLLedger = true;
    }

    if (resolved.bsBucket === 'stockInHand') {
      stockLedgerRows.push({
        id: row.ledger_id || null,
        name: row.ledger_name || 'Stock-in-Hand',
        balance: closingSigned,
        side: closingSigned >= 0 ? 'Dr' : 'Cr',
        group: resolved.immediateGroup,
      });
      continue;
    }

    if (resolved.bsBucket in assetGroups) {
      const target = assetGroups[resolved.bsBucket];
      target.total = round2(target.total + closingSigned);
      target.ledgers.push({
        id: row.ledger_id || null,
        name: row.ledger_name || 'Unnamed Ledger',
        balance: closingSigned,
        side: closingSigned >= 0 ? 'Dr' : 'Cr',
        group: resolved.immediateGroup,
      });
      continue;
    }

    if (resolved.bsBucket in liabilityGroups) {
      const target = liabilityGroups[resolved.bsBucket];
      const liabBal = round2(-closingSigned);
      target.total = round2(target.total + liabBal);
      target.ledgers.push({
        id: row.ledger_id || null,
        name: row.ledger_name || 'Unnamed Ledger',
        balance: liabBal,
        side: closingSigned <= 0 ? 'Cr' : 'Dr',
        group: resolved.immediateGroup,
      });
      continue;
    }

    if (closingSigned > 0) {
      assetGroups.otherAssets.total = round2(assetGroups.otherAssets.total + closingSigned);
      assetGroups.otherAssets.ledgers.push({
        id: row.ledger_id || null,
        name: row.ledger_name || 'Unnamed Ledger',
        balance: closingSigned,
        side: 'Dr',
        group: resolved.immediateGroup,
      });
    } else {
      const liabBal = round2(-closingSigned);
      liabilityGroups.otherLiabilities.total = round2(liabilityGroups.otherLiabilities.total + liabBal);
      liabilityGroups.otherLiabilities.ledgers.push({
        id: row.ledger_id || null,
        name: row.ledger_name || 'Unnamed Ledger',
        balance: liabBal,
        side: 'Cr',
        group: resolved.immediateGroup,
      });
    }
  }

  let stockSource = 'none';
  if (stockLedgerRows.length > 0) {
    stockSource = 'ledger';
    const stockSum = round2(stockLedgerRows.reduce((s, r) => s + r.balance, 0));
    assetGroups.currentAssets.ledgers.unshift(...stockLedgerRows);
    assetGroups.currentAssets.total = round2(assetGroups.currentAssets.total + stockSum);
  } else {
    let closingStockVal = 0;
    if (plResult && typeof plResult.closingStock === 'number') {
      closingStockVal = round2(plResult.closingStock);
      stockSource = plResult.stockSource || 'snapshot';
    } else if (stockSummary) {
      if (stockSummary.has_movements_after_to) {
        closingStockVal = round2(stockSummary.reconstructed_closing_value);
        stockSource = 'reconstructed';
      } else {
        const snapCl = round2(stockSummary.snapshot_closing_value);
        closingStockVal = snapCl !== 0 ? snapCl : round2(stockSummary.reconstructed_closing_value);
        stockSource = 'snapshot';
      }
    }

    if (closingStockVal !== 0) {
      assetGroups.currentAssets.ledgers.unshift({
        id: null,
        name: 'Closing Stock',
        balance: closingStockVal,
        side: 'Dr',
        group: 'Stock-in-Hand',
        isSynthetic: true,
      });
      assetGroups.currentAssets.total = round2(assetGroups.currentAssets.total + closingStockVal);
    }
  }

  if (!hasExplicitPLLedger && plResult) {
    const nettProfit = round2(plResult.nettProfit);
    const nettLoss = round2(plResult.nettLoss);
    if (nettProfit > 0) {
      liabilityGroups.capital.ledgers.push({
        id: null,
        name: 'Profit & Loss A/c (Current Period)',
        balance: nettProfit,
        side: 'Cr',
        group: 'Profit & Loss A/c',
        isSynthetic: true,
      });
      liabilityGroups.capital.total = round2(liabilityGroups.capital.total + nettProfit);
    } else if (nettLoss > 0) {
      assetGroups.otherAssets.ledgers.push({
        id: null,
        name: 'Profit & Loss A/c (Current Period Loss)',
        balance: nettLoss,
        side: 'Dr',
        group: 'Profit & Loss A/c',
        isSynthetic: true,
      });
      assetGroups.otherAssets.total = round2(assetGroups.otherAssets.total + nettLoss);
    }
  }

  const sortLedgers = (bucket) => {
    bucket.ledgers.sort((a, b) => Math.abs(b.balance) - Math.abs(a.balance));
  };
  Object.values(assetGroups).forEach(sortLedgers);
  Object.values(liabilityGroups).forEach(sortLedgers);

  const totalAssets = round2(
    assetGroups.fixedAssets.total +
    assetGroups.investments.total +
    assetGroups.currentAssets.total +
    assetGroups.bankAccounts.total +
    assetGroups.cashInHand.total +
    assetGroups.otherAssets.total
  );

  const totalLiabilities = round2(
    liabilityGroups.capital.total +
    liabilityGroups.loans.total +
    liabilityGroups.currentLiabilities.total +
    liabilityGroups.sundryCreditors.total +
    liabilityGroups.otherLiabilities.total
  );

  const externalLiabilities = round2(
    liabilityGroups.loans.total +
    liabilityGroups.currentLiabilities.total +
    liabilityGroups.sundryCreditors.total +
    liabilityGroups.otherLiabilities.total
  );

  return {
    assets: {
      ...assetGroups,
      totalAssets,
    },
    liabilities: {
      ...liabilityGroups,
      totalLiabilities,
    },
    difference: round2(totalAssets - totalLiabilities),
    netWorth: round2(totalAssets - externalLiabilities),
    stockSource,
  };
}

export async function fetchFinancialStatementInputs(db, companyId, fromDate, toDate) {
  if (!db || !companyId || !fromDate || !toDate) {
    throw new Error('companyId, fromDate, and toDate are required');
  }

  const [summaryRes, stockRes, groupsRes] = await Promise.all([
    readAllPages(() => db.rpc('report_ledger_period_summary', {
      p_company_id: companyId,
      p_from_date: fromDate,
      p_to_date: toDate,
    }).order('ledger_name').order('ledger_id')),
    db.rpc('report_stock_valuation_as_of', {
      p_company_id: companyId,
      p_from_date: fromDate,
      p_to_date: toDate,
    }),
    readAllPages(() =>
      db
        .from('ledger_groups')
        .select('name,parent_group,is_revenue,is_deemed_positive,affects_gross_profit')
        .eq('company_id', companyId)
        .order('id')
    ),
  ]);

  if (summaryRes.error) {
    throw summaryRes.error;
  }

  if (groupsRes.error) throw groupsRes.error;
  if (stockRes.error) throw stockRes.error;
  if (!stockRes.data?.length) throw new Error('Stock valuation unavailable. Refresh the report.');
  const stockSummary = !stockRes.error && Array.isArray(stockRes.data) && stockRes.data.length > 0
    ? stockRes.data[0]
    : null;

  const ledgerGroups = !groupsRes.error && Array.isArray(groupsRes.data)
    ? groupsRes.data
    : [];

  return {
    summaryRows: Array.isArray(summaryRes.data) ? summaryRes.data : [],
    stockSummary: stockSummary && { ...stockSummary, midPeriod: !fromDate.endsWith('-04-01') },
    ledgerGroups,
  };
}
