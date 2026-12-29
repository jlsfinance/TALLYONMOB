import DeletePendingInvoice from '@/components/vouchers/DeletePendingInvoice';
import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { syncHistoryApi, supabase } from '@/lib/supabase';
import { RefreshCw, Trash2, CheckCircle, XCircle, Clock, ArrowLeft, AlertTriangle, FileEdit } from 'lucide-react';
import { HeaderPortal } from '@/components/layout/HeaderPortal';
import toast from 'react-hot-toast';

export default function SyncHistoryPage() {
    const navigate = useNavigate();
    const { selectedCompany, user, isPlatformAdmin, deleteCompany } = useAuth() as any;
    const [syncHistory, setSyncHistory] = useState<any[]>([]);
    const [pendingTxns, setPendingTxns] = useState<any[]>([]);
    const [stats, setStats] = useState<any>(null);
    const [loading, setLoading] = useState(true);
    const [activeTab, setActiveTab] = useState<'sync' | 'audit'>('sync');
    const [deleting, setDeleting] = useState<string | null>(null);
    const [showDeleteModal, setShowDeleteModal] = useState(false);
    const [selectedSync, setSelectedSync] = useState<any>(null);
    const [showDeleteAllModal, setShowDeleteAllModal] = useState(false);
    const [syncHistoryUnavailable, setSyncHistoryUnavailable] = useState(false);

    useEffect(() => {
        if (selectedCompany?.id) {
            loadData();
        }
    }, [selectedCompany, activeTab]);

    const loadData = async () => {
        if (activeTab === 'sync' && syncHistoryUnavailable) {
            setSyncHistory([]);
            setStats({
                totalSyncs: 0,
                successCount: 0,
                failedCount: 0,
                totalRecordsSynced: 0,
                lastSync: null
            });
            setLoading(false);
            return;
        }

        setLoading(true);
        try {
            if (activeTab === 'sync') {
                const historyRes = await syncHistoryApi.list(selectedCompany.id);

                const historyError = historyRes?.error as any;
                if (historyError) {
                    const historyMessage = String(historyError?.message || '').toLowerCase();
                    if (historyMessage.includes('sync_history') || historyMessage.includes('404')) {
                        setSyncHistoryUnavailable(true);
                        setSyncHistory([]);
                        setStats({
                            totalSyncs: 0,
                            successCount: 0,
                            failedCount: 0,
                            totalRecordsSynced: 0,
                            lastSync: null
                        });
                        toast.error('sync_history table missing. Run INSFORGE_OPTIONAL_TABLES_ADDITIVE.sql');
                        return;
                    }
                    throw historyError;
                }

                const rows = historyRes?.data || [];
                setSyncHistory(rows);
                setStats({
                    totalSyncs: rows.length,
                    successCount: rows.filter((s: any) => s?.status === 'completed').length,
                    failedCount: rows.filter((s: any) => s?.status === 'failed').length,
                    totalRecordsSynced: rows.reduce((sum: number, s: any) => sum + Number(s?.total_records || 0), 0),
                    lastSync: rows[0] || null
                });
            } else {
                const { data, error } = await supabase
                    .from('pending_transactions')
                    .select('*')
                    .eq('company_id', selectedCompany.id)
                    .order('created_at', { ascending: false });

                if (error) {
                    const message = String(error?.message || '').toLowerCase();
                    if (message.includes('pending_transactions') || message.includes('404')) {
                        setPendingTxns([]);
                        toast.error('pending_transactions table missing. Run INSFORGE_OPTIONAL_TABLES_ADDITIVE.sql');
                        return;
                    }
                    throw error;
                }

                setPendingTxns(data || []);
            }
        } catch (error) {
            console.error('Error loading data:', error);
            toast.error('Failed to load data');
        } finally {
            setLoading(false);
        }
    };

    const confirmDeleteSync = async () => {
        if (!selectedSync) return;

        setDeleting(selectedSync.id);
        setShowDeleteModal(false);

        try {
            const result = await syncHistoryApi.deleteSync(selectedSync.id, selectedCompany.id);
            if (result.success) {
                toast.success(`Sync deleted! ${result.deletedVouchers} vouchers removed.`);
                loadData();
            } else {
                toast.error('Error: ' + result.error);
            }
        } catch (error: any) {
            toast.error('Error deleting sync: ' + error.message);
        }
        setDeleting(null);
        setSelectedSync(null);
    };

    const handleDeleteAllData = async () => {
        setShowDeleteAllModal(false);
        setLoading(true);

        try {
            const result = await deleteCompany(selectedCompany.id);
            if (result.success) {
                toast.success('All data deleted! Re-sync from Windows App.');
                navigate('/select-company',{replace:true});
            } else {
                toast.error('Error: ' + result.error);
            }
        } catch (error: any) {
            toast.error('Error: ' + error.message);
        }
        setLoading(false);
    };

    const formatDate = (dateStr: string) => {
        if (!dateStr) return '-';
        return new Date(dateStr).toLocaleString('en-IN', {
            day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit'
        });
    };

    const getDurationSec = (sync: any) => {
        if (!sync?.completed_at || !sync?.started_at) return null;
        return Math.max(0, Math.round((new Date(sync.completed_at).getTime() - new Date(sync.started_at).getTime()) / 1000));
    };

    const getTxnDisplay = (txn: any) => {
        const isPhoneUpdate = txn.transaction_type === 'LEDGER_PHONE_UPDATE';
        const badgeLabel = isPhoneUpdate ? 'PHONE' : txn.voucher_data?.is_modification ? 'EDIT' : 'NEW';
        const badgeTone = isPhoneUpdate
            ? 'bg-sky-500/10 text-sky-600 dark:text-sky-400 border-sky-500/20'
            : txn.voucher_data?.is_modification
                ? 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/20'
                : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/20';
        const title = isPhoneUpdate
            ? (txn.voucher_data?.ledger_name || txn.voucher_data?.party_name || 'Ledger')
            : (txn.voucher_data?.party_name || txn.voucher_data?.ledger_name || 'Unknown Party');
        const subtitle = isPhoneUpdate
            ? `Phone · ${txn.voucher_data?.phone || '-'}`
            : `${txn.voucher_data?.voucher_type_name || 'Voucher'}${txn.voucher_data?.grand_total != null ? ` · ₹${Number(txn.voucher_data.grand_total).toLocaleString('en-IN')}` : ''}`;
        const statusTone =
            txn.status === 'pending'
                ? 'bg-[var(--warning-bg)] text-[var(--warning)]'
                : txn.status === 'synced'
                    ? 'bg-[var(--success-bg)] text-[var(--success)]'
                    : 'bg-[var(--error-bg)] text-[var(--error)]';
        return { badgeLabel, badgeTone, title, subtitle, statusTone };
    };

    if (!selectedCompany) return null;

    return (
        <div className="sync-status-page space-y-3 md:space-y-5 max-w-6xl mx-auto">
            <HeaderPortal type="title">
                <div className="flex items-center gap-2 md:gap-3 min-w-0">
                    <button
                        type="button"
                        onClick={() => navigate(-1)}
                        aria-label="Go back"
                        className="sync-status-back-btn p-1.5 rounded-lg bg-[var(--surface-container)] border border-[var(--border)] text-[var(--on-surface-variant)] hover:text-[var(--primary)] transition-colors shrink-0"
                    >
                        <ArrowLeft size={16} />
                    </button>
                    <div className="min-w-0">
                        <h1 className="text-sm md:text-lg font-bold text-[var(--on-surface)] truncate leading-tight">Sync Status</h1>
                        <p className="hidden md:block text-[10px] font-bold text-[var(--text-muted)] uppercase tracking-widest mt-0.5 truncate">{selectedCompany.name}</p>
                    </div>
                </div>
            </HeaderPortal>

            <HeaderPortal type="actions">
                <div className="flex items-center gap-1.5 shrink-0">
                    <button
                        type="button"
                        onClick={loadData}
                        disabled={loading || !!deleting}
                        aria-label="Refresh sync status"
                        className="sync-status-refresh-btn p-2 rounded-xl bg-[var(--surface-container)] border border-[var(--border)] text-[var(--on-surface-variant)] hover:text-[var(--primary)] transition-colors disabled:opacity-50"
                    >
                        <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
                    </button>
                    <button
                        type="button"
                        disabled={loading || (!isPlatformAdmin && (!user?.id || selectedCompany.owner_id!==user.id))}
                        onClick={() => setShowDeleteAllModal(true)}
                        className="sync-status-reset-btn px-2.5 sm:px-3 py-1.5 bg-red-500/10 text-red-600 dark:text-red-400 border border-red-500/20 text-[11px] font-bold rounded-full md:rounded-xl hover:bg-red-500 hover:text-white transition-colors flex items-center gap-1.5 whitespace-nowrap"
                    >
                        <Trash2 size={13} />
                        <span className="sm:hidden">Reset</span>
                        <span className="hidden sm:inline">Reset Data</span>
                    </button>
                </div>
            </HeaderPortal>

            {/* Tab Switcher */}
            <div className="grid grid-cols-2 w-full md:w-fit p-1 rounded-xl bg-[var(--surface-container)] border border-[var(--border)] gap-1">
                <button
                    type="button"
                    onClick={() => setActiveTab('sync')}
                    className={`px-3 py-2 rounded-lg text-xs sm:text-sm transition-all flex items-center justify-center gap-1.5 whitespace-nowrap ${
                        activeTab === 'sync'
                            ? 'bg-[var(--surface)] text-[var(--primary)] font-semibold shadow-sm border border-[var(--border)]'
                            : 'text-[var(--text-muted)] font-medium hover:text-[var(--on-surface)]'
                    }`}
                >
                    <RefreshCw size={14} /> Sync History
                </button>
                <button
                    type="button"
                    onClick={() => setActiveTab('audit')}
                    className={`px-3 py-2 rounded-lg text-xs sm:text-sm transition-all flex items-center justify-center gap-1.5 whitespace-nowrap ${
                        activeTab === 'audit'
                            ? 'bg-[var(--surface)] text-[var(--primary)] font-semibold shadow-sm border border-[var(--border)]'
                            : 'text-[var(--text-muted)] font-medium hover:text-[var(--on-surface)]'
                    }`}
                >
                    <FileEdit size={14} /> Web Audit Log
                </button>
            </div>

            {activeTab === 'sync' ? (
                <>
                    {/* Compact Unified Stats Tile */}
                    {stats && (
                        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] overflow-hidden">
                            <div className="grid grid-cols-2 md:grid-cols-4">
                                <div className="p-3 md:p-4 min-w-0 border-r border-b md:border-b-0 border-[var(--border)]">
                                    <div className="flex items-center justify-between gap-1 text-[11px] font-medium text-[var(--text-muted)]">
                                        <span>Total Syncs</span>
                                        <RefreshCw size={14} className="text-[var(--primary)] shrink-0" />
                                    </div>
                                    <p className="text-lg md:text-2xl font-bold tabular-nums text-[var(--on-surface)] mt-1">
                                        {Number(stats.totalSyncs || 0).toLocaleString('en-IN')}
                                    </p>
                                </div>
                                <div className="p-3 md:p-4 min-w-0 border-b md:border-b-0 md:border-r border-[var(--border)]">
                                    <div className="flex items-center justify-between gap-1 text-[11px] font-medium text-[var(--text-muted)]">
                                        <span>Successful</span>
                                        <CheckCircle size={14} className="text-[var(--success)] shrink-0" />
                                    </div>
                                    <p className="text-lg md:text-2xl font-bold tabular-nums text-[var(--success)] mt-1">
                                        {Number(stats.successCount || 0).toLocaleString('en-IN')}
                                    </p>
                                </div>
                                <div className="p-3 md:p-4 min-w-0 border-r border-[var(--border)]">
                                    <div className="flex items-center justify-between gap-1 text-[11px] font-medium text-[var(--text-muted)]">
                                        <span>Failed</span>
                                        <XCircle size={14} className={stats.failedCount > 0 ? 'text-[var(--error)] shrink-0' : 'text-[var(--text-muted)] shrink-0'} />
                                    </div>
                                    <p className={`text-lg md:text-2xl font-bold tabular-nums mt-1 ${stats.failedCount > 0 ? 'text-[var(--error)]' : 'text-[var(--on-surface)]'}`}>
                                        {Number(stats.failedCount || 0).toLocaleString('en-IN')}
                                    </p>
                                </div>
                                <div className="p-3 md:p-4 min-w-0">
                                    <div className="flex items-center justify-between gap-1 text-[11px] font-medium text-[var(--text-muted)]">
                                        <span>Records Synced</span>
                                        <RefreshCw size={14} className="text-[var(--primary)] shrink-0" />
                                    </div>
                                    <p className="text-lg md:text-2xl font-bold tabular-nums text-[var(--on-surface)] mt-1">
                                        {Number(stats.totalRecordsSynced || 0).toLocaleString('en-IN')}
                                    </p>
                                </div>
                            </div>
                            {stats.lastSync?.started_at && (
                                <div className="px-3 md:px-4 py-2 bg-[var(--surface-container)] border-t border-[var(--border)] flex items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
                                    <span className="truncate">
                                        Last sync: <strong className="font-semibold text-[var(--on-surface)]">{formatDate(stats.lastSync.started_at)}</strong>
                                    </span>
                                    <span
                                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase shrink-0 ${
                                            stats.lastSync.status === 'completed'
                                                ? 'bg-[var(--success-bg)] text-[var(--success)]'
                                                : 'bg-[var(--error-bg)] text-[var(--error)]'
                                        }`}
                                    >
                                        {stats.lastSync.status || 'unknown'}
                                    </span>
                                </div>
                            )}
                        </div>
                    )}

                    {/* Sync History List / Table */}
                    <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] overflow-hidden">
                        <div className="px-4 md:px-6 py-3 md:py-4 border-b border-[var(--border)] bg-[var(--surface-container)]">
                            <h2 className="text-sm md:text-base font-semibold text-[var(--on-surface)]">Incoming Syncs (from Tally)</h2>
                            <p className="text-xs text-[var(--text-muted)]">History of data pushed from Tally Desktop App</p>
                        </div>

                        {loading ? (
                            <div className="flex flex-col items-center justify-center py-14">
                                <div className="w-7 h-7 border-2 border-[var(--primary)] border-t-transparent rounded-full animate-spin mb-3" />
                                <p className="text-xs text-[var(--text-muted)]">Loading sync history...</p>
                            </div>
                        ) : syncHistory.length === 0 ? (
                            <div className="text-center py-14 px-4 text-[var(--text-muted)]">
                                <RefreshCw size={40} className="mx-auto mb-3 opacity-35" />
                                <p className="text-sm font-medium text-[var(--on-surface)]">No sync history found</p>
                                <p className="text-xs mt-1">Data batches synced from your Windows connector will appear here.</p>
                            </div>
                        ) : (
                            <>
                                {/* Mobile Cards */}
                                <div className="md:hidden divide-y divide-[var(--border)]">
                                    {syncHistory.map((sync: any) => {
                                        const durationSec = getDurationSec(sync);
                                        const isCompleted = sync.status === 'completed';
                                        return (
                                            <div key={sync.id} className="p-3.5">
                                                <div className="flex items-start justify-between gap-2">
                                                    <div className="min-w-0">
                                                        <p className="text-xs font-semibold text-[var(--on-surface)]">{formatDate(sync.started_at)}</p>
                                                        {durationSec !== null && (
                                                            <p className="text-[11px] text-[var(--text-muted)] flex items-center gap-1 mt-0.5">
                                                                <Clock size={10} />
                                                                {durationSec}s
                                                            </p>
                                                        )}
                                                    </div>
                                                    <span
                                                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase shrink-0 ${
                                                            isCompleted
                                                                ? 'bg-[var(--success-bg)] text-[var(--success)]'
                                                                : 'bg-[var(--error-bg)] text-[var(--error)]'
                                                        }`}
                                                    >
                                                        {sync.status}
                                                    </span>
                                                </div>
                                                <div className="flex items-center justify-between gap-2 mt-2.5">
                                                    <span className="px-2 py-0.5 rounded-md text-[10px] font-bold uppercase bg-[var(--surface-container)] border border-[var(--border)] text-[var(--on-surface-variant)]">
                                                        {sync.sync_type || 'sync'}
                                                    </span>
                                                    <div className="flex items-center gap-3 text-xs text-[var(--text-muted)] tabular-nums">
                                                        <span>Vch <strong className="text-[var(--on-surface)] font-semibold">{sync.vouchers_synced ?? 0}</strong></span>
                                                        <span>Ldg <strong className="text-[var(--on-surface)] font-semibold">{sync.ledgers_synced ?? 0}</strong></span>
                                                        <span>Total <strong className="text-[var(--on-surface)] font-bold">{sync.total_records ?? 0}</strong></span>
                                                    </div>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>

                                {/* Desktop Table */}
                                <div className="hidden md:block overflow-x-auto">
                                    <table className="w-full">
                                        <thead className="bg-[var(--surface-container)] text-left text-xs text-[var(--text-muted)] uppercase tracking-wider border-b border-[var(--border)]">
                                            <tr>
                                                <th className="px-6 py-3.5">Date/Time</th>
                                                <th className="px-6 py-3.5">Type</th>
                                                <th className="px-6 py-3.5">Status</th>
                                                <th className="px-6 py-3.5 text-right">Vouchers</th>
                                                <th className="px-6 py-3.5 text-right">Ledgers</th>
                                                <th className="px-6 py-3.5 text-right">Total</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-[var(--border)]">
                                            {syncHistory.map((sync: any) => {
                                                const durationSec = getDurationSec(sync);
                                                const isCompleted = sync.status === 'completed';
                                                return (
                                                    <tr key={sync.id} className="hover:bg-[var(--surface-hover)] transition-colors">
                                                        <td className="px-6 py-4">
                                                            <p className="font-medium text-sm text-[var(--on-surface)]">{formatDate(sync.started_at)}</p>
                                                            {durationSec !== null && (
                                                                <p className="text-xs text-[var(--text-muted)] flex items-center gap-1 mt-0.5">
                                                                    <Clock size={10} />
                                                                    {durationSec}s
                                                                </p>
                                                            )}
                                                        </td>
                                                        <td className="px-6 py-4">
                                                            <span className="px-2 py-1 rounded-lg text-xs font-bold bg-[var(--surface-container)] text-[var(--on-surface-variant)] border border-[var(--border)] uppercase">
                                                                {sync.sync_type || 'sync'}
                                                            </span>
                                                        </td>
                                                        <td className="px-6 py-4">
                                                            <span
                                                                className={`px-2 py-1 rounded-full text-xs font-bold ${
                                                                    isCompleted
                                                                        ? 'bg-[var(--success-bg)] text-[var(--success)]'
                                                                        : 'bg-[var(--error-bg)] text-[var(--error)]'
                                                                }`}
                                                            >
                                                                {sync.status}
                                                            </span>
                                                        </td>
                                                        <td className="px-6 py-4 text-right tabular-nums text-sm text-[var(--on-surface-variant)]">{sync.vouchers_synced ?? 0}</td>
                                                        <td className="px-6 py-4 text-right tabular-nums text-sm text-[var(--on-surface-variant)]">{sync.ledgers_synced ?? 0}</td>
                                                        <td className="px-6 py-4 text-right tabular-nums text-sm text-[var(--on-surface)] font-bold">{sync.total_records ?? 0}</td>
                                                    </tr>
                                                );
                                            })}
                                        </tbody>
                                    </table>
                                </div>
                            </>
                        )}
                    </div>
                </>
            ) : (
                <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] overflow-hidden">
                    <div className="px-4 md:px-6 py-3 md:py-4 border-b border-[var(--border)] bg-[var(--surface-container)]">
                        <h2 className="text-sm md:text-base font-semibold text-[var(--on-surface)]">Web Audit Log (Pending Push)</h2>
                        <p className="text-xs text-[var(--text-muted)]">Edits made on Web Dashboard waiting to sync to Tally</p>
                    </div>

                    {loading ? (
                        <div className="flex flex-col items-center justify-center py-14">
                            <div className="w-7 h-7 border-2 border-[var(--primary)] border-t-transparent rounded-full animate-spin mb-3" />
                            <p className="text-xs text-[var(--text-muted)]">Loading Log...</p>
                        </div>
                    ) : pendingTxns.length === 0 ? (
                        <div className="text-center py-14 px-4 text-[var(--text-muted)]">
                            <FileEdit size={40} className="mx-auto mb-3 opacity-35" />
                            <p className="text-sm font-medium text-[var(--on-surface)]">No pending edits found</p>
                            <p className="text-xs mt-1">Edits made here appear until Tally syncs them.</p>
                        </div>
                    ) : (
                        <>
                            {/* Mobile Cards */}
                            <div className="md:hidden divide-y divide-[var(--border)]">
                                {pendingTxns.map((txn: any) => {
                                    const { badgeLabel, badgeTone, title, subtitle, statusTone } = getTxnDisplay(txn);
                                    return (
                                        <div key={txn.id} className="p-3.5">
                                            <div className="flex items-center justify-between gap-2">
                                                <div className="flex items-center gap-1.5 min-w-0">
                                                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider border shrink-0 ${badgeTone}`}>
                                                        {badgeLabel}
                                                    </span>
                                                    <span className="text-[10px] font-bold text-[var(--text-muted)] uppercase truncate">
                                                        {txn.transaction_type?.replace(/_/g, ' ')}
                                                    </span>
                                                </div>
                                                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold flex items-center gap-1 shrink-0 ${statusTone}`}>
                                                    {txn.status === 'pending' && <Clock size={11} />}
                                                    {txn.status === 'synced' && <CheckCircle size={11} />}
                                                    {txn.status === 'failed' && <XCircle size={11} />}
                                                    {txn.status?.toUpperCase()}
                                                </span>
                                            </div>
                                            <div className="mt-2">
                                                <p className="text-[13px] font-semibold text-[var(--on-surface)] break-words">{title}</p>
                                                <p className="text-xs text-[var(--text-muted)] mt-0.5 break-words">{subtitle}</p>
                                                {txn.voucher_data?.original_voucher_number && (
                                                    <p className="text-[10px] text-[var(--text-muted)] mt-0.5">Ref: #{txn.voucher_data.original_voucher_number}</p>
                                                )}
                                            </div>
                                            <div className="mt-2 flex items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
                                                <span>{formatDate(txn.created_at)}</span>
                                                <span className="font-mono">#{txn.id?.slice(0, 8)}</span>
                                            </div>
                                            <DeletePendingInvoice row={txn} refresh={loadData} />
                                            {txn.error_message && (
                                                <div className="mt-2 p-2 rounded-lg bg-[var(--error-bg)] text-[var(--error)] text-[11px] break-words">
                                                    {txn.error_message}
                                                </div>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>

                            {/* Desktop Table */}
                            <div className="hidden md:block overflow-x-auto">
                                <table className="w-full">
                                    <thead className="bg-[var(--surface-container)] text-left text-xs text-[var(--text-muted)] uppercase tracking-wider border-b border-[var(--border)]">
                                        <tr>
                                            <th className="px-6 py-3.5">Date</th>
                                            <th className="px-6 py-3.5">Action</th>
                                            <th className="px-6 py-3.5">Details</th>
                                            <th className="px-6 py-3.5">Sync Status</th>
                                            <th className="px-6 py-3.5">Error/Reason</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-[var(--border)]">
                                        {pendingTxns.map((txn: any) => {
                                            const { badgeLabel, badgeTone, title, subtitle, statusTone } = getTxnDisplay(txn);
                                            return (
                                                <tr key={txn.id} className="hover:bg-[var(--surface-hover)] transition-colors">
                                                    <td className="px-6 py-4">
                                                        <p className="font-medium text-sm text-[var(--on-surface)]">{formatDate(txn.created_at)}</p>
                                                        <p className="text-xs text-[var(--text-muted)] font-mono mt-0.5">{txn.id?.slice(0, 8)}...</p>
                                                    </td>
                                                    <td className="px-6 py-4">
                                                        <div className="flex flex-col gap-1">
                                                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-widest border w-fit ${badgeTone}`}>
                                                                {badgeLabel}
                                                            </span>
                                                            <span className="text-[10px] font-bold text-[var(--text-muted)] uppercase tracking-tighter">
                                                                {txn.transaction_type?.replace(/_/g, ' ')}
                                                            </span>
                                                        </div>
                                                    </td>
                                                    <td className="px-6 py-4">
                                                        <div className="text-sm">
                                                            <p className="font-semibold text-[var(--on-surface)]">{title}</p>
                                                            <p className="text-xs text-[var(--text-muted)]">{subtitle}</p>
                                                            {txn.voucher_data?.original_voucher_number && (
                                                                <p className="text-[10px] text-[var(--text-muted)] mt-0.5">Ref: #{txn.voucher_data.original_voucher_number}</p>
                                                            )}
                                                        </div>
                                                    </td>
                                                    <td className="px-6 py-4">
                                                        <span className={`px-2.5 py-1 rounded-full text-xs font-bold flex items-center gap-1 w-fit ${statusTone}`}>
                                                            {txn.status === 'pending' && <Clock size={12} />}
                                                            {txn.status === 'synced' && <CheckCircle size={12} />}
                                                            {txn.status === 'failed' && <XCircle size={12} />}
                                                            {txn.status?.toUpperCase()}
                                                        </span>
                                                        <DeletePendingInvoice row={txn} refresh={loadData} />
                                                    </td>
                                                    <td className="px-6 py-4">
                                                        {txn.error_message ? (
                                                            <p className="text-xs text-[var(--error)] max-w-[220px] break-words">{txn.error_message}</p>
                                                        ) : (
                                                            <span className="text-[var(--text-muted)]">-</span>
                                                        )}
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        </>
                    )}
                </div>
            )}

            {/* Delete Single Sync Modal */}
            {showDeleteModal && selectedSync && (
                <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
                    <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl md:rounded-3xl p-5 md:p-6 max-w-md w-full text-[var(--on-surface)] shadow-xl">
                        <h3 className="text-lg font-bold mb-2">Delete This Sync?</h3>
                        <p className="text-sm text-[var(--text-muted)] mb-4">
                            This will delete <strong className="text-[var(--on-surface)]">{selectedSync.vouchers_synced || 0} vouchers</strong> from this sync batch.
                        </p>
                        <div className="bg-[var(--warning-bg)] rounded-xl p-3 mb-4 flex items-start gap-2">
                            <AlertTriangle size={16} className="text-[var(--warning)] shrink-0 mt-0.5" />
                            <p className="text-xs sm:text-sm text-[var(--warning)]">This action cannot be undone. Re-sync to recover data.</p>
                        </div>
                        <div className="flex gap-3">
                            <button
                                type="button"
                                onClick={() => setShowDeleteModal(false)}
                                className="flex-1 px-4 py-2.5 text-sm font-semibold bg-[var(--surface-container)] border border-[var(--border)] rounded-xl text-[var(--on-surface)] hover:bg-[var(--surface-hover)] transition-colors"
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                onClick={confirmDeleteSync}
                                className="flex-1 px-4 py-2.5 text-sm font-semibold bg-red-600 text-white rounded-xl hover:bg-red-700 transition-colors"
                            >
                                Delete Sync
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Delete All Modal */}
            {showDeleteAllModal && (
                <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
                    <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl md:rounded-3xl p-5 md:p-6 max-w-md w-full text-[var(--on-surface)] shadow-xl">
                        <h3 className="text-lg font-bold text-[var(--error)] mb-2 flex items-center gap-2">
                            <AlertTriangle size={20} />
                            Delete company from Syncora?
                        </h3>
                        <p className="text-sm text-[var(--text-muted)] mb-3">
                            This will permanently delete <strong className="text-[var(--on-surface)]">ALL</strong> data for <strong className="text-[var(--on-surface)]">{selectedCompany.name}</strong>:
                        </p>
                        <ul className="list-disc pl-5 text-sm text-[var(--text-muted)] mb-4 space-y-1">
                            <li>All vouchers</li>
                            <li>All sales &amp; purchases</li>
                            <li>All ledgers</li>
                            <li>All stock items</li>
                            <li>All sync history</li>
                        </ul>
                        <div className="bg-[var(--error-bg)] rounded-xl p-3 mb-4">
                            <p className="text-xs sm:text-sm text-[var(--error)]">Run &ldquo;Sync Now&rdquo; in Windows App to re-sync everything after deleting.</p>
                        </div>
                        <div className="flex gap-3">
                            <button
                                type="button"
                                onClick={() => setShowDeleteAllModal(false)}
                                className="flex-1 px-4 py-2.5 text-sm font-semibold bg-[var(--surface-container)] border border-[var(--border)] rounded-xl text-[var(--on-surface)] hover:bg-[var(--surface-hover)] transition-colors"
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                onClick={handleDeleteAllData}
                                className="flex-1 px-4 py-2.5 text-sm font-semibold bg-red-600 text-white rounded-xl hover:bg-red-700 transition-colors"
                            >
                                Delete Everything
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
