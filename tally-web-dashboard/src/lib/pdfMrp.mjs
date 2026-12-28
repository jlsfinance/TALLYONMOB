// Company PDF field flags also carry the legacy all-items opt-in.
export const mrpModes = {
    showRateAsMrp: 'Rate as MRP – All Items',
    discountedMrp: 'Rate as MRP – Discounted Items Only',
    actualMrp: 'Actual MRP Only',
};
export const mrpMode = flags => Object.keys(mrpModes).find(key => flags.includes(key)) || '';
export function setMrpMode(flags, mode) {
    const rest = flags.filter(key => !Object.hasOwn(mrpModes,key));
    return Object.hasOwn(mrpModes,mode) ? [...rest,mode] : rest;
}

export function mrpValues(items, flags) {
    const mode = mrpMode(flags);
    if (!mode || (mode !== 'actualMrp' && flags.includes('rate'))) return [];
    const values = items.map(item => {
        if (mode === 'actualMrp') {
            const raw = item.raw_data;
            const price = Number(item.mrp ?? item.mrp_rate ?? raw?.mrp ?? raw?.mrp_rate ?? item.master_mrp);
            return Number.isFinite(price) && price > 0 ? price : null;
        }
        if (mode === 'discountedMrp' && ![item.discount_percent,item.discount_amount,item.discount_value,item.discount]
            .some(value => Math.abs(Number(value)) > 0)) return null;
        const rate = Number(item.rate);
        return Number.isFinite(rate) && rate > 0 ? rate : null;
    });
    return values.some(Boolean) ? values : [];
}
