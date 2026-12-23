// Both inputs are cached independently. Never mutate the synced cache with queue edits.
export function mergeVoucherQueue(rows, pendingRows, {start,end}) {
    const mappedSynced = rows.map((v) => ({
        ...v,
        total_amount: Number(v.total_amount ?? v.grand_total ?? 0),
        sync_status: 'synced',
    }));
    const syncedById = new Map(mappedSynced.map((v) => [String(v.id), v]));

    const NON_VOUCHER_TX_TYPES = new Set([
        'LEDGER_CREATE', 'PARTY_CREATE', 'LEDGER_ALTER', 'LEDGER_UPDATE',
        'PARTY_PHONE_UPDATE', 'LEDGER_PHONE_UPDATE',
        'STOCK_ITEM_CREATE', 'ITEM_CREATE', 'STOCK_ITEM_ALTER', 'STOCK_ITEM_UPDATE',
        'VOUCHER_DELETE',
    ]);
    const pendingCreates = [];
    const seenEditTargets = new Set();
    for (const p of (pendingRows || [])) {
        const rawTxType = String(p.transaction_type || '').toUpperCase();
        if (NON_VOUCHER_TX_TYPES.has(rawTxType)) continue;
        const vData = (p.voucher_data && typeof p.voucher_data === 'object') ? p.voucher_data : {};
        if (vData.master_type) continue;
        const derivedStatus = p.status === 'failed' ? 'failed' : 'pending';
        if (p.transaction_type === 'VOUCHER_EDIT') {
            const targetId = String(vData.voucherId || vData.voucher_id || '');
            if (!targetId || seenEditTargets.has(targetId)) continue;
            seenEditTargets.add(targetId);
            const target = syncedById.get(targetId);
            if (target) {
                target.sync_status = derivedStatus;
                target.pending_status = p.status;
                target.has_pending_edit = true;
                target.error_message = p.error_message || target.error_message;
                if (vData.voucherNumber || vData.voucher_number) {
                    target.voucher_number = vData.voucherNumber || vData.voucher_number;
                }
                if (vData.date || vData.voucher_date) {
                    target.voucher_date = String(vData.date || vData.voucher_date).slice(0, 10);
                }
                if (vData.customerName || vData.party_name || vData.partyName) {
                    target.party_name = vData.customerName || vData.party_name || vData.partyName;
                }
                const editedTotal = vData.grand_total ?? vData.grandTotal ?? vData.total_amount ?? vData.total ?? vData.amount;
                if (editedTotal !== undefined && editedTotal !== null && editedTotal !== '') {
                    target.total_amount = Number(editedTotal) || 0;
                }
                if (vData.narration !== undefined) {
                    target.narration = vData.narration;
                }
            }
            continue;
        }

        const vType = p.transaction_type || vData.voucherType || vData.voucher_type || 'Sales';
        const vDate = String(vData.voucher_date || vData.date || p.created_at || '').slice(0, 10);
        if (vDate && (vDate < start || vDate > end)) continue;
        pendingCreates.push({
            id: p.id,
            voucher_number: vData.voucher_number || vData.voucherNumber || vData.invoiceNumber || 'PENDING',
            party_name: vData.party_name || vData.customerName || vData.partyName || (['Journal', 'Contra'].includes(vType) ? vType : 'Party'),
            voucher_type: vType,
            voucher_date: vDate || start,
            total_amount: Number(vData.grand_total ?? vData.grandTotal ?? vData.total_amount ?? vData.total ?? vData.amount ?? 0),
            narration: vData.narration || '',
            created_at: p.created_at,
            sync_status: derivedStatus,
            pending_status: p.status,
            error_message: p.error_message,
            is_pending_create: true,
        });
    }

    const combined = [...pendingCreates, ...mappedSynced];
    combined.sort((a, b) => {
        const dateCmp = String(b.voucher_date || '').localeCompare(String(a.voucher_date || ''));
        if (dateCmp !== 0) return dateCmp;
        const priority = Number(b.sync_status === "pending") - Number(a.sync_status === "pending");
        if (priority) return priority;
        return String(b.created_at || b.id || '').localeCompare(String(a.created_at || a.id || ''));
    });
    return combined;
}
