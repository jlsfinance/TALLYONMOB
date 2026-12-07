import { useState, useEffect, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { useFY } from '@/contexts/FYContext';
import { supabase } from '@/lib/supabase';
import {
    fetchFinancialStatementInputs,
    computeProfitAndLoss,
    computeBalanceSheet,
    type BSLedgerLine,
} from '@/lib/financialStatements';
import { exportToCSV } from '@/lib/exportToCSV';
import {
    Building, Wallet, CreditCard, Landmark, PiggyBank, Scale, Download,
    ChevronRight, ChevronDown, Calendar, RefreshCw, Info, AlertCircle, Layers
} from 'lucide-react';
import { GlassCard, Spinner } from '@/components/ui/GlassUI';
import { motion, AnimatePresence } from 'framer-motion';
import { CompactYearFilter } from '@/components/shared/CompactYearFilter';
import { HeaderPortal } from '@/components/layout/HeaderPortal';
import toast from 'react-hot-toast';

interface BalanceGroup {
    name: string;
    icon: React.ReactNode;
    ledgers: BSLedgerLine[];
    total: number;
    color: string;
}

interface BalanceSheetViewData {
    assets: {
        fixedAssets: BalanceGroup;
        investments: BalanceGroup;
        currentAssets: BalanceGroup;
        bankAccounts: BalanceGroup;
        cashInHand: BalanceGroup;
        otherAssets: BalanceGroup;
        totalAssets: number;
    };
    liabilities: {
        capital: BalanceGroup;
        loans: BalanceGroup;
        currentLiabilities: BalanceGroup;
        sundryCr: BalanceGroup;
        otherLiabilities: BalanceGroup;
        totalLiabilities: number;
    };
    difference: number;
    netWorth: number;
    stockSource: string;
}

function getFyStartForDate(ymd: string, fallback: string): string {
    const [yStr, mStr] = String(ymd || '').split('-');
    const y = Number(yStr);
    const m = Number(mStr);
    if (!Number.isFinite(y) || !Number.isFinite(m) || m < 1 || m > 12) return fallback;
    const startYear = m >= 4 ? y : y - 1;
    return `${startYear}-04-01`;
}

export default function BalanceSheetPage() {
    const navigate = useNavigate();
    const { selectedCompany, can } = useAuth() as any;
    const canExportReport = typeof can === 'function' ? can('Reports:Export') : true;
    const { selectedFY: selectedFy, setSelectedFY: setSelectedFy, fyDates } = useFY();

    const [asOnDate, setAsOnDate] = useState(fyDates.to);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [bsData, setBsData] = useState<BalanceSheetViewData | null>(null);
    const [expandedGroups, setExpandedGroups] = useState<string[]>(['Fixed Assets', 'Capital Account']);
    const requestIdRef = useRef(0);

    useEffect(() => {
        setAsOnDate(fyDates.to);
    }, [fyDates.to]);

    const fyStartForAsOn = useMemo(
        () => getFyStartForDate(asOnDate, fyDates.from),
        [asOnDate, fyDates.from]
    );

    useEffect(() => {
        if (selectedCompany?.id && asOnDate) {
            void loadBalanceSheet();
        }
    }, [selectedCompany?.id, asOnDate, fyStartForAsOn]);

    const loadBalanceSheet = async () => {
        if (!selectedCompany?.id || !asOnDate) return;
        const currentReq = ++requestIdRef.current;
        setLoading(true);
        setLoadError(null);
        try {
            const { summaryRows, stockSummary, ledgerGroups } = await fetchFinancialStatementInputs(
                supabase,
                selectedCompany.id,
                fyStartForAsOn,
                asOnDate
            );
            if (currentReq !== requestIdRef.current) return;

            const plResult = computeProfitAndLoss(summaryRows, ledgerGroups, stockSummary);
            const computed = computeBalanceSheet(summaryRows, ledgerGroups, stockSummary, plResult);

            setBsData({
                assets: {
                    fixedAssets: {
                        name: 'Fixed Assets',
                        icon: <Building size={16} />,
                        ledgers: computed.assets.fixedAssets.ledgers,
                        total: computed.assets.fixedAssets.total,
                        color: 'emerald',
                    },
                    investments: {
                        name: 'Investments',
                        icon: <Layers size={16} />,
                        ledgers: computed.assets.investments.ledgers,
                        total: computed.assets.investments.total,
                        color: 'indigo',
                    },
                    currentAssets: {
                        name: 'Current Assets',
                        icon: <Wallet size={16} />,
                        ledgers: computed.assets.currentAssets.ledgers,
                        total: computed.assets.currentAssets.total,
                        color: 'blue',
                    },
                    bankAccounts: {
                        name: 'Bank Accounts',
                        icon: <Landmark size={16} />,
                        ledgers: computed.assets.bankAccounts.ledgers,
                        total: computed.assets.bankAccounts.total,
                        color: 'cyan',
                    },
                    cashInHand: {
                        name: 'Cash in Hand',
                        icon: <PiggyBank size={16} />,
                        ledgers: computed.assets.cashInHand.ledgers,
                        total: computed.assets.cashInHand.total,
                        color: 'green',
                    },
                    otherAssets: {
                        name: 'Other Assets & P&L (Loss)',
                        icon: <Scale size={16} />,
                        ledgers: computed.assets.otherAssets.ledgers,
                        total: computed.assets.otherAssets.total,
                        color: 'amber',
                    },
                    totalAssets: computed.assets.totalAssets,
                },
                liabilities: {
                    capital: {
                        name: 'Capital Account',
                        icon: <Scale size={16} />,
                        ledgers: computed.liabilities.capital.ledgers,
                        total: computed.liabilities.capital.total,
                        color: 'violet',
                    },
                    loans: {
                        name: 'Loans & Borrowings',
                        icon: <CreditCard size={16} />,
                        ledgers: computed.liabilities.loans.ledgers,
                        total: computed.liabilities.loans.total,
                        color: 'rose',
                    },
                    currentLiabilities: {
                        name: 'Current Liabilities',
                        icon: <Wallet size={16} />,
                        ledgers: computed.liabilities.currentLiabilities.ledgers,
                        total: computed.liabilities.currentLiabilities.total,
                        color: 'orange',
                    },
                    sundryCr: {
                        name: 'Sundry Creditors',
                        icon: <Building size={16} />,
                        ledgers: computed.liabilities.sundryCreditors.ledgers,
                        total: computed.liabilities.sundryCreditors.total,
                        color: 'amber',
                    },
                    otherLiabilities: {
                        name: 'Other Liabilities',
                        icon: <Layers size={16} />,
                        ledgers: computed.liabilities.otherLiabilities.ledgers,
                        total: computed.liabilities.otherLiabilities.total,
                        color: 'rose',
                    },
                    totalLiabilities: computed.liabilities.totalLiabilities,
                },
                difference: computed.difference,
                netWorth: computed.netWorth,
                stockSource: computed.stockSource,
            });
        } catch (error: any) {
            if (currentReq !== requestIdRef.current) return;
            console.error('Error loading balance sheet:', error);
            setLoadError(error?.message || 'Failed to load Balance Sheet');
            toast.error('Failed to load Balance Sheet');
        } finally {
            if (currentReq === requestIdRef.current) {
                setLoading(false);
            }
        }
    };

    const toggleGroup = (groupName: string) => {
        setExpandedGroups((prev) =>
            prev.includes(groupName)
                ? prev.filter((g) => g !== groupName)
                : [...prev, groupName]
        );
    };

    const formatCurrency = (amount: number) => {
        const val = Number(amount) || 0;
        const formatted = new Intl.NumberFormat('en-IN', {
            style: 'currency',
            currency: 'INR',
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
        }).format(Math.abs(val));
        return val < 0 ? `-${formatted}` : formatted;
    };

    const exportBalanceSheet = () => {
        if (!canExportReport) {
            toast.error('You do not have permission to export reports');
            return;
        }
        if (!bsData) {
            toast.error('No Balance Sheet data to export');
            return;
        }

        const rows: Array<{ side: string; group: string; ledger: string; subGroup: string; sideTag: string; amount: string }> = [];
        const addGroup = (side: string, grp: BalanceGroup) => {
            if (grp.ledgers.length === 0 && grp.total === 0) return;
            rows.push({
                side,
                group: grp.name,
                ledger: `${grp.name} (Total)`,
                subGroup: '',
                sideTag: side === 'Assets' ? 'Dr' : 'Cr',
                amount: grp.total.toFixed(2),
            });
            for (const l of grp.ledgers) {
                rows.push({
                    side,
                    group: grp.name,
                    ledger: l.name,
                    subGroup: l.group || '',
                    sideTag: l.side,
                    amount: l.balance.toFixed(2),
                });
            }
        };

        addGroup('Assets', bsData.assets.fixedAssets);
        addGroup('Assets', bsData.assets.investments);
        addGroup('Assets', bsData.assets.currentAssets);
        addGroup('Assets', bsData.assets.bankAccounts);
        addGroup('Assets', bsData.assets.cashInHand);
        addGroup('Assets', bsData.assets.otherAssets);

        addGroup('Liabilities', bsData.liabilities.capital);
        addGroup('Liabilities', bsData.liabilities.loans);
        addGroup('Liabilities', bsData.liabilities.currentLiabilities);
        addGroup('Liabilities', bsData.liabilities.sundryCr);
        addGroup('Liabilities', bsData.liabilities.otherLiabilities);

        exportToCSV(
            rows,
            [
                { key: 'side', label: 'Side' },
                { key: 'group', label: 'Group' },
                { key: 'ledger', label: 'Ledger' },
                { key: 'subGroup', label: 'Sub-Group' },
                { key: 'sideTag', label: 'Dr/Cr' },
                { key: 'amount', label: 'Amount (INR)' },
            ],
            `BalanceSheet_AsOn_${asOnDate}_${selectedCompany?.name || 'Company'}.csv`
        );
        toast.success('Balance Sheet exported');
    };

    const renderGroup = (group: BalanceGroup, side: 'asset' | 'liability') => {
        const isExpanded = expandedGroups.includes(group.name);
        const expectedSide = side === 'asset' ? 'Dr' : 'Cr';
        const colorClasses = {
            emerald: 'text-emerald-500 bg-emerald-500/10',
            indigo: 'text-indigo-500 bg-indigo-500/10',
            blue: 'text-blue-500 bg-blue-500/10',
            cyan: 'text-cyan-500 bg-cyan-500/10',
            green: 'text-green-500 bg-green-500/10',
            violet: 'text-violet-500 bg-violet-500/10',
            rose: 'text-rose-500 bg-rose-500/10',
            orange: 'text-orange-500 bg-orange-500/10',
            amber: 'text-amber-500 bg-amber-500/10',
        };
        const colors = colorClasses[group.color as keyof typeof colorClasses] || colorClasses.blue;

        return (
            <div className="bg-[var(--surface-variant)]/50 rounded-2xl border border-[var(--border)] overflow-hidden">
                <button
                    type="button"
                    onClick={() => toggleGroup(group.name)}
                    className="w-full px-5 py-4 flex justify-between items-center hover:bg-[var(--surface-active)] transition-colors"
                >
                    <div className="flex items-center gap-3">
                        <div className={`p-2 rounded-xl ${colors}`}>{group.icon}</div>
                        <span className="text-xs font-black text-[var(--on-surface)] uppercase tracking-tight">{group.name}</span>
                        <span className="text-[8px] font-bold text-[var(--text-muted)] bg-[var(--surface)] px-2 py-0.5 rounded-full">
                            {group.ledgers.length} items
                        </span>
                    </div>
                    <div className="flex items-center gap-3">
                        <span className={`text-sm font-black ${side === 'asset' ? 'text-emerald-400' : 'text-rose-400'}`}>
                            {formatCurrency(group.total)}
                        </span>
                        {isExpanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                    </div>
                </button>

                <AnimatePresence>
                    {isExpanded && group.ledgers.length > 0 && (
                        <motion.div
                            initial={{ height: 0, opacity: 0 }}
                            animate={{ height: 'auto', opacity: 1 }}
                            exit={{ height: 0, opacity: 0 }}
                            transition={{ duration: 0.2 }}
                            className="overflow-hidden"
                        >
                            <div className="px-4 pb-3 pt-1 space-y-0.5 border-t border-[var(--border)]">
                                {group.ledgers.map((ledger, i) => {
                                    const clickable = Boolean(ledger.id);
                                    const isContra = ledger.side !== expectedSide;
                                    return (
                                        <button
                                            key={ledger.id || `${ledger.name}-${i}`}
                                            type="button"
                                            disabled={!clickable}
                                            onClick={() => clickable && navigate(`/ledgers/${ledger.id}`)}
                                            className={`w-full flex items-center justify-between px-2 py-2 rounded-lg text-[11px] text-left transition-colors ${
                                                clickable ? 'hover:bg-blue-500/10 cursor-pointer' : 'cursor-default'
                                            }`}
                                        >
                                            <span className="text-[var(--text-muted)] truncate max-w-[220px] flex items-center gap-1.5">
                                                {ledger.name}
                                                {isContra && (
                                                    <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-400">
                                                        {ledger.side}
                                                    </span>
                                                )}
                                            </span>
                                            <span className="font-bold font-mono text-[var(--on-surface)] shrink-0 ml-2">
                                                {formatCurrency(ledger.balance)}
                                            </span>
                                        </button>
                                    );
                                })}
                            </div>
                        </motion.div>
                    )}
                </AnimatePresence>
            </div>
        );
    };

    if (!selectedCompany) return null;

    const absDiff = bsData ? Math.abs(bsData.difference) : 0;
    const isBalanced = absDiff < 1;

    return (
        <div className="space-y-6 max-w-7xl mx-auto pb-24 px-3 md:px-0">
            <HeaderPortal type="title">
                <div>
                    <h1 className="text-sm md:text-xl font-black text-[var(--on-surface)] uppercase tracking-tighter leading-none">Balance Sheet</h1>
                    <p className="hidden md:block text-[9px] font-bold text-[var(--text-muted)] uppercase tracking-widest mt-0.5">
                        {selectedCompany.name} • As on {asOnDate}
                    </p>
                </div>
            </HeaderPortal>

            <HeaderPortal type="filters">
                <div className="flex items-center gap-1.5">
                    <CompactYearFilter selectedFy={selectedFy} onFyChange={setSelectedFy} />
                    <div className="hidden sm:flex items-center gap-1.5 bg-[var(--surface-variant)] border border-[var(--border)] rounded-xl px-2.5 py-1">
                        <Calendar size={12} className="text-[var(--text-muted)]" />
                        <span className="text-[9px] font-bold uppercase text-[var(--text-muted)]">As On</span>
                        <input
                            type="date"
                            aria-label="Balance Sheet As On Date"
                            value={asOnDate}
                            onChange={(e) => e.target.value && setAsOnDate(e.target.value)}
                            className="bg-transparent text-[10px] font-bold uppercase outline-none w-24 text-[var(--on-surface)]"
                        />
                        <button
                            type="button"
                            onClick={() => void loadBalanceSheet()}
                            className="p-1 rounded-lg hover:bg-[var(--surface-active)] text-[var(--on-surface-variant)] transition-colors"
                            title="Refresh"
                        >
                            <RefreshCw size={12} className={loading ? 'animate-spin' : ''} />
                        </button>
                    </div>
                </div>
            </HeaderPortal>

            <HeaderPortal type="actions">
                {canExportReport && (
                    <button
                        type="button"
                        onClick={exportBalanceSheet}
                        disabled={!bsData || loading}
                        className="w-9 h-9 flex items-center justify-center bg-[var(--primary)] text-white rounded-xl shadow-lg shadow-[var(--primary-glow)] hover:scale-105 transition-transform disabled:opacity-50"
                        title="Export CSV"
                    >
                        <Download size={18} />
                    </button>
                )}
            </HeaderPortal>

            {/* Mobile As-On date bar */}
            <div className="flex sm:hidden items-center justify-between gap-2 bg-[var(--surface)] border border-[var(--border)] rounded-xl px-3 py-2 mt-2">
                <div className="flex items-center gap-2">
                    <Calendar size={14} className="text-[var(--primary)]" />
                    <span className="text-[11px] font-bold uppercase text-[var(--text-muted)]">As On</span>
                </div>
                <div className="flex items-center gap-2">
                    <input
                        type="date"
                        aria-label="Balance Sheet As On Date"
                        value={asOnDate}
                        onChange={(e) => e.target.value && setAsOnDate(e.target.value)}
                        className="bg-transparent text-xs font-semibold outline-none text-[var(--on-surface)]"
                    />
                    <button
                        type="button"
                        onClick={() => void loadBalanceSheet()}
                        className="p-1.5 rounded-lg bg-[var(--surface-variant)] text-[var(--on-surface)]"
                        title="Refresh"
                    >
                        <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
                    </button>
                </div>
            </div>

            <AnimatePresence mode="wait">
                {loading ? (
                    <div className="flex flex-col items-center justify-center py-24 gap-3">
                        <Spinner size="md" />
                        <p className="text-xs text-[var(--text-muted)]">Reconstructing balances as on {asOnDate}...</p>
                    </div>
                ) : loadError ? (
                    <div className="flex flex-col items-center justify-center py-20 text-center space-y-3">
                        <AlertCircle size={40} className="text-rose-500" />
                        <h3 className="text-base font-bold text-[var(--on-surface)]">Unable to Load Balance Sheet</h3>
                        <p className="text-xs text-[var(--text-muted)]">{loadError}</p>
                        <button
                            type="button"
                            onClick={() => void loadBalanceSheet()}
                            className="px-4 py-2 rounded-xl bg-[var(--primary)] text-white text-xs font-semibold flex items-center gap-2"
                        >
                            <RefreshCw size={14} /> Retry
                        </button>
                    </div>
                ) : bsData ? (
                    <motion.div
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        className="space-y-6"
                    >
                        {bsData.stockSource === 'reconstructed' && (
                            <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-blue-500/10 border border-blue-500/20 text-xs text-blue-300">
                                <Info size={14} className="shrink-0" />
                                <span>Closing stock as on {asOnDate} is reconstructed from synced stock voucher movements relative to current stock.</span>
                            </div>
                        )}

                        {/* Summary Cards */}
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                            <div className="bg-gradient-to-br from-emerald-500/20 to-teal-600/10 p-6 rounded-3xl border border-emerald-500/30">
                                <p className="text-[8px] font-black text-emerald-400 uppercase tracking-widest mb-2">Total Assets</p>
                                <p className="text-3xl font-black text-emerald-400">{formatCurrency(bsData.assets.totalAssets)}</p>
                            </div>

                            <div className="bg-gradient-to-br from-rose-500/20 to-orange-600/10 p-6 rounded-3xl border border-rose-500/30">
                                <p className="text-[8px] font-black text-rose-400 uppercase tracking-widest mb-2">Total Liabilities & Capital</p>
                                <p className="text-3xl font-black text-rose-400">{formatCurrency(bsData.liabilities.totalLiabilities)}</p>
                            </div>

                            <div className="bg-gradient-to-br from-blue-500/20 to-violet-600/10 p-6 rounded-3xl border border-blue-500/30">
                                <p className="text-[8px] font-black text-blue-400 uppercase tracking-widest mb-2">Net Worth</p>
                                <p className="text-3xl font-black text-blue-400">{formatCurrency(bsData.netWorth)}</p>
                            </div>
                        </div>

                        {/* Balance Sheet Table */}
                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                            {/* Assets Side */}
                            <GlassCard className="p-6">
                                <div className="flex items-center justify-between mb-6 pb-4 border-b border-[var(--border)]">
                                    <h2 className="text-lg font-black text-emerald-500 uppercase tracking-tight">Assets</h2>
                                    <span className="text-xl font-black text-emerald-400">{formatCurrency(bsData.assets.totalAssets)}</span>
                                </div>
                                <div className="space-y-3">
                                    {renderGroup(bsData.assets.fixedAssets, 'asset')}
                                    {(bsData.assets.investments.ledgers.length > 0 || bsData.assets.investments.total !== 0) &&
                                        renderGroup(bsData.assets.investments, 'asset')}
                                    {renderGroup(bsData.assets.currentAssets, 'asset')}
                                    {renderGroup(bsData.assets.bankAccounts, 'asset')}
                                    {renderGroup(bsData.assets.cashInHand, 'asset')}
                                    {(bsData.assets.otherAssets.ledgers.length > 0 || bsData.assets.otherAssets.total !== 0) &&
                                        renderGroup(bsData.assets.otherAssets, 'asset')}
                                </div>
                            </GlassCard>

                            {/* Liabilities Side */}
                            <GlassCard className="p-6">
                                <div className="flex items-center justify-between mb-6 pb-4 border-b border-[var(--border)]">
                                    <h2 className="text-lg font-black text-rose-500 uppercase tracking-tight">Liabilities & Capital</h2>
                                    <span className="text-xl font-black text-rose-400">{formatCurrency(bsData.liabilities.totalLiabilities)}</span>
                                </div>
                                <div className="space-y-3">
                                    {renderGroup(bsData.liabilities.capital, 'liability')}
                                    {renderGroup(bsData.liabilities.loans, 'liability')}
                                    {renderGroup(bsData.liabilities.currentLiabilities, 'liability')}
                                    {renderGroup(bsData.liabilities.sundryCr, 'liability')}
                                    {(bsData.liabilities.otherLiabilities.ledgers.length > 0 || bsData.liabilities.otherLiabilities.total !== 0) &&
                                        renderGroup(bsData.liabilities.otherLiabilities, 'liability')}
                                </div>
                            </GlassCard>
                        </div>

                        {/* Balance Check Footer */}
                        <div className={`p-6 rounded-3xl border-2 ${isBalanced ? 'border-emerald-500/50 bg-emerald-500/10' : 'border-amber-500/50 bg-amber-500/10'}`}>
                            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                                <div className="flex items-center gap-3">
                                    <Scale size={24} className={isBalanced ? 'text-emerald-500' : 'text-amber-500'} />
                                    <div>
                                        <p className="text-xs font-black uppercase tracking-tight">Balance Sheet Status (As on {asOnDate})</p>
                                        <p className="text-[10px] text-[var(--text-muted)]">
                                            {isBalanced
                                                ? 'Assets and Liabilities are balanced'
                                                : `Difference: ${formatCurrency(absDiff)} (${bsData.difference > 0 ? 'Assets > Liabilities' : 'Liabilities > Assets'})`}
                                        </p>
                                    </div>
                                </div>
                                <div className="text-right">
                                    <p className="text-[8px] font-black text-[var(--text-muted)] uppercase tracking-widest">Period Profit Basis</p>
                                    <p className="text-xs font-bold">{fyStartForAsOn} to {asOnDate}</p>
                                </div>
                            </div>
                        </div>
                    </motion.div>
                ) : (
                    <div className="flex flex-col items-center justify-center py-24">
                        <Scale size={48} className="text-[var(--text-muted)] opacity-30 mb-4" />
                        <h3 className="text-lg font-black text-[var(--on-surface)] uppercase">No Data</h3>
                        <p className="text-sm text-[var(--text-muted)]">No balance sheet data found</p>
                    </div>
                )}
            </AnimatePresence>
        </div>
    );
}
