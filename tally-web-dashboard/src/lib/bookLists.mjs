import { masterNameKey } from './invoiceMasterFields.mjs';

export function activeSale(v) {
    return ['sales','sales invoice','sales voucher'].includes(masterNameKey(v.voucher_type))
        && !v.is_cancelled && !v.is_optional && !v.is_deleted && !['pending','processing','failed'].includes(v.sync_status);
}

export function salesFigures(rows) {
    let count = 0, paise = 0;
    for (const row of rows) {
        if (!activeSale(row)) continue;
        count++;
        paise += Math.round(100 * Math.abs(Number(row.grand_total) || Number(row.total_amount) || 0));
    }
    return {count, total: paise / 100};
}

// Preserve distinct registered parties when identical names have conflicting GST numbers.
export function uniqueLedgers(rows) {
    const groups = new Map();
    const score = row => (row.master_id ? 4 : 0) + (row.gstin ? 2 : 0) + (row.phone ? 1 : 0);
    for (const row of rows) {
        if (row.is_deleted) continue;
        const key = masterNameKey(row.name) || row.id;
        if (!groups.has(key)) groups.set(key, new Map());
        const group = groups.get(key);
        const gst = masterNameKey(row.gstin);
        const previous = group.get(gst);
        if (!previous || score(row) > score(previous)) group.set(gst, row);
    }
    return [...groups.values()].flatMap(group => {
        if (group.size === 2 && group.has('')) group.delete('');
        return [...group.values()];
    });
}
