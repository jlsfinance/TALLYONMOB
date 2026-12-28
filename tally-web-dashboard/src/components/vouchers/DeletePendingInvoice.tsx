import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Loader2, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/lib/insforge';
import { deletePendingInvoice, isPendingInvoice } from '@/lib/deletePendingInvoice.mjs';

type Props = {
    row: any;
    compact?: boolean;
    disabled?: boolean;
    onDeleted?: () => void;
    refresh?: () => void;
};

export default function DeletePendingInvoice({ row, compact, disabled, onDeleted, refresh }: Props) {
    const { selectedCompany, can } = useAuth() as any;
    const companyId = selectedCompany?.id;
    const client = useQueryClient();
    const [busy, setBusy] = useState(false);
    if (!isPendingInvoice(row, companyId) || !can?.('Vouchers:Delete')) return null;

    const invoice = row.voucher_data;
    const number = invoice.voucher_number || invoice.voucherNumber || invoice.invoiceNumber || String(row.id).slice(0, 8);
    const party = invoice.party_name || invoice.customerName || invoice.partyName;
    const label = [number, party].filter(Boolean).join(' · ');
    const remove = async () => {
        if (busy || disabled || !window.confirm(`Delete pending invoice ${label} from the sync queue?\n\nThis cannot be undone. No invoice will be deleted from Tally.`)) return;
        setBusy(true);
        const key = ['voucher-queue', companyId];
        try {
            if (await deletePendingInvoice(supabase, row, companyId)) {
                await client.cancelQueries({queryKey: key});
                client.setQueryData<any[]>(key, rows => rows?.filter(item => item.id !== row.id));
                toast.success('Invoice deleted from the sync queue');
                onDeleted?.();
            } else {
                toast.error('Invoice changed or unavailable. Check the latest queue status.');
            }
        } catch {
            toast.error('Deletion could not be confirmed. Refresh the queue and check your permissions.');
        } finally {
            setBusy(false);
            void client.invalidateQueries({queryKey: key});
            refresh?.();
        }
    };

    return <button type="button" disabled={disabled || busy} onClick={remove}
        aria-label={`Delete pending invoice ${label} from queue`} title="Delete from queue"
        className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-xl px-2 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 disabled:opacity-50">
        {busy ? <Loader2 className="animate-spin" size={16}/> : <Trash2 size={16}/>}
        {!compact && (busy ? 'Deleting…' : 'Delete from queue')}
    </button>;
}
