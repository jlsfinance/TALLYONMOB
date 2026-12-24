const text = (v) => String(v ?? '').trim();
const isoDate = (v) => {
  const s = text(v);
  if (!s) return '';
  if (/^\d{8}$/.test(s)) return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
  return s.slice(0, 10);
};
const numVal = (v) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

export const EXTENDED_TEXT_FIELDS = [
  'effective_date',
  'voucher_number_series',
  'party_mailing_name',
  'party_gstin',
  'gst_registration_type',
  'party_state',
  'place_of_supply',
  'party_pincode',
  'party_country',
  'party_address',
  'consignee_name',
  'consignee_gstin',
  'consignee_state',
  'consignee_pincode',
  'consignee_country',
  'consignee_address',
  'delivery_note',
  'delivery_note_date',
  'dispatch_doc_no',
  'dispatch_through',
  'destination',
  'carrier_name',
  'lr_number',
  'lr_date',
  'vehicle_number',
  'dispatch_from_name',
  'dispatch_from_place',
  'dispatch_from_state',
  'dispatch_from_pincode',
  'bill_to_place',
  'ship_to_place',
  'buyers_order_number',
  'buyers_order_date',
  'payment_terms',
  'other_references',
  'terms_of_delivery',
  'eway_bill_number',
  'eway_bill_date',
  'eway_doc_date',
  'eway_doc_type',
  'eway_sub_type',
  'eway_distance_km',
  'eway_transport_mode',
  'eway_transporter_name',
  'eway_transporter_id',
  'eway_doc_no',
  'eway_vehicle_number',
  'eway_vehicle_type',
  'eway_consignor_place',
  'eway_consignor_pincode',
  'eway_consignee_place',
  'eway_consignee_pincode',
  'original_invoice_number',
  'original_invoice_date',
  'gst_nature_of_return',
  'ecommerce_gstin',
  'gst_supply_type',
  'shipping_bill_no',
  'shipping_bill_date',
  'port_code',
  'lut_number',
  'lut_date',
  'lut_expiry_date',
  'bond_number',
  'bill_of_entry_no',
  'bill_of_entry_date',
  'irn',
  'irn_ack_no',
  'irn_ack_date',
];

export const EXTENDED_DATE_FIELDS = new Set([
  'effective_date',
  'delivery_note_date',
  'lr_date',
  'buyers_order_date',
  'eway_bill_date',
  'eway_doc_date',
  'original_invoice_date',
  'shipping_bill_date',
  'lut_date',
  'lut_expiry_date',
  'bill_of_entry_date',
  'irn_ack_date',
]);

export const EXTENDED_BOOL_FIELDS = [
  'is_optional',
  'is_post_dated',
  'is_reverse_charge',
  'is_ecommerce_supply',
];

export function emptyExtendedFields() {
  const out = {};
  for (const key of EXTENDED_TEXT_FIELDS) out[key] = '';
  for (const key of EXTENDED_BOOL_FIELDS) out[key] = false;
  out.bill_allocations = [];
  out.bank_allocations = [];
  out.cost_centre_allocations = [];
  return out;
}

export function normalizeBillAllocations(rows) {
  if (!Array.isArray(rows)) return [];
  return rows
    .filter((r) => r && (text(r.bill_name || r.name) || text(r.bill_type) || numVal(r.amount) > 0))
    .map((r) => ({
      ledger_name: text(r.ledger_name),
      bill_name: text(r.bill_name || r.name),
      bill_type: text(r.bill_type) || 'New Ref',
      credit_period: text(r.credit_period || r.bill_credit_period),
      amount: numVal(r.amount),
    }));
}

export function normalizeBankAllocations(rows) {
  if (!Array.isArray(rows)) return [];
  return rows
    .filter((r) => r && (
      text(r.transaction_type) || text(r.instrument_number) || text(r.bank_name)
      || text(r.payment_favouring) || text(r.transfer_mode) || text(r.ifsc_code)
      || text(r.account_number) || numVal(r.amount) > 0
    ))
    .map((r) => ({
      ledger_name: text(r.ledger_name),
      transaction_type: text(r.transaction_type) || 'Inter Bank Transfer',
      instrument_number: text(r.instrument_number),
      instrument_date: isoDate(r.instrument_date),
      bank_name: text(r.bank_name),
      payment_favouring: text(r.payment_favouring),
      transfer_mode: text(r.transfer_mode),
      ifsc_code: text(r.ifsc_code),
      account_number: text(r.account_number),
      cheque_cross_comment: text(r.cheque_cross_comment),
      amount: numVal(r.amount),
    }));
}

export function normalizeCostCentreAllocations(rows) {
  if (!Array.isArray(rows)) return [];
  return rows
    .filter((r) => r && (text(r.cost_centre) || numVal(r.amount) > 0))
    .map((r) => ({
      ledger_name: text(r.ledger_name),
      category: text(r.category) || 'Primary Cost Category',
      cost_centre: text(r.cost_centre),
      amount: numVal(r.amount),
    }));
}

export function extractEditableExtendedFields(voucher = {}, detailsArg = null) {
  const v = voucher || {};
  const d = (detailsArg && typeof detailsArg === 'object')
    ? detailsArg
    : (v.tally_invoice_details && typeof v.tally_invoice_details === 'object' ? v.tally_invoice_details : {});
  const out = emptyExtendedFields();

  const pick = (...vals) => {
    for (const val of vals) {
      const s = text(val);
      if (s) return s;
    }
    return '';
  };

  for (const key of EXTENDED_TEXT_FIELDS) {
    const raw = pick(d[key], v[key]);
    out[key] = EXTENDED_DATE_FIELDS.has(key) ? isoDate(raw) : raw;
  }

  // Fallback mappings from top-level voucher columns when tally_invoice_details omits them
  out.party_gstin = out.party_gstin || pick(v.party_gstin, v.customerGstin, d.party_gstin);
  out.party_state = out.party_state || pick(v.party_state, v.customerState, d.party_state);
  out.place_of_supply = out.place_of_supply || pick(v.place_of_supply, d.place_of_supply, out.party_state);
  out.party_address = out.party_address || pick(v.party_address, v.customerAddress, d.party_address);
  out.eway_bill_number = out.eway_bill_number || pick(v.eway_bill_number, d.eway_bill_number);
  out.vehicle_number = out.vehicle_number || pick(v.vehicle_number, d.vehicle_number, d.eway_vehicle_number);
  out.carrier_name = out.carrier_name || pick(d.carrier_name, v.transporter_name);
  out.dispatch_through = out.dispatch_through || pick(d.dispatch_through, v.transport_mode);
  out.lr_number = out.lr_number || pick(v.lr_number, d.lr_number, d.eway_doc_no);
  out.eway_transporter_name = out.eway_transporter_name || pick(d.eway_transporter_name, v.transporter_name);
  out.eway_transporter_id = out.eway_transporter_id || pick(v.transporter_gstin, d.eway_transporter_id);
  out.eway_transport_mode = out.eway_transport_mode || pick(d.eway_transport_mode, v.transport_mode);
  out.eway_vehicle_number = out.eway_vehicle_number || pick(d.eway_vehicle_number, v.vehicle_number);
  out.irn = out.irn || pick(v.irn, d.irn);
  out.irn_ack_no = out.irn_ack_no || pick(v.irn_ack_no, d.irn_ack_no);
  out.irn_ack_date = out.irn_ack_date || isoDate(pick(v.irn_ack_date, d.irn_ack_date));
  out.effective_date = out.effective_date || isoDate(pick(v.effective_date, d.effective_date));

  for (const key of EXTENDED_BOOL_FIELDS) {
    out[key] = Boolean(d[key] ?? v[key]);
  }

  out.bill_allocations = normalizeBillAllocations(d.bill_allocations ?? v.bill_allocations);
  let banks = normalizeBankAllocations(d.bank_allocations ?? v.bank_allocations);
  if (banks.length === 0 && (
    text(v.bank_instrument_number) || text(v.bank_name) || text(v.bank_ifsc)
    || text(v.bank_account_number) || text(v.transfer_mode) || text(v.payment_favouring)
  )) {
    banks = normalizeBankAllocations([{
      ledger_name: v.cash_bank_ledger || '',
      transaction_type: v.transaction_type || 'Inter Bank Transfer',
      instrument_number: v.bank_instrument_number || v.instrument_number || '',
      instrument_date: v.bank_instrument_date || v.instrument_date || '',
      bank_name: v.bank_name || '',
      payment_favouring: v.payment_favouring || '',
      transfer_mode: v.transfer_mode || '',
      ifsc_code: v.bank_ifsc || v.ifsc_code || '',
      account_number: v.bank_account_number || v.account_number || '',
      amount: v.total_amount || v.amount || 0,
    }]);
  }
  out.bank_allocations = banks;
  out.cost_centre_allocations = normalizeCostCentreAllocations(d.cost_centre_allocations ?? v.cost_centre_allocations);

  return out;
}

export const SALE_EWAY_DEFAULTS = { eway_doc_type: 'Tax Invoice', eway_sub_type: 'Supply' };

/**
 * Serializes extended fields for pending_transactions payload.
 * When `baseline` is provided (editing an existing voucher), empty untouched fields
 * are omitted so Tally preserves any untouched internal fields, while cleared fields
 * (non-empty in baseline -> empty now) are explicitly sent so Tally updates/clears them.
 */
export function serializeExtendedFieldsForPayload(current = {}, baseline = null, voucherType = '') {
  const payload = {};
  for (const key of EXTENDED_TEXT_FIELDS) {
    const curVal = text(current[key]);
    const prevVal = baseline ? text(baseline[key]) : '';
    if (curVal || (baseline && prevVal && curVal !== prevVal)) {
      payload[key] = curVal;
    }
  }
  // Display defaults alone must never create a transport record on a plain sale.
  if (voucherType === 'Sales' && SECTION_FIELD_GROUPS.eway.some(key =>
      !(key in SALE_EWAY_DEFAULTS) && text(current[key]) && (!baseline || text(current[key]) !== text(baseline[key])))) {
    for (const [key, value] of Object.entries(SALE_EWAY_DEFAULTS)) {
      if (!payload[key]) payload[key] = value;
    }
  }
  for (const key of EXTENDED_BOOL_FIELDS) {
    const curVal = Boolean(current[key]);
    const prevVal = baseline ? Boolean(baseline[key]) : false;
    if (curVal || (baseline && curVal !== prevVal)) {
      payload[key] = curVal;
    }
  }

  const bills = normalizeBillAllocations(current.bill_allocations);
  const prevBills = baseline ? normalizeBillAllocations(baseline.bill_allocations) : [];
  if (bills.length > 0) payload.bill_allocations = bills;
  else if (baseline && prevBills.length > 0) payload.clear_bill_allocations = true;

  const banks = normalizeBankAllocations(current.bank_allocations);
  const prevBanks = baseline ? normalizeBankAllocations(baseline.bank_allocations) : [];
  if (banks.length > 0) payload.bank_allocations = banks;
  else if (baseline && prevBanks.length > 0) payload.clear_bank_allocations = true;

  const ccs = normalizeCostCentreAllocations(current.cost_centre_allocations);
  const prevCcs = baseline ? normalizeCostCentreAllocations(baseline.cost_centre_allocations) : [];
  if (ccs.length > 0) payload.cost_centre_allocations = ccs;
  else if (baseline && prevCcs.length > 0) payload.clear_cost_centre_allocations = true;

  return payload;
}

export const SECTION_FIELD_GROUPS = {
  party: ['party_mailing_name', 'party_gstin', 'gst_registration_type', 'party_state', 'place_of_supply', 'party_pincode', 'party_country', 'party_address'],
  consignee: ['consignee_name', 'consignee_gstin', 'consignee_state', 'consignee_pincode', 'consignee_country', 'consignee_address'],
  dispatch: ['delivery_note', 'delivery_note_date', 'dispatch_doc_no', 'dispatch_through', 'destination', 'carrier_name', 'lr_number', 'lr_date', 'vehicle_number', 'dispatch_from_name', 'dispatch_from_place', 'dispatch_from_state', 'dispatch_from_pincode', 'bill_to_place', 'ship_to_place'],
  order: ['buyers_order_number', 'buyers_order_date', 'payment_terms', 'other_references', 'terms_of_delivery'],
  eway: ['eway_bill_number', 'eway_bill_date', 'eway_doc_type', 'eway_sub_type', 'eway_distance_km', 'eway_transport_mode', 'eway_transporter_name', 'eway_transporter_id', 'eway_doc_no', 'eway_doc_date', 'eway_vehicle_number', 'eway_vehicle_type', 'eway_consignor_place', 'eway_consignor_pincode', 'eway_consignee_place', 'eway_consignee_pincode'],
  statutory: ['original_invoice_number', 'original_invoice_date', 'gst_nature_of_return', 'is_reverse_charge', 'is_ecommerce_supply', 'ecommerce_gstin', 'gst_supply_type', 'shipping_bill_no', 'shipping_bill_date', 'port_code', 'lut_number', 'lut_date', 'lut_expiry_date', 'bond_number', 'bill_of_entry_no', 'bill_of_entry_date'],
  einvoice: ['irn', 'irn_ack_no', 'irn_ack_date'],
};

export function countFilledInGroup(values, keys) {
  return keys.reduce((n, k) => {
    const v = values?.[k];
    if (typeof v === 'boolean') return n + (v ? 1 : 0);
    return n + (text(v) ? 1 : 0);
  }, 0);
}

// The connector reads flat fields, while pending invoice views use the nested snapshot.
export function withInvoiceDocuments(invoice) {
  const documents = {};
  for (const key of [...SECTION_FIELD_GROUPS.eway, ...SECTION_FIELD_GROUPS.einvoice]) {
    if (Object.hasOwn(invoice, key)) documents[key] = invoice[key];
  }
  if (!Object.keys(documents).length) return invoice;
  return { ...invoice, tally_invoice_details: { ...invoice.tally_invoice_details, ...documents } };
}
