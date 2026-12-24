import {loadFamilies} from './voucherFamilies.mjs';
import {salesQueries} from './salesReads.mjs';
import {directoryQuery} from './dashboardReads.mjs';
import { queryClient } from './queryClient';
import { supabase } from './supabase';

/**
 * Prefetch dashboard data
 */
export function prefetchDashboard(companyId: string, fyDates?: { from: string; to: string }) {
    const key = ['dashboard', companyId];
    if (queryClient.getQueryData(key)) return;

    queryClient.prefetchQuery({
        queryKey: key,
        queryFn: async () => {
            const now = new Date();
            const fyStartYear = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
            const from = fyDates?.from || `${fyStartYear}-04-01`;
            const to = fyDates?.to || `${fyStartYear + 1}-03-31`;

            const types = await loadFamilies(supabase, companyId);
            const [salesRes, purchaseRes, ledgerRes, stockRes] = await Promise.all([
                supabase.from('vouchers').select('grand_total, total_amount, voucher_date')
                    .eq('company_id', companyId).in('voucher_type', types.names('Sales')).not('is_cancelled','is',true).not('is_optional','is',true).not('is_deleted','is',true)
                    .gte('voucher_date', from).lte('voucher_date', to).limit(50000),
                supabase.from('vouchers').select('grand_total, total_amount, voucher_date')
                    .eq('company_id', companyId).in('voucher_type', types.names('Purchase')).not('is_cancelled','is',true).not('is_optional','is',true).not('is_deleted','is',true)
                    .gte('voucher_date', from).lte('voucher_date', to).limit(50000),
                supabase.from('ledgers').select('current_balance, parent')
                    .eq('company_id', companyId),
                supabase.from('stock_items').select('current_stock, rate')
                    .eq('company_id', companyId),
            ]);

            const toNum = (v: any) => Number(v) || 0;
            const sales = (salesRes.data || []).reduce((s: number, v: any) => s + toNum(v.grand_total || v.total_amount), 0);
            const purchases = (purchaseRes.data || []).reduce((s: number, v: any) => s + toNum(v.grand_total || v.total_amount), 0);
            const debtors = (ledgerRes.data || []).filter((l: any) => String(l.parent || '').toLowerCase().includes('debtor'))
                .reduce((s: number, l: any) => s + Math.abs(toNum(l.current_balance)), 0);
            const creditors = (ledgerRes.data || []).filter((l: any) => String(l.parent || '').toLowerCase().includes('creditor'))
                .reduce((s: number, l: any) => s + Math.abs(toNum(l.current_balance)), 0);
            const stockValue = (stockRes.data || []).reduce((s: number, i: any) => s + Math.abs(toNum(i.current_stock) * toNum(i.rate)), 0);
            const lowStock = (stockRes.data || []).filter((i: any) => toNum(i.current_stock) <= 5);

            return {
                sales, purchases, debtors, creditors, stockValue,
                lowStockItems: lowStock.slice(0, 3).map((s: any) => s.name),
            };
        },
        staleTime: 5 * 60 * 1000,
    });
}

/**
 * Prefetch vouchers list — handles 'all' month by querying full FY
 */
export function prefetchVouchers(companyId: string, month: string, fyStart?: string) {
    if (!fyStart || month !== 'all') return;
    const year = Number(fyStart);
    if (!Number.isFinite(year)) return;
    const fy = `FY ${year}-${String(year + 1).slice(-2)}`;
    queryClient.prefetchQuery({
        queryKey: ['vouchers-all', companyId, fy],
        queryFn: async () => {
            const types = await loadFamilies(supabase, companyId);
            const rows: any[] = [];
            for (let offset = 0; rows.length < 50000; offset += 1000) {
                const { data, error } = await supabase.from('vouchers')
                    .select('id, voucher_number, party_name, voucher_type, voucher_date, total_amount, grand_total, narration, created_at, is_cancelled, is_optional')
                    .eq('company_id', companyId).or('is_deleted.eq.false,is_deleted.is.null')
                    .gte('voucher_date', `${year}-04-01`).lte('voucher_date', `${year + 1}-03-31`)
                    .order('voucher_date', { ascending: false }).order('id').range(offset, offset + 999);
                if (error) throw error;
                const batch = data || [];
                rows.push(...batch);
                if (batch.length < 1000) break;
            }
            return rows.map(types.classify).map(v => ({ ...v, total_amount: Number(v.total_amount ?? v.grand_total ?? 0), sync_status: 'synced' }));
        },
        staleTime: 5 * 60 * 1000,
    });
}

/**
 * Prefetch active ledgers, matching ledgerApi.list and excluding retired placeholders.
 */
export function prefetchLedgers(companyId: string, userId: string) {
    void queryClient.prefetchQuery(directoryQuery(supabase, userId, companyId));
}

/**
 * Prefetch stock items — no is_deleted filter (column may not exist)
 */
export function prefetchStock(companyId: string) {
    const key = ['stockItems', companyId];
    if (queryClient.getQueryData(key)) return;

    queryClient.prefetchQuery({
        queryKey: key,
        queryFn: async () => {
            const { data, error } = await supabase.from('stock_items')
                .select('*')
                .eq('company_id', companyId)
                .order('name');
            if (error) throw error;
            return data || [];
        },
        staleTime: 3 * 60 * 1000,
    });
}

/**
 * Prefetch sales data
 */
export function prefetchSales(companyId: string, start: string, end: string, userId: string, fy: string) {
    if (!start || !end || start.includes('NaN') || end.includes('NaN')) return;
    const {posted, pending} = salesQueries(queryClient, supabase, userId, companyId, fy, start, end);
    void queryClient.prefetchQuery(posted);
    void queryClient.prefetchQuery(pending);
}

/**
 * Invalidate and refetch — call after mutations
 */
export function invalidateDashboard(companyId: string) {
    queryClient.invalidateQueries({ queryKey: ['dashboard', companyId] });
    queryClient.invalidateQueries({ queryKey: ['vouchers-all', companyId] });
    queryClient.invalidateQueries({ queryKey: ['sales', companyId] });
    queryClient.invalidateQueries({ queryKey: ['sales-count', companyId] });
    queryClient.invalidateQueries({ queryKey: ['purchases', companyId] });
    queryClient.invalidateQueries({ queryKey: ['daybook', companyId] });
    queryClient.invalidateQueries({ queryKey: ['dashboard-fy-v4', companyId] });
    invalidatePartyBalances(companyId);
    queryClient.invalidateQueries({ queryKey: ['stockItems', companyId] });
}

export function invalidatePartyBalances(companyId: string) {
    queryClient.invalidateQueries({ predicate: q => ['ledger-master','ledger-history','ledger-items'].includes(String(q.queryKey[0])) && q.queryKey[2] === companyId });
    queryClient.invalidateQueries({ queryKey: ['party-recent', companyId] });
    queryClient.invalidateQueries({ queryKey: ['ledgers', companyId] });
}
