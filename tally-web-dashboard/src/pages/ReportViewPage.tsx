import {loadFamilies} from '../lib/voucherFamilies.mjs';
import { StatementPeriod } from '../components/shared/StatementPeriod';
import { loadTrade, tradeReport } from '../lib/tradeReports.mjs';
import { PageSkeleton } from '../components/ui/Skeleton';
import { loadInactiveItems } from '../lib/inactiveReports.mjs';
import { useMemo, useState, useEffect } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, FileText, RefreshCw } from 'lucide-react';
import { queryClient } from '@/lib/queryClient';
import { useAuth } from '@/contexts/AuthContext';
import { useFY, getFYDates } from '@/contexts/FYContext';
import { supabase } from '@/lib/supabase';
import { CompactYearFilter } from '@/components/shared/CompactYearFilter';
import { HeaderPortal } from '@/components/layout/HeaderPortal';
import { EmptyState, Spinner } from '@/components/ui/GlassUI';
import './SoldQtyReport.css';
import './ReportsPage.css';

const PAGE = 1000;

type Row = { label: string; sub?: string; invoiceTotal?: number; unit?: string; date?: string; conflict?: boolean; count?: number; value: number };

type ReportDef = {
    title: string;
    columns: [string, string, string];
    load: (cid: string, from: string, to: string, uid:string) => Promise<Row[]>;
};

async function fetchAll(build: (from: number, to: number) => any) {
    const out: any[] = [];
    for (let from = 0; ; from += PAGE) {
        const { data, error } = await build(from, from + PAGE - 1);
        if (error) throw error;
        out.push(...(data || []));
        if (!data || data.length < PAGE) break;
    }
    return out;
}

const amount = (r: any) => Math.abs(Number(r.net_amount ?? r.grand_total ?? r.total_amount ?? r.amount) || 0);

function group(rows: any[], keyOf: (r: any) => string, valueOf: (r: any) => number, countOf?: (r: any) => number): Row[] {
    const map = new Map<string, Row>();
    for (const r of rows) {
        const key = keyOf(r) || 'Unspecified';
        const row = map.get(key) || { label: key, value: 0, count: 0 };
        row.value += valueOf(r);
        row.count = (row.count || 0) + (countOf ? countOf(r) : 1);
        map.set(key, row);
    }
    return [...map.values()];
}

const byValue = (rows: Row[]) => rows.sort((a, b) => b.value - a.value);
const byLabel = (rows: Row[]) => rows.sort((a, b) => a.label.localeCompare(b.label));

const voucherRows = async (cid: string, from: string, to: string) => {
    const types = await loadFamilies(supabase, cid);
    return fetchAll((i, j) =>
    supabase.from('vouchers')
        .select('voucher_type,voucher_date,party_name,grand_total,total_amount')
        .eq('company_id', cid).in('voucher_type', types.names('Payment','Purchase'))
        .not('is_deleted','is',true).not('is_optional','is',true).not('is_cancelled','is',true)
        .gte('voucher_date', from).lte('voucher_date', to)
        .order('id').range(i, j));
};

function trade(report:string):ReportDef['load'] {
    const family = report.includes('purchased') || report === 'top-supplier' ? 'Purchase' : 'Sales';
    const lines = report.startsWith('items-') || report==='sales-item';
    return async (cid,from,to,uid) => {
        const [vouchers,ledgers] = await Promise.all([
            queryClient.fetchQuery(['trade-source',uid,cid,from,to,family,lines],()=>loadTrade(supabase,cid,from,to,family,lines),{staleTime:300000}),
            report==='sales-lg' ? fetchAll((i,j)=>supabase.from('ledgers').select('name,parent,parent_group')
                .eq('company_id',cid).eq('is_deleted',false).order('id').range(i,j)) : Promise.resolve([]),
        ]);
        const ranked:Row[] = tradeReport(vouchers,report,ledgers);
        if (lines && ranked.length) ranked[0].invoiceTotal = vouchers.reduce((sum:number,row:any) =>
            sum + Math.round(Math.abs(Number(row.total_amount ?? row.grand_total ?? row.amount) || 0)*100),0)/100;
        return ranked;
    };
}

const REPORTS: Record<string, ReportDef> = {
    'sales-month': { title: 'Sales By Month', columns: ['Month', 'Bills', 'Amount'], load: trade('sales-month') },
    'sales-bills': { title: 'Sales By Bills', columns: ['Invoice', 'Date', 'Amount'], load: trade('sales-bills') },
    'sales-ledger': { title: 'Sales By Ledger', columns: ['Party', 'Bills', 'Amount'], load: trade('sales-ledger') },
    'sales-item': { title: 'Sales By Stock Item', columns: ['Item', 'Qty', 'Amount'], load: trade('sales-item') },
    'sales-vtype': { title: 'Sales By Voucher Type', columns: ['Voucher Type', 'Count', 'Amount'], load: trade('sales-vtype') },
    'sales-lg': { title: 'Sales By Ledger Group', columns: ['Group', 'Bills', 'Amount'], load: trade('sales-lg') },
    'top-customer': { title: 'Top Customers', columns: ['Party', 'Bills', 'Amount'], load: trade('top-customer') },
    'top-supplier': { title: 'Top Suppliers', columns: ['Party', 'Bills', 'Amount'], load: trade('top-supplier') },
    'items-sold-value': { title: 'Items Sold By Value', columns: ['Item', 'Qty', 'Amount'], load: trade('items-sold-value') },
    'items-sold-qty': { title: 'Items Sold By Qty', columns: ['Item', 'Qty', 'Amount'], load: trade('items-sold-qty') },
    'items-purchased-value': { title: 'Items Purchased By Value', columns: ['Item', 'Qty', 'Amount'], load: trade('items-purchased-value') },
    'items-purchased-qty': { title: 'Items Purchased By Qty', columns: ['Item', 'Qty', 'Amount'], load: trade('items-purchased-qty') },
    expenses: {
        title: 'Expenses', columns: ['Ledger', 'Payments', 'Amount'],
        load: async (cid, from, to) => byValue(group(
            await voucherRows(cid, from, to),
            r => r.party_name, amount)),
    },
    'trial-balance': {
        title: 'Trial Balance', columns: ['Ledger', 'Group', 'Balance'],
        load: async (cid) => {
            const ledgers = await fetchAll((i, j) => supabase.from('ledgers')
                .select('name,parent,current_balance').eq('company_id', cid).order('id').range(i, j));
            return ledgers
                .map((l: any) => ({
                    label: l.name || '-',
                    sub: l.parent || '',
                    value: Number(l.current_balance) || 0,
                }))
                .sort((a, b) => Math.abs(b.value) - Math.abs(a.value));
        },
    },
    'inactive-items': {
        title: 'Inactive Items', columns: ['Item', 'Group', 'Current stock'],
        load: (cid,from,to) => loadInactiveItems(supabase,cid,from,to),
    },
};

export function prefetchReport(key: string, companyId: string, userId: string, from: string, to: string) {
    const def = REPORTS[key];
    if (!def || !companyId || !userId) return;
    void queryClient.prefetchQuery(['report-view', userId, key, companyId, from, to], () => def.load(companyId, from, to,userId), { staleTime: 5 * 60 * 1000 });
}

export default function ReportViewPage() {
    const { key = '' } = useParams();
    const navigate = useNavigate();
    const { selectedCompany, user } = useAuth() as any;
    const { selectedFY, setSelectedFY } = useFY();
    const year = getFYDates(selectedFY);
    const [custom,setCustom] = useState<{from:string;to:string;fy:string} | null>(null);
    const {from,to} = custom?.fy===selectedFY ? custom : year;
    const refresh = async () => {
        await queryClient.invalidateQueries({queryKey:['trade-source',user?.id,selectedCompany?.id,from,to],refetchType:'none'});
        await queryClient.invalidateQueries({queryKey:['report-view',user?.id],refetchType:'none'});
        await refetch();
    };
    const def = REPORTS[key];

    const { data: rows, isLoading, isError, error, refetch, isFetching } = useQuery(
        ['report-view', user?.id, key, selectedCompany?.id, from, to],
        () => def!.load(selectedCompany.id, from, to,user.id),
        { enabled: key !== 'trial-balance' && !!def && !!selectedCompany?.id && !!user?.id, staleTime: 5 * 60 * 1000, cacheTime: 30 * 60 * 1000, refetchOnWindowFocus: false, refetchOnMount: true }
    );

    const items = key === 'inactive-items';
    const [limit,setLimit] = useState(100);
    useEffect(() => setLimit(100), [key, selectedCompany?.id, from, to]);
    const list = rows || [];
    const total = useMemo(() => list.reduce((s, r) => s + (Number(r.value) || 0), 0), [list]);
    const count = useMemo(() => list.reduce((s, r) => s + (Number(r.count) || 0), 0), [list]);
    const money = (v: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(v || 0);

    if (key === 'trial-balance') {
        return <Navigate to="/trial-balance" replace />;
    }

    if (!def) {
        return (
            <div className="max-w-[1200px] mx-auto p-6">
                <EmptyState icon={<FileText size={28} />} title="Report not found" description="This report is not available yet." />
            </div>
        );
    }

    return (
        <div className="max-w-[1200px] mx-auto space-y-4 pb-16">
            <HeaderPortal type="title">
                <div className={`flex items-center gap-2 min-w-0 ${key === 'items-sold-qty' ? 'sold-qty-header' : ''}`}>
                    <button aria-label="Back to reports" onClick={() => navigate('/reports')} className="w-8 h-8 rounded-xl border border-[var(--border)] bg-[var(--surface)] flex items-center justify-center text-[var(--on-surface-variant)]">
                        <ArrowLeft size={15} />
                    </button>
                    <div>
                        <h1 className="text-sm md:text-xl font-bold text-[var(--on-surface)] tracking-tight">{def.title}</h1>
                        <p className="text-[10px] font-bold uppercase tracking-widest text-[var(--text-muted)]">
                            {selectedCompany?.name} · {selectedFY}
                        </p>
                    </div>
                </div>
            </HeaderPortal>

            <HeaderPortal type="actions"><button type="button" className="reports-header-search" aria-label="Refresh report" title="Refresh report" onClick={refresh} disabled={isFetching}><RefreshCw size={17}/></button></HeaderPortal>

            <HeaderPortal type="filters">
                <CompactYearFilter selectedFy={selectedFY} onFyChange={setSelectedFY} />
            </HeaderPortal>

            {!items && key!=='expenses' && <StatementPeriod range={{from,to}} year={year} onChange={range=>setCustom({...range,fy:selectedFY})} refresh={refresh}/>}
            {key.startsWith('top-') && <p className="text-xs px-3">Top 50 by invoice amount · totals cover the displayed parties.</p>}
            {(key.startsWith('items-') || key==='sales-item') && <p className="text-xs px-3">Line totals can differ from invoices. Check adjustments and synced entries.
                {list[0]?.invoiceTotal != null && <span className="block font-semibold">Invoices {money(list[0].invoiceTotal)} · Item lines {money(total)} · Difference {money(total - list[0].invoiceTotal)}</span>}</p>}
            {items && <p className="px-4 py-2 text-sm">No sales in {selectedFY}. Stock reflects the latest sync. {list.some(r => r.conflict) && 'Check stock means matching names have different quantities or units.'}</p>}
            {key === 'items-sold-qty' ? <div className="sold-qty-page">
                <div className="sold-qty-intro"><div><span>SALES REPORT</span><h2>Items sold by quantity</h2><p>{from} – {to} · {selectedCompany?.name}</p></div><span className="sold-qty-count">{list.length} items</span></div>
                {isLoading ? <div className="sold-qty-state"><PageSkeleton /><span>Loading items...</span></div> : isError ? <div className="sold-qty-state sold-qty-error">{(error as any)?.message || 'Failed to load report'}</div> : list.length === 0 ? <div className="sold-qty-state">No data for {from} – {to}.</div> : <>
                    <div className="sold-qty-summary"><span>Total amount</span><strong>{money(total)}</strong></div>
                    <div className="sold-qty-list"><div className="sold-qty-labels"><span>ITEM</span><span>QTY / AMOUNT</span></div>{list.map((r, i) => <div className="sold-qty-row" key={`${r.label}-${i}`}><span className="sold-qty-index">{String(i + 1).padStart(2,'0')}</span><div className="sold-qty-name"><strong>{r.label}</strong>{r.sub && <small>{r.sub}</small>}</div><div className="sold-qty-values"><strong>{(r.count || 0).toLocaleString('en-IN',{maximumFractionDigits:6})}</strong><small>{money(r.value)}</small></div></div>)}</div>
                </>}
            </div> : <div className="px-4 md:px-0">
                <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-lg)] overflow-hidden">
                    <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--border)] text-[10px] font-black uppercase tracking-wider text-[var(--text-muted)]">
                        <span>{list.length} rows</span>
                        <span>{def.columns[0]} / {def.columns[1]} / {def.columns[2]}</span>
                    </div>

                    {isLoading ? (
                        <div className="flex flex-col items-center justify-center py-24 gap-3">
                            <PageSkeleton />
                            <p className="text-xs text-[var(--text-muted)]">Loading {def.title.toLowerCase()}...</p>
                        </div>
                    ) : isError ? (
                        <div className="p-8 text-center text-sm text-rose-500">
                            {(error as any)?.message || 'Failed to load report'}
                        </div>
                    ) : list.length === 0 ? (
                        <div className="p-8 text-center text-sm text-[var(--text-muted)]">No data for {from} – {to}.</div>
                    ) : (
                        <div className="overflow-x-auto">
                            <table className="w-full text-sm">
                                <thead className="bg-[var(--surface-container)] text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                                    <tr>
                                        <th className="text-left font-black px-4 py-2">{def.columns[0]}</th>
                                        <th className="text-right font-black px-4 py-2">{def.columns[1]}</th>
                                        <th className="text-right font-black px-4 py-2">{def.columns[2]}</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-[var(--border)]">
                                    {(items ? list.slice(0,limit) : list).map((r, i) => (
                                        <tr key={`${r.label}-${i}`} className="hover:bg-[var(--surface-hover)]">
                                            <td className="px-4 py-2">
                                                <p className="font-medium text-[var(--on-surface)] truncate max-w-[420px]">{r.label}</p>
                                                {!items && r.sub && <p className="text-[10px] text-[var(--text-muted)] truncate max-w-[420px]">{r.sub}</p>}
                                            </td>
                                            <td className="px-4 py-2 text-right text-[var(--on-surface-variant)]">
                                                {items ? r.sub : key === 'sales-bills' ? r.date : key === 'trial-balance'
                                                    ? (Number(r.value) || 0).toLocaleString('en-IN')
                                                    : (r.count || 0).toLocaleString('en-IN',{maximumFractionDigits:6})}
                                            </td>
                                            <td className="px-4 py-2 text-right font-semibold text-[var(--on-surface)]">{items ? (r.conflict ? 'Check stock' : r.value == null ? 'Not synced' : r.value.toLocaleString('en-IN',{maximumFractionDigits:6}) + ' ' + r.unit) : money(r.value)}</td>
                                        </tr>
                                    ))}
                                </tbody>
                                {items ? <tfoot><tr><td colSpan={3} className="text-center py-3">
                                    {list.length > limit && <button onClick={() => setLimit(n=>n+100)}>Show more items</button>}
                                    <span className="ml-3">{Math.min(limit,list.length)} of {list.length}</span>
                                </td></tr></tfoot> : <tfoot className="bg-[var(--surface-container)] font-black text-[var(--on-surface)]">
                                    <tr>
                                        <td className="px-4 py-2">Total</td>
                                        <td className="px-4 py-2 text-right">{key === 'sales-bills' ? list.length + ' bills' : new Set(list.map(r=>r.unit)).size > 1 ? 'Mixed units' : count.toLocaleString('en-IN',{maximumFractionDigits:6})}</td>
                                        <td className="px-4 py-2 text-right">{money(total)}</td>
                                    </tr>
                                </tfoot>}
                            </table>
                        </div>
                    )}
                </div>
            </div>}
        </div>
    );
}
