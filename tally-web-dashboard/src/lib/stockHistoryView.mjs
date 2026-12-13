// The API returns newest first. Recalculate the running balance in posting order.
export function stockHistoryView(rows, item, filters) {
    const query = filters.party.trim().toLowerCase();
    const opening = Number(item?.opening_stock || item?.opening_balance || 0);
    const summary = {opening_qty: opening, total_in_qty: 0, total_out_qty: 0, closing_qty: opening};
    const matches = [];
    for (let i = rows.length - 1; i >= 0; i--) {
        const row = rows[i];
        const day = String(row.voucher_date || '').slice(0, 10);
        if ((filters.fromDate && day < filters.fromDate) || (filters.toDate && day > filters.toDate)) continue;
        if (filters.voucherType !== 'All' && filters.voucherType !== row.voucher_type) continue;
        if (query && !String(row.party_name || '').toLowerCase().includes(query)) continue;
        summary.total_in_qty += row.qty_in;
        summary.total_out_qty += row.qty_out;
        summary.closing_qty += row.qty_delta;
        matches.push({...row, running_stock: summary.closing_qty});
    }
    return {rows:matches.reverse(), summary};
}
