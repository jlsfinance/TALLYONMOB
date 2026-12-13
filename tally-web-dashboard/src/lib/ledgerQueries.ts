import { loadLedgerHistory } from './ledgerPeriod.mjs';

export const ledgerCache = { staleTime: 30_000, cacheTime: 180_000, retry: false };

export function historyQuery(db: any, userId: string, companyId: string, name: string) {
    return {
        ...ledgerCache,
        queryKey: ['ledger-history', userId, companyId, name],
        queryFn: () => loadLedgerHistory(db, companyId, name),
    };
}
