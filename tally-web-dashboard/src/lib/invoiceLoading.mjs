import { masterNameKey } from './invoiceMasterFields.mjs';
import { classifyVoucherDocument } from './invoiceThemes.mjs';

export function invoiceScope(userId, companyId, id) {
    return ['invoice-preview-v4', userId, companyId, id];
}

import {orderedStockLines} from './itemMrp.mjs';

export async function readInvoiceLines(db, voucher, decodedId) {
    const ids = [...new Set([voucher.id, voucher.voucher_id, decodedId].filter(Boolean))];
    const kind = classifyVoucherDocument(voucher);
    const settlement = kind.isReceipt || kind.isPayment;
    async function entries(table) {
        const {data, error, status} = await db.from(table).select('*').eq('company_id', voucher.company_id)
            .eq('is_deleted', false).in('voucher_id', ids);
        if (error) throw Object.assign(error,{status:status ?? error.status});
        return data || [];
    }
    const [ledgerEntries, stockEntries] = await Promise.all([
        entries('voucher_ledger_entries'),
        settlement ? [] : entries('voucher_stock_entries')
    ]);
    return {ledgerEntries, stockEntries:orderedStockLines(stockEntries), settlement, ids};
}

export const invoiceItemName = item => item.item_name || item.stock_item_name || item.item_label || item.StockItemName || '';

async function batches(values, fn) {
    const result = [];
    for (let i = 0; i < values.length; i += 4) {
        const group = await Promise.all(values.slice(i, i + 4).map(fn));
        result.push(...group.flat());
    }
    return result;
}

// Bound both the filter URL and concurrent requests for long invoices.
export async function invoiceStockLookup(db, companyId, items) {
    const names = [...new Set(items.map(item => String(invoiceItemName(item)).trim()).filter(Boolean))];
    const lookup = Object.create(null);
    const query = () => db.from('stock_items').select('id, name, hsn_code, unit, gst_rate, is_deleted')
        .eq('company_id', companyId).order('id');
    const groups = [];
    let size = 0;
    for (const name of names) {
        if (/["\\]/.test(name)) {
            groups.push([name]);
            size = 1400;
            continue;
        }
        const length = encodeURIComponent(name).length + 10;
        if (!groups.length || size + length > 1400 || groups.at(-1).length >= 50) {
            groups.push([]);
            size = 0;
        }
        groups.at(-1).push(name);
        size += length;
    }
    const rows = async request => {
        const {data, error, status} = await request;
        if (error) throw Object.assign(error,{status:status ?? error.status});
        return data || [];
    };
    const exact = await batches(groups, group => rows(group.length === 1
        ? query().eq('name', group[0])
        : query().in('name', group)));
    function add(row) {
        lookup[row.name.trim()] = row;
        lookup[masterNameKey(row.name)] = row;
    }
    exact.forEach(add);
    // Preserve Tally's case and whitespace tolerance. Reject fuzzy matches.
    const missing = names.filter(n => !lookup[masterNameKey(n)]);
    const alternatives = await batches(missing, async name => {
        const pattern = name.replace(/[\\%_]/g, '\\$&').replace(/\s+/g,'%');
        const candidates = await rows(query().ilike('name', pattern).limit(30));
        return candidates.filter(row => masterNameKey(row.name) === masterNameKey(name));
    });
    alternatives.forEach(add);
    return lookup;
}
