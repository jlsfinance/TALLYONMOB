import test from 'node:test';
import assert from 'node:assert/strict';
import {
  emptyExtendedFields,
  extractEditableExtendedFields,
  serializeExtendedFieldsForPayload,
  normalizeBillAllocations,
  normalizeBankAllocations,
  normalizeCostCentreAllocations,
  SECTION_FIELD_GROUPS,
  countFilledInGroup,
} from '../src/lib/voucherExtendedFields.mjs';
import { hydratePendingVoucher, hydrateSyncedVoucher } from '../src/lib/voucherEditHydration.mjs';
import { revisePendingVoucher, voucherSnapshot, makeEditAudit } from '../src/lib/voucherEditAudit.mjs';

test('extractEditableExtendedFields extracts text, dates, bools, allocations and legacy bank fallbacks', () => {
  const fields = extractEditableExtendedFields(
    {
      party_gstin: '27AAAAA0000A1Z5',
      party_state: 'Maharashtra',
      party_address: 'Line 1\nLine 2',
      eway_bill_number: '141000000123',
      cash_bank_ledger: 'HDFC Bank',
      bank_instrument_number: 'CHQ-901',
      bank_instrument_date: '20261201',
      bank_name: 'HDFC',
      bank_ifsc: 'HDFC0001234',
      total_amount: 15000,
    },
    {
      effective_date: '20261202',
      consignee_name: 'Acme Depot',
      consignee_address: 'Ship Line 1\nShip Line 2',
      is_reverse_charge: true,
      bill_allocations: [
        { ledger_name: 'Party A', name: 'INV-100', bill_type: 'New Ref', credit_period: '30 Days', amount: 15000 },
      ],
      cost_centre_allocations: [
        { ledger_name: 'Aaaa', category: 'Primary Cost Category', cost_centre: 'West', amount: 12000 },
      ],
    }
  );

  assert.equal(fields.effective_date, '2026-12-02');
  assert.equal(fields.party_gstin, '27AAAAA0000A1Z5');
  assert.equal(fields.party_address, 'Line 1\nLine 2');
  assert.equal(fields.consignee_name, 'Acme Depot');
  assert.equal(fields.consignee_address, 'Ship Line 1\nShip Line 2');
  assert.equal(fields.eway_bill_number, '141000000123');
  assert.equal(fields.is_reverse_charge, true);
  assert.equal(fields.is_optional, false);
  assert.equal(fields.bill_allocations.length, 1);
  assert.equal(fields.bill_allocations[0].bill_name, 'INV-100');
  assert.equal(fields.bank_allocations.length, 1);
  assert.equal(fields.bank_allocations[0].instrument_date, '2026-12-01');
  assert.equal(fields.cost_centre_allocations.length, 1);
  assert.equal(fields.cost_centre_allocations[0].cost_centre, 'West');
  assert.equal(countFilledInGroup(fields, SECTION_FIELD_GROUPS.consignee), 2);
});

test('serializeExtendedFieldsForPayload handles create mode and change/clear semantics in edit mode', () => {
  const base = {
    ...emptyExtendedFields(),
    consignee_name: 'Old Consignee',
    eway_bill_number: '111222333444',
    is_optional: true,
    bill_allocations: normalizeBillAllocations([{ bill_name: 'B1', bill_type: 'New Ref', amount: 100 }]),
    bank_allocations: normalizeBankAllocations([{ transaction_type: 'NEFT', instrument_number: 'UTR-1', amount: 100 }]),
    cost_centre_allocations: normalizeCostCentreAllocations([{ cost_centre: 'North', amount: 100 }]),
  };

  // Create mode (no baseline)
  const createPayload = serializeExtendedFieldsForPayload(base);
  assert.equal(createPayload.consignee_name, 'Old Consignee');
  assert.equal(createPayload.is_optional, true);
  assert.equal(createPayload.is_post_dated, undefined);
  assert.equal(createPayload.destination, undefined);
  assert.equal(createPayload.bill_allocations.length, 1);

  // Edit mode: clear previous fields, toggle bool off, empty untouched fields remain omitted
  const edited = {
    ...base,
    consignee_name: 'New Consignee',
    eway_bill_number: '',
    is_optional: false,
    bill_allocations: [],
    bank_allocations: [],
    cost_centre_allocations: [],
  };
  const editPayload = serializeExtendedFieldsForPayload(edited, base);
  assert.equal(editPayload.consignee_name, 'New Consignee');
  assert.equal(editPayload.eway_bill_number, '');
  assert.equal(editPayload.is_optional, false);
  assert.equal(editPayload.clear_bill_allocations, true);
  assert.equal(editPayload.clear_bank_allocations, true);
  assert.equal(editPayload.clear_cost_centre_allocations, true);
  assert.equal('destination' in editPayload, false);
});

test('hydratePendingVoucher and hydrateSyncedVoucher preserve per-item Tally columns and extended details', () => {
  const pending = hydratePendingVoucher({
    transaction_type: 'Sales',
    voucher_data: {
      party_name: 'SYNCORA FULL DEMO PARTY',
      voucher_date: '2026-12-06',
      reference_number: 'REF-001',
      reference_date: '2026-12-05',
      consignee_name: 'Site B',
      consignee_address: 'Plot 9\nJaipur',
      sales_ledger: 'Aaaa',
      inventory_entries: [
        {
          stock_item_name: 'SYNCORA STRESS ITEM',
          quantity: 4,
          actual_quantity: 5,
          billed_quantity: 4,
          rate: 250,
          amount: 1000,
          gst_rate: 18,
          item_description: 'Line 1\nLine 2',
          godown_name: 'Main Location',
          batch_name: 'BATCH-77',
          mfg_date: '2026-11-01',
          expiry_date: '2027-11-01',
          tracking_number: 'TRK-55',
          order_number: 'ORD-88',
          cost_centre: 'Sales Team',
        },
      ],
    },
  });

  assert.equal(pending.referenceNumber, 'REF-001');
  assert.equal(pending.referenceDate, '2026-12-05');
  assert.equal(pending.salesLedger, 'Aaaa');
  assert.equal(pending.extended.consignee_name, 'Site B');
  assert.equal(pending.items[0].item_description, 'Line 1\nLine 2');
  assert.equal(pending.items[0].godown_name, 'Main Location');
  assert.equal(pending.items[0].batch_name, 'BATCH-77');
  assert.equal(pending.items[0].actual_quantity, 5);
  assert.equal(pending.items[0].billed_quantity, 4);

  const synced = hydrateSyncedVoucher(
    {
      voucher_type: 'Purchase',
      party_name: 'SYNCORA STRESS SUPPLIER',
      voucher_date: '2026-12-06',
      total_amount: 1180,
      tally_invoice_details: {
        reference_number: 'SUP-99',
        reference_date: '2026-12-04',
        irn: 'a'.repeat(64),
        item_ledgers: ['Gg'],
      },
    },
    [
      { ledger_name: 'SYNCORA STRESS SUPPLIER', is_debit: false, amount: 1180 },
      { ledger_name: 'Gg', is_debit: true, amount: 1000 },
      { ledger_name: 'CGST', is_debit: true, amount: 90 },
      { ledger_name: 'SYNCORA PDF TEST SGST', is_debit: true, amount: 90 },
    ],
    [
      {
        stock_item_name: 'SYNCORA STRESS ITEM',
        quantity: 2,
        actual_quantity: 2,
        billed_quantity: 2,
        rate: 500,
        amount: 1000,
        tax_rate: 18,
        godown_name: 'Main Location',
        batch_name: 'B-99',
        raw_data: {
          description: 'Purchase desc\nMulti line',
          mfg_date: '2026-10-15',
          expiry_date: '2028-10-15',
          tracking_number: 'TRK-P1',
          order_number: 'PO-12',
          cost_centre: 'Ops',
        },
      },
    ],
    [],
    () => 18
  );

  assert.equal(synced.purchaseLedger, 'Gg');
  assert.equal(synced.referenceNumber, 'SUP-99');
  assert.equal(synced.extended.irn, 'a'.repeat(64));
  assert.equal(synced.items[0].item_description, 'Purchase desc\nMulti line');
  assert.equal(synced.items[0].tracking_number, 'TRK-P1');
  assert.equal(synced.items[0].order_number, 'PO-12');
  assert.equal(synced.items[0].cost_centre, 'Ops');
});

test('voucherSnapshot and makeEditAudit capture extended columns and per-item Tally metadata changes', () => {
  const before = {
    voucher_type: 'Sales',
    party_name: 'Party 1',
    voucher_date: '2026-12-01',
    total_amount: 1180,
    narration: 'Line A\nLine B',
    tally_invoice_details: {
      eway_bill_number: '111',
      is_optional: false,
      bill_allocations: [{ bill_name: 'INV-1', bill_type: 'New Ref', amount: 1180 }],
    },
    inventory_entries: [
      { stock_item_name: 'Item 1', quantity: 1, rate: 1000, amount: 1000, gst_rate: 18, godown_name: 'Main Location', batch_name: 'B1' },
    ],
  };

  const after = {
    voucher_type: 'Sales',
    party_name: 'Party 1',
    voucher_date: '2026-12-01',
    total_amount: 1180,
    narration: 'Line A\nLine B',
    tally_invoice_details: {
      eway_bill_number: '222',
      is_optional: true,
      bill_allocations: [{ bill_name: 'INV-1', bill_type: 'Agst Ref', amount: 1180 }],
    },
    inventory_entries: [
      { stock_item_name: 'Item 1', quantity: 1, rate: 1000, amount: 1000, gst_rate: 18, godown_name: 'Main Location', batch_name: 'B2', tracking_number: 'TRK-2' },
    ],
  };

  const snapBefore = voucherSnapshot(before);
  assert.equal(snapBefore.narration, 'Line A\nLine B');

  const audit = makeEditAudit(before, after, 'QA Tester');
  const changedFields = audit.changes.map((c) => c.field);
  assert.ok(changedFields.includes('eway_bill_number'));
  assert.ok(changedFields.includes('is_optional'));
  assert.ok(changedFields.includes('bill_allocations'));
  assert.ok(changedFields.includes('inventory_entries'));
  assert.ok(!changedFields.includes('narration'));
});

test('transport document dates survive independent LR dates, edits and clearing', () => {
  const existing = {
    lr_date: '2026-12-05',
    tally_invoice_details: { eway_doc_date: '20261204', party_state: 'Rajasthan' }
  };
  const original = extractEditableExtendedFields(existing);
  assert.equal(original.eway_doc_date, '2026-12-04');
  assert.equal(original.lr_date, '2026-12-05');
  for (const date of ['2026-12-06', '']) {
    const patch = serializeExtendedFieldsForPayload({...original, eway_doc_date: date}, original);
    const saved = revisePendingVoucher(existing, patch);
    assert.equal(saved.eway_doc_date, date);
    assert.equal(saved.tally_invoice_details.eway_doc_date, date);
    assert.equal(saved.tally_invoice_details.party_state, 'Rajasthan');
    assert.equal(saved.lr_date, '2026-12-05');
  }
});

test('only sales with e-way details receive the fixed invoice defaults', () => {
  const encode = (fields, original = null) => serializeExtendedFieldsForPayload(fields, original, 'Sales');
  for (const fields of [{}, {eway_transport_mode:'',eway_vehicle_type:''}, {irn:'abc'}, {lr_number:'LR-7'}]) {
    const data = encode(fields);
    assert.equal(data.eway_doc_type, undefined);
    assert.equal(data.eway_sub_type, undefined);
  }
  const road = {eway_transport_mode:'1 - Road',eway_vehicle_type:'R - Regular'};
  assert.deepEqual(encode(road), {...road,eway_doc_type:'Tax Invoice',eway_sub_type:'Supply'});
  assert.deepEqual(serializeExtendedFieldsForPayload(road,null,'Purchase'), road);
  const legacy = {eway_doc_type:'Delivery Challan',eway_sub_type:'Job Work',eway_vehicle_type:'Regular'};
  assert.deepEqual(encode({...legacy,eway_transport_mode:'3 - Air'},legacy), {...legacy,eway_transport_mode:'3 - Air'});
  assert.equal(encode({eway_vehicle_type:''},road).eway_vehicle_type,'');
});
