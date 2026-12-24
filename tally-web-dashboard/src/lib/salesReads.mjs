import {loadFamilies} from './voucherFamilies.mjs';
import {activeSale} from './bookLists.mjs';
import {readAllPages} from './readAllPages.mjs';
import {readDashboardPages} from './dashboardReads.mjs';

const freshness = 60000;

export function salesQueries(client, db, userId, companyId, fy, start, end) {
    const key = ['sales', companyId, start, end, userId];
    const previewKey = [...key, 'preview'];
    const dashboardKey = ['dashboard-fy-v4', companyId, fy, userId];
    const dashboard = client.getQueryState(dashboardKey);
    const cached = !dashboard?.isInvalidated && Date.now() - dashboard?.dataUpdatedAt < freshness
        ? dashboard.data?.recentVouchers : undefined;
    const posted = {
        queryKey: [...key, 'posted'],
        staleTime: freshness,
        initialData: () => cached?.filter(v => activeSale(v)
            && v.voucher_date >= start && v.voucher_date <= end)
            .sort((a,b) => b.voucher_date.localeCompare(a.voucher_date) || a.id.localeCompare(b.id)),
        initialDataUpdatedAt: dashboard?.dataUpdatedAt,
        queryFn: async () => {
            const types = await loadFamilies(db, companyId);
            const sales = rows => rows.map(types.classify).filter(activeSale);
            const rows = await readDashboardPages(count => db.from('vouchers')
                .select('id,party_name,voucher_number,voucher_date,voucher_type,grand_total,total_amount,is_cancelled,is_optional',
                    count ? {count:'exact'} : {})
                .eq('company_id', companyId).in('voucher_type', types.names('Sales'))
                .or('is_deleted.eq.false,is_deleted.is.null')
                .gte('voucher_date', start).lte('voucher_date', end)
                .order('voucher_date', {ascending:false}).order('id'), 1000, 60,
                first => client.setQueryData(previewKey, sales(first)));
            return sales(rows);
        },
    };
    const pending = {
        queryKey: ['sales', companyId, 'queue', userId],
        staleTime: freshness,
        queryFn: async () => {
            const queue = await readAllPages(() => db.from('pending_transactions')
                .select('id,voucher_data,created_at,status').eq('company_id', companyId)
                .eq('transaction_type', 'Sales').in('status', ['pending','failed','processing'])
                .order('created_at', {ascending:false}).order('id'));
            if (queue.error) throw queue.error;
            return queue.data.map(row => {
                const v = row.voucher_data || {};
                return {id:row.id, party_name:v.customerName || v.party_name || 'Pending Customer',
                    voucher_number:v.invoiceNumber || v.voucher_number || 'NEW',
                    voucher_date:String(v.date || v.voucher_date || row.created_at).slice(0,10),
                    grand_total:v.total ?? v.grand_total ?? v.total_amount, voucher_type:'Sales',
                    status:row.status, sync_status:row.status};
            });
        },
    };
    return {posted, pending, previewKey};
}
