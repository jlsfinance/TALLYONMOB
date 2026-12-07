export interface LedgerPeriodSummaryRow {
    ledger_id: string | null;
    ledger_name: string;
    parent_group: string;
    is_revenue: boolean;
    master_opening: number;
    master_current: number;
    period_debit: number;
    period_credit: number;
    fy_before_from_net: number;
    from_onward_net: number;
    after_to_net: number;
    all_entries_net: number;
    period_entry_count: number;
}

export interface StockValuationSummary {
    snapshot_opening_value: number;
    snapshot_closing_value: number;
    reconstructed_opening_value: number;
    reconstructed_closing_value: number;
    has_movements_after_to: boolean;
    item_count: number;
}

export interface LedgerGroupMeta {
    name: string;
    parent_group: string | null;
    is_revenue?: boolean | null;
    is_deemed_positive?: boolean | null;
    affects_gross_profit?: boolean | null;
}

export interface ResolvedGroup {
    statement: 'pl' | 'bs';
    primaryGroup: string;
    plBucket: 'salesAccounts' | 'purchaseAccounts' | 'directExpenses' | 'directIncomes' | 'indirectExpenses' | 'indirectIncomes' | null;
    bsBucket: 'capital' | 'loans' | 'currentLiabilities' | 'sundryCreditors' | 'fixedAssets' | 'investments' | 'stockInHand' | 'bankAccounts' | 'cashInHand' | 'currentAssets' | 'other' | null;
    immediateGroup: string;
}

export interface TrialBalanceLedgerRow {
    id: string | null;
    name: string;
    immediateGroup: string;
    primaryGroup: string;
    statement: 'pl' | 'bs';
    openingSigned: number;
    openingDr: number;
    openingCr: number;
    periodDr: number;
    periodCr: number;
    closingSigned: number;
    closingDr: number;
    closingCr: number;
}

export interface TrialBalanceGroupRow {
    groupName: string;
    statement: 'pl' | 'bs';
    ledgers: TrialBalanceLedgerRow[];
    openingDr: number;
    openingCr: number;
    periodDr: number;
    periodCr: number;
    closingDr: number;
    closingCr: number;
    netClosing: number;
}

export interface TrialBalanceResult {
    ledgers: TrialBalanceLedgerRow[];
    groups: TrialBalanceGroupRow[];
    totals: {
        openingDr: number;
        openingCr: number;
        periodDr: number;
        periodCr: number;
        closingDr: number;
        closingCr: number;
        openingDiff: number;
        periodDiff: number;
        closingDiff: number;
        isBalanced: boolean;
    };
}

export interface PLLedgerLine {
    id: string | null;
    name: string;
    amount: number;
    group: string;
}

export interface PLBucket {
    total: number;
    ledgers: PLLedgerLine[];
}

export interface ProfitLossResult {
    openingStock: number;
    closingStock: number;
    stockSource: 'ledger' | 'reconstructed' | 'snapshot' | 'none';
    purchaseAccounts: PLBucket;
    directExpenses: PLBucket;
    indirectExpenses: PLBucket;
    salesAccounts: PLBucket;
    directIncomes: PLBucket;
    indirectIncomes: PLBucket;
    grossProfitCo: number;
    grossProfitBf: number;
    grossLossCo: number;
    grossLossBf: number;
    nettProfit: number;
    nettLoss: number;
    tradingDebitTotal: number;
    tradingCreditTotal: number;
    plDebitTotal: number;
    plCreditTotal: number;
}

export interface BSLedgerLine {
    id: string | null;
    name: string;
    balance: number;
    side: 'Dr' | 'Cr';
    group: string;
    isSynthetic?: boolean;
}

export interface BSBucket {
    ledgers: BSLedgerLine[];
    total: number;
}

export interface BalanceSheetResult {
    assets: {
        fixedAssets: BSBucket;
        investments: BSBucket;
        currentAssets: BSBucket;
        bankAccounts: BSBucket;
        cashInHand: BSBucket;
        otherAssets: BSBucket;
        totalAssets: number;
    };
    liabilities: {
        capital: BSBucket;
        loans: BSBucket;
        currentLiabilities: BSBucket;
        sundryCreditors: BSBucket;
        otherLiabilities: BSBucket;
        totalLiabilities: number;
    };
    difference: number;
    netWorth: number;
    stockSource: string;
}

export function round2(value: number | string | null | undefined): number;
export function normalizeGroupName(name: string | null | undefined): string;
export function resolvePrimaryGroup(
    parentGroup: string | null | undefined,
    groupInput?: LedgerGroupMeta[] | Map<string, unknown>,
    isRevenueFlag?: boolean,
    netMovementHint?: number
): ResolvedGroup;
export function computeTrialBalance(
    summaryRows: LedgerPeriodSummaryRow[],
    ledgerGroups?: LedgerGroupMeta[],
    options?: { includeZero?: boolean }
): TrialBalanceResult;
export function computeProfitAndLoss(
    summaryRows: LedgerPeriodSummaryRow[],
    ledgerGroups?: LedgerGroupMeta[],
    stockSummary?: StockValuationSummary | null
): ProfitLossResult;
export function computeBalanceSheet(
    summaryRows: LedgerPeriodSummaryRow[],
    ledgerGroups?: LedgerGroupMeta[],
    stockSummary?: StockValuationSummary | null,
    plResult?: ProfitLossResult | null
): BalanceSheetResult;
export function fetchFinancialStatementInputs(
    db: any,
    companyId: string,
    fromDate: string,
    toDate: string
): Promise<{
    summaryRows: LedgerPeriodSummaryRow[];
    stockSummary: StockValuationSummary | null;
    ledgerGroups: LedgerGroupMeta[];
}>;
