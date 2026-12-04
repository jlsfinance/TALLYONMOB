import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Phone, Plus, Search } from 'lucide-react';
import toast from 'react-hot-toast';
import { Link } from 'react-router-dom';
import { LedgerPhoneSyncStatus } from '@/components/ledger/LedgerPhoneSyncStatus';
import { useAuth } from '@/contexts/AuthContext';
import { useLedgerPhoneUpdates, type LedgerPhoneContact } from '@/hooks/useLedgerPhoneUpdates';
import { useProgressiveList } from '@/hooks/useProgressiveList';
import { ledgerApi } from '@/lib/insforge';
import { collectGroupHierarchy, isLedgerInPartyGroup } from '@/lib/reportHelpers.mjs';

const field = 'min-h-11 w-full min-w-0 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-base text-[var(--on-surface)] sm:text-sm';
const button = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-[var(--border)] px-3 text-sm font-semibold text-[var(--on-surface)] hover:bg-[var(--background)] disabled:opacity-50';
const primaryButton = `${button} !border-transparent !bg-emerald-700 !text-white hover:!bg-emerald-800`;

type PhoneFilter = 'all' | 'with' | 'without';

async function loadPartyContacts(companyId: string): Promise<LedgerPhoneContact[]> {
    const [ledgers, groups] = await Promise.all([
        ledgerApi.listPartyContacts(companyId),
        ledgerApi.listGroupHierarchy(companyId),
    ]);
    if (ledgers.error) throw ledgers.error;
    if (groups.error) throw groups.error;

    const debtors = collectGroupHierarchy(groups.data || [], 'Sundry Debtors');
    const creditors = collectGroupHierarchy(groups.data || [], 'Sundry Creditors');
    return (ledgers.data || []).filter(ledger =>
        isLedgerInPartyGroup(ledger, 'receivable', debtors) || isLedgerInPartyGroup(ledger, 'payable', creditors));
}

export default function PartyMobileNumbersPage() {
    const { selectedCompany, can } = useAuth() as any;
    if (!selectedCompany?.id) return <p className="p-4 text-[var(--text-muted)]">Select a company to view party mobile numbers.</p>;
    return <PartyContacts key={selectedCompany.id} companyId={selectedCompany.id}
        companyName={selectedCompany.name} canEdit={can('Ledgers:Edit')} />;
}

function PartyContacts({ companyId, companyName, canEdit }: { companyId: string; companyName: string; canEdit: boolean }) {
    const [search, setSearch] = useState('');
    const [filter, setFilter] = useState<PhoneFilter>('all');
    const [edit, setEdit] = useState<{ id: string; input: string } | null>(null);
    const [saveError, setSaveError] = useState('');
    const [saving, setSaving] = useState(false);
    const queryClient = useQueryClient();
    const queryKey = ['party-mobile-numbers', companyId];
    const parties = useQuery(queryKey, () => loadPartyContacts(companyId));
    const updates = useLedgerPhoneUpdates(companyId);

    const filtered = useMemo(() => {
        const query = search.trim().toLowerCase();
        const digits = /^[\d+().\s-]+$/.test(query) ? query.replace(/\D/g, '') : '';
        return (parties.data || []).filter(ledger => {
            const phone = ledger.phone?.trim() || '';
            if (ledger.id === edit?.id) return true;
            if ((filter === 'with' && !phone) || (filter === 'without' && phone)) return false;
            return !query || ledger.name.toLowerCase().includes(query) || (!!digits && phone.replace(/\D/g, '').includes(digits));
        });
    }, [parties.data, search, filter, edit?.id]);
    const list = useProgressiveList(filtered, JSON.stringify(['party-mobile-numbers', companyId, filter, search]));

    const save = async (ledger: LedgerPhoneContact) => {
        if (!canEdit || saving || edit?.id !== ledger.id) return;
        setSaving(true);
        setSaveError('');
        try {
            const result = await updates.savePhone(ledger, edit.input);
            if (result.error !== undefined) {
                setSaveError(result.error);
                return;
            }
            queryClient.setQueryData<LedgerPhoneContact[]>(queryKey, previous => previous?.map(party =>
                party.id === ledger.id ? { ...party, phone: result.phone } : party));
            void queryClient.invalidateQueries({ queryKey: ['ledgers', companyId] });
            if (result.queueError) {
                // Keep the saved party and its retry action visible if it just left the active filter.
                setFilter('all');
                setSearch(ledger.name);
                toast('Phone saved in app. Tally sync could not be queued.', { icon: '⚠️' });
            } else {
                toast.success('Phone saved and queued for Tally');
            }
            setEdit(null);
        } finally {
            setSaving(false);
        }
    };

    return (
        <section className="mx-auto max-w-5xl min-w-0 space-y-4 px-1 pb-4 sm:space-y-5">
            <header className="flex flex-wrap items-end justify-between gap-3">
                <div className="min-w-0">
                    <h1 className="text-2xl font-bold text-[var(--on-surface)] sm:text-3xl">Party Mobile Numbers</h1>
                    <p className="mt-1 break-words text-sm text-[var(--text-muted)]">{companyName}</p>
                </div>
                <Link to="/ledgers" className="text-sm font-semibold text-[var(--on-surface)] underline underline-offset-4">Back to Parties</Link>
            </header>

            <div className="grid gap-2 sm:grid-cols-[1fr_12rem]">
                <label className="relative block">
                    <span className="sr-only">Search by party name or phone</span>
                    <Search size={18} aria-hidden="true" className="pointer-events-none absolute left-3 top-3.5 text-[var(--text-muted)]" />
                    <input type="search" className={`${field} pl-10`} placeholder="Search by party name or phone"
                        value={search} onChange={event => setSearch(event.target.value)} />
                </label>
                <label>
                    <span className="sr-only">Filter by phone number</span>
                    <select className={field} value={filter} onChange={event => setFilter(event.target.value as PhoneFilter)}>
                        <option value="all">All parties</option>
                        <option value="with">With phone number</option>
                        <option value="without">Without phone number</option>
                    </select>
                </label>
            </div>

            {updates.statusUnavailable && <p className="text-sm text-[var(--text-muted)]">Tally sync status is unavailable.</p>}
            {parties.isLoading && <p role="status" className="text-sm text-[var(--text-muted)]">Loading parties…</p>}
            {parties.isError && <div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-[var(--on-surface)]">
                Could not load party mobile numbers. <button type="button" className={button} onClick={() => void parties.refetch()}>Retry loading parties</button>
            </div>}
            {!parties.isLoading && !parties.isError && <>
                <p role="status" className="text-sm text-[var(--text-muted)]">
                    {filtered.length === 0 ? 'No matching parties' : `${filtered.length.toLocaleString()} ${filtered.length === 1 ? 'party' : 'parties'}`}
                </p>
                {!!list.visible.length && <ul className="divide-y divide-[var(--border)] overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)]">
                    {list.visible.map(ledger => {
                        const phone = ledger.phone?.trim();
                        const editing = edit?.id === ledger.id;
                        const status = updates.getStatus(ledger);
                        return <li key={ledger.id} className="space-y-3 px-3 py-3 sm:px-5">
                            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_auto] sm:gap-4">
                                <div className="min-w-0">
                                    <h2 className="break-words text-sm font-semibold text-[var(--on-surface)] sm:text-base">{ledger.name}</h2>
                                    <p className="break-words text-xs text-[var(--text-muted)]">{ledger.parent_group || ledger.parent}</p>
                                </div>
                                <div className="col-start-1 row-start-2 min-w-0 space-y-1.5 sm:col-start-auto sm:row-start-auto">
                                    <p className="break-words text-sm text-[var(--on-surface)]">{phone || 'No phone number'}</p>
                                    <LedgerPhoneSyncStatus update={status}
                                        onRetry={canEdit && !editing ? row => updates.retryPhone(ledger.id, row) : undefined} />
                                </div>
                                {canEdit && !editing && <button type="button" disabled={saving}
                                    className={`${button} col-start-2 row-span-2 row-start-1 sm:col-start-auto sm:row-span-1 sm:row-start-auto`}
                                    onClick={() => { setSaveError(''); setEdit({ id: ledger.id, input: phone || '' }); }}
                                    aria-label={`${phone ? 'Edit Phone' : 'Add Phone'} for ${ledger.name}`}>
                                    {phone ? <Phone size={15} aria-hidden="true" /> : <Plus size={16} aria-hidden="true" />}
                                    {phone ? 'Edit Phone' : 'Add Phone'}
                                </button>}
                            </div>
                            {canEdit && editing && <form className="space-y-2 border-t border-[var(--border)] pt-3"
                                onSubmit={event => { event.preventDefault(); void save(ledger); }}>
                                <label htmlFor="party-mobile-number" className="block text-sm font-medium text-[var(--on-surface)]">Phone number for {ledger.name}</label>
                                <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
                                    <input autoFocus type="tel" id="party-mobile-number" autoComplete="off" value={edit.input}
                                        disabled={saving} aria-invalid={!!saveError} aria-describedby={saveError ? 'party-phone-error' : undefined}
                                        className={field} onChange={event => { setEdit({ id: ledger.id, input: event.target.value }); setSaveError(''); }} />
                                    <div className="flex flex-wrap gap-2">
                                        <button type="submit" disabled={saving} className={primaryButton}>{saving ? 'Saving…' : 'Save & Sync to Tally'}</button>
                                        <button type="button" disabled={saving} className={button} onClick={() => setEdit(null)}>Cancel</button>
                                    </div>
                                </div>
                                {saveError && <p id="party-phone-error" role="alert" className="break-words text-sm text-rose-700 dark:text-rose-300">{saveError}</p>}
                            </form>}
                        </li>;
                    })}
                </ul>}
                {list.hasMore && <div ref={list.sentinelRef} className="text-center">
                    <button type="button" className={button} onClick={list.loadMore}>Show more parties</button>
                </div>}
            </>}
        </section>
    );
}
