const text = value => String(value ?? '').trim();
const money = value => String(Number(value) || 0);
const ITEM_TYPES = new Set(['Sales', 'Purchase', 'Credit Note', 'Debit Note']);
const MONEY_TYPES = new Set(['Receipt', 'Payment', 'Contra', 'Journal']);
const LEDGER_TYPES = new Set(['Journal', 'Contra']);

export function voucherSnapshot(value = {}) {
  const vtype = text(value.voucher_type_name || value.voucher_type);
  const isItem = ITEM_TYPES.has(vtype);
  return {
    voucher_type_name: vtype,
    party_name: text(value.party_name),
    voucher_date: text(value.voucher_date).slice(0, 10),
    total_amount: money(value.total_amount ?? value.grand_total ?? value.amount),
    taxable_amount: money(value.taxable_amount ?? value.subtotal),
    cgst_amount: money(value.cgst_amount), sgst_amount: money(value.sgst_amount), igst_amount: money(value.igst_amount),
    freight_amount: isItem ? money(value.freight_amount) : '0',
    packing_amount: isItem ? money(value.packing_amount) : '0',
    round_off: money(value.round_off), discount_amount: money(value.discount_amount),
    place_of_supply: isItem ? text(value.place_of_supply) : '',
    party_gstin: isItem ? text(value.party_gstin) : '',
    party_address: isItem ? text(value.party_address) : '',
    cash_bank_ledger: MONEY_TYPES.has(vtype) ? text(value.cash_bank_ledger) : '',
    narration: text(value.narration),
    ledger_entries: LEDGER_TYPES.has(vtype)
      ? (value.ledger_entries || value.entries || []).map(e => ({
          ledger_name: text(e.ledger_name),
          is_debit: e.is_debit === true || e.is_debit === 'true' || String(e.type || '').trim().toLowerCase() === 'dr',
          amount: money(e.amount)
        }))
      : [],
    inventory_entries: (value.inventory_entries || []).map(i => ({
      name: text(i.stock_item || i.stock_item_name || i.item_name || i.name),
      quantity: money(i.quantity), rate: money(i.rate), amount: money(i.amount),
      discount: money(i.discount ?? i.discount_percent), gst_rate: money(i.gst_rate), hsn_code: text(i.hsn_code), unit: text(i.unit)
    }))
  };
}
export function makeEditAudit(original, proposed, editor, priorAudit) {
  const before = voucherSnapshot(priorAudit?.original || original);
  const after = voucherSnapshot(proposed);
  const labels = {
    voucher_type_name: 'Voucher type', party_name: 'Party', voucher_date: 'Date',
    taxable_amount: 'Taxable value (INR)', total_amount: 'Amount (INR)',
    cgst_amount: 'CGST (INR)', sgst_amount: 'SGST (INR)', igst_amount: 'IGST (INR)',
    freight_amount: 'Freight (INR)', packing_amount: 'Packing (INR)',
    round_off: 'Round off (INR)', discount_amount: 'Bill discount (INR)',
    place_of_supply: 'Place of supply', party_gstin: 'Party GSTIN', party_address: 'Billing address',
    cash_bank_ledger: 'Cash / bank ledger', narration: 'Narration',
    inventory_entries: 'Items', ledger_entries: 'Debit / credit entries'
  };
  const display = value => Array.isArray(value)
    ? value.map(i => i.ledger_name !== undefined ? `${i.ledger_name}: ${i.is_debit ? 'Dr' : 'Cr'} ${i.amount}` : `${i.name}: qty ${i.quantity}, rate ${i.rate}, amount ${i.amount}, discount ${i.discount}, GST ${i.gst_rate}%, HSN ${i.hsn_code || '—'}, unit ${i.unit || '—'}`).join('; ') || '—'
    : text(value) || '—';
  const changes = Object.entries(labels).filter(([key]) => JSON.stringify(before[key]) !== JSON.stringify(after[key]))
    .map(([key, label]) => ({ field: key, label, before: display(before[key]), after: display(after[key]) }));
  return { version: 1, original: before, proposed: after, changes, edited_at: new Date().toISOString(), edited_by: editor || 'Syncora user' };
}

export function revisePendingVoucher(existing, proposed, editor) {
  const isEdit = existing.is_modification === true || Boolean(existing.original_voucher_id);
  return {
    ...existing, ...proposed,
    ...(isEdit ? { is_modification: true, edit_audit: makeEditAudit(existing, proposed, editor, existing.edit_audit) } : {})
  };
}
