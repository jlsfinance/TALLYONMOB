import {
  withInvoiceDocuments,
  normalizeBillAllocations,
  normalizeBankAllocations,
  normalizeCostCentreAllocations,
} from './voucherExtendedFields.mjs';

const text = value => String(value ?? '').trim();
const isoDate = value => text(value).slice(0, 10);
const money = value => String(Number(value) || 0);
const ITEM_TYPES = new Set(['Sales', 'Purchase', 'Credit Note', 'Debit Note']);
const CASH_BANK_TYPES = new Set(['Receipt', 'Payment']);
const LEDGER_TYPES = new Set(['Journal', 'Contra']);

const EXTENDED_ITEM_LABELS = {
  effective_date: 'Effective date',
  is_optional: 'Optional voucher',
  is_post_dated: 'Post-dated voucher',
  voucher_number_series: 'Voucher series',
  party_mailing_name: 'Party mailing name',
  gst_registration_type: 'GST registration type',
  party_state: 'Party state',
  party_pincode: 'Party pincode',
  party_country: 'Party country',
  consignee_name: 'Consignee name',
  consignee_gstin: 'Consignee GSTIN',
  consignee_state: 'Consignee state',
  consignee_pincode: 'Consignee pincode',
  consignee_country: 'Consignee country',
  consignee_address: 'Consignee address',
  delivery_note: 'Delivery note',
  delivery_note_date: 'Delivery note date',
  dispatch_doc_no: 'Dispatch doc no',
  dispatch_through: 'Dispatched through',
  destination: 'Destination',
  carrier_name: 'Carrier',
  lr_number: 'LR / RR number',
  lr_date: 'LR date',
  vehicle_number: 'Vehicle number',
  dispatch_from_name: 'Dispatch from name',
  dispatch_from_place: 'Dispatch from place',
  dispatch_from_state: 'Dispatch from state',
  dispatch_from_pincode: 'Dispatch from pincode',
  bill_to_place: 'Bill to place',
  ship_to_place: 'Ship to place',
  buyers_order_number: "Buyer's order no",
  buyers_order_date: "Buyer's order date",
  payment_terms: 'Payment terms',
  other_references: 'Other references',
  terms_of_delivery: 'Terms of delivery',
  eway_bill_number: 'E-Way Bill no',
  eway_bill_date: 'E-Way Bill date',
  eway_doc_type: 'EWB document type',
  eway_sub_type: 'EWB sub type',
  eway_distance_km: 'EWB distance (km)',
  eway_transport_mode: 'EWB transport mode',
  eway_transporter_name: 'EWB transporter',
  eway_transporter_id: 'EWB transporter ID',
  eway_doc_date: 'EWB transport document date',
  eway_doc_no: 'EWB doc no',
  eway_vehicle_number: 'EWB vehicle no',
  eway_vehicle_type: 'EWB vehicle type',
  eway_consignor_place: 'EWB consignor place',
  eway_consignor_pincode: 'EWB consignor pincode',
  eway_consignee_place: 'EWB consignee place',
  eway_consignee_pincode: 'EWB consignee pincode',
  original_invoice_number: 'Original invoice no',
  original_invoice_date: 'Original invoice date',
  gst_nature_of_return: 'Reason for issue',
  is_reverse_charge: 'Reverse charge (RCM)',
  is_ecommerce_supply: 'E-Commerce supply',
  ecommerce_gstin: 'E-Commerce GSTIN',
  gst_supply_type: 'GST supply type',
  shipping_bill_no: 'Shipping bill no',
  shipping_bill_date: 'Shipping bill date',
  port_code: 'Port code',
  lut_number: 'LUT number',
  lut_date: 'LUT date',
  lut_expiry_date: 'LUT expiry date',
  bond_number: 'Bond number',
  bill_of_entry_no: 'Bill of entry no',
  bill_of_entry_date: 'Bill of entry date',
  irn: 'e-Invoice IRN',
  irn_ack_no: 'IRN Ack no',
  irn_ack_date: 'IRN Ack date',
};

const DATE_SET = new Set([
  'effective_date', 'delivery_note_date', 'lr_date', 'buyers_order_date',
  'eway_bill_date', 'eway_doc_date', 'original_invoice_date', 'shipping_bill_date',
  'lut_date', 'lut_expiry_date', 'bill_of_entry_date', 'irn_ack_date',
]);

const BOOL_SET = new Set(['is_optional', 'is_post_dated', 'is_reverse_charge', 'is_ecommerce_supply']);

export function voucherSnapshot(value = {}) {
  const vtype = text(value.voucher_type_name || value.voucher_type);
  const isItem = ITEM_TYPES.has(value.voucher_family || vtype);
  const details = (value.tally_invoice_details && typeof value.tally_invoice_details === 'object')
    ? value.tally_invoice_details
    : {};
  const readExt = (k) => value[k] !== undefined ? value[k] : details[k];

  const snap = {
    voucher_type_name: vtype,
    voucher_family: value.voucher_family || vtype,
    voucher_number: text(value.voucher_number),
    sales_ledger: text(value.sales_ledger),
    purchase_ledger: text(value.purchase_ledger),
    party_name: text(value.party_name),
    voucher_date: isoDate(value.voucher_date),
    reference_number: text(readExt('reference_number')),
    reference_date: isoDate(readExt('reference_date')),
    total_amount: money(value.total_amount ?? value.grand_total ?? value.amount),
    taxable_amount: money(value.taxable_amount ?? value.subtotal),
    cgst_amount: money(value.cgst_amount), sgst_amount: money(value.sgst_amount), igst_amount: money(value.igst_amount),
    cess_amount: isItem ? money(value.cess_amount) : '0',
    additional_ledgers:isItem ? JSON.stringify(value.additional_ledgers || []) : '[]',
    freight_amount: isItem ? money(value.freight_amount) : '0',
    packing_amount: isItem ? money(value.packing_amount) : '0',
    round_off: money(value.round_off), discount_amount: money(value.discount_amount),
    place_of_supply: isItem ? text(readExt('place_of_supply')) : '',
    party_gstin: isItem ? text(readExt('party_gstin')) : '',
    party_address: isItem ? text(readExt('party_address')) : '',
    cash_bank_ledger: CASH_BANK_TYPES.has(vtype) ? text(value.cash_bank_ledger) : '',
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
      discount: money(i.discount ?? i.discount_percent), gst_rate: money(i.gst_rate), cess_rate: money(i.cess_rate),
      cess_amount: money(i.cess_amount), hsn_code: text(i.hsn_code), unit: text(i.unit),
      item_description: text(i.item_description),
      godown_name: text(i.godown_name),
      batch_name: text(i.batch_name),
      mfg_date: isoDate(i.mfg_date),
      expiry_date: text(i.expiry_date),
      tracking_number: text(i.tracking_number),
      order_number: text(i.order_number),
      cost_centre: text(i.cost_centre),
      actual_quantity: i.actual_quantity != null && Number(i.actual_quantity) !== Number(i.quantity) ? money(i.actual_quantity) : '',
      billed_quantity: i.billed_quantity != null && Number(i.billed_quantity) !== Number(i.quantity) ? money(i.billed_quantity) : '',
    })),
    bill_allocations: normalizeBillAllocations(readExt('bill_allocations')),
    bank_allocations: normalizeBankAllocations(readExt('bank_allocations')),
    cost_centre_allocations: normalizeCostCentreAllocations(readExt('cost_centre_allocations')),
  };

  for (const key of Object.keys(EXTENDED_ITEM_LABELS)) {
    const raw = readExt(key);
    if (BOOL_SET.has(key)) snap[key] = raw ? 'Yes' : '';
    else if (DATE_SET.has(key)) snap[key] = isoDate(raw);
    else snap[key] = text(raw);
  }
  return snap;
}

export function makeEditAudit(original, proposed, editor, priorAudit) {
  const before = voucherSnapshot(priorAudit?.original || original);
  const after = voucherSnapshot(proposed);
  const labels = {
    voucher_number: 'Voucher number', sales_ledger: 'Sales ledger', purchase_ledger: 'Purchase ledger',
    voucher_type_name: 'Voucher type', party_name: 'Party', voucher_date: 'Date',
    reference_number: 'Reference number', reference_date: 'Reference date',
    taxable_amount: 'Taxable value (INR)', total_amount: 'Amount (INR)',
    cgst_amount: 'CGST (INR)', sgst_amount: 'SGST (INR)', igst_amount: 'IGST (INR)', cess_amount: 'Cess (INR)',
    additional_ledgers:'Additional ledgers', freight_amount: 'Freight (INR)', packing_amount: 'Packing (INR)',
    round_off: 'Round off (INR)', discount_amount: 'Bill discount (INR)',
    place_of_supply: 'Place of supply', party_gstin: 'Party GSTIN', party_address: 'Billing address',
    cash_bank_ledger: 'Cash / bank ledger', narration: 'Narration',
    ...EXTENDED_ITEM_LABELS,
    bill_allocations: 'Bill-by-bill references',
    bank_allocations: 'Bank / instrument details',
    cost_centre_allocations: 'Cost centre allocations',
    inventory_entries: 'Items', ledger_entries: 'Debit / credit entries'
  };
  const formatAlloc = (key, rows) => {
    if (!rows.length) return '—';
    if (key === 'bill_allocations') return rows.map(b => `${b.bill_name || b.bill_type} (${b.bill_type}): ${b.amount}`).join('; ');
    if (key === 'bank_allocations') return rows.map(b => `${b.transaction_type} ${b.instrument_number || b.transfer_mode || b.bank_name}: ${b.amount}`).join('; ');
    if (key === 'cost_centre_allocations') return rows.map(c => `${c.cost_centre}: ${c.amount}`).join('; ');
    return '—';
  };
  const display = (key, value) => {
    if (key === 'bill_allocations' || key === 'bank_allocations' || key === 'cost_centre_allocations') {
      return formatAlloc(key, value);
    }
    if (Array.isArray(value)) {
      return value.map(i => {
        if (i.ledger_name !== undefined) return `${i.ledger_name}: ${i.is_debit ? 'Dr' : 'Cr'} ${i.amount}`;
        const extras = [
          i.item_description ? `desc ${i.item_description}` : '',
          i.godown_name ? `godown ${i.godown_name}` : '',
          i.batch_name ? `batch ${i.batch_name}` : '',
          i.mfg_date ? `mfg ${i.mfg_date}` : '',
          i.expiry_date ? `exp ${i.expiry_date}` : '',
          i.tracking_number ? `trk ${i.tracking_number}` : '',
          i.order_number ? `ord ${i.order_number}` : '',
          i.cost_centre ? `cc ${i.cost_centre}` : '',
        ].filter(Boolean);
        return `${i.name}: qty ${i.quantity}, rate ${i.rate}, amount ${i.amount}, discount ${i.discount}, GST ${i.gst_rate}%, Cess ${i.cess_rate}% / ${i.cess_amount}, HSN ${i.hsn_code || '—'}, unit ${i.unit || '—'}${extras.length ? ', ' + extras.join(', ') : ''}`;
      }).join('; ') || '—';
    }
    return text(value) || '—';
  };
  const changes = Object.entries(labels).filter(([key]) => JSON.stringify(before[key]) !== JSON.stringify(after[key]))
    .map(([key, label]) => ({ field: key, label, before: display(key, before[key]), after: display(key, after[key]) }));
  return { version: 1, original: before, proposed: after, changes, edited_at: new Date().toISOString(), edited_by: editor || 'Syncora user' };
}

export function revisePendingVoucher(existing, proposed, editor) {
  const isEdit = existing.is_modification === true || Boolean(existing.original_voucher_id);
  return withInvoiceDocuments({
    ...existing, ...proposed,
    ...(isEdit ? { is_modification: true, edit_audit: makeEditAudit(existing, proposed, editor, existing.edit_audit) } : {})
  });
}
