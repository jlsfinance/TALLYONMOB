export function isPendingInvoice(row, companyId) {
    const data = row?.voucher_data;
    return !!(companyId && row?.id && row.company_id === companyId && row.status === 'pending'
        && (/^(sales?|purchase)( invoice)?$/i.test(row.transaction_type)
            || (data?.syncora_series === '1' && row.transaction_type === data.voucher_type_name
                && !/^VOUCHER_/i.test(row.transaction_type)))
        && !row.synced_at && !row.tally_voucher_number && data && !data.master_type
        && !data.is_modification && !data.original_voucher_id);
}

export async function deletePendingInvoice(db, row, companyId) {
    if (!isPendingInvoice(row, companyId)) return false;
    // The connector claims the same pending row with a conditional UPDATE.
    // Let Postgres decide the winner and require a returned id before reporting success.
    let query = db.from('pending_transactions').delete()
        .eq('company_id', companyId).eq('id', row.id)
        .eq('transaction_type', row.transaction_type).eq('status', 'pending')
        .is('synced_at', null);
    query = row.updated_at ? query.eq('updated_at', row.updated_at) : query.is('updated_at', null);
    const { data, error } = await query.select('id').maybeSingle();
    if (error) throw error;
    return data?.id === row.id;
}
