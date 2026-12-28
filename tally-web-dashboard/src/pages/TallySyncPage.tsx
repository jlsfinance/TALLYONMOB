import DeletePendingInvoice from '@/components/vouchers/DeletePendingInvoice';
import { useState, useEffect, useCallback } from 'react';
import {canCorrectSale,invoiceItems,saleIssue} from '@/lib/saleChecks.mjs';
import { useNavigate } from 'react-router-dom';
import { format } from 'date-fns';
import toast from 'react-hot-toast';
import {
    RefreshCw,
    Loader2, Database, Users, Package,
    Clock, ShieldCheck, ArrowDownCircle, ArrowUpCircle,
    Check, FileText, ChevronRight, MonitorDown
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { APP_INFO } from '@/config/appInfo';
import { HeaderPortal } from '@/components/layout/HeaderPortal';
import './InsightsSyncPages.css';
import { supabase } from '@/lib/insforge';

function formatCurrency(amount: number) {
    return new Intl.NumberFormat('en-IN', {
        style: 'currency', currency: 'INR', maximumFractionDigits: 0
    }).format(Math.abs(amount) || 0);
}

export default function TallySyncPage() {
    const { selectedCompany, can } = useAuth() as any;
    const navigate = useNavigate();

    // Tabs: 'tally-to-web' (Pull) vs 'web-to-tally' (Push)
    const [activeTab, setActiveTab] = useState<'tally-to-web' | 'web-to-tally'>('tally-to-web');

    // Web to Tally Push states
    const [queue, setQueue] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);

    // Tally to Web Pull states
    const [tallyToWebSyncing, setTallyToWebSyncing] = useState(false);
    const [stats, setStats] = useState({
        vouchers: 0,
        ledgers: 0,
        stockItems: 0,
        lastSync: null as string | null
    });
    const [syncHistory, setSyncHistory] = useState<any[]>([]);

    const loadTallyToWebData = useCallback(async () => {
        if (!selectedCompany?.id) return;
        try {
            const [vouchersRes, ledgersRes, stockRes, historyRes] = await Promise.all([
                supabase.from('vouchers').select('*', { count: 'exact', head: true }).eq('company_id', selectedCompany.id).eq('is_deleted', false),
                supabase.from('ledgers').select('*', { count: 'exact', head: true }).eq('company_id', selectedCompany.id).eq('is_deleted', false),
                supabase.from('stock_items').select('*', { count: 'exact', head: true }).eq('company_id', selectedCompany.id).eq('is_deleted', false),
                supabase.from('sync_history').select('*').eq('company_id', selectedCompany.id).order('started_at', { ascending: false }).limit(15)
            ]);

            const error = vouchersRes.error || ledgersRes.error || stockRes.error || historyRes.error;
            if (error) throw error;
            const lastCompleted = historyRes.data?.find(row => row.status === 'completed');
            setStats({
                vouchers: vouchersRes.count || 0,
                ledgers: ledgersRes.count || 0,
                stockItems: stockRes.count || 0,
                lastSync: lastCompleted?.completed_at || selectedCompany.last_sync_at || null
            });
            setSyncHistory(historyRes.data || []);
        } catch (err) {
            console.error('Error loading Tally to Web data:', err);
        }
    }, [selectedCompany?.id]);

    const loadWebVouchers = useCallback(async () => {
        if (!selectedCompany?.id) return;
        setLoading(true);
        try {
            // Web/mobile-created vouchers are queued here for the PC agent; nothing from Tally import lands here.
            const { data, error } = await supabase
                .from('pending_transactions')
                .select('id, company_id, transaction_type, status, error_message, tally_voucher_number, created_at, updated_at, synced_at, voucher_data')
                .eq('company_id', selectedCompany.id)
                .order('created_at', { ascending: false })
                .limit(200);
            if (error) throw error;
            setQueue(data || []);
        } catch (err) {
            console.error('Load error:', err);
        } finally {
            setLoading(false);
        }
    }, [selectedCompany?.id]);

    useEffect(() => {
        if (selectedCompany?.id) {
            loadWebVouchers();
            loadTallyToWebData();
        }
    }, [selectedCompany?.id, loadWebVouchers, loadTallyToWebData]);

    const pendingCount = queue.filter(t => t.status === 'pending').length;
    const syncedCount = queue.filter(t => t.status === 'synced').length;
    const failedCount = queue.filter(t => t.status === 'failed').length;

    const handleTallyToWebSync = async () => {
        setTallyToWebSyncing(true);
        toast.loading('Refreshing cloud records...', { id: 'tally-pull-sync' });
        try {
            await Promise.all([loadTallyToWebData(), loadWebVouchers()]);
            toast.success('Refresh requested.', { id: 'tally-pull-sync' });
        } catch (err: any) {
            toast.error('Sync error: ' + (err.message || 'Unknown error'), { id: 'tally-pull-sync' });
        } finally {
            setTallyToWebSyncing(false);
        }
    };

    const retryTransaction = async (t: any) => {
        if (!selectedCompany?.id || !window.confirm('Check this voucher in Tally first. Retry only if the original request did not apply. Requeue this voucher?')) return;
        const { data, error } = await supabase
            .from('pending_transactions')
            .update({ status: 'pending', error_message: null })
            .eq('id', t.id).eq('company_id', selectedCompany.id).eq('status', 'failed')
            .select('id').maybeSingle();
        if (error || !data) {
            toast.error(error?.message || 'Voucher status changed. Refresh and try again.');
        } else {
            toast.success('Queued again for Tally push');
            loadWebVouchers();
        }
    };

    return (
        <div className="sync-hub bg-[#0B1118] text-slate-100 pb-24 px-3 sm:px-6 pt-3 sm:pt-6 space-y-4 max-w-6xl mx-auto font-sans">
            <HeaderPortal type="title"><h1 className="insights-page-title">Tally Sync Hub</h1></HeaderPortal>
            {/* Top Bar Header */}
            <div className="sync-intro flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#121B24] border border-[#1E2B38] rounded-2xl p-4 shadow-sm">
                <div>
                    <div className="flex items-center gap-2.5">
                        <span className="sync-overview-label">SYNC OVERVIEW</span>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#00E599]/10 text-[#00E599] border border-[#00E599]/25 flex items-center gap-1.5">
                            <span className="w-1.5 h-1.5 rounded-full bg-[#00E599] animate-pulse"></span>
                            Sync overview
                        </span>
                    </div>
                    <p className="text-xs text-slate-400 mt-1">
                        Bi-directional real-time data sync between Tally Prime &amp; Mobile Web
                    </p>
                </div>

                <div className="flex items-center gap-2 self-start sm:self-auto">
                    <button
                        onClick={activeTab === 'tally-to-web' ? handleTallyToWebSync : loadWebVouchers}
                        disabled={tallyToWebSyncing}
                        className="px-3.5 py-2 rounded-xl bg-[#16202C] hover:bg-[#1C2A3A] border border-[#22334C] text-slate-200 text-xs font-bold flex items-center gap-2 active:scale-95 transition-all cursor-pointer shadow-xs"
                    >
                        <RefreshCw size={14} className={loading || tallyToWebSyncing ? 'animate-spin text-[#00E599]' : ''} />
                        <span>Refresh Data</span>
                    </button>
                </div>
            </div>

            {/* High-Contrast Segmented Tabs */}
            <div className="sync-direction-tabs bg-[#121B24] p-1.5 rounded-2xl border border-[#1E2B38] grid grid-cols-2 gap-1.5 shadow-sm">
                <button
                    onClick={() => setActiveTab('tally-to-web')}
                    className={`flex items-center justify-center gap-2 py-3 px-3 rounded-xl font-bold text-xs sm:text-sm transition-all cursor-pointer ${
                        activeTab === 'tally-to-web'
                            ? 'bg-[#1C2938] text-[#00E599] shadow-md border border-[#00E599]/30'
                            : 'text-slate-400 hover:text-slate-200 hover:bg-[#16202C]/60'
                    }`}
                >
                    <ArrowDownCircle size={17} className={activeTab === 'tally-to-web' ? 'text-[#00E599]' : 'text-slate-400'} />
                    <div className="text-left">
                        <div className="leading-tight font-black">Tally to Web</div>
                        <div className="text-[10px] opacity-75 font-medium hidden sm:block">Pull Ledgers &amp; Vouchers to Cloud</div>
                    </div>
                </button>

                <button
                    onClick={() => setActiveTab('web-to-tally')}
                    className={`flex items-center justify-center gap-2 py-3 px-3 rounded-xl font-bold text-xs sm:text-sm transition-all cursor-pointer ${
                        activeTab === 'web-to-tally'
                            ? 'bg-[#1C2938] text-[#00E599] shadow-md border border-[#00E599]/30'
                            : 'text-slate-400 hover:text-slate-200 hover:bg-[#16202C]/60'
                    }`}
                >
                    <ArrowUpCircle size={17} className={activeTab === 'web-to-tally' ? 'text-[#00E599]' : 'text-slate-400'} />
                    <div className="text-left flex items-center gap-1.5">
                        <div>
                            <div className="leading-tight font-black">Web to Tally (Push)</div>
                            <div className="text-[10px] opacity-75 font-medium hidden sm:block">Push created invoices to Tally</div>
                        </div>
                        {queue.length > 0 && (
                            <span className="w-5 h-5 rounded-full bg-[#00E599]/20 text-[#00E599] border border-[#00E599]/40 text-[10px] font-black flex items-center justify-center ml-1">
                                {queue.length}
                            </span>
                        )}
                    </div>
                </button>
            </div>

            {/* ========================================================================= */}
            {/* TAB 1: TALLY TO WEB (PULL)                                                */}
            {/* ========================================================================= */}
            {activeTab === 'tally-to-web' && (
                <div className="space-y-4 animate-fade-in">
                    {/* Live Sync Hero Card */}
                    <div className="sync-company-card bg-gradient-to-br from-[#121B24] via-[#121B24] to-[#14262E] border border-[#1E2B38] rounded-2xl p-4 sm:p-5 shadow-sm">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                            <div className="space-y-1">
                                <span className="text-[10px] font-black tracking-widest text-[#00E599] uppercase">
                                    CLOUD DATA REPOSITORY
                                </span>
                                <h2 className="text-lg sm:text-xl font-black text-white">
                                    {selectedCompany?.name || 'Selected Company'}
                                </h2>
                                <p className="text-xs text-slate-400 flex items-center gap-1.5">
                                    <Clock size={13} className="text-slate-400" />
                                    Last synced: {stats.lastSync ? format(new Date(stats.lastSync), 'dd MMM yyyy, hh:mm a') : 'Not available'}
                                </p>
                            </div>

                            <button
                                onClick={handleTallyToWebSync}
                                disabled={tallyToWebSyncing}
                                className="px-5 py-2.5 rounded-xl bg-[#00E599] hover:bg-[#00c985] text-[#0B1118] font-black text-xs sm:text-sm flex items-center justify-center gap-2 active:scale-95 transition-all shadow-md cursor-pointer disabled:opacity-50"
                            >
                                <RefreshCw size={15} className={tallyToWebSyncing ? 'animate-spin' : ''} />
                                <span>{tallyToWebSyncing ? 'Refreshing...' : 'Refresh Data'}</span>
                            </button>
                        </div>

                        {/* Module Counts Grid */}
                        <div className="sync-counts grid grid-cols-3 gap-2.5 sm:gap-4 mt-5 pt-4 border-t border-[#1E2B38]">
                            <div className="bg-[#0B1118]/70 border border-[#1E2B38] rounded-xl p-3 text-center">
                                <Database size={16} className="text-[#00E599] mx-auto mb-1 opacity-80" />
                                <div className="text-lg sm:text-2xl font-black text-white tracking-tight">
                                    {stats.vouchers.toLocaleString()}
                                </div>
                                <div className="text-[10px] font-bold text-slate-400 uppercase mt-0.5">Vouchers</div>
                            </div>

                            <div className="bg-[#0B1118]/70 border border-[#1E2B38] rounded-xl p-3 text-center">
                                <Users size={16} className="text-cyan-400 mx-auto mb-1 opacity-80" />
                                <div className="text-lg sm:text-2xl font-black text-white tracking-tight">
                                    {stats.ledgers.toLocaleString()}
                                </div>
                                <div className="text-[10px] font-bold text-slate-400 uppercase mt-0.5">Parties</div>
                            </div>

                            <div className="bg-[#0B1118]/70 border border-[#1E2B38] rounded-xl p-3 text-center">
                                <Package size={16} className="text-amber-400 mx-auto mb-1 opacity-80" />
                                <div className="text-lg sm:text-2xl font-black text-white tracking-tight">
                                    {stats.stockItems.toLocaleString()}
                                </div>
                                <div className="text-[10px] font-bold text-slate-400 uppercase mt-0.5">Items</div>
                            </div>
                        </div>
                    </div>

                    {/* Desktop Sync Agent Info Card */}
                    <div className="bg-[#121B24] border border-[#1E2B38] rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-sm">
                        <div className="flex items-start gap-3">
                            <div className="w-10 h-10 rounded-xl bg-emerald-500/10 border border-emerald-500/25 flex items-center justify-center text-emerald-400 shrink-0">
                                <ShieldCheck size={20} />
                            </div>
                            <div>
                                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                                    TallyLink Windows Sync Agent
                                    <span className="px-1.5 py-0.5 rounded text-[9px] font-black bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                                        AUTOMATIC
                                    </span>
                                </h3>
                                <p className="text-xs text-slate-400 mt-0.5">
                                    Runs seamlessly in background on PC to auto-sync vouchers, parties, and inventory without manual intervention.
                                </p>
                                <p className="text-[10px] font-semibold text-slate-500 mt-1">Windows 10/11</p>
                            </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                            <a
                                href={APP_INFO.pcDownloadUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="px-3.5 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-black flex items-center gap-1.5 active:scale-95 transition-all"
                            >
                                <MonitorDown size={14} />
                                <span>Download for Windows</span>
                            </a>
                            <button
                                onClick={() => navigate('/sync-history')}
                                className="px-3.5 py-1.5 rounded-xl bg-[#16202C] hover:bg-[#1E2D3D] border border-[#22334C] text-xs font-bold text-slate-300 flex items-center gap-1.5 active:scale-95 transition-all"
                            >
                                <span>Detailed Logs</span>
                                <ChevronRight size={13} />
                            </button>
                        </div>
                    </div>

                    {/* Sync History Logs */}
                    <div className="bg-[#121B24] border border-[#1E2B38] rounded-2xl overflow-hidden shadow-sm">
                        <div className="p-3.5 sm:p-4 border-b border-[#1E2B38] flex items-center justify-between">
                            <div className="flex items-center gap-2">
                                <FileText size={16} className="text-[#00E599]" />
                                <h3 className="text-sm font-black text-white">Recent Sync Activities</h3>
                            </div>
                            <span className="text-xs text-slate-400 font-medium">{syncHistory.length} events</span>
                        </div>

                        {syncHistory.length === 0 ? (
                            <div className="p-8 text-center text-xs text-slate-400">
                                No sync history records found yet. Use Refresh Data above to check again.
                            </div>
                        ) : (
                            <div className="sync-history-list divide-y divide-[#1A2634]">
                                {syncHistory.slice(0, 8).map((log: any, idx: number) => {
                                    const completed = log.status === 'completed';
                                    const stale = log.status === 'running' && Date.now() - Date.parse(log.started_at) > 24 * 60 * 60 * 1000;
                                    return (
                                    <div key={log.id || idx} className="p-3.5 sm:px-4 flex items-center justify-between gap-3 hover:bg-[#16202C]/50 transition-colors">
                                        <div className="flex items-center gap-2.5 min-w-0">
                                            <div className="w-8 h-8 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-[#00E599] flex items-center justify-center shrink-0">
                                                {completed ? <Check size={14} /> : <Clock size={14} />}
                                            </div>
                                            <div className="min-w-0">
                                                <p className="text-xs font-bold text-white truncate">
                                                    {log.module_name || log.sync_type || 'Full Company Sync'}
                                                </p>
                                                <p className="text-[10px] text-slate-400 mt-0.5">
                                                    {log.started_at ? format(new Date(log.started_at), 'dd MMM yyyy, hh:mm a') : 'Recent'} • {log.records_synced || log.record_count || 0} records updated
                                                </p>
                                                {log.error_message && <p className="text-xs text-red-400">{log.error_message}</p>}
                                            </div>
                                        </div>

                                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${completed ? 'bg-emerald-500/10 text-emerald-400' : 'bg-amber-500/10 text-amber-400'}`}>
                                            {completed ? 'Completed' : stale ? 'No completion recorded' : log.status || 'Unknown'}
                                        </span>
                                    </div>
                                ); })}
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* ========================================================================= */}
            {/* TAB 2: WEB TO TALLY (PUSH)                                                */}
            {/* ========================================================================= */}
            {activeTab === 'web-to-tally' && (
                <div className="space-y-4 animate-fade-in">
                    {/* Status Overview */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3">
                        <div className="bg-[#121B24] border border-[#1E2B38] rounded-2xl p-3 sm:p-4 text-center shadow-sm">
                            <p className="text-lg sm:text-2xl font-black text-white">{queue.length}</p>
                            <p className="text-[9px] sm:text-[10px] font-bold text-slate-400 uppercase mt-0.5">Total</p>
                        </div>
                        <div className="bg-[#121B24] border border-[#1E2B38] rounded-2xl p-3 sm:p-4 text-center shadow-sm">
                            <p className="text-lg sm:text-2xl font-black text-amber-400">{pendingCount}</p>
                            <p className="text-[9px] sm:text-[10px] font-bold text-slate-400 uppercase mt-0.5">Pending</p>
                        </div>
                        <div className="bg-[#121B24] border border-[#1E2B38] rounded-2xl p-3 sm:p-4 text-center shadow-sm">
                            <p className="text-lg sm:text-2xl font-black text-[#00E599]">{syncedCount}</p>
                            <p className="text-[9px] sm:text-[10px] font-bold text-slate-400 uppercase mt-0.5">Synced</p>
                        </div>
                        <div className="bg-[#121B24] border border-[#1E2B38] rounded-2xl p-3 sm:p-4 text-center shadow-sm">
                            <p className="text-lg sm:text-2xl font-black text-red-400">{failedCount}</p>
                            <p className="text-[9px] sm:text-[10px] font-bold text-slate-400 uppercase mt-0.5">Failed</p>
                        </div>
                    </div>

                    {/* Web-created Vouchers */}
                    <div className="bg-[#121B24] border border-[#1E2B38] rounded-2xl overflow-hidden shadow-sm">
                        <div className="p-3.5 sm:p-4 border-b border-[#1E2B38] flex items-center justify-between gap-3">
                            <div>
                                <h3 className="text-xs sm:text-sm font-black text-white">Vouchers Created on Web</h3>
                                <p className="text-[10px] text-slate-400">Every voucher created in the app with its Tally push status</p>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                                <span className="text-xs text-slate-400">{queue.length} total</span>
                                <button
                                    onClick={loadWebVouchers}
                                    className="p-1.5 rounded-lg bg-[#16202C] hover:bg-[#1E2D3D] border border-[#22334C] text-slate-300"
                                    title="Refresh"
                                >
                                    <RefreshCw size={12} />
                                </button>
                            </div>
                        </div>

                        {loading ? (
                            <div className="p-8 text-center">
                                <Loader2 size={20} className="animate-spin text-[#00E599] mx-auto mb-2" />
                                <p className="text-xs text-slate-400">Loading vouchers...</p>
                            </div>
                        ) : queue.length === 0 ? (
                            <div className="p-8 text-center text-xs text-slate-400">
                                No vouchers created on web or mobile yet.
                            </div>
                        ) : (
                            <div className="divide-y divide-[#1A2634]">
                                {queue.map((t: any) => {
                                    const vd = t.voucher_data || {};
                                    const editable = vd.syncora_series==='1' && (t.status==='pending' || canCorrectSale(t)) && can?.('Vouchers:Edit');
                                    const lines = editable ? invoiceItems(vd) : [];
                                    const issue = editable && saleIssue(vd);
                                    const isPhoneUpdate = t.transaction_type === 'LEDGER_PHONE_UPDATE';
                                    return (
                                        <div key={t.id} className="flex items-center gap-2.5 sm:gap-3 py-2.5 px-3 sm:px-4">
                                            <div className="flex-1 min-w-0">
                                                <div className="flex items-center gap-2">
                                                    <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded ${
                                                        t.transaction_type === 'Sales' ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30' :
                                                        t.transaction_type === 'Purchase' ? 'bg-orange-500/15 text-orange-400 border border-orange-500/30' :
                                                        isPhoneUpdate ? 'bg-cyan-500/15 text-cyan-400 border border-cyan-500/30' :
                                                        'bg-blue-500/15 text-blue-400 border border-blue-500/30'
                                                    }`}>
                                                        {isPhoneUpdate ? 'Phone Update' : t.transaction_type}
                                                    </span>
                                                    <p className="text-xs sm:text-sm font-bold text-white truncate">
                                                        {vd.party_name || vd.ledger_name || 'Unknown party'}
                                                    </p>
                                                </div>
                                                <p className="text-[10px] sm:text-xs text-slate-400 mt-0.5">
                                                    {t.created_at ? format(new Date(t.created_at), 'dd MMM yyyy, HH:mm') : ''}
                                                    {t.status === 'pending' && ' • ⏳ Waiting for PC app sync'}
                                                    {t.status === 'synced' && (isPhoneUpdate ? ' • ✅ Updated in Tally' : ` • ✅ Tally #${t.tally_voucher_number || 'OK'}`)}
                                                    {t.status === 'processing' && (Date.now() - Date.parse(t.updated_at || t.created_at) > 15 * 60 * 1000
                                                        ? ' • Check this voucher in Tally. Cloud status could not be confirmed.'
                                                        : ' • Sending to Tally')}
                                                    {t.status === 'failed' && (t.error_message ? ` • ❌ ${t.error_message}` : ' • ❌ Failed')}
                                                </p>
                                                <DeletePendingInvoice row={t} refresh={loadWebVouchers}
                                                    onDeleted={() => setQueue(rows => rows.filter(row => row.id !== t.id))} />
                                                {editable && <>
                                                    {lines.map((item:any,i:number)=><p className="text-xs text-slate-300 break-words" key={i}>
                                                        {item.stock_item_name} · {item.quantity} {item.unit} × ₹{item.rate}
                                                    </p>)}
                                                    {issue && <p className="text-xs text-amber-300">{issue}</p>}
                                                    <button className="min-h-11 text-xs font-bold text-emerald-300" onClick={()=>navigate('/edit-invoice/'+encodeURIComponent(t.id)+'#line-items')}>
                                                        Edit items ({lines.length})
                                                    </button>
                                                </>}
                                            </div>
                                            <div className="flex items-center gap-2 shrink-0">
                                                <p className="text-xs sm:text-sm font-black text-white whitespace-nowrap">
                                                    {isPhoneUpdate ? (vd.phone || '-') : formatCurrency(Number(vd.grand_total ?? vd.total_amount ?? 0))}
                                                </p>
                                                <span className={`text-[9px] font-bold px-2 py-0.5 rounded-full uppercase ${
                                                    t.status === 'pending' ? 'bg-amber-500/15 text-amber-400 border border-amber-500/30' :
                                                    t.status === 'synced' ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30' :
                                                    'bg-red-500/15 text-red-400 border border-red-500/30'
                                                }`}>
                                                    {t.status}
                                                </span>
                                                {t.status === 'failed' && !canCorrectSale(t) && (
                                                    <button
                                                        onClick={() => retryTransaction(t)}
                                                        className="text-[10px] font-bold text-[#00E599] hover:underline"
                                                    >
                                                        Retry
                                                    </button>
                                                )}
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </div>

                    {/* How It Works Guide */}
                    <div className="bg-[#121B24] border border-[#1E2B38] rounded-2xl p-4 shadow-sm">
                        <p className="text-xs font-black text-white uppercase tracking-wider mb-3">How Web to Tally Push Works</p>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                            {[
                                { step: '1', title: 'Create on Web/Mobile', desc: 'Generate bills, sales or payment entries on your phone' },
                                { step: '2', title: 'Auto-Queued', desc: 'TallyLink Companion picks the voucher up from this queue automatically' },
                                { step: '3', title: 'Available in Tally', desc: 'Instant voucher insertion into Tally Prime company books' },
                            ].map((item, i) => (
                                <div key={i} className="flex items-start gap-2.5 p-3 rounded-xl bg-[#0B1118]/60 border border-[#1E2B38]">
                                    <div className="w-6 h-6 rounded-lg bg-[#00E599]/15 border border-[#00E599]/30 text-[#00E599] flex items-center justify-center text-xs font-black shrink-0">
                                        {item.step}
                                    </div>
                                    <div>
                                        <p className="text-xs font-bold text-white">{item.title}</p>
                                        <p className="text-[10px] text-slate-400 mt-0.5 leading-relaxed">{item.desc}</p>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
