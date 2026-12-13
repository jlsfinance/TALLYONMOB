import { PageSkeleton } from '../components/ui/Skeleton';
import { useState, useEffect, useRef } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { useFY } from '@/contexts/FYContext';
import { supabase } from '@/lib/supabase';
import { fetchFinancialStatementInputs, computeProfitAndLoss, type ProfitLossResult } from '@/lib/financialStatements';
import { exportToCSV } from '@/lib/exportToCSV';
import { CompactYearFilter } from '@/components/shared/CompactYearFilter';
import { Spinner } from '@/components/ui/GlassUI';
import {
    Calendar, Download, ChevronRight, ChevronDown, TrendingUp, TrendingDown,
    RefreshCw, Info, AlertCircle
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { HeaderPortal } from '@/components/layout/HeaderPortal';
import toast from 'react-hot-toast';

const formatCurrency = (amount: number) => {
    const val = Number(amount) || 0;
    const formatted = new Intl.NumberFormat('en-IN', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    }).format(Math.abs(val));
    return val < 0 ? `-${formatted}` : formatted;
};

const PLRow = ({
    label,
    amount,
    isClickable = true,
    isExpanded = false,
    isSubtotal = false,
    isProfit = false,
    isLoss = false,
    indent = 0,
    onClick,
    children
}: any) => {
    const hasChildren = children && children.length > 0;

    return (
        <div
            onClick={isClickable ? onClick : undefined}
            className={`
                flex items-center justify-between px-4 py-2.5 border-b border-[var(--border)]/30
                transition-all group
                ${isClickable ? 'cursor-pointer hover:bg-blue-500/10' : ''}
                ${isSubtotal ? 'bg-[var(--surface-variant)]/50 font-bold border-t-2 border-b-2 border-[var(--border)]' : ''}
                ${isProfit ? 'bg-emerald-500/10' : ''}
                ${isLoss ? 'bg-red-500/10' : ''}
            `}
            style={{ paddingLeft: `${16 + indent * 20}px` }}
        >
            <div className="flex items-center gap-2 min-w-0">
                {hasChildren && (
                    <span className="text-[var(--text-muted)] shrink-0">
                        {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                    </span>
                )}
                {isClickable && !hasChildren && (
                    <ChevronRight size={14} className="text-[var(--text-muted)] opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
                )}
                <span className={`
                    truncate
                    ${isSubtotal ? 'font-bold text-[var(--on-surface)]' : 'text-[var(--on-surface)]'}
                    ${isProfit ? 'text-emerald-500 font-bold' : ''}
                    ${isLoss ? 'text-red-500 font-bold' : ''}
                `}>
                    {label}
                </span>
            </div>
            <span className={`
                font-mono text-sm shrink-0 ml-2
                ${isSubtotal ? 'font-bold text-[var(--on-surface)]' : Number(amount) < 0 ? 'text-rose-400' : 'text-[var(--text-muted)]'}
                ${isProfit ? 'text-emerald-500 font-bold' : ''}
                ${isLoss ? 'text-red-500 font-bold' : ''}
            `}>
                {formatCurrency(amount)}
            </span>
        </div>
    );
};

export default function ProfitLossPage() {
    const { selectedCompany, can } = useAuth() as any;
    const canExportReport = typeof can === 'function' ? can('Reports:Export') : true;
    const { selectedFY, setSelectedFY, fyDates } = useFY();
    const navigate = useNavigate();

    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [data, setData] = useState<ProfitLossResult | null>(null);
    const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
    const [dateRange, setDateRange] = useState({
        from: fyDates.from,
        to: fyDates.to
    });
    const requestIdRef = useRef(0);

    useEffect(() => {
        setDateRange({ from: fyDates.from, to: fyDates.to });
    }, [fyDates.from, fyDates.to]);

    useEffect(() => {
        if (selectedCompany?.id && dateRange.from && dateRange.to) {
            void loadPLData();
        }
    }, [selectedCompany?.id, dateRange.from, dateRange.to]);

    const loadPLData = async () => {
        if (!selectedCompany?.id) return;
        const currentReq = ++requestIdRef.current;
        setLoading(true);
        setLoadError(null);
        try {
            const { summaryRows, stockSummary, ledgerGroups } = await fetchFinancialStatementInputs(
                supabase,
                selectedCompany.id,
                dateRange.from,
                dateRange.to
            );
            if (currentReq !== requestIdRef.current) return;
            const plData = computeProfitAndLoss(summaryRows, ledgerGroups, stockSummary);
            setData(plData);
        } catch (error: any) {
            if (currentReq !== requestIdRef.current) return;
            console.error('Error loading P&L data:', error);
            setLoadError(error?.message || 'Failed to load Profit & Loss');
            toast.error('Failed to load Profit & Loss');
        } finally {
            if (currentReq === requestIdRef.current) {
                setLoading(false);
            }
        }
    };

    const handleFromChange = (value: string) => {
        if (!value) return;
        setDateRange((prev) => ({
            from: value,
            to: value > prev.to ? value : prev.to
        }));
    };

    const handleToChange = (value: string) => {
        if (!value) return;
        setDateRange((prev) => ({
            from: value < prev.from ? value : prev.from,
            to: value
        }));
    };

    const toggleGroup = (groupName: string) => {
        setExpandedGroups((prev) => ({
            ...prev,
            [groupName]: !prev[groupName]
        }));
    };

    const navigateToLedger = (ledgerId: string | null) => {
        if (ledgerId) navigate(`/ledgers/${ledgerId}`);
    };

    const handleExportCSV = () => {
        if (!canExportReport) {
            toast.error('You do not have permission to export reports');
            return;
        }
        if (!data) {
            toast.error('No Profit & Loss data to export');
            return;
        }

        const rows: Array<{ side: string; group: string; ledger: string; amount: string }> = [];
        const addBucket = (side: string, groupLabel: string, bucket: { total: number; ledgers: any[] }) => {
            rows.push({ side, group: groupLabel, ledger: `${groupLabel} (Total)`, amount: bucket.total.toFixed(2) });
            for (const l of bucket.ledgers) {
                rows.push({ side, group: groupLabel, ledger: l.name, amount: Number(l.amount || 0).toFixed(2) });
            }
        };

        rows.push({ side: 'Debit', group: 'Trading Account', ledger: 'Opening Stock', amount: data.openingStock.toFixed(2) });
        addBucket('Debit', 'Purchase Accounts', data.purchaseAccounts);
        addBucket('Debit', 'Direct Expenses', data.directExpenses);
        if (data.grossProfitCo > 0) {
            rows.push({ side: 'Debit', group: 'Trading Account', ledger: 'Gross Profit c/o', amount: data.grossProfitCo.toFixed(2) });
        }
        addBucket('Debit', 'Indirect Expenses', data.indirectExpenses);
        if (data.grossLossBf > 0) {
            rows.push({ side: 'Debit', group: 'P&L Account', ledger: 'Gross Loss b/f', amount: data.grossLossBf.toFixed(2) });
        }
        if (data.nettProfit > 0) {
            rows.push({ side: 'Debit', group: 'P&L Account', ledger: 'Nett Profit', amount: data.nettProfit.toFixed(2) });
        }

        addBucket('Credit', 'Sales Accounts', data.salesAccounts);
        addBucket('Credit', 'Direct Incomes', data.directIncomes);
        rows.push({ side: 'Credit', group: 'Trading Account', ledger: 'Closing Stock', amount: data.closingStock.toFixed(2) });
        if (data.grossLossCo > 0) {
            rows.push({ side: 'Credit', group: 'Trading Account', ledger: 'Gross Loss c/o', amount: data.grossLossCo.toFixed(2) });
        }
        if (data.grossProfitBf > 0) {
            rows.push({ side: 'Credit', group: 'P&L Account', ledger: 'Gross Profit b/f', amount: data.grossProfitBf.toFixed(2) });
        }
        addBucket('Credit', 'Indirect Incomes', data.indirectIncomes);
        if (data.nettLoss > 0) {
            rows.push({ side: 'Credit', group: 'P&L Account', ledger: 'Nett Loss', amount: data.nettLoss.toFixed(2) });
        }

        exportToCSV(
            rows,
            [
                { key: 'side', label: 'Side' },
                { key: 'group', label: 'Group' },
                { key: 'ledger', label: 'Particulars' },
                { key: 'amount', label: 'Amount (INR)' }
            ],
            `ProfitAndLoss_${dateRange.from}_to_${dateRange.to}_${selectedCompany?.name || 'Company'}.csv`
        );
        toast.success('Profit & Loss exported');
    };

    if (loading) {
        return (
            <div className="min-h-screen flex items-center justify-center">
                <div className="text-center">
                    <PageSkeleton />
                    <p className="mt-4 text-sm text-[var(--text-muted)]">Calculating period Profit & Loss...</p>
                </div>
            </div>
        );
    }

    if (loadError) {
        return (
            <div className="min-h-[60vh] flex flex-col items-center justify-center p-6 text-center space-y-4">
                <AlertCircle size={40} className="text-rose-500" />
                <div>
                    <h2 className="text-lg font-bold text-[var(--on-surface)]">Unable to Load Profit & Loss</h2>
                    <p className="text-sm text-[var(--text-muted)] mt-1">{loadError}</p>
                </div>
                <button
                    type="button"
                    onClick={() => void loadPLData()}
                    className="px-4 py-2 rounded-xl bg-[var(--primary)] text-white text-sm font-semibold flex items-center gap-2"
                >
                    <RefreshCw size={15} /> Retry
                </button>
            </div>
        );
    }

    const hasNoActivity = data &&
        data.openingStock === 0 &&
        data.closingStock === 0 &&
        data.salesAccounts.total === 0 &&
        data.purchaseAccounts.total === 0 &&
        data.directExpenses.total === 0 &&
        data.directIncomes.total === 0 &&
        data.indirectExpenses.total === 0 &&
        data.indirectIncomes.total === 0;

    return (
        <div className="min-h-screen bg-[var(--background)] pb-24">
            <HeaderPortal type="title">
                <div>
                    <h1 className="text-sm md:text-xl font-black text-[var(--on-surface)] tracking-tight uppercase leading-none">Profit & Loss</h1>
                    <p className="hidden md:block text-[9px] font-bold text-[var(--text-muted)] uppercase tracking-widest mt-0.5">
                        {selectedCompany?.name} • {dateRange.from} to {dateRange.to}
                    </p>
                </div>
            </HeaderPortal>

            <HeaderPortal type="filters">
                <div className="flex items-center gap-1.5">
                    <CompactYearFilter selectedFy={selectedFY} onFyChange={setSelectedFY} />
                    <div className="hidden sm:flex items-center gap-1.5 bg-[var(--surface-variant)] border border-[var(--border)] rounded-xl px-2 py-1">
                        <Calendar size={12} className="text-[var(--text-muted)]" />
                        <input
                            type="date"
                            aria-label="From date"
                            value={dateRange.from}
                            onChange={(e) => handleFromChange(e.target.value)}
                            className="bg-transparent text-[10px] font-bold uppercase outline-none w-24 text-[var(--on-surface)]"
                        />
                        <span className="text-[var(--text-muted)] text-[8px] font-black italic">TO</span>
                        <input
                            type="date"
                            aria-label="To date"
                            value={dateRange.to}
                            onChange={(e) => handleToChange(e.target.value)}
                            className="bg-transparent text-[10px] font-bold uppercase outline-none w-24 text-[var(--on-surface)]"
                        />
                        <div className="w-px h-4 bg-[var(--border)] mx-0.5" />
                        <button
                            type="button"
                            onClick={() => void loadPLData()}
                            className="p-1 rounded-lg hover:bg-[var(--surface-active)] text-[var(--on-surface-variant)] transition-colors"
                            title="Refresh"
                        >
                            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
                        </button>
                    </div>
                </div>
            </HeaderPortal>

            <HeaderPortal type="actions">
                {canExportReport && (
                    <button
                        type="button"
                        onClick={handleExportCSV}
                        className="w-9 h-9 flex items-center justify-center bg-[var(--primary)] text-white rounded-xl shadow-lg shadow-[var(--primary-glow)] hover:scale-105 transition-transform"
                        title="Export CSV"
                    >
                        <Download size={18} />
                    </button>
                )}
            </HeaderPortal>

            <div className="max-w-7xl mx-auto p-4 space-y-3">
                {/* Mobile date range strip */}
                <div className="flex sm:hidden items-center justify-between gap-2 bg-[var(--surface)] border border-[var(--border)] rounded-xl px-3 py-2">
                    <input
                        type="date"
                        aria-label="From date"
                        value={dateRange.from}
                        onChange={(e) => handleFromChange(e.target.value)}
                        className="bg-transparent text-xs font-semibold outline-none text-[var(--on-surface)] min-w-0"
                    />
                    <span className="text-[10px] font-bold text-[var(--text-muted)]">TO</span>
                    <input
                        type="date"
                        aria-label="To date"
                        value={dateRange.to}
                        onChange={(e) => handleToChange(e.target.value)}
                        className="bg-transparent text-xs font-semibold outline-none text-[var(--on-surface)] min-w-0"
                    />
                    <button
                        type="button"
                        onClick={() => void loadPLData()}
                        className="p-1.5 rounded-lg bg-[var(--surface-variant)] text-[var(--on-surface)]"
                        title="Refresh"
                    >
                        <RefreshCw size={14} />
                    </button>
                </div>

                {data?.stockSource === 'reconstructed' && (
                    <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-blue-500/10 border border-blue-500/20 text-xs text-blue-300">
                        <Info size={14} className="shrink-0" />
                        <span>Historical period stock is reconstructed from synced stock voucher movements relative to current stock.</span>
                    </div>
                )}

                {hasNoActivity && (
                    <div className="flex items-center gap-2 px-3 py-2.5 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-xs text-[var(--text-muted)]">
                        <Info size={14} className="shrink-0" />
                        <span>No revenue, expense, or stock movements recorded between {dateRange.from} and {dateRange.to}.</span>
                    </div>
                )}

                {/* T-Account Layout */}
                <div className="grid md:grid-cols-2 gap-0 border border-[var(--border)] rounded-xl overflow-hidden bg-[var(--surface)]">
                    {/* LEFT SIDE - Expenses/Debit */}
                    <div className="border-b md:border-b-0 md:border-r border-[var(--border)]">
                        <div className="bg-[var(--surface-variant)] px-4 py-3 border-b border-[var(--border)] flex justify-between">
                            <span className="font-black text-sm text-[var(--on-surface)] uppercase tracking-wider">Particulars (Dr)</span>
                            <span className="font-black text-sm text-[var(--on-surface)] uppercase tracking-wider">Amount (₹)</span>
                        </div>

                        {/* Trading Account - Debit Side */}
                        <div className="border-b-2 border-[var(--border)]">
                            <PLRow
                                label="Opening Stock"
                                amount={data?.openingStock || 0}
                                onClick={() => navigate('/stock')}
                            />

                            <PLRow
                                label="Purchase Accounts"
                                amount={data?.purchaseAccounts?.total || 0}
                                isExpanded={expandedGroups['purchase']}
                                isClickable={(data?.purchaseAccounts?.ledgers?.length || 0) > 0}
                                onClick={() => toggleGroup('purchase')}
                                children={data?.purchaseAccounts?.ledgers}
                            />
                            {expandedGroups['purchase'] && data?.purchaseAccounts?.ledgers?.map((l, idx) => (
                                <PLRow
                                    key={l.id || `${l.name}-${idx}`}
                                    label={l.name}
                                    amount={l.amount}
                                    indent={1}
                                    isClickable={Boolean(l.id)}
                                    onClick={() => navigateToLedger(l.id)}
                                />
                            ))}

                            {(data?.directExpenses?.ledgers?.length || 0) > 0 && (
                                <>
                                    <PLRow
                                        label="Direct Expenses"
                                        amount={data?.directExpenses?.total || 0}
                                        isExpanded={expandedGroups['directExp']}
                                        onClick={() => toggleGroup('directExp')}
                                        children={data?.directExpenses?.ledgers}
                                    />
                                    {expandedGroups['directExp'] && data?.directExpenses?.ledgers?.map((l, idx) => (
                                        <PLRow
                                            key={l.id || `${l.name}-${idx}`}
                                            label={l.name}
                                            amount={l.amount}
                                            indent={1}
                                            isClickable={Boolean(l.id)}
                                            onClick={() => navigateToLedger(l.id)}
                                        />
                                    ))}
                                </>
                            )}

                            {(data?.grossProfitCo || 0) > 0 && (
                                <PLRow
                                    label="Gross Profit c/o"
                                    amount={data?.grossProfitCo || 0}
                                    isProfit
                                    isClickable={false}
                                />
                            )}

                            <PLRow
                                label="Trading Total"
                                amount={data?.tradingDebitTotal || 0}
                                isSubtotal
                                isClickable={false}
                            />
                        </div>

                        {/* P&L Account - Debit Side */}
                        <div>
                            <PLRow
                                label="Indirect Expenses"
                                amount={data?.indirectExpenses?.total || 0}
                                isExpanded={expandedGroups['indirectExp']}
                                isClickable={(data?.indirectExpenses?.ledgers?.length || 0) > 0}
                                onClick={() => toggleGroup('indirectExp')}
                                children={data?.indirectExpenses?.ledgers}
                            />
                            {expandedGroups['indirectExp'] && data?.indirectExpenses?.ledgers?.map((l, idx) => (
                                <PLRow
                                    key={l.id || `${l.name}-${idx}`}
                                    label={l.name}
                                    amount={l.amount}
                                    indent={1}
                                    isClickable={Boolean(l.id)}
                                    onClick={() => navigateToLedger(l.id)}
                                />
                            ))}

                            {(data?.grossLossBf || 0) > 0 && (
                                <PLRow
                                    label="Gross Loss b/f"
                                    amount={data?.grossLossBf || 0}
                                    isLoss
                                    isClickable={false}
                                />
                            )}

                            {(data?.nettProfit || 0) > 0 && (
                                <PLRow
                                    label="Nett Profit"
                                    amount={data?.nettProfit || 0}
                                    isProfit
                                    isClickable={false}
                                />
                            )}

                            <PLRow
                                label="Total"
                                amount={data?.plDebitTotal || 0}
                                isSubtotal
                                isClickable={false}
                            />
                        </div>
                    </div>

                    {/* RIGHT SIDE - Income/Credit */}
                    <div>
                        <div className="bg-[var(--surface-variant)] px-4 py-3 border-b border-[var(--border)] flex justify-between">
                            <span className="font-black text-sm text-[var(--on-surface)] uppercase tracking-wider">Particulars (Cr)</span>
                            <span className="font-black text-sm text-[var(--on-surface)] uppercase tracking-wider">Amount (₹)</span>
                        </div>

                        {/* Trading Account - Credit Side */}
                        <div className="border-b-2 border-[var(--border)]">
                            <PLRow
                                label="Sales Accounts"
                                amount={data?.salesAccounts?.total || 0}
                                isExpanded={expandedGroups['sales']}
                                isClickable={(data?.salesAccounts?.ledgers?.length || 0) > 0}
                                onClick={() => toggleGroup('sales')}
                                children={data?.salesAccounts?.ledgers}
                            />
                            {expandedGroups['sales'] && data?.salesAccounts?.ledgers?.map((l, idx) => (
                                <PLRow
                                    key={l.id || `${l.name}-${idx}`}
                                    label={l.name}
                                    amount={l.amount}
                                    indent={1}
                                    isClickable={Boolean(l.id)}
                                    onClick={() => navigateToLedger(l.id)}
                                />
                            ))}

                            {(data?.directIncomes?.ledgers?.length || 0) > 0 && (
                                <>
                                    <PLRow
                                        label="Direct Incomes"
                                        amount={data?.directIncomes?.total || 0}
                                        isExpanded={expandedGroups['directInc']}
                                        onClick={() => toggleGroup('directInc')}
                                        children={data?.directIncomes?.ledgers}
                                    />
                                    {expandedGroups['directInc'] && data?.directIncomes?.ledgers?.map((l, idx) => (
                                        <PLRow
                                            key={l.id || `${l.name}-${idx}`}
                                            label={l.name}
                                            amount={l.amount}
                                            indent={1}
                                            isClickable={Boolean(l.id)}
                                            onClick={() => navigateToLedger(l.id)}
                                        />
                                    ))}
                                </>
                            )}

                            <PLRow
                                label="Closing Stock"
                                amount={data?.closingStock || 0}
                                onClick={() => navigate('/stock')}
                            />

                            {(data?.grossLossCo || 0) > 0 && (
                                <PLRow
                                    label="Gross Loss c/o"
                                    amount={data?.grossLossCo || 0}
                                    isLoss
                                    isClickable={false}
                                />
                            )}

                            <PLRow
                                label="Trading Total"
                                amount={data?.tradingCreditTotal || 0}
                                isSubtotal
                                isClickable={false}
                            />
                        </div>

                        {/* P&L Account - Credit Side */}
                        <div>
                            {(data?.grossProfitBf || 0) > 0 && (
                                <PLRow
                                    label="Gross Profit b/f"
                                    amount={data?.grossProfitBf || 0}
                                    isProfit
                                    isClickable={false}
                                />
                            )}

                            {(data?.indirectIncomes?.ledgers?.length || 0) > 0 && (
                                <>
                                    <PLRow
                                        label="Indirect Incomes"
                                        amount={data?.indirectIncomes?.total || 0}
                                        isExpanded={expandedGroups['indirectInc']}
                                        onClick={() => toggleGroup('indirectInc')}
                                        children={data?.indirectIncomes?.ledgers}
                                    />
                                    {expandedGroups['indirectInc'] && data?.indirectIncomes?.ledgers?.map((l, idx) => (
                                        <PLRow
                                            key={l.id || `${l.name}-${idx}`}
                                            label={l.name}
                                            amount={l.amount}
                                            indent={1}
                                            isClickable={Boolean(l.id)}
                                            onClick={() => navigateToLedger(l.id)}
                                        />
                                    ))}
                                </>
                            )}

                            {(data?.nettLoss || 0) > 0 && (
                                <PLRow
                                    label="Nett Loss"
                                    amount={data?.nettLoss || 0}
                                    isLoss
                                    isClickable={false}
                                />
                            )}

                            <PLRow
                                label="Total"
                                amount={data?.plCreditTotal || 0}
                                isSubtotal
                                isClickable={false}
                            />
                        </div>
                    </div>
                </div>

                {/* Footer - Grand Total */}
                <div className="bg-gradient-to-r from-[#1e3a8a] to-[#1e40af] text-white rounded-xl p-4">
                    <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                            {(data?.nettLoss || 0) > 0 ? (
                                <>
                                    <TrendingDown size={24} className="text-red-400" />
                                    <div>
                                        <p className="text-sm text-blue-200">Net Loss ({dateRange.from} to {dateRange.to})</p>
                                        <p className="text-2xl font-black text-red-400">₹{formatCurrency(data?.nettLoss || 0)}</p>
                                    </div>
                                </>
                            ) : (
                                <>
                                    <TrendingUp size={24} className="text-emerald-400" />
                                    <div>
                                        <p className="text-sm text-blue-200">Net Profit ({dateRange.from} to {dateRange.to})</p>
                                        <p className="text-2xl font-black text-emerald-400">₹{formatCurrency(data?.nettProfit || 0)}</p>
                                    </div>
                                </>
                            )}
                        </div>
                        {canExportReport && (
                            <button
                                type="button"
                                onClick={handleExportCSV}
                                className="px-4 py-2 bg-white/10 rounded-lg hover:bg-white/20 flex items-center gap-2 text-sm font-semibold"
                            >
                                <Download size={16} />
                                Export CSV
                            </button>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
}
