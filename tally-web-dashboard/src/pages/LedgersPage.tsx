import {loadFamilies, familyOf} from '../lib/voucherFamilies.mjs';
import { warmLedger, prepareVisibleLedgers } from '@/lib/ledgerQueries';
import { PageSearch } from '@/components/shared/PageSearch';
import {masterNameKey} from '../lib/invoiceMasterFields.mjs';
import { useProgressiveList } from '@/hooks/useProgressiveList';
import './PartiesPolish.css';
import { useState, useEffect, useMemo, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../contexts/AuthContext';
import {readAllPages} from '../lib/readAllPages.mjs';
import {uniqueLedgers} from '../lib/bookLists.mjs';
import {supabase} from '../lib/insforge';
import { Link, useSearchParams, useNavigate } from 'react-router-dom';
import {directoryQuery, recentByParty} from '../lib/dashboardReads.mjs';
import {
    Users, Search, Wallet, CreditCard, Building2,
    Star, ChevronRight, Phone, ArrowDownNarrowWide,
    ArrowUpNarrowWide, CheckCircle2, AlertCircle,
    FileSpreadsheet, ArrowUpRight, X, SlidersHorizontal, Plus
} from 'lucide-react';
import { EmptyState } from '../components/ui/GlassUI';
import { HeaderPortal } from '../components/layout/HeaderPortal';
import { useFY } from '../contexts/FYContext';
import { toast } from 'react-hot-toast';

type SortOption = 'balance-desc' | 'balance-asc' | 'name-asc';

function formatCompact(amount: number) {
    const n = Math.abs(amount || 0);
    if (n >= 10000000) return `₹${(n / 10000000).toFixed(2)}Cr`;
    if (n >= 100000) return `₹${(n / 100000).toFixed(2)}L`;
    if (n >= 1000) return `₹${(n / 1000).toFixed(1)}K`;
    return `₹${Math.round(n)}`;
}

export default function LedgersPage() {
    const { selectedCompany, can, user } = useAuth() as any;
    const canExportReport = typeof can === 'function' ? can('Reports:Export') : true;
    const navigate = useNavigate();
    const [searchParams] = useSearchParams();
    const [searchTerm, setSearchTerm] = useState('');
    const [selectedGroup, setSelectedGroup] = useState(searchParams.get('group') || 'all');
    const [sortBy, setSortBy] = useState<SortOption>('name-asc');
    const { selectedFY: selectedFy, fyDates } = useFY();
    const queryClient = useQueryClient();
    const hoverTimer = useRef<number>();
    const cancelHover = () => window.clearTimeout(hoverTimer.current);
    useEffect(() => cancelHover, [selectedCompany?.id, user?.id]);
    const prepareParty = (ledger: any) => {
        cancelHover();
        if (!ledger.is_pending_create) {
            hoverTimer.current = window.setTimeout(() =>
                warmLedger(queryClient, supabase, user?.id, selectedCompany?.id, ledger), 160);
        }
    };
    const openLedger = (ledger: { id: string; name: string }) => {
        warmLedger(queryClient, supabase, user?.id, selectedCompany?.id, ledger);
        cancelHover();
        navigate(`/ledgers/${ledger.id}`, {state: {
            partyPreview: {companyId:selectedCompany.id, userId:user?.id, fy:selectedFy, id:ledger.id,
                rows:partyTransactions[ledger.name] || []},
        }});
    };
    const [partyTransactions, setPartyTransactions] = useState<Record<string, any[]>>({});
    const [showSearch, setShowSearch] = useState(false);

    const handleExportCSV = () => {
        if (!canExportReport) {
            toast.error('You do not have permission to export ledgers');
            return;
        }
        const headers = [
            { key: 'name', label: 'Ledger Name' },
            { key: 'parent_group', label: 'Group' },
            { key: 'opening_balance', label: 'Opening Balance' },
            { key: 'current_balance', label: 'Current Balance' },
            { key: 'gstin', label: 'GSTIN' },
            { key: 'email', label: 'Email' },
            { key: 'phone', label: 'Phone' }
        ];
        import('../lib/exportToCSV').then(({ exportToCSV }) => {
            exportToCSV(
                filteredLedgers,
                headers,
                `Ledgers_${selectedCompany?.name || 'Company'}_${selectedFy}.csv`
            );
        }).catch(err => {
            toast.error('Failed to export: ' + err.message);
        });
    };

    const { data: synced, isLoading: ledgersLoading, isError: ledgersError, refetch: retryLedgers } = useQuery<any[]>({
        ...directoryQuery(supabase, user?.id, selectedCompany?.id),
        enabled: !!selectedCompany?.id,
    });
    const pending = useQuery({
        queryKey: ['ledgers', selectedCompany?.id, 'pending-create', user?.id],
        enabled: !!selectedCompany?.id,
        staleTime: 60000,
        queryFn: async () => {
            const { data: pendingRows, error: pendingError } = await readAllPages(() => supabase
                .from('pending_transactions')
                .select('id, status, voucher_data, created_at, error_message')
                .eq('company_id', selectedCompany.id)
                .in('transaction_type', ['LEDGER_CREATE', 'PARTY_CREATE', 'CREATE_PARTY', 'CREATE_LEDGER'])
                .in('status', ['pending', 'processing', 'failed'])
                .order('created_at', { ascending: false }).order('id'));
            if (pendingError) throw pendingError;

            return pendingRows;
        },
    });
    const ledgersData = useMemo(() => {
        if (!synced || !pending.data?.length) return synced;
        const pendingRows = pending.data;
        const syncedNames = new Set(synced.map(l => masterNameKey(l.name)));
        const pendingParties: any[] = [];
        for (const p of (pendingRows || [])) {
            const d = (p.voucher_data && typeof p.voucher_data === 'object') ? p.voucher_data : {};
            const partyName = String(d.name || d.party_name || d.ledger_name || '').trim();
            if (!partyName || syncedNames.has(masterNameKey(partyName))) continue;
            syncedNames.add(masterNameKey(partyName));
            const opAmt = Number(d.opening_balance) || 0;
            const signedOp = String(d.opening_balance_type || '').toUpperCase() === 'CR' ? -Math.abs(opAmt) : Math.abs(opAmt);
            pendingParties.push({
                id: p.id,
                name: partyName,
                parent: d.parent_group || 'Sundry Debtors',
                parent_group: d.parent_group || 'Sundry Debtors',
                gstin: d.gstin || '',
                phone: d.phone || '',
                opening_balance: signedOp,
                current_balance: signedOp,
                is_pending_create: true,
                pending_status: p.status,
            });
        }
        return uniqueLedgers([...synced, ...pendingParties]);
    }, [synced, pending.data]);

    const groupCounts = useMemo(() => {
        const all = ledgersData || [];
        let debtors = 0;
        let creditors = 0;
        let banks = 0;

        for (const l of all) {
            const parent = String(l.parent || l.parent_group || '').toLowerCase();
            if (parent.includes('debtor')) debtors++;
            else if (parent.includes('creditor')) creditors++;
            else if (parent.includes('bank')) banks++;
        }

        return {
            all: all.length,
            debtors,
            creditors,
            banks
        };
    }, [ledgersData]);

    const groupFilters = useMemo(() => [
        { key: 'all', label: 'ALL', icon: <Users size={11} />, count: groupCounts.all },
        { key: 'Sundry Debtors', label: 'DEBTORS', icon: <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />, count: groupCounts.debtors },
        { key: 'Sundry Creditors', label: 'CREDITORS', icon: <span className="w-1.5 h-1.5 rounded-full bg-rose-400" />, count: groupCounts.creditors },
        { key: 'Bank Accounts', label: 'BANK', icon: <Building2 size={11} className="text-amber-400" />, count: groupCounts.banks },
        { key: 'recent', label: 'RECENT', icon: <Star size={11} className="text-sky-400" /> }
    ], [groupCounts]);

    const groupFilteredLedgers = useMemo(() => {
        const all = ledgersData || [];
        if (!selectedGroup || selectedGroup === 'all') return all;
        if (selectedGroup === 'recent') return all.slice(0, 30);
        return all.filter((l: any) => {
            const parent = String(l.parent || l.parent_group || '').toLowerCase();
            const target = selectedGroup.toLowerCase();
            if (target.includes('debtor')) return parent.includes('debtor');
            if (target.includes('creditor')) return parent.includes('creditor');
            if (target.includes('bank')) return parent.includes('bank');
            return parent.includes(target) || parent === target;
        });
    }, [ledgersData, selectedGroup]);

    const filteredLedgers = useMemo(() => {
        let list = groupFilteredLedgers;
        if (searchTerm.trim()) {
            const q = searchTerm.trim().toLowerCase();
            list = list.filter((l: any) =>
                l.name?.toLowerCase().includes(q) ||
                l.gstin?.toLowerCase().includes(q) ||
                l.phone?.includes(q)
            );
        }

        return [...list].sort((a: any, b: any) => {
            if (sortBy === 'balance-desc') {
                return (b.current_balance || 0) - (a.current_balance || 0);
            }
            if (sortBy === 'balance-asc') {
                return (a.current_balance || 0) - (b.current_balance || 0);
            }
            if (sortBy === 'name-asc') {
                return (a.name || '').localeCompare(b.name || '');
            }
            return 0;
        });
    }, [groupFilteredLedgers, searchTerm, sortBy]);

    useEffect(() => {
        if (!searchTerm.trim() || filteredLedgers.length !== 1) return;
        const party = filteredLedgers[0];
        if (party.is_pending_create) return;
        const timer = window.setTimeout(() =>
            warmLedger(queryClient, supabase, user?.id, selectedCompany?.id, party), 250);
        return () => window.clearTimeout(timer);
    }, [filteredLedgers, searchTerm, queryClient, selectedCompany?.id, user?.id]);
    const warming = useRef<Promise<void> | null>(null);
    const partyList = useProgressiveList(filteredLedgers, JSON.stringify(['parties', selectedCompany?.id, selectedFy, selectedGroup, searchTerm, sortBy]));
    const loading = ledgersLoading && ledgersData === undefined;

    const stats = useMemo(() => {
        const list = groupFilteredLedgers;
        let debitTotal = 0;
        let creditTotal = 0;

        for (const l of list) {
            const bal = Number(l.current_balance || 0);
            if (bal > 0) debitTotal += bal;
            else if (bal < 0) creditTotal += Math.abs(bal);
        }

        return {
            total: debitTotal - creditTotal,
            debit: debitTotal,
            credit: creditTotal,
            count: list.length
        };
    }, [groupFilteredLedgers]);

    // Load vouchers for the parties currently visible, scoped to the selected FY.
    useEffect(() => {
        const timer = window.setTimeout(() => void import('./LedgerDetailPage').catch(() => {}), 300);
        return () => window.clearTimeout(timer);
    }, []);
    const haveFullYear = useRef(false);
    const requestedPartyNames = useRef(new Set<string>());
    const transactionScope = useRef('');
    const scope = JSON.stringify([user?.id,selectedCompany?.id,selectedFy]);
    const dashboardKey = ['dashboard-fy-v4',selectedCompany?.id,selectedFy,user?.id];
    useEffect(() => {
        transactionScope.current = scope;
        requestedPartyNames.current.clear();
        const state = queryClient.getQueryState<any>(dashboardKey);
        const fresh = state && !state.isInvalidated && Date.now() - state.dataUpdatedAt < 60000;
        const rows = fresh ? state.data?.recentVouchers : null;
        haveFullYear.current = !!rows;
        setPartyTransactions(recentByParty(rows || []));
        return () => { transactionScope.current = ''; };
    }, [scope, queryClient]);

    const fetchRecentTransactions = async (visibleLedgers: any[]) => {
        const seen = requestedPartyNames.current;
        if (!selectedCompany?.id || haveFullYear.current) return;
        const names = [...new Set(visibleLedgers.map(l => String(l.name || '').trim()).filter(Boolean))]
            .filter(name => !seen.has(name));
        names.forEach(name => seen.add(name));
        for (let i = 0; i < names.length && transactionScope.current === scope; i += 12) {
            const batch = names.slice(i,i+12);
            try {
                const grouped = await queryClient.fetchQuery({
                    queryKey: ['party-recent',selectedCompany.id,selectedFy,user?.id,batch],
                    staleTime: 60000,
                    queryFn: async () => {
                        const {data,error} = await readAllPages(() => supabase.from('vouchers')
                            .select('id,party_name,voucher_number,voucher_type,voucher_date,total_amount,grand_total,is_cancelled,is_optional')
                            .eq('company_id',selectedCompany.id).in('party_name',batch)
                            .or('is_deleted.eq.false,is_deleted.is.null')
                            .gte('voucher_date',fyDates.from).lte('voucher_date',fyDates.to)
                            .order('voucher_date',{ascending:false}).order('id',{ascending:false}));
                        if (error) throw error;
                        const families = await queryClient.fetchQuery({
                            queryKey: ['party-voucher-types', selectedCompany.id, user?.id],
                            staleTime: 60000, queryFn: () => loadFamilies(supabase, selectedCompany.id)
                        });
                        return recentByParty(data.map(families.classify));
                    },
                });
                if (transactionScope.current === scope) setPartyTransactions(prev => ({...prev,...grouped}));
            } catch { batch.forEach(name => seen.delete(name)); }
        }
    };
    useEffect(() => {
        const handleDeleted = (event: Event) => {
            const detail = (event as CustomEvent).detail;
            if (detail?.companyId !== selectedCompany?.id || !detail?.id) return;
            setPartyTransactions(previous => Object.fromEntries(Object.entries(previous).map(([name, rows]) => [name, rows.filter((row: any) => row.id !== detail.id)])));
        };
        window.addEventListener('voucher-soft-deleted', handleDeleted);
        return () => window.removeEventListener('voucher-soft-deleted', handleDeleted);
    }, [selectedCompany?.id]);

    const sendWhatsAppReminder = (ledger: any) => {
        if (!ledger.phone) {
            toast.error('No phone number found for this party');
            return;
        }
        const bal = Math.abs(ledger.current_balance || 0);
        const type = (ledger.current_balance || 0) >= 0 ? 'Dr' : 'Cr';
        const message = `Namaste ${ledger.name}, your outstanding balance with ${selectedCompany?.name || 'us'} is ₹${bal.toLocaleString('en-IN')} ${type}. Please settle at the earliest. Thank you!`;
        const url = `https://wa.me/${ledger.phone.replace(/\D/g, '')}?text=${encodeURIComponent(message)}`;
        window.open(url, '_blank');
    };

    const formatCurrency = (amount: number) => {
        const val = Number(amount) || 0;
        const absVal = Math.abs(val);
        const isSettled = absVal === 0;
        const suffix = val >= 0 ? 'DR' : 'CR';
        const color = isSettled ? 'text-slate-400' : val >= 0 ? 'text-sky-400' : 'text-rose-400';
        const badgeBg = isSettled
            ? 'bg-slate-800/80 text-slate-400 border border-slate-700/60'
            : val >= 0
                ? 'bg-sky-500/15 text-sky-300 border border-sky-500/30'
                : 'bg-rose-500/15 text-rose-300 border border-rose-500/30';

        const formatted = new Intl.NumberFormat('en-IN', {
            style: 'currency',
            currency: 'INR',
            maximumFractionDigits: 0
        }).format(absVal);

        return { formatted, suffix, color, badgeBg, isSettled };
    };

    useEffect(() => {
        if (!filteredLedgers.length || haveFullYear.current) return;
        const observer = new IntersectionObserver(entries => {
            const visible = entries.filter(entry => entry.isIntersecting)
                .map(entry => filteredLedgers[Number((entry.target as HTMLElement).dataset.partyIndex)])
                .filter(Boolean);
            if (visible.length) fetchRecentTransactions(visible);
        }, { rootMargin: '300px 0px' });
        document.querySelectorAll('[data-party-index]').forEach(row => observer.observe(row));
        return () => observer.disconnect();
    }, [filteredLedgers, scope, loading, partyList.count]);

    // On touch devices there is no hover. Prime only the rows that stay on screen.
    useEffect(() => {
        if (!selectedCompany?.id || !filteredLedgers.length || !window.IntersectionObserver) return;
        const indices = new Set<number>();
        let timer: number;
        let disposed = false;
        const prepare = async () => {
            if (warming.current) await warming.current;
            if (disposed || warming.current) return;
            const visible = [...indices].sort((a,b) => a-b).map(i => filteredLedgers[i]).filter(Boolean);
            if (!visible.length) return;
            warming.current = prepareVisibleLedgers(queryClient, supabase, user?.id, selectedCompany.id, visible)
                .catch(() => { /* Individual navigation retries on demand. */ })
                .finally(() => { warming.current = null; });
        };
        const observer = new IntersectionObserver(entries => {
            for (const entry of entries) {
                const index = Number((entry.target as HTMLElement).dataset.partyIndex);
                if (entry.isIntersecting) indices.add(index);
                else indices.delete(index);
            }
            window.clearTimeout(timer);
            timer = window.setTimeout(prepare, 220);
        });
        document.querySelectorAll('[data-party-index]').forEach(row => observer.observe(row));
        return () => {
            disposed = true;
            observer.disconnect();
            window.clearTimeout(timer);
        };
    }, [filteredLedgers, scope, partyList.count, queryClient]);

    if (!selectedCompany) return null;
    if (ledgersError && !ledgersData) return <div role="alert" className="p-5">Could not load all parties. <button onClick={() => retryLedgers()}>Retry</button></div>;

    return (
        <div data-searching={showSearch} className="parties-screen min-h-screen w-full max-w-full min-w-0 overflow-x-hidden bg-[#070b14] text-slate-100 pb-24 selection:bg-cyan-500/20">
            {/* Header Portal for Top Bar Integration */}
            <HeaderPortal type="title">
                <div className="parties-header-title flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-xl bg-gradient-to-tr from-cyan-500/20 to-sky-500/10 border border-cyan-500/30 flex items-center justify-center text-cyan-400 shadow-sm">
                        <Users size={16} />
                    </div>
                    <div className="flex flex-col">
                        <div className="flex items-center gap-2">
                            <h1 className="text-sm md:text-base font-extrabold text-[var(--on-surface)] tracking-wide uppercase leading-none font-sans">
                                Parties
                            </h1>
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-emerald-500/15 text-emerald-500 border border-emerald-500/30">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                                SYNC
                            </span>
                        </div>
                        <p className="text-[10px] text-[var(--text-muted)] font-medium truncate max-w-[200px] md:max-w-xs mt-0.5">
                            {selectedCompany.name}
                        </p>
                    </div>
                </div>
            </HeaderPortal>

            <HeaderPortal type="search">
                <PageSearch iconOnly label="Search parties" placeholder="Search party, GSTIN, phone..." value={searchTerm} onValue={setSearchTerm} onOpenChange={setShowSearch} />
            </HeaderPortal>

            <HeaderPortal type="filters">
                <div className="flex items-center gap-2">
                    <button
                        type="button"
                        onClick={() => navigate('/create-party')}
                        className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[var(--primary)] text-white text-xs font-bold shadow-sm hover:opacity-90 transition-all whitespace-nowrap cursor-pointer"
                    >
                        <Plus size={13} />
                        <span>New Party</span>
                    </button>
                    {canExportReport && (
                        <button
                            onClick={handleExportCSV}
                            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#131e36] hover:bg-[#1a2949] border border-[#23355e] text-xs font-semibold text-slate-200 transition-all"
                            title="Export CSV"
                        >
                            <FileSpreadsheet size={13} className="text-cyan-400" />
                            <span className="hidden sm:inline">Export</span>
                        </button>
                    )}
                </div>
            </HeaderPortal>

            <div className="w-full max-w-7xl mx-auto px-2 sm:px-4 pt-2.5 space-y-3.5 min-w-0">
                {can('Ledgers:View') && (
                    <Link to="/party-mobile-numbers" className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-[#23355e] bg-[#131e36] px-3 text-sm font-semibold text-slate-200">
                        <Phone size={16} className="text-cyan-400" aria-hidden="true" /> Party Mobile Numbers
                    </Link>
                )}
                {/* 4-Card Financial Metric Strip (Stitch High-End Fintech UI) */}
                <section className="parties-metrics grid grid-cols-2 md:grid-cols-4 gap-2.5">
                    {/* Metric 1: Total Parties */}
                    <div className="bg-[#0f172a]/90 backdrop-blur-md border border-[#1e293b] hover:border-slate-700 rounded-2xl p-3 flex flex-col justify-between shadow-sm transition-all group">
                        <div className="flex items-center justify-between">
                            <span className="text-[10px] font-bold tracking-wider text-slate-400 uppercase">Parties</span>
                            <div className="w-6 h-6 rounded-lg bg-slate-800/70 border border-slate-700/60 flex items-center justify-center text-slate-300">
                                <Users size={12} />
                            </div>
                        </div>
                        <div className="mt-2 flex items-baseline justify-between">
                            <span className="text-lg md:text-xl font-extrabold text-white font-mono leading-none tracking-tight">
                                {stats.count}
                            </span>
                            <span className="text-[10px] text-emerald-400 font-semibold bg-emerald-500/10 px-1.5 py-0.5 rounded border border-emerald-500/20">
                                active
                            </span>
                        </div>
                    </div>

                    {/* Metric 2: DR (Receivables) */}
                    <div className="bg-[#0f172a]/90 backdrop-blur-md border border-[#1e293b] hover:border-sky-500/30 rounded-2xl p-3 flex flex-col justify-between shadow-sm transition-all">
                        <div className="flex items-center justify-between">
                            <span className="text-[10px] font-bold tracking-wider text-sky-400 uppercase flex items-center gap-1.5">
                                <span className="w-1.5 h-1.5 rounded-full bg-sky-400 animate-pulse"></span>
                                DR (To Collect)
                            </span>
                            <div className="w-6 h-6 rounded-lg bg-sky-500/10 border border-sky-500/20 flex items-center justify-center text-sky-400">
                                <ArrowUpRight size={13} />
                            </div>
                        </div>
                        <div className="mt-2 flex items-baseline justify-between">
                            <span className="text-lg md:text-xl font-extrabold text-sky-400 font-mono leading-none tracking-tight">
                                {formatCompact(stats.debit)}
                            </span>
                            <span className="text-[10px] text-slate-400 font-medium">Receivable</span>
                        </div>
                    </div>

                    {/* Metric 3: CR (Payables) */}
                    <div className="bg-[#0f172a]/90 backdrop-blur-md border border-[#1e293b] hover:border-rose-500/30 rounded-2xl p-3 flex flex-col justify-between shadow-sm transition-all">
                        <div className="flex items-center justify-between">
                            <span className="text-[10px] font-bold tracking-wider text-rose-400 uppercase flex items-center gap-1.5">
                                <span className="w-1.5 h-1.5 rounded-full bg-rose-400"></span>
                                CR (To Pay)
                            </span>
                            <div className="w-6 h-6 rounded-lg bg-rose-500/10 border border-rose-500/20 flex items-center justify-center text-rose-400">
                                <CreditCard size={12} />
                            </div>
                        </div>
                        <div className="mt-2 flex items-baseline justify-between">
                            <span className="text-lg md:text-xl font-extrabold text-rose-400 font-mono leading-none tracking-tight">
                                {formatCompact(stats.credit)}
                            </span>
                            <span className="text-[10px] text-slate-400 font-medium">Payable</span>
                        </div>
                    </div>

                    {/* Metric 4: Net Balance */}
                    <div className="bg-gradient-to-br from-[#101b33] to-[#0c1426] border border-cyan-500/30 rounded-2xl p-3 flex flex-col justify-between relative overflow-hidden shadow-sm">
                        <div className="absolute -right-3 -bottom-3 w-12 h-12 bg-cyan-500/10 rounded-full blur-sm pointer-events-none"></div>
                        <div className="flex items-center justify-between">
                            <span className="text-[10px] font-bold tracking-wider text-cyan-300 uppercase">
                                {stats.total >= 0 ? 'Net Surplus (DR)' : 'Net Deficit (CR)'}
                            </span>
                            <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-cyan-500/20 text-cyan-300 border border-cyan-500/30 font-mono">
                                {stats.total >= 0 ? '+DR' : '-CR'}
                            </span>
                        </div>
                        <div className="mt-2 flex items-baseline justify-between">
                            <span className="text-lg md:text-xl font-extrabold text-cyan-300 font-mono leading-none tracking-tight">
                                {formatCompact(stats.total)}
                            </span>
                            <span className="text-[10px] text-cyan-200/80 font-semibold">Overall</span>
                        </div>
                    </div>
                </section>

                {/* Filter Chips & In-Page Search Row */}
                <section className="space-y-2.5">
                    {/* Horizontal Filter Chips Scroller (Stitch Exact Styling) */}
                    <div className="parties-filters flex items-center gap-2 overflow-x-auto no-scrollbar py-0.5 text-xs font-semibold">
                        {groupFilters.map((filter) => {
                            const isActive = selectedGroup === filter.key;
                            return (
                                <button
                                    key={filter.key}
                                    onClick={() => setSelectedGroup(filter.key)}
                                    className={`
                                        px-3.5 py-1.5 rounded-full whitespace-nowrap flex items-center gap-1.5 transition-all text-xs
                                        ${isActive
                                            ? 'bg-gradient-to-r from-cyan-500/20 to-sky-500/20 text-cyan-300 border border-cyan-400/60 shadow-glow-cyan'
                                            : 'bg-[#121c33] text-slate-300 border border-[#203055] hover:border-slate-500 active:bg-[#182645]'
                                        }
                                    `}
                                >
                                    {filter.icon}
                                    <span>{filter.label}</span>
                                    {filter.count !== undefined && (
                                        <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold font-mono ${isActive ? 'bg-cyan-500/30 text-white' : 'bg-slate-800 text-slate-400'}`}>
                                            {filter.count}
                                        </span>
                                    )}
                                </button>
                            );
                        })}
                    </div>
                </section>

                {/* List Header & Sorting Toolbar */}
                <section className="flex items-center justify-between pt-1 text-[11px] text-slate-400 font-medium">
                    <div className="flex items-center gap-1.5">
                        <span>Showing</span>
                        <span className="text-white font-bold font-mono">{filteredLedgers.length}</span>
                        <span>of {groupFilteredLedgers.length} Parties</span>
                    </div>

                    <div className="flex items-center gap-2">
                        <button
                            onClick={() => {
                                if (sortBy === 'name-asc') setSortBy('balance-desc');
                                else if (sortBy === 'balance-desc') setSortBy('balance-asc');
                                else setSortBy('name-asc');
                            }}
                            className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#10192e] border border-[#1f2f53] text-slate-300 hover:text-cyan-300 hover:border-cyan-500/40 transition-colors"
                        >
                            {sortBy === 'balance-desc' && <ArrowDownNarrowWide size={13} className="text-cyan-400" />}
                            {sortBy === 'balance-asc' && <ArrowUpNarrowWide size={13} className="text-cyan-400" />}
                            {sortBy === 'name-asc' && <SlidersHorizontal size={13} className="text-cyan-400" />}
                            <span className="font-semibold text-[10px] uppercase">
                                {sortBy === 'balance-desc' ? 'Bal: High to Low' : sortBy === 'balance-asc' ? 'Bal: Low to High' : 'Name: A-Z'}
                            </span>
                        </button>
                    </div>
                </section>

                {/* Parties Ledger Feed / Cards */}
                {pending.isError && <button onClick={() => pending.refetch()}>Pending parties unavailable · Retry</button>}
                {loading ? (
                    <div role="status" aria-label="Loading party ledger balances" className="space-y-2 py-3">{[0, 1, 2, 3, 4].map(i => <div key={i} className="animate-pulse rounded-xl bg-[var(--surface)] border border-[var(--outline-variant)] p-4"><div className="flex justify-between"><div className="h-4 w-32 rounded bg-[var(--surface-variant)]"/><div className="h-4 w-16 rounded bg-[var(--surface-variant)]"/></div><div className="mt-3 h-3 w-24 rounded bg-[var(--surface-variant)]"/></div>)}</div>
                ) : filteredLedgers.length === 0 ? (
                    <EmptyState
                        icon={<Users size={36} className="text-slate-500" />}
                        title="No Parties Found"
                        description="Try modifying your search or switching group filter."
                    />
                ) : (
                    <div>
                        {/* PC / Large View: Dense Table Rows with Expansion */}
                        <div className="hidden md:block party-table">
                            {/* Table Column Headers */}
                            <div className="grid grid-cols-[1fr_130px_140px_110px_90px] gap-3 px-4 py-2 text-[10px] font-bold text-slate-400 uppercase tracking-wider bg-[#0c1424] border border-[#1a2640] rounded-xl">
                                <div>Party & Details</div>
                                <div className="text-right">Opening Bal</div>
                                <div className="text-right">Current Balance</div>
                                <div className="text-center">Group</div>
                                <div className="text-right">Actions</div>
                            </div>

                            {partyList.visible.map((ledger: any, i: number) => {
                                const bal = formatCurrency(ledger.current_balance);
                                const opBal = formatCurrency(ledger.opening_balance || 0);
                                const transactions = partyTransactions[ledger.name] || [];

                                return (
                                    <div key={ledger.id || i} data-party-index={i} onMouseEnter={() => prepareParty(ledger)} onMouseLeave={cancelHover}
                                        className="party-table-row group bg-[#0f172a]/80 hover:bg-[#142038] border border-[#1b2848] hover:border-cyan-500/40 rounded-xl transition-all cursor-pointer shadow-sm"
                                        onPointerDown={event => {
                                            if (event.pointerType !== 'touch' && !ledger.is_pending_create && !(event.target as HTMLElement).closest('button,a')) {
                                                warmLedger(queryClient, supabase, user?.id, selectedCompany?.id, ledger);
                                            }
                                        }}
                                        onClick={() => {
                                            if (ledger.is_pending_create) {
                                                toast(ledger.pending_status === 'failed'
                                                    ? 'Party sync failed. Check connector logs or retry.'
                                                    : 'Party is queued for Tally sync.');
                                                return;
                                            }
                                            openLedger(ledger);
                                        }}
                                    >
                                        <div className="grid grid-cols-[1fr_130px_140px_110px_90px] gap-3 px-4 py-3 items-center">
                                            <div className="min-w-0">
                                                <div className="flex items-center gap-2">
                                                    <p className="text-xs font-bold text-white group-hover:text-cyan-300 transition-colors truncate">
                                                        {ledger.name || 'Unknown Party'}
                                                    </p>
                                                    {ledger.is_pending_create && (
                                                        <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded uppercase ${ledger.pending_status === 'failed' ? 'bg-rose-500/20 text-rose-400' : 'bg-amber-500/20 text-amber-400'}`}>
                                                            {ledger.pending_status === 'failed' ? 'Sync Failed' : 'Pending Sync'}
                                                        </span>
                                                    )}
                                                    {bal.isSettled && !ledger.is_pending_create && (
                                                        <span className="text-[9px] font-semibold text-emerald-400 flex items-center gap-0.5">
                                                            <CheckCircle2 size={10} /> Settled
                                                        </span>
                                                    )}
                                                </div>
                                                <p className="text-[10px] text-slate-400 truncate mt-0.5">
                                                    {ledger.parent_group?.replace('Sundry ', '') || 'Party'}
                                                    {ledger.gstin && <span className="font-mono text-slate-500 ml-1.5">• {ledger.gstin}</span>}
                                                    {ledger.phone && <span className="text-slate-500 ml-1.5">• 📞 {ledger.phone}</span>}
                                                </p>
                                            </div>

                                            <div className="text-right tabular-nums text-xs font-mono text-slate-400">
                                                {opBal.formatted}
                                            </div>

                                            <div className="flex items-center justify-end gap-1.5">
                                                <span className={`text-xs font-extrabold font-mono tabular-nums ${bal.color}`}>
                                                    {bal.formatted}
                                                </span>
                                                <span className={`text-[9px] font-black px-1.5 py-0.5 rounded font-mono ${bal.badgeBg}`}>
                                                    {bal.suffix}
                                                </span>
                                            </div>

                                            <div className="text-center">
                                                <span className="text-[9px] font-bold text-slate-400 uppercase px-2 py-0.5 bg-[#17233d] border border-[#23355a] rounded-md">
                                                    {ledger.parent_group?.replace('Sundry ', '') || '-'}
                                                </span>
                                            </div>

                                            <div className="flex items-center justify-end gap-1.5">
                                                {ledger.phone && (
                                                    <button
                                                        onClick={(e) => { e.stopPropagation(); sendWhatsAppReminder(ledger); }}
                                                        className="w-7 h-7 rounded-lg bg-[#142038] hover:bg-emerald-600/20 text-slate-400 hover:text-emerald-400 border border-[#223359] flex items-center justify-center transition-colors"
                                                        title="Send WhatsApp Reminder"
                                                    >
                                                        <svg className="w-3.5 h-3.5 fill-current" viewBox="0 0 24 24"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/></svg>
                                                    </button>
                                                )}
                                                <ChevronRight size={15} className="text-slate-500 group-hover:text-cyan-400 group-hover:translate-x-0.5 transition-all" />
                                            </div>
                                        </div>

                                        {/* Hover Transaction Drawer */}
                                        {transactions.length > 0 && (
                                            <div className="hidden group-hover:block border-t border-[#18243e] bg-[#0c1424]/70 px-4 py-2">
                                                <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
                                                    <span className="text-[9px] font-bold text-slate-500 uppercase tracking-wider flex-shrink-0">
                                                        Recent:
                                                    </span>
                                                    {transactions.slice(0, 6).map((v: any, j: number) => {
                                                        const amt = Math.abs(Number(v.grand_total || v.total_amount || 0));
                                                        const isCredit = familyOf(v) === 'Sales' || familyOf(v) === 'Receipt';
                                                        return (
                                                            <div
                                                                key={j}
                                                                onClick={(e) => {
                                                                    e.stopPropagation();
                                                                    const tid = v.id || v.voucher_id;
                                                                    if (tid) navigate(`/invoice/${encodeURIComponent(tid)}`);
                                                                }}
                                                                className="flex items-center gap-1.5 bg-[#142038] hover:bg-[#1b2b4b] border border-[#223359] rounded-lg px-2 py-1 text-[10px] cursor-pointer transition-colors"
                                                            >
                                                                <span className="font-mono text-slate-400">#{v.voucher_number || j + 1}</span>
                                                                <span className={`font-semibold ${familyOf(v) === 'Sales' ? 'text-emerald-400' : familyOf(v) === 'Payment' ? 'text-orange-400' : 'text-blue-400'}`}>
                                                                    {v.voucher_type}
                                                                </span>
                                                                <span className={`font-mono font-bold ${isCredit ? 'text-emerald-400' : 'text-rose-400'}`}>
                                                                    {isCredit ? '+' : '-'}₹{amt.toLocaleString('en-IN')}
                                                                </span>
                                                            </div>
                                                        );
                                                    })}
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                );
                            })}
                        </div>

                        {/* Mobile rows share the page's vertical scroll. */}
                        <div className="md:hidden party-list-group">
                            {partyList.visible.map((ledger: any, index: number) => {
                                        const bal = formatCurrency(ledger.current_balance);
                                        const transactions = partyTransactions[ledger.name] || [];

                                        return (
                                            <div key={ledger.id || index} data-party-index={index} onPointerEnter={e => { if (e.pointerType === "mouse") prepareParty(ledger); }} onPointerLeave={cancelHover} className="party-list-row">
                                                <div
                                                    className={`party-list-card ${bal.isSettled ? 'party-settled' : (ledger.current_balance || 0) >= 0 ? 'party-debit' : 'party-credit'} p-3.5 rounded-2xl bg-[#0f172a] border border-[#1b2848] hover:border-cyan-500/40 transition-all shadow-sm active:scale-[0.99] cursor-pointer`}
                                                    onPointerDown={event => {
                                                        if (event.pointerType !== 'touch' && !ledger.is_pending_create && !(event.target as HTMLElement).closest('button,a')) {
                                                            warmLedger(queryClient, supabase, user?.id, selectedCompany?.id, ledger);
                                                        }
                                                    }}
                                                    onClick={() => {
                                                        if (ledger.is_pending_create) {
                                                            toast(ledger.pending_status === 'failed'
                                                                ? 'Party sync failed. Check connector logs or retry.'
                                                                : 'Party is queued for Tally sync.');
                                                            return;
                                                        }
                                                        openLedger(ledger);
                                                    }}
                                                >
                                                    {/* Top Row: Name and Balance */}
                                                    <div className="flex items-start justify-between gap-2">
                                                        <div className="flex-1 min-w-0">
                                                            <div className="flex items-center gap-1.5">
                                                                <h3 className="text-xs font-bold text-white tracking-tight truncate">
                                                                    {ledger.name || 'Unknown Party'}
                                                                </h3>
                                                                {ledger.is_pending_create && (
                                                                    <span className={`text-[8px] font-bold px-1.5 py-0.5 rounded uppercase shrink-0 ${ledger.pending_status === 'failed' ? 'bg-rose-500/20 text-rose-400' : 'bg-amber-500/20 text-amber-400'}`}>
                                                                        {ledger.pending_status === 'failed' ? 'Failed' : 'Pending'}
                                                                    </span>
                                                                )}
                                                            </div>
                                                            <p className="text-[10px] text-slate-400 mt-0.5 truncate font-normal">
                                                                <span>{ledger.parent_group?.replace('Sundry ', '') || 'Party'}</span>
                                                                {ledger.gstin ? (
                                                                    <span className="font-mono text-slate-500 ml-1.5">
                                                                        • {ledger.gstin}
                                                                    </span>
                                                                ) : (
                                                                    <span className="text-slate-500 ml-1.5">• Unregistered</span>
                                                                )}
                                                            </p>
                                                        </div>

                                                        {/* Financial Amount & DR/CR Indicator */}
                                                        <div className="text-right flex-shrink-0">
                                                            <div className="flex items-center justify-end gap-1.5">
                                                                <span className={`text-sm font-extrabold font-mono tracking-tight ${bal.color}`}>
                                                                    {bal.formatted}
                                                                </span>
                                                                <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold font-mono ${bal.badgeBg}`}>
                                                                    {bal.suffix}
                                                                </span>
                                                            </div>
                                                            <span className="text-[9px] font-semibold text-slate-400 flex items-center justify-end gap-1 mt-0.5">
                                                                {bal.isSettled ? (
                                                                    <span className="text-emerald-400 flex items-center gap-0.5">
                                                                        <CheckCircle2 size={9} /> Settled
                                                                    </span>
                                                                ) : (ledger.current_balance || 0) > 0 ? (
                                                                    <span className="text-sky-300">To Collect</span>
                                                                ) : (
                                                                    <span className="text-rose-300">To Pay</span>
                                                                )}
                                                            </span>
                                                        </div>
                                                    </div>



                                                    {/* Recent Transactions Horizontal Slider Chips */}
                                                    {transactions.length > 0 && (
                                                        <div className="party-bills mt-2 pt-2 border-t border-[#152033] flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                                                            {transactions.slice(0, 6).map((v: any, j: number) => {
                                                                const amt = Math.abs(Number(v.grand_total || v.total_amount || 0));
                                                                const isCredit = familyOf(v) === 'Sales' || familyOf(v) === 'Receipt';
                                                                return (
                                                                    <div
                                                                        key={j}
                                                                        onClick={(e) => {
                                                                            e.stopPropagation();
                                                                            const tid = v.id || v.voucher_id;
                                                                            if (tid) navigate(`/invoice/${encodeURIComponent(tid)}`);
                                                                        }}
                                                                        className="party-bill flex-shrink-0 bg-[#142038] hover:bg-[#1a2948] border border-[#1e2e4c] rounded-lg px-2 py-1 text-[9px] transition-colors"
                                                                    >
                                                                        <div className="flex items-center gap-1">
                                                                            <span className="font-semibold text-slate-400">{v.voucher_type?.slice(0, 4)}</span>
                                                                            <span className={`font-mono font-bold ${isCredit ? 'text-emerald-400' : 'text-rose-400'}`}>
                                                                                {isCredit ? '+' : '-'}₹{amt.toLocaleString('en-IN')}
                                                                            </span>
                                                                        </div>
                                                                    </div>
                                                                );
                                                            })}
                                                        </div>
                                                    )}
                                                </div>
                                            </div>
                                        );
                            })}
                        </div>
                        {partyList.hasMore && <div ref={partyList.sentinelRef}><button type="button" onClick={partyList.loadMore} className="w-full py-3 text-xs text-[var(--text-muted)]">Load more</button></div>}
                    </div>
                )}
            </div>
        </div>
    );
}

