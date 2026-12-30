export function invoiceItems(data) {
    return [data?.inventory_entries,data?.inventoryEntries,data?.stock_entries,data?.items,data?.sales_items]
        .find(rows=>Array.isArray(rows) && rows.length) || [];
}

export function canCorrectSale(row) {
    return row?.status==='failed' && row.voucher_data?.syncora_series==='1' &&
        !row.tally_voucher_number && !row.voucher_data.is_modification &&
        /Voucher type .*Tally push ke liye supported nahi hai/i.test(row.error_message||'');
}

export function saleIssue(data) {
    if (!data.voucher_type_name?.trim()) return 'Select a Sales invoice type before saving.';
    if (!data.sales_ledger?.trim()) return 'Choose a synced Sales ledger before saving.';
    const rows=invoiceItems(data);
    if (!rows.length) return 'Add at least one stock item before saving.';
    for(const [index,item] of rows.entries()) {
        const prefix='Item '+(index+1)+': ';
        if (!item.stock_item_name?.trim()) return prefix+'select a stock item.';
        if (!(Number(item.quantity)>0) || !Number.isFinite(Number(item.quantity))) return prefix+'enter a quantity greater than zero.';
        if (item.rate==null || item.rate==='' || !(Number(item.rate)>=0) || !Number.isFinite(Number(item.rate))) return prefix+'check the rate.';
        if (item.gst_rate!=null && !(Number(item.gst_rate)>=0 && Number(item.gst_rate)<=100)) return prefix+'enter GST between 0 and 100%.';
    }
    const n=key=>Number(data[key]??0);
    const base=rows.reduce((sum,item)=>sum+Number(item.taxable_amount??item.base_amount??item.quantity*item.rate),0);
    const tax=n('cgst_amount')+n('sgst_amount')+n('igst_amount')+n('cess_amount');
    if (n('discount_amount')<0) return 'Enter a positive bill discount and check the total.';
    const expected=base+tax+(data.additional_ledgers||[]).reduce((n,r)=>n+Number(r.amount),0)+n('freight_amount')+n('packing_amount')-n('discount_amount')+n('round_off');
    if (!Number.isFinite(expected) || !Number.isFinite(Number(data.grand_total))) return 'Check item amounts and tax values.';
    if (Math.abs(base-n('taxable_amount'))>0.011 || Math.abs(expected-n('grand_total'))>0.011)
        return 'Check quantity, rate and GST. Items ₹'+base.toFixed(2)+' + tax ₹'+tax.toFixed(2)+
            ' gives ₹'+expected.toFixed(2)+' after adjustments. Bill shows ₹'+n('grand_total').toFixed(2)+'.';
    return '';
}

export function discountIssue(voucher) {
    // Older quick invoices could subtract a negative input. Do not print a
    // corrected payable that disagrees with the stored transaction.
    if (Number(voucher.discount_amount)<0 && voucher.taxable_amount!=null) {
        const n=key=>Number(voucher[key] || 0);
        const expected=n('taxable_amount')+n('cgst_amount')+n('sgst_amount')+n('igst_amount')
            +n('cess_amount')+n('freight_amount')+n('packing_amount')+n('round_off')-Math.abs(n('discount_amount'));
        if (Math.abs(expected-n('grand_total'))>0.011)
            return 'Bill discount does not match the saved total. Edit and save the invoice before sharing.';
    }
    return '';
}
