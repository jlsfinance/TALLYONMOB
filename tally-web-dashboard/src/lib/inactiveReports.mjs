import {loadFamilies, familyOf} from './voucherFamilies.mjs';
import { masterNameKey as key } from './invoiceMasterFields.mjs';

// Read an ordered snapshot in bounded batches. Only the first page requests a count.
export async function reportPages(build) {
    const read = async (start, size) => {
        const { data, count, error } = await build(start === 0).range(start, start + size - 1);
        if (error) throw error;
        return { rows: data || [], count };
    };
    const { rows, count } = await read(0, 1000);
    const size = rows.length;
    if (count == null) {
        if (size < 1000) return rows;
        for (;;) {
            const page = await read(rows.length, size);
            rows.push(...page.rows);
            if (page.rows.length < size) return rows;
        }
    }
    if (!size && count) throw new Error('Incomplete report. Refresh to retry.');
    for (let offset = size; offset < count; offset += size * 4) {
        const batch = [];
        for (let i = offset; i < Math.min(count, offset + size * 4); i += size) batch.push(read(i, size));
        for (const page of await Promise.all(batch)) rows.push(...page.rows);
    }
    if (rows.length !== count) throw new Error('Data changed during loading. Refresh to retry.');
    return rows;
}

function fetchRows(db, cid, table, fields, filter = q => q) {
    if (!cid) throw new Error('Select a company first.');
    return reportPages(first => filter(db.from(table).select(fields, first ? {count:'exact'} : {})
        .eq('company_id', cid).not('is_deleted', 'is', true)).order('id'));
}

const valid = q => q.not('is_cancelled','is',true).not('is_optional','is',true);

export function inactiveItems(items, sales) {
    const sold = new Set();
    for (const sale of sales) {
        for (const line of sale.voucher_stock_entries) {
            if (!line.is_deleted) sold.add(key(line.stock_item_name));
        }
    }
    const result = new Map();
    for (const item of items) {
        const name = key(item.name);
        if (!name || sold.has(name) || item.is_deleted) continue;
        const previous = result.get(name);
        if (previous) {
            const quantity = item.current_stock == null ? null : Number(item.current_stock);
            if (previous.value !== quantity || previous.unit !== (item.unit || item.base_unit || '')) {
                previous.conflict = true;
                previous.value = null;
            }
            if (previous.sub !== (item.stock_group || '-')) previous.sub = 'Multiple groups';
            continue;
        }
        result.set(name, {
            label: item.name.trim(), sub: item.stock_group || '-', unit: item.unit || item.base_unit || '',
            value: item.current_stock == null ? null : Number(item.current_stock),
        });
    }
    return [...result.values()].sort((a,b) => a.label.localeCompare(b.label));
}

export async function loadInactiveItems(db,cid,from,to) {
    const types = await loadFamilies(db,cid);
    const [items, sales] = await Promise.all([
        fetchRows(db,cid,'stock_items','name,stock_group,current_stock,unit,base_unit'),
        fetchRows(db,cid,'vouchers','id,voucher_stock_entries(stock_item_name)', q =>
            valid(q).in('voucher_type',types.names('Sales')).gte('voucher_date',from).lte('voucher_date',to)
                .eq('voucher_stock_entries.company_id',cid).not('voucher_stock_entries.is_deleted','is',true)),
    ]);
    return inactiveItems(items, sales);
}

export function customerActivity(ledgers, groups, vouchers, today) {
    const parents = new Map(groups.map(g => [key(g.name),key(g.parent_group)]));
    function debtor(ledger) {
        const seen = new Set();
        for (const field of [ledger.parent,ledger.parent_group,ledger.ledger_type]) {
            let group = key(field);
            while (group && !seen.has(group)) {
                if (/^(sundry )?debtors?$/.test(group)) return true;
                if (/^(sundry )?creditors?$/.test(group)) return false;
                seen.add(group);
                group = parents.get(group);
            }
        }
        return false;
    }
    const activity = new Map();
    for (const row of vouchers) {
        const date = row.voucher_date?.slice(0,10);
        const name = key(row.party_name) || key(row.party_ledger_name);
        if (!['Sales','Receipt'].includes(familyOf(row))) continue;
        if (!name || !date || date > today || row.is_deleted || row.is_cancelled || row.is_optional) continue;
        const item = activity.get(name) || {last:'',count:0,paise:0};
        if (date > item.last) item.last = date;
        item.count++;
        if (familyOf(row) === 'Sales') {
            item.paise += Math.round(Math.abs(Number(row.grand_total) || Number(row.total_amount) || Number(row.amount) || 0) * 100);
        }
        activity.set(name,item);
    }
    const result = new Map();
    for (const ledger of ledgers) {
        const name = key(ledger.name);
        if (!name || ledger.is_deleted || !debtor(ledger)) continue;
        const entry = activity.get(name);
        result.set(name,{
            ...ledger, lastTransactionDate:entry?.last || null,
            daysSinceLastTransaction:entry ? (Date.parse(today)-Date.parse(entry.last))/86400000 : Infinity,
            totalTransactions:entry?.count || 0, totalValue:(entry?.paise || 0)/100,
        });
    }
    return [...result.values()];
}

export async function loadCustomerActivity(db,ledgerApi,cid,today) {
    const types = await loadFamilies(db,cid);
    const [ledgers,groups,vouchers] = await Promise.all([
        fetchRows(db,cid,'ledgers','id,name,parent,parent_group,ledger_type,current_balance,email,phone'),
        ledgerApi.listGroupHierarchy(cid),
        fetchRows(db,cid,'vouchers','party_name,party_ledger_name,voucher_type,voucher_date,grand_total,total_amount,amount',
            q => valid(q).in('voucher_type',types.names('Sales','Receipt')).lte('voucher_date',today)),
    ]);
    if (groups.error) throw groups.error;
    return customerActivity(ledgers, groups.data, vouchers.map(types.classify), today);
}
