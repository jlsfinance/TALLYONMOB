export const LEDGER_PHONE_UPDATE_TYPE = 'LEDGER_PHONE_UPDATE';

export function isPersistedLedgerId(id) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id || '');
}

const PHONE_INVALID_ERROR =
  'Enter a valid 7–15 digit phone number (e.g. 9876543210 or +91 9876543210)';

/**
 * Validates and normalizes a ledger phone input.
 * Accepts 7-15 digits with optional leading '+' and formatting characters [().\s-].
 */
export function normalizeLedgerPhone(raw) {
  if (typeof raw !== 'string') {
    return { valid: false, error: PHONE_INVALID_ERROR };
  }

  const cleanedDisplay = raw.trim().replace(/\s+/g, ' ');
  if (!cleanedDisplay) {
    return { valid: false, error: PHONE_INVALID_ERROR };
  }

  const dialable = cleanedDisplay.replace(/[().\s-]/g, '');
  if (!/^\+?[0-9]{7,15}$/.test(dialable)) {
    return { valid: false, error: PHONE_INVALID_ERROR };
  }

  return {
    valid: true,
    phone: cleanedDisplay,
    dialable,
  };
}

/**
 * Builds the `voucher_data` payload stored in `pending_transactions` for Tally reverse sync.
 */
export function buildLedgerPhoneUpdatePayload({ ledger, phone, previousPhone }) {
  const ledgerName = String(ledger?.name || '').trim();
  return {
    ledger_id: ledger?.id || null,
    ledger_guid: ledger?.guid || null,
    master_id: ledger?.master_id || null,
    ledger_name: ledgerName,
    party_name: ledgerName,
    parent_group: ledger?.parent_group || ledger?.parent || null,
    phone,
    previous_phone: previousPhone || null,
  };
}

/**
 * Matches a `pending_transactions` row to the target ledger record.
 */
export function matchesLedgerPhoneTx(tx, ledger) {
  if (!tx || tx.transaction_type !== LEDGER_PHONE_UPDATE_TYPE || !ledger) {
    return false;
  }

  const vd = tx.voucher_data && typeof tx.voucher_data === 'object' ? tx.voucher_data : {};
  if (vd.ledger_id && ledger.id) {
    if (vd.ledger_id === ledger.id) return true;
    if (isPersistedLedgerId(vd.ledger_id) && isPersistedLedgerId(ledger.id)) return false;
  }

  const targetName = String(ledger.name || '').trim().toLowerCase();
  if (!targetName) {
    return false;
  }

  const txLedgerName = String(vd.ledger_name || '').trim().toLowerCase();
  const txPartyName = String(vd.party_name || '').trim().toLowerCase();
  return txLedgerName === targetName || txPartyName === targetName;
}
