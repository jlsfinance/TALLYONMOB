import { reconcileLedgerPeriod, loadLedgerHistory, readVisibleLedgers, canBatchLedger } from './ledgerPeriod.mjs';

export const ledgerCache = { staleTime: 30_000, cacheTime: 180_000, retry: false };

// Retain opened ledgers longer than prefetched rows and detailed item lists.
export const openedLedgerCacheTime = 15 * 60_000;

export class LedgerNotFound extends Error {}

// The history object belongs to one user/company/party query. Keep just its
// latest calculation and let it expire with the history (including on logout).
const statements = new WeakMap<object, {
    key: string;
    value: ReturnType<typeof reconcileLedgerPeriod>;
}>();

export function cachedLedgerPeriod(history: Awaited<ReturnType<typeof loadLedgerHistory>>,
    ledger: any, from: string, to: string) {
    const closing = ledger.current_balance ?? ledger.closing_balance;
    const key = JSON.stringify([ledger.id, ledger.name, ledger.opening_balance, closing, ledger.synced_at, from, to]);
    const cached = statements.get(history);
    if (cached?.key === key) return cached.value;
    const value = reconcileLedgerPeriod(history.vouchers, history.entries, ledger.opening_balance,
        from, to, closing, ledger.synced_at);
    statements.set(history, {key, value});
    return value;
}

export function historyQuery(db: any, userId: string, companyId: string, name: string) {
    return {
        ...ledgerCache,
        queryKey: ['ledger-history', userId, companyId, name],
        queryFn: () => loadLedgerHistory(db, companyId, name),
    };
}

export function masterQuery(supabase: any, userId: string, companyId: string, id: string) {
    return {
        ...ledgerCache,
        queryKey: ['ledger-master', userId, companyId, id],
        queryFn: async () => {
            // Ledger Master - supports both UUID and Party Name
            const isUUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id || '');
            let ledgerData: any = null;

            if (isUUID) {
                const { data, error } = await supabase
                    .from('ledgers')
                    .select('*')
                    .eq('id', id)
                    .eq('company_id', companyId)
                    .eq('is_deleted', false)
                    .maybeSingle();
                if (error) throw error;
                ledgerData = data;
            }

            if (!ledgerData && !isUUID) {
                const decodedName = decodeURIComponent(id).trim();
                const { data, error } = await supabase.from('ledgers').select('*')
                    .eq('company_id', companyId).eq('is_deleted', false)
                    .ilike('name', decodedName.replace(/[\\%_]/g, '\\$&')).maybeSingle();
                if (error) throw error;
                ledgerData = data;
            }
            if (!ledgerData && isUUID) throw new LedgerNotFound('Ledger not found for this company');

            const targetPartyName = ledgerData?.name || decodeURIComponent(id || '').trim();

            if (!ledgerData) {
                ledgerData = {
                    id: id,
                    name: targetPartyName,
                    company_id: companyId,
                    parent_group: 'Sundry Debtors',
                    opening_balance: null,
                    closing_balance: null
                };
            }
            return ledgerData;
        },
    };
}

export function warmLedger(client: import('@tanstack/react-query').QueryClient, db: any, userId: string, companyId: string, party: {id?:string;name:string}) {
    if (!companyId || !party.name) return;
    void import('../pages/LedgerDetailPage').catch(() => {});
    void client.prefetchQuery(masterQuery(db, userId, companyId, party.id || party.name));
    void client.prefetchQuery(historyQuery(db, userId, companyId, party.name));
}

type VisibleParty = { id: string; name: string; is_pending_create?: boolean };

export async function prepareVisibleLedgers(client: import('@tanstack/react-query').QueryClient,
    db: any, userId: string, companyId: string, visible: VisibleParty[]) {
    if (!userId || !companyId) return;
    const started = Date.now();
    const cold = (key: unknown[]) => {
        const state = client.getQueryState(key);
        return !state || (state.fetchStatus === 'idle' && (state.isInvalidated ||
            started - state.dataUpdatedAt >= ledgerCache.staleTime));
    };
    const parties = visible.filter(p => canBatchLedger(p) &&
        cold(masterQuery(db, userId, companyId, p.id).queryKey)).slice(0, 8);
    if (!parties.length) return;
    const results = await readVisibleLedgers(db, companyId, parties);
    for (const {master, history} of results) {
        const save = (key: unknown[], value: unknown) => {
            if (cold(key) && !client.getQueryState(key)?.isInvalidated) {
                client.setQueryData(key, value, {updatedAt:started});
            }
        };
        save(masterQuery(db, userId, companyId, master.id).queryKey, master);
        if (history) save(historyQuery(db, userId, companyId, master.name).queryKey, history);
    }
}
