import {isPersistedLedgerId} from './ledgerPhone.mjs';
import {masterNameKey} from './invoiceMasterFields.mjs';

export function invoicePartyPhone(invoice) {
    return [invoice?.party_ledger?.phone, invoice?.party_ledger?.mobile, invoice?.party_phone, invoice?.party_mobile]
        .map(value => String(value ?? '').trim()).find(Boolean) || '';
}

export function invoicePhoneTarget(invoice, companyId, canEdit) {
    const ledger = invoice?.party_ledger;
    if (!canEdit || !companyId || invoice?.company_id !== companyId || invoicePartyPhone(invoice)) return null;
    if (!isPersistedLedgerId(ledger?.id) || ledger.is_deleted || ledger.company_id !== companyId) return null;
    if (invoice.party_ledger_id !== ledger.id || !ledger.name || invoice.ambiguousParty) return null;
    const name = masterNameKey(ledger.name);
    if (!name || name !== masterNameKey(invoice.party_ledger_name) || ['cash','unknown party'].includes(name)) return null;
    if (['cash-in-hand','bank accounts','bank od a/c'].includes(masterNameKey(ledger.parent || ledger.parent_group))) return null;
    return ledger;
}

// Only add to the same missing value that was loaded. A newer contact must win.
export async function addMissingLedgerPhone(db, companyId, ledger, phone) {
    if (!companyId || !isPersistedLedgerId(ledger.id) || String(ledger.phone ?? '').trim()) {
        throw new Error('Reload the invoice and check the party number.');
    }
    let query = db.from('ledgers').update({phone}).eq('company_id',companyId)
        .eq('id',ledger.id).eq('name',ledger.name).eq('is_deleted',false);
    query = ledger.phone == null ? query.is('phone', null) : query.eq('phone',ledger.phone);
    const {data, error} = await query.select('id').maybeSingle();
    if (error) throw error;
    if (!data) throw new Error('The party has changed or cannot be edited. Reload the invoice before trying again.');
}
