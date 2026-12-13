import {readAllPages} from './readAllPages.mjs';
import {uniqueLedgers} from './bookLists.mjs';

// Request the count once. Keep a stable sort and bound the number of concurrent pages.
export async function readDashboardPages(build, size = 1000, firstSize = size, onFirst = undefined) {
    const first = await build(true).range(0, firstSize - 1);
    if (first.error) throw first.error;
    const rows = [...first.data];
    if (rows.length < firstSize || rows.length === first.count) return rows;
    onFirst?.(rows);
    if (first.count == null) {
        const rest = await readAllPages(() => ({
            range: (start, end) => build(false).range(firstSize + start, firstSize + end)
        }), size);
        if (rest.error) throw rest.error;
        return rows.concat(rest.data);
    }
    for (let i = firstSize; i < first.count; i += size * 4) {
        const pages = [];
        for (let start = i; start < Math.min(first.count, i + size * 4); start += size) {
            pages.push(build(false).range(start, start + size - 1));
        }
        for (const page of await Promise.all(pages)) {
            if (page.error) throw page.error;
            rows.push(...page.data);
        }
    }
    if (rows.length !== first.count) {
        const retry = await readAllPages(() => build(false), size);
        if (retry.error) throw retry.error;
        return retry.data;
    }
    return rows;
}

export function directoryQuery(db, userId, companyId) {
    return {
        queryKey: ['ledgers', companyId, 'directory', userId],
        staleTime: 60000,
        queryFn: async () => uniqueLedgers(await readDashboardPages(count =>
            db.from('ledgers').select('id,name,parent,parent_group,phone,gstin,master_id,opening_balance,current_balance,closing_balance,synced_at',
                count ? {count:'exact'} : {})
                .eq('company_id', companyId).or('is_deleted.eq.false,is_deleted.is.null')
                .order('name').order('id')))
    };
}

export function recentByParty(rows) {
    const groups = Object.create(null);
    for (const row of rows) {
        if (!row.party_name || row.is_deleted) continue;
        const list = groups[row.party_name] ??= [];
        if (list.length < 6) list.push(row);
    }
    return groups;
}

export async function dashboardStock(db, companyId) {
    const base = () => db.from('stock_items').select('id,name,current_stock,opening_stock,stock_group,rate')
        .eq('company_id', companyId).order('id');
    // The two dashboard cards display the first 15 items and first 5 low balances.
    const [items, low] = await Promise.all([
        base().limit(15),
        base().or('and(current_stock.gt.0,current_stock.lte.5),and(or(current_stock.eq.0,current_stock.is.null),opening_stock.gt.0,opening_stock.lte.5)').limit(5),
    ]);
    if (items.error || low.error) throw items.error || low.error;
    return {items:items.data, low:low.data};
}
