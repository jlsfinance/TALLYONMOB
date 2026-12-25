export const pendingLabel = 'Pending queue · Awaiting Tally sync';

// Both web sale forms use saleFields, including custom sales series.
// CreateVoucher also writes source="mobile" from the browser.
export function isPendingWebSale(v, status) {
    return status === pendingLabel && !!v && (
        (v.syncora_series === '1' || (v.invoiceNumber != null && 'voucher_number_series' in v && !!v.sales_ledger)) ||
        (v.source === 'web' && /^sales$/i.test(v.voucher_type))
    );
}
