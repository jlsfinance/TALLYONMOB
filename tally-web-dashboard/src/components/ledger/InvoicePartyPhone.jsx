import {useRef, useState} from 'react';
import {Phone, Plus, X, RefreshCw} from 'lucide-react';
import {useQueryClient} from '@tanstack/react-query';
import {useLedgerPhoneUpdates} from '@/hooks/useLedgerPhoneUpdates';
import {LedgerPhoneSyncStatus} from '@/components/ledger/LedgerPhoneSyncStatus';
import {invoicePartyPhone, invoicePhoneTarget} from '@/lib/invoicePartyPhone.mjs';

export function InvoicePartyPhone({invoice, companyId, canEdit, loading, onSaved, desktop = false}) {
    const dialog = useRef(null);
    const busy = useRef(false);
    const drag = useRef(null);
    const dismiss = () => {
        if (busy.current) return;
        dialog.current.close();
        dialog.current.querySelector('form').reset();
        setError('');
    };
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');
    const client = useQueryClient();
    const ledger = invoice.party_ledger;
    const updates = useLedgerPhoneUpdates(companyId, ledger?.id || '');
    const target = invoicePhoneTarget(invoice, companyId, canEdit);
    const phone = invoicePartyPhone(invoice);
    const status = updates.getStatus(ledger);
    const save = async event => {
        event.preventDefault();
        if (busy.current || loading || !target) return;
        busy.current = true;
        setSaving(true);
        setError('');
        try {
            const result = await updates.savePhone(target, event.currentTarget.elements.mobile.value);
            if (result.error) {
                setError(result.error);
                return;
            }
            client.setQueryData(['party-mobile-numbers', companyId], rows =>
                rows?.map(row => row.id === target.id ? {...row, phone: result.phone} : row));
            void client.invalidateQueries({queryKey:['ledgers', companyId]});
            void client.invalidateQueries({predicate: query => query.queryKey[0] === 'invoice-preview-v2'
                && query.queryKey[2] === companyId && query.state.data?.invoice?.party_ledger_id === target.id});
            onSaved(result.phone);
            dialog.current?.close();
        } catch (e) {
            setError(e.message || 'Could not save the mobile number.');
        } finally {
            busy.current = false;
            setSaving(false);
        }
    };
    if (!phone && (!target || loading)) return null;
    if (desktop && phone && !status) return null;
    return <div className="invoice-party-phone print:hidden">
        {phone ? <p>{phone}</p> : <button type="button" className="invoice-add-phone"
            onClick={() => {setError(''); dialog.current.showModal(); dialog.current.querySelector('input').focus();}}>
            <Plus size={15} aria-hidden="true"/> Add mobile number
        </button>}
        <LedgerPhoneSyncStatus inline update={status} onRetry={canEdit && status ? row => updates.retryPhone(ledger.id, row) : undefined}/>
        {updates.statusUnavailable && status && <p role="alert">Tally status unavailable</p>}
        {target && <dialog ref={dialog} aria-labelledby="invoice-phone-title" className="invoice-phone-sheet"
            onClick={event => { if (event.target === event.currentTarget) dismiss(); }}
            onCancel={event => { event.preventDefault(); dismiss(); }}>
            <form onSubmit={save} noValidate>
                <div className="invoice-phone-grip" aria-hidden="true"
                    onPointerDown={event => {
                        event.currentTarget.setPointerCapture(event.pointerId);
                        drag.current = event.clientY;
                    }}
                    onPointerMove={event => {
                        if (drag.current !== null) dialog.current.style.translate = '0 ' + Math.max(0, event.clientY - drag.current) + 'px';
                    }}
                    onPointerUp={event => {
                        if (drag.current !== null && event.clientY - drag.current > 55) dismiss();
                        drag.current = null;
                        dialog.current.style.translate = '';
                    }}
                    onPointerCancel={() => {drag.current = null; dialog.current.style.translate = '';}}/>
                <div className="invoice-phone-titlebar">
                    <h3 id="invoice-phone-title">Add mobile number</h3>
                    <button type="button" aria-label="Close" disabled={saving} onClick={dismiss}><X size={19}/></button>
                </div>
                <div className="invoice-phone-party">
                    <span aria-hidden="true">{target.name.trim().split(/\s+/).slice(0,2).map(word => word[0]).join('').toUpperCase()}</span>
                    <div><b>{target.name}</b><small>Party ledger</small></div>
                </div>
                <label htmlFor="invoice-phone">Mobile number</label>
                <div className="invoice-phone-field">
                    <Phone size={18} aria-hidden="true"/>
                    <input id="invoice-phone" name="mobile" type="tel" inputMode="tel" autoComplete="off" required
                        placeholder="Enter mobile number" disabled={saving} aria-invalid={!!error}
                        aria-describedby={error ? 'invoice-phone-error' : 'invoice-phone-hint'} onChange={() => setError('')}/>
                </div>
                {error ? <div id="invoice-phone-error" role="alert">{error}</div>
                    : <div id="invoice-phone-hint">This number will also be updated in Tally when the connector syncs.</div>}
                <button type="submit" className="invoice-phone-submit" disabled={saving}>
                    <RefreshCw size={17} className={saving ? 'animate-spin' : ''} aria-hidden="true"/>
                    {saving ? 'Saving…' : 'Save & Sync to Tally'}
                </button>
            </form>
        </dialog>}
    </div>;
}
