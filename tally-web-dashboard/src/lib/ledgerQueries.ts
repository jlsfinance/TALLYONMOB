import { loadLedgerHistory } from './ledgerPeriod.mjs';

export const ledgerCache = { staleTime: 30_000, cacheTime: 180_000, retry: false };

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
            if (!ledgerData && isUUID) throw new Error('Ledger not found for this company');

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
