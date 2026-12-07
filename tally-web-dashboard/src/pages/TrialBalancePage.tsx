import { Fragment, useState, useEffect, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { useFY } from '@/contexts/FYContext';
import { supabase } from '@/lib/supabase';
import {
    fetchFinancialStatementInputs,
    computeTrialBalance,
    round2,
    type TrialBalanceResult,
    type TrialBalanceLedgerRow,
} from '@/lib/financialStatements';
import { exportToCSV } from '@/lib/exportToCSV';
import { CompactYearFilter } from '@/components/shared/CompactYearFilter';
import { HeaderPortal } from '@/components/layout/HeaderPortal';
import { Spinner } from '@/components/ui/GlassUI';
import {
    Calendar, Download, FileText, RefreshCw, Search, X, ChevronRight,
    ChevronDown, Scale, ArrowUpDown, AlertCircle, Layers, List
} from 'lucide-react';
import toast from 'react-hot-toast';

type ViewMode = 'group' | 'ledger';
type ColumnMode = 'detailed' | 'closing';
type SortField = 'name' | 'periodDr' | 'periodCr' | 'closingDr' | 'closingCr';

const formatAmount = (amount: number) => {
    const val = Number(amount) || 0;
    if (Math.abs(val) < 0.005) return '-';
    return new Intl.NumberFormat('en-IN', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
    }).format(Math.abs(val));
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

export default function TrialBalancePage() {
    const navigate = useNavigate();
    const { selectedCompany, can } = useAuth() as any;
    const canExportReport = typeof can === 'function' ? can('Reports:Export') : true;
    const { selectedFY, setSelectedFY, fyDates } = useFY();

    const [dateRange, setDateRange] = useState({ from: fyDates.from, to: fyDates.to });
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [summaryRows, setSummaryRows] = useState<any[]>([]);
    const [ledgerGroups, setLedgerGroups] = useState<any[]>([]);
    const [viewMode, setViewMode] = useState<ViewMode>('group');
    const [columnMode, setColumnMode] = useState<ColumnMode>('detailed');
    const [includeZero, setIncludeZero] = useState(false);
    const [searchQuery, setSearchQuery] = useState('');
    const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
    const [sortField, setSortField] = useState<SortField>('name');
    const [sortAsc, setSortAsc] = useState(true);
    const [exportingPdf, setExportingPdf] = useState(false);
    const requestIdRef = useRef(0);

    useEffect(() => {
        setDateRange({ from: fyDates.from, to: fyDates.to });
    }, [fyDates.from, fyDates.to]);

    useEffect(() => {
        if (selectedCompany?.id && dateRange.from && dateRange.to) {
            void loadData();
        }
    }, [selectedCompany?.id, dateRange.from, dateRange.to]);

    const loadData = async () => {
        if (!selectedCompany?.id) return;
        const currentReq = ++requestIdRef.current;
        setLoading(true);
        setLoadError(null);
        try {
            const inputs = await fetchFinancialStatementInputs(
                supabase,
                selectedCompany.id,
                dateRange.from,
                dateRange.to
            );
            if (currentReq !== requestIdRef.current) return;
            setSummaryRows(inputs.summaryRows);
            setLedgerGroups(inputs.ledgerGroups);
        } catch (error: any) {
            if (currentReq !== requestIdRef.current) return;
            console.error('Error loading Trial Balance:', error);
            setLoadError(error?.message || 'Failed to load Trial Balance');
            toast.error('Failed to load Trial Balance');
        } finally {
            if (currentReq === requestIdRef.current) {
                setLoading(false);
            }
        }
    };

    const tb: TrialBalanceResult = useMemo(
        () => computeTrialBalance(summaryRows, ledgerGroups, { includeZero }),
        [summaryRows, ledgerGroups, includeZero]
    );

    const normalizedSearch = searchQuery.trim().toLowerCase();

    const filteredGroups = useMemo(() => {
        if (!normalizedSearch) return tb.groups;
        return tb.groups
            .map((grp) => {
                const groupMatches = grp.groupName.toLowerCase().includes(normalizedSearch);
                const matchingLedgers = groupMatches
                    ? grp.ledgers
                    : grp.ledgers.filter(
                        (l) =>
                            l.name.toLowerCase().includes(normalizedSearch) ||
                            l.immediateGroup.toLowerCase().includes(normalizedSearch)
                    );
                if (matchingLedgers.length === 0) return null;
                return {
                    ...grp,
                    ledgers: matchingLedgers,
                    openingDr: round2(matchingLedgers.reduce((s, r) => s + r.openingDr, 0)),
                    openingCr: round2(matchingLedgers.reduce((s, r) => s + r.openingCr, 0)),
                    periodDr: round2(matchingLedgers.reduce((s, r) => s + r.periodDr, 0)),
                    periodCr: round2(matchingLedgers.reduce((s, r) => s + r.periodCr, 0)),
                    closingDr: round2(matchingLedgers.reduce((s, r) => s + r.closingDr, 0)),
                    closingCr: round2(matchingLedgers.reduce((s, r) => s + r.closingCr, 0)),
                };
            })
            .filter(Boolean) as TrialBalanceResult['groups'];
    }, [tb.groups, normalizedSearch]);

    const filteredLedgers = useMemo(() => {
        const base = !normalizedSearch
            ? tb.ledgers
            : tb.ledgers.filter(
                (l) =>
                    l.name.toLowerCase().includes(normalizedSearch) ||
                    l.primaryGroup.toLowerCase().includes(normalizedSearch) ||
                    l.immediateGroup.toLowerCase().includes(normalizedSearch)
            );
        const sorted = [...base].sort((a, b) => {
            if (sortField === 'name') {
                return sortAsc ? a.name.localeCompare(b.name) : b.name.localeCompare(a.name);
            }
            const diff = (a[sortField] || 0) - (b[sortField] || 0);
            return sortAsc ? diff : -diff;
        });
        return sorted;
    }, [tb.ledgers, normalizedSearch, sortField, sortAsc]);

    const displayedTotals = useMemo(() => {
        const list = viewMode === 'group'
            ? filteredGroups.flatMap((g) => g.ledgers)
            : filteredLedgers;
        return list.reduce(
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
    }, [viewMode, filteredGroups, filteredLedgers]);

    const handleFromChange = (value: string) => {
        if (!value) return;
        setDateRange((prev) => ({ from: value, to: value > prev.to ? value : prev.to }));
    };

    const handleToChange = (value: string) => {
        if (!value) return;
        setDateRange((prev) => ({ from: value < prev.from ? value : prev.from, to: value }));
    };

    const toggleGroup = (groupName: string) => {
        setExpandedGroups((prev) => ({ ...prev, [groupName]: !prev[groupName] }));
    };

    const expandAllGroups = () => {
        const next: Record<string, boolean> = {};
        filteredGroups.forEach((g) => { next[g.groupName] = true; });
        setExpandedGroups(next);
    };

    const collapseAllGroups = () => {
        setExpandedGroups({});
    };

    const handleSort = (field: SortField) => {
        if (sortField === field) {
            setSortAsc((prev) => !prev);
        } else {
            setSortField(field);
            setSortAsc(field === 'name');
        }
    };

    const handleExportCSV = () => {
        if (!canExportReport) {
            toast.error('You do not have permission to export reports');
            return;
        }
        const rowsToExport: TrialBalanceLedgerRow[] = viewMode === 'group'
            ? filteredGroups.flatMap((g) => g.ledgers)
            : filteredLedgers;

        if (rowsToExport.length === 0) {
            toast.error('No Trial Balance rows to export');
            return;
        }

        const csvRows = rowsToExport.map((r) => ({
            ledger: r.name,
            primaryGroup: r.primaryGroup,
            subGroup: r.immediateGroup,
            openingDr: r.openingDr.toFixed(2),
            openingCr: r.openingCr.toFixed(2),
            periodDr: r.periodDr.toFixed(2),
            periodCr: r.periodCr.toFixed(2),
            closingDr: r.closingDr.toFixed(2),
            closingCr: r.closingCr.toFixed(2),
        }));

        csvRows.push({
            ledger: 'TOTAL',
            primaryGroup: '',
            subGroup: '',
            openingDr: displayedTotals.openingDr.toFixed(2),
            openingCr: displayedTotals.openingCr.toFixed(2),
            periodDr: displayedTotals.periodDr.toFixed(2),
            periodCr: displayedTotals.periodCr.toFixed(2),
            closingDr: displayedTotals.closingDr.toFixed(2),
            closingCr: displayedTotals.closingCr.toFixed(2),
        });

        exportToCSV(
            csvRows,
            [
                { key: 'ledger', label: 'Ledger Name' },
                { key: 'primaryGroup', label: 'Primary Group' },
                { key: 'subGroup', label: 'Sub-Group' },
                { key: 'openingDr', label: 'Opening Dr' },
                { key: 'openingCr', label: 'Opening Cr' },
                { key: 'periodDr', label: 'Period Debit' },
                { key: 'periodCr', label: 'Period Credit' },
                { key: 'closingDr', label: 'Closing Dr' },
                { key: 'closingCr', label: 'Closing Cr' },
            ],
            `TrialBalance_${dateRange.from}_to_${dateRange.to}_${selectedCompany?.name || 'Company'}.csv`
        );
        toast.success('Trial Balance CSV exported');
    };

    const handleExportPDF = async () => {
        if (!canExportReport) {
            toast.error('You do not have permission to export reports');
            return;
        }
        const rowsToExport: TrialBalanceLedgerRow[] = viewMode === 'group'
            ? filteredGroups.flatMap((g) => g.ledgers)
            : filteredLedgers;
        if (rowsToExport.length === 0) {
            toast.error('No Trial Balance rows to export');
            return;
        }
        setExportingPdf(true);
        try {
            const [{ jsPDF }, { autoTable }, { savePdf }] = await Promise.all([
                import('jspdf'),
                import('jspdf-autotable'),
                import('@/lib/savePdf'),
            ]);
            const doc = new jsPDF({ orientation: columnMode === 'detailed' ? 'landscape' : 'portrait' });
            doc.setFontSize(14);
            doc.text(`Trial Balance - ${selectedCompany?.name || 'Company'}`, 14, 16);
            doc.setFontSize(9);
            doc.text(`Period: ${dateRange.from} to ${dateRange.to}`, 14, 22);

            const head = columnMode === 'detailed'
                ? [['Ledger', 'Group', 'Opening Dr', 'Opening Cr', 'Period Dr', 'Period Cr', 'Closing Dr', 'Closing Cr']]
                : [['Ledger', 'Group', 'Closing Dr', 'Closing Cr']];

            const body = rowsToExport.map((r) =>
                columnMode === 'detailed'
                    ? [
                        r.name,
                        r.primaryGroup,
                        formatAmount(r.openingDr),
                        formatAmount(r.openingCr),
                        formatAmount(r.periodDr),
                        formatAmount(r.periodCr),
                        formatAmount(r.closingDr),
                        formatAmount(r.closingCr),
                    ]
                    : [r.name, r.primaryGroup, formatAmount(r.closingDr), formatAmount(r.closingCr)]
            );

            const foot = columnMode === 'detailed'
                ? [[
                    'Total',
                    '',
                    formatAmount(displayedTotals.openingDr),
                    formatAmount(displayedTotals.openingCr),
                    formatAmount(displayedTotals.periodDr),
                    formatAmount(displayedTotals.periodCr),
                    formatAmount(displayedTotals.closingDr),
                    formatAmount(displayedTotals.closingCr),
                ]]
                : [['Total', '', formatAmount(displayedTotals.closingDr), formatAmount(displayedTotals.closingCr)]];

            autoTable(doc, {
                startY: 28,
                head,
                body,
                foot,
                theme: 'grid',
                styles: { fontSize: 8 },
                headStyles: { fillColor: [30, 58, 138] },
                footStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: 'bold' },
            });

            await savePdf(doc, `TrialBalance_${dateRange.from}_to_${dateRange.to}.pdf`);
            toast.success('Trial Balance PDF saved');
        } catch (err) {
            console.error('PDF export error:', err);
            toast.error('Failed to export Trial Balance PDF');
        } finally {
            setExportingPdf(false);
        }
    };

    if (!selectedCompany) return null;

    const absClosingDiff = Math.abs(tb.totals.closingDiff);
    const isDetailed = columnMode === 'detailed';

    return (
        <div className="min-h-screen bg-[var(--background)] pb-24">
            <HeaderPortal type="title">
                <div>
                    <h1 className="text-sm md:text-xl font-black text-[var(--on-surface)] uppercase tracking-tight leading-none">Trial Balance</h1>
                    <p className="hidden md:block text-[9px] font-bold text-[var(--text-muted)] uppercase tracking-widest mt-0.5">
                        {selectedCompany.name} • {dateRange.from} to {dateRange.to}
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
                            onClick={() => void loadData()}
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
                    <div className="flex items-center gap-1.5">
                        <button
                            type="button"
                            onClick={handleExportCSV}
                            disabled={loading || tb.ledgers.length === 0}
                            className="h-9 px-2.5 flex items-center gap-1.5 bg-[var(--surface-variant)] border border-[var(--border)] text-[var(--on-surface)] rounded-xl text-xs font-semibold hover:bg-[var(--surface-hover)] disabled:opacity-50"
                            title="Export CSV"
                        >
                            <Download size={15} />
                            <span className="hidden sm:inline">CSV</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => void handleExportPDF()}
                            disabled={loading || exportingPdf || tb.ledgers.length === 0}
                            className="h-9 px-2.5 flex items-center gap-1.5 bg-[var(--primary)] text-white rounded-xl text-xs font-semibold shadow-lg shadow-[var(--primary-glow)] disabled:opacity-50"
                            title="Export PDF"
                        >
                            <FileText size={15} />
                            <span className="hidden sm:inline">{exportingPdf ? '...' : 'PDF'}</span>
                        </button>
                    </div>
                )}
            </HeaderPortal>

            <div className="max-w-7xl mx-auto p-3 md:p-4 space-y-4">
                {/* Mobile Date Filter */}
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
                        onClick={() => void loadData()}
                        className="p-1.5 rounded-lg bg-[var(--surface-variant)] text-[var(--on-surface)]"
                        title="Refresh"
                    >
                        <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
                    </button>
                </div>

                {/* Summary Strip */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                    <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-3.5">
                        <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">Closing Debit Total</p>
                        <p className="text-lg md:text-xl font-black text-emerald-400 mt-1 tabular-nums">{formatCurrency(tb.totals.closingDr)}</p>
                    </div>
                    <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-3.5">
                        <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">Closing Credit Total</p>
                        <p className="text-lg md:text-xl font-black text-rose-400 mt-1 tabular-nums">{formatCurrency(tb.totals.closingCr)}</p>
                    </div>
                    <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-3.5">
                        <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">Period Movement (Dr / Cr)</p>
                        <p className="text-xs md:text-sm font-bold text-[var(--on-surface)] mt-1 tabular-nums">
                            {formatCurrency(tb.totals.periodDr)} / {formatCurrency(tb.totals.periodCr)}
                        </p>
                    </div>
                    <div className={`rounded-2xl p-3.5 border ${tb.totals.isBalanced ? 'bg-emerald-500/10 border-emerald-500/30' : 'bg-amber-500/10 border-amber-500/30'}`}>
                        <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">Balance Status</p>
                        <div className="flex items-center gap-2 mt-1">
                            <Scale size={16} className={tb.totals.isBalanced ? 'text-emerald-400' : 'text-amber-400'} />
                            <p className={`text-sm font-black ${tb.totals.isBalanced ? 'text-emerald-400' : 'text-amber-400'}`}>
                                {tb.totals.isBalanced
                                    ? 'Balanced'
                                    : `Diff: ${formatCurrency(absClosingDiff)} (${tb.totals.closingDiff > 0 ? 'Dr' : 'Cr'})`}
                            </p>
                        </div>
                    </div>
                </div>

                {/* Toolbar */}
                <div className="flex flex-wrap items-center justify-between gap-2 bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-2.5">
                    <div className="relative flex-1 min-w-[200px]">
                        <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
                        <input
                            type="text"
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            placeholder="Search ledger or group..."
                            className="w-full pl-9 pr-8 py-1.5 bg-[var(--surface-variant)] border border-[var(--border)] rounded-xl text-xs text-[var(--on-surface)] placeholder:text-[var(--text-muted)] outline-none focus:border-[var(--primary)]"
                        />
                        {searchQuery && (
                            <button
                                type="button"
                                onClick={() => setSearchQuery('')}
                                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--on-surface)]"
                                aria-label="Clear search"
                            >
                                <X size={14} />
                            </button>
                        )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                        {/* View Mode */}
                        <div className="flex bg-[var(--surface-variant)] border border-[var(--border)] rounded-xl p-0.5">
                            <button
                                type="button"
                                onClick={() => setViewMode('group')}
                                className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors ${
                                    viewMode === 'group' ? 'bg-[var(--primary)] text-white' : 'text-[var(--text-muted)]'
                                }`}
                            >
                                <Layers size={13} /> Groups
                            </button>
                            <button
                                type="button"
                                onClick={() => setViewMode('ledger')}
                                className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors ${
                                    viewMode === 'ledger' ? 'bg-[var(--primary)] text-white' : 'text-[var(--text-muted)]'
                                }`}
                            >
                                <List size={13} /> Ledgers
                            </button>
                        </div>

                        {/* Column Detail */}
                        <div className="flex bg-[var(--surface-variant)] border border-[var(--border)] rounded-xl p-0.5">
                            <button
                                type="button"
                                onClick={() => setColumnMode('detailed')}
                                className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors ${
                                    columnMode === 'detailed' ? 'bg-[var(--primary)] text-white' : 'text-[var(--text-muted)]'
                                }`}
                            >
                                Detailed
                            </button>
                            <button
                                type="button"
                                onClick={() => setColumnMode('closing')}
                                className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors ${
                                    columnMode === 'closing' ? 'bg-[var(--primary)] text-white' : 'text-[var(--text-muted)]'
                                }`}
                            >
                                Closing Only
                            </button>
                        </div>

                        <label className="flex items-center gap-1.5 px-2.5 py-1.5 bg-[var(--surface-variant)] border border-[var(--border)] rounded-xl text-xs text-[var(--on-surface)] cursor-pointer select-none">
                            <input
                                type="checkbox"
                                checked={includeZero}
                                onChange={(e) => setIncludeZero(e.target.checked)}
                                className="rounded"
                            />
                            <span>Zero Balances</span>
                        </label>

                        {viewMode === 'group' && (
                            <div className="flex items-center gap-1">
                                <button
                                    type="button"
                                    onClick={expandAllGroups}
                                    className="px-2 py-1.5 rounded-xl bg-[var(--surface-variant)] border border-[var(--border)] text-[11px] font-semibold text-[var(--text-muted)] hover:text-[var(--on-surface)]"
                                >
                                    Expand All
                                </button>
                                <button
                                    type="button"
                                    onClick={collapseAllGroups}
                                    className="px-2 py-1.5 rounded-xl bg-[var(--surface-variant)] border border-[var(--border)] text-[11px] font-semibold text-[var(--text-muted)] hover:text-[var(--on-surface)]"
                                >
                                    Collapse
                                </button>
                            </div>
                        )}
                    </div>
                </div>

                {/* Main Table */}
                <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl overflow-hidden">
                    {loading ? (
                        <div className="flex flex-col items-center justify-center py-24 gap-3">
                            <Spinner size="lg" />
                            <p className="text-xs text-[var(--text-muted)]">Computing Trial Balance for {dateRange.from} to {dateRange.to}...</p>
                        </div>
                    ) : loadError ? (
                        <div className="flex flex-col items-center justify-center py-20 text-center space-y-3 p-6">
                            <AlertCircle size={36} className="text-rose-500" />
                            <p className="text-sm font-bold text-[var(--on-surface)]">Unable to Load Trial Balance</p>
                            <p className="text-xs text-[var(--text-muted)]">{loadError}</p>
                            <button
                                type="button"
                                onClick={() => void loadData()}
                                className="px-4 py-2 rounded-xl bg-[var(--primary)] text-white text-xs font-semibold flex items-center gap-2"
                            >
                                <RefreshCw size={14} /> Retry
                            </button>
                        </div>
                    ) : (viewMode === 'group' ? filteredGroups.length === 0 : filteredLedgers.length === 0) ? (
                        <div className="flex flex-col items-center justify-center py-20 text-[var(--text-muted)]">
                            <Scale size={36} className="opacity-30 mb-2" />
                            <p className="text-sm font-semibold">No ledgers match the current filters</p>
                        </div>
                    ) : (
                        <div className="overflow-x-auto max-h-[70vh]">
                            <table className="w-full text-xs md:text-sm border-collapse">
                                <thead className="sticky top-0 z-10 bg-[var(--surface-variant)] border-b border-[var(--border)] text-[10px] font-black uppercase tracking-wider text-[var(--text-muted)]">
                                    <tr>
                                        <th className="text-left px-4 py-3 min-w-[210px]">
                                            {viewMode === 'ledger' ? (
                                                <button type="button" onClick={() => handleSort('name')} className="inline-flex items-center gap-1 hover:text-[var(--on-surface)]">
                                                    Particulars <ArrowUpDown size={11} />
                                                </button>
                                            ) : (
                                                'Particulars'
                                            )}
                                        </th>
                                        {isDetailed && (
                                            <>
                                                <th className="text-right px-3 py-3 whitespace-nowrap">Opening Dr</th>
                                                <th className="text-right px-3 py-3 whitespace-nowrap">Opening Cr</th>
                                                <th className="text-right px-3 py-3 whitespace-nowrap">
                                                    {viewMode === 'ledger' ? (
                                                        <button type="button" onClick={() => handleSort('periodDr')} className="inline-flex items-center gap-1 hover:text-[var(--on-surface)]">
                                                            Period Dr <ArrowUpDown size={11} />
                                                        </button>
                                                    ) : 'Period Dr'}
                                                </th>
                                                <th className="text-right px-3 py-3 whitespace-nowrap">
                                                    {viewMode === 'ledger' ? (
                                                        <button type="button" onClick={() => handleSort('periodCr')} className="inline-flex items-center gap-1 hover:text-[var(--on-surface)]">
                                                            Period Cr <ArrowUpDown size={11} />
                                                        </button>
                                                    ) : 'Period Cr'}
                                                </th>
                                            </>
                                        )}
                                        <th className="text-right px-3 py-3 whitespace-nowrap">
                                            {viewMode === 'ledger' ? (
                                                <button type="button" onClick={() => handleSort('closingDr')} className="inline-flex items-center gap-1 hover:text-[var(--on-surface)]">
                                                    Closing Dr <ArrowUpDown size={11} />
                                                </button>
                                            ) : 'Closing Dr'}
                                        </th>
                                        <th className="text-right px-4 py-3 whitespace-nowrap">
                                            {viewMode === 'ledger' ? (
                                                <button type="button" onClick={() => handleSort('closingCr')} className="inline-flex items-center gap-1 hover:text-[var(--on-surface)]">
                                                    Closing Cr <ArrowUpDown size={11} />
                                                </button>
                                            ) : 'Closing Cr'}
                                        </th>
                                    </tr>
                                </thead>

                                <tbody className="divide-y divide-[var(--border)]/50">
                                    {viewMode === 'group' ? (
                                        filteredGroups.map((grp) => {
                                            const isExpanded = Boolean(expandedGroups[grp.groupName]) || Boolean(normalizedSearch);
                                            return (
                                                <Fragment key={`grp-${grp.groupName}`}>
                                                    <tr
                                                        onClick={() => toggleGroup(grp.groupName)}
                                                        className="bg-[var(--surface-variant)]/40 hover:bg-[var(--surface-hover)] cursor-pointer font-bold"
                                                    >
                                                        <td className="px-4 py-2.5 text-[var(--on-surface)]">
                                                            <div className="flex items-center gap-2">
                                                                {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                                                                <span>{grp.groupName}</span>
                                                                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-[var(--surface)] text-[var(--text-muted)]">
                                                                    {grp.ledgers.length}
                                                                </span>
                                                            </div>
                                                        </td>
                                                        {isDetailed && (
                                                            <>
                                                                <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[var(--text-muted)]">{formatAmount(grp.openingDr)}</td>
                                                                <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[var(--text-muted)]">{formatAmount(grp.openingCr)}</td>
                                                                <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[var(--text-muted)]">{formatAmount(grp.periodDr)}</td>
                                                                <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[var(--text-muted)]">{formatAmount(grp.periodCr)}</td>
                                                            </>
                                                        )}
                                                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-emerald-400">{formatAmount(grp.closingDr)}</td>
                                                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-rose-400">{formatAmount(grp.closingCr)}</td>
                                                    </tr>
                                                    {isExpanded && grp.ledgers.map((row, idx) => (
                                                        <tr
                                                            key={row.id || `${grp.groupName}-${row.name}-${idx}`}
                                                            onClick={() => row.id && navigate(`/ledgers/${row.id}`)}
                                                            className={row.id ? 'hover:bg-blue-500/10 cursor-pointer transition-colors' : ''}
                                                        >
                                                            <td className="pl-10 pr-4 py-2 text-[var(--on-surface)]">
                                                                <div className="flex items-center justify-between gap-2">
                                                                    <span className="truncate max-w-[300px]">{row.name}</span>
                                                                    {row.immediateGroup !== grp.groupName && (
                                                                        <span className="text-[10px] text-[var(--text-muted)] truncate max-w-[140px]">
                                                                            {row.immediateGroup}
                                                                        </span>
                                                                    )}
                                                                </div>
                                                            </td>
                                                            {isDetailed && (
                                                                <>
                                                                    <td className="px-3 py-2 text-right font-mono tabular-nums text-[var(--text-muted)]">{formatAmount(row.openingDr)}</td>
                                                                    <td className="px-3 py-2 text-right font-mono tabular-nums text-[var(--text-muted)]">{formatAmount(row.openingCr)}</td>
                                                                    <td className="px-3 py-2 text-right font-mono tabular-nums text-[var(--text-muted)]">{formatAmount(row.periodDr)}</td>
                                                                    <td className="px-3 py-2 text-right font-mono tabular-nums text-[var(--text-muted)]">{formatAmount(row.periodCr)}</td>
                                                                </>
                                                            )}
                                                            <td className="px-3 py-2 text-right font-mono tabular-nums text-emerald-400">{formatAmount(row.closingDr)}</td>
                                                            <td className="px-4 py-2 text-right font-mono tabular-nums text-rose-400">{formatAmount(row.closingCr)}</td>
                                                        </tr>
                                                    ))}
                                                </Fragment>
                                            );
                                        })
                                    ) : (
                                        filteredLedgers.map((row, idx) => (
                                            <tr
                                                key={row.id || `${row.name}-${idx}`}
                                                onClick={() => row.id && navigate(`/ledgers/${row.id}`)}
                                                className={row.id ? 'hover:bg-blue-500/10 cursor-pointer transition-colors' : ''}
                                            >
                                                <td className="px-4 py-2.5 text-[var(--on-surface)]">
                                                    <p className="font-medium truncate max-w-[320px]">{row.name}</p>
                                                    <p className="text-[10px] text-[var(--text-muted)] truncate max-w-[320px]">{row.primaryGroup}</p>
                                                </td>
                                                {isDetailed && (
                                                    <>
                                                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[var(--text-muted)]">{formatAmount(row.openingDr)}</td>
                                                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[var(--text-muted)]">{formatAmount(row.openingCr)}</td>
                                                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[var(--text-muted)]">{formatAmount(row.periodDr)}</td>
                                                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[var(--text-muted)]">{formatAmount(row.periodCr)}</td>
                                                    </>
                                                )}
                                                <td className="px-3 py-2.5 text-right font-mono tabular-nums text-emerald-400">{formatAmount(row.closingDr)}</td>
                                                <td className="px-4 py-2.5 text-right font-mono tabular-nums text-rose-400">{formatAmount(row.closingCr)}</td>
                                            </tr>
                                        ))
                                    )}
                                </tbody>

                                <tfoot className="sticky bottom-0 z-10 bg-[var(--surface-variant)] border-t-2 border-[var(--border)] font-black text-[var(--on-surface)]">
                                    <tr>
                                        <td className="px-4 py-3">
                                            {normalizedSearch ? 'Filtered Total' : 'Grand Total'}
                                        </td>
                                        {isDetailed && (
                                            <>
                                                <td className="px-3 py-3 text-right font-mono tabular-nums">{formatAmount(displayedTotals.openingDr)}</td>
                                                <td className="px-3 py-3 text-right font-mono tabular-nums">{formatAmount(displayedTotals.openingCr)}</td>
                                                <td className="px-3 py-3 text-right font-mono tabular-nums">{formatAmount(displayedTotals.periodDr)}</td>
                                                <td className="px-3 py-3 text-right font-mono tabular-nums">{formatAmount(displayedTotals.periodCr)}</td>
                                            </>
                                        )}
                                        <td className="px-3 py-3 text-right font-mono tabular-nums text-emerald-400">{formatAmount(displayedTotals.closingDr)}</td>
                                        <td className="px-4 py-3 text-right font-mono tabular-nums text-rose-400">{formatAmount(displayedTotals.closingCr)}</td>
                                    </tr>
                                    {!normalizedSearch && !tb.totals.isBalanced && (
                                        <tr className="bg-amber-500/10 text-amber-400 text-xs">
                                            <td className="px-4 py-2">Difference in Trial Balance</td>
                                            {isDetailed && (
                                                <>
                                                    <td className="px-3 py-2 text-right font-mono tabular-nums">{tb.totals.openingDiff < 0 ? formatAmount(-tb.totals.openingDiff) : '-'}</td>
                                                    <td className="px-3 py-2 text-right font-mono tabular-nums">{tb.totals.openingDiff > 0 ? formatAmount(tb.totals.openingDiff) : '-'}</td>
                                                    <td className="px-3 py-2 text-right font-mono tabular-nums">{tb.totals.periodDiff < 0 ? formatAmount(-tb.totals.periodDiff) : '-'}</td>
                                                    <td className="px-3 py-2 text-right font-mono tabular-nums">{tb.totals.periodDiff > 0 ? formatAmount(tb.totals.periodDiff) : '-'}</td>
                                                </>
                                            )}
                                            <td className="px-3 py-2 text-right font-mono tabular-nums">{tb.totals.closingDiff < 0 ? formatAmount(-tb.totals.closingDiff) : '-'}</td>
                                            <td className="px-4 py-2 text-right font-mono tabular-nums">{tb.totals.closingDiff > 0 ? formatAmount(tb.totals.closingDiff) : '-'}</td>
                                        </tr>
                                    )}
                                </tfoot>
                            </table>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}
