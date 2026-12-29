// A synced line index or a create-form MRP flag identifies the new format.
// Unchanged legacy invoices keep their layout. Never guess a missing line price.
function linePrice(item) {
    const price = Number(item.raw_data?.mrp_rate ?? item.mrp_rate ?? item.raw_data?.mrp ?? item.mrp);
    return Number.isFinite(price) && price > 0 ? price : null;
}

export function hasMrpColumn(items) {
    return items.some(item => item.raw_data?.line_index != null || item.mrp_modified != null || linePrice(item) != null);
}

export function mrpValues(items) {
    return hasMrpColumn(items) ? items.map(linePrice) : [];
}
