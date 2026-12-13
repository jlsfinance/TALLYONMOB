import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { addMissingLedgerPhone } from '@/lib/invoicePartyPhone.mjs';
import { ledgerApi, pendingTransactionApi, supabase } from '@/lib/insforge';
import {
    LEDGER_PHONE_UPDATE_TYPE, buildLedgerPhoneUpdatePayload, isPersistedLedgerId, matchesLedgerPhoneTx, normalizeLedgerPhone,
} from '@/lib/ledgerPhone.mjs';

export interface LedgerPhoneContact {
    id: string;
    name: string;
    phone?: string | null;
    guid?: string | null;
    master_id?: string | number | null;
    parent?: string | null;
    parent_group?: string | null;
}

type PhonePayload = ReturnType<typeof buildLedgerPhoneUpdatePayload>;

export interface LedgerPhoneUpdate {
    id?: string;
    transaction_type: string;
    status: string;
    voucher_data: PhonePayload;
    error_message?: string | null;
}

const nameKey = (name: string) => name.trim().toLowerCase();
const errorMessage = (error: unknown, fallback: string) =>
    (error as { message?: string } | null)?.message || fallback;

type SaveResult = { error: string; phone?: never; queueError?: never }
    | { phone: string; queueError?: string; error?: never };

export function useLedgerPhoneUpdates(companyId?: string, invoiceLedgerId?: string) {
    const queryClient = useQueryClient();
    const queryKey = ['ledger-phone-updates', companyId];
    const invoiceMode = invoiceLedgerId !== undefined;
    if (invoiceMode) queryKey.push(invoiceLedgerId);
    const [tracking, setTracking] = useState(false);
    const [queueFailures, setQueueFailures] = useState<Record<string, LedgerPhoneUpdate>>({});
    const updates = useQuery<LedgerPhoneUpdate[]>(queryKey, async () => {
        const { data, error } = invoiceMode
            ? await supabase.from('pending_transactions')
                .select('id,transaction_type,status,created_at,voucher_data,error_message')
                .eq('company_id', companyId).eq('transaction_type', LEDGER_PHONE_UPDATE_TYPE)
                .eq('voucher_data->>ledger_id', invoiceLedgerId)
                .order('created_at', { ascending: false }).limit(1)
            : await pendingTransactionApi.listByType(companyId, LEDGER_PHONE_UPDATE_TYPE);
        if (error) throw error;
        return data || [];
    }, {
        enabled: !!companyId && (!invoiceMode || (!!invoiceLedgerId && (tracking || !!queryClient.getQueryData(queryKey)))),
        staleTime: 0,
        refetchOnWindowFocus: true,
        refetchInterval: rows => rows?.some(row => row.status === 'pending' || row.status === 'processing') ? 5000 : false,
    });

    const latest = useMemo(() => {
        const byId = new Map<string, LedgerPhoneUpdate>();
        const byName = new Map<string, LedgerPhoneUpdate>();
        for (const row of updates.data || []) {
            const id = row.voucher_data?.ledger_id;
            if (isPersistedLedgerId(id)) {
                if (!byId.has(id)) byId.set(id, row);
            }
            const name = nameKey(row.voucher_data?.ledger_name || row.voucher_data?.party_name || '');
            if (name && !byName.has(name)) byName.set(name, row);
        }
        return { byId, byName };
    }, [updates.data]);

    const getStatus = (ledger: LedgerPhoneContact | null) => {
        if (!ledger?.name) return null;
        const local = queueFailures[`${companyId}:${ledger.id}`];
        const nameMatch = latest.byName.get(nameKey(ledger.name));
        const row = local || latest.byId.get(ledger.id) || nameMatch;
        if (!row || !matchesLedgerPhoneTx(row, ledger)) return null;
        const currentPhone = normalizeLedgerPhone(ledger.phone);
        const queuedPhone = normalizeLedgerPhone(row.voucher_data?.phone);
        const samePhone = currentPhone.valid && queuedPhone.valid && currentPhone.phone === queuedPhone.phone;
        // A name-only ledger can exist on the detail page before Tally has synced its master.
        return samePhone || (!ledger.phone && !isPersistedLedgerId(ledger.id)) ? row : null;
    };

    const rememberQueueResult = async (ledgerId: string, row: LedgerPhoneUpdate) => {
        const failureKey = `${companyId}:${ledgerId}`;
        setQueueFailures(previous => {
            const next = { ...previous };
            if (row.status === 'queue_failed') next[failureKey] = row;
            else delete next[failureKey];
            return next;
        });
        if (row.status === 'queue_failed') return;
        await queryClient.cancelQueries({ queryKey, exact: true });
        queryClient.setQueryData<LedgerPhoneUpdate[]>(queryKey, previous => [
            row, ...(previous || []).filter(item => item.id !== row.id),
        ]);
        if (invoiceMode) {
            setTracking(true);
            void queryClient.invalidateQueries({ queryKey: ['ledger-phone-updates', companyId], exact: true });
        }
        void queryClient.invalidateQueries({ queryKey, exact: true });
    };

    const queuePhone = async (payload: PhonePayload): Promise<LedgerPhoneUpdate> => {
        try {
            const { data, error } = await pendingTransactionApi.createLedgerPhoneUpdate(companyId, payload);
            if (error) throw error;
            return data || { transaction_type: LEDGER_PHONE_UPDATE_TYPE, status: 'pending', voucher_data: payload };
        } catch (error) {
            return {
                transaction_type: LEDGER_PHONE_UPDATE_TYPE,
                status: 'queue_failed',
                voucher_data: payload,
                error_message: errorMessage(error, 'Could not queue the phone update'),
            };
        }
    };

    const savePhone = async (ledger: LedgerPhoneContact | null, input: string): Promise<SaveResult> => {
        const normalized = normalizeLedgerPhone(input);
        if (!normalized.valid || !normalized.phone) return { error: normalized.error || 'Enter a valid phone number' };
        if (!companyId || !ledger?.name) return { error: 'Company or ledger details are missing' };

        const phone = normalized.phone;
        const hasAppLedger = isPersistedLedgerId(ledger.id);
        if (invoiceMode && (!hasAppLedger || ledger.id !== invoiceLedgerId)) return { error: 'Reload the invoice to confirm the party.' };
        if (hasAppLedger) {
            try {
                if (invoiceMode) {
                    await addMissingLedgerPhone(supabase, companyId, ledger, phone);
                } else {
                    const { error } = await ledgerApi.updatePhone(companyId, ledger.id, phone);
                    if (error) throw error;
                }
            } catch (error) {
                return { error: errorMessage(error, 'Could not update phone number') };
            }
        }

        const payload = buildLedgerPhoneUpdatePayload({ ledger, phone, previousPhone: ledger.phone?.trim() || null });
        const row = await queuePhone(payload);
        if (row.status === 'queue_failed' && !hasAppLedger) {
            return { error: row.error_message || 'Could not queue the phone update' };
        }
        await rememberQueueResult(ledger.id, row);
        return { phone, queueError: row.status === 'queue_failed' ? row.error_message || 'Could not queue the phone update' : undefined };
    };

    const retryPhone = async (ledgerId: string, update: LedgerPhoneUpdate) => {
        if (update.status === 'queue_failed') {
            const row = await queuePhone(update.voucher_data);
            await rememberQueueResult(ledgerId, row);
            if (row.status === 'queue_failed') throw new Error(row.error_message || 'Could not queue retry');
        } else if (update.status === 'failed' && update.id) {
            const { data, error } = await pendingTransactionApi.retry(update.id);
            if (error) throw error;
            await rememberQueueResult(ledgerId, data || { ...update, status: 'pending', error_message: null });
        }
    };

    return { getStatus, savePhone, retryPhone, statusUnavailable: updates.isError };
}
