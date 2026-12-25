import assert from 'node:assert/strict';
import test from 'node:test';
import { effectiveGstRate } from '../src/lib/effectiveGst.mjs';
import { resolvePartyStateKey, resolvePartyStateName, stateNameFromGstin } from '../src/lib/invoiceMasterFields.mjs';
import { seriesSaleName, hydratePendingVoucher, hydrateSyncedVoucher, resolveSavedItemGstRate } from '../src/lib/voucherEditHydration.mjs';
import { calculateVoucherEdit } from '../src/lib/voucherEditTotals.mjs';

test('pending 2-item voucher created by CreateVoucherPage hydrates both items with % and ₹ discounts', () => {
  const pending = {
    transaction_type: 'Sales',
    voucher_data: {
      voucher_type: 'Sales',
      voucher_date: '2026-12-01',
      party_name: 'Jaipur Traders',
      place_of_supply: 'Rajasthan',
      party_gstin: '08AAAAA0000A1Z5',
      party_address: 'MI Road, Jaipur',
      stock_entries: [
        { item_name: 'Shoe A', hsn_code: '6403', unit: 'PCS', quantity: 2, rate: 100, discount_type: 'PERCENTAGE', discount_value: 10, discount_amount: 20, amount: 180, gst_rate: 12 },
        { item_name: 'Shoe B', hsn_code: '6404', unit: 'PCS', quantity: 1, rate: 150, discount_type: 'AMOUNT', discount_value: 25, discount_amount: 25, amount: 125, gst_rate: 5 },
      ],
    },
  };
  const hydrated = hydratePendingVoucher(pending);
  assert.equal(hydrated.items.length, 2);
  assert.equal(hydrated.items[0].stock_item_name, 'Shoe A');
  assert.equal(hydrated.items[0].discount_type, 'PERCENTAGE');
  assert.equal(hydrated.items[0].discount_value, 10);
  assert.equal(hydrated.items[0].amount, 180);
  assert.equal(hydrated.items[0].hsn_code, '6403');
  assert.equal(hydrated.items[1].stock_item_name, 'Shoe B');
  assert.equal(hydrated.items[1].discount_type, 'AMOUNT');
  assert.equal(hydrated.items[1].discount_value, 25);
  assert.equal(hydrated.items[1].amount, 125);
  assert.equal(hydrated.placeOfSupply, 'Rajasthan');
});

test('synced voucher keeps saved 12% line GST instead of overwriting with 18% stock master', () => {
  const masters = [
    { name: 'Steel Rod', hsn_code: '7214', unit: 'KG', gst_rate: 18, gst_details: { effective_rates: [{ from: '2020-01-01', rate: 18 }] } },
  ];
  const vData = { id: 'v1', voucher_type: 'Sales', voucher_date: '2026-12-01', party_name: 'Party A' };
  const ledgerEntries = [
    { ledger_name: 'Party A', amount: 112, is_debit: true },
    { ledger_name: 'Sales', amount: 100, is_debit: false },
    { ledger_name: 'CGST', amount: 6, is_debit: false },
    { ledger_name: 'SGST', amount: 6, is_debit: false },
  ];

  // Case 1: tax_rate explicitly saved as 12
  const withSavedRate = hydrateSyncedVoucher(
    vData,
    ledgerEntries,
    [{ stock_item_name: 'Steel Rod', quantity: 1, rate: 100, amount: 100, tax_rate: 12 }],
    masters,
    effectiveGstRate
  );
  assert.equal(withSavedRate.items[0].gst_rate, 12);

  // Case 2: legacy row with tax_rate=0 and posted 12% tax
  const legacyZero = hydrateSyncedVoucher(
    vData,
    ledgerEntries,
    [{ stock_item_name: 'Steel Rod', quantity: 1, rate: 100, amount: 100, tax_rate: 0 }],
    masters,
    effectiveGstRate
  );
  assert.equal(legacyZero.items[0].gst_rate, 12);

  // Direct unit check on resolveSavedItemGstRate
  assert.equal(resolveSavedItemGstRate({ tax_rate: 12 }, masters[0], { voucherDate: '2026-12-01', allTax: 12, net: 100, itemCount: 1, effectiveGstRate }), 12);
});

test('synced ₹0.25 round-off deduction hydrates as -0.25 and freight/packing retain ₹364 total', () => {
  const vData = {
    id: 'v2',
    voucher_type: 'Sales',
    voucher_date: '2026-12-01',
    party_name: 'Buyer Co',
    total_amount: 364,
    tally_invoice_details: { place_of_supply: 'Rajasthan', party_gstin: '08ABCDE1234F1Z5', party_address: 'Jaipur' },
  };
  const ledgerEntries = [
    { ledger_name: 'Buyer Co', amount: 363.75, is_debit: true },
    { ledger_name: 'CGST', amount: 27, is_debit: false },
    { ledger_name: 'SGST', amount: 27, is_debit: false },
    { ledger_name: 'Test Freight', amount: 8, is_debit: false },
    { ledger_name: 'Test Packing', amount: 2, is_debit: false },
    { ledger_name: 'Round Off', amount: 0.25, is_debit: true },
  ];
  const stockEntries = [{ stock_item_name: 'Widget', quantity: 3, rate: 100, amount: 300, tax_rate: 18 }];
  const hydrated = hydrateSyncedVoucher(vData, ledgerEntries, stockEntries, [], effectiveGstRate);

  assert.equal(hydrated.freight, 8);
  assert.equal(hydrated.packing, 2);
  assert.equal(hydrated.roundOff, -0.25);
  assert.equal(hydrated.freightLedger, 'Test Freight');
  assert.equal(hydrated.packingLedger, 'Test Packing');
  assert.equal(hydrated.roundOffLedger, 'Round Off');

  const totalsWithoutRound = calculateVoucherEdit(hydrated.items, {
    taxMode: hydrated.taxMode,
    freight: hydrated.freight,
    packing: hydrated.packing,
    billDiscount: hydrated.billDiscount,
    roundOff: 0,
  });
  assert.equal(totalsWithoutRound.grand_total, 364);
});

test('synced Journal and pending CreateVoucher Journal both hydrate as Dr + Cr instead of Cr/Cr', () => {
  const syncedJournal = hydrateSyncedVoucher(
    { id: 'j1', voucher_type: 'Journal', voucher_date: '2026-12-01' },
    [
      { ledger_name: 'Office Rent', amount: 1500, is_debit: true },
      { ledger_name: 'Cash', amount: 1500, is_debit: false },
    ],
    [],
    [],
    effectiveGstRate
  );
  assert.deepEqual(syncedJournal.accountingEntries, [
    { ledger_name: 'Office Rent', is_debit: true, amount: 1500 },
    { ledger_name: 'Cash', is_debit: false, amount: 1500 },
  ]);

  const pendingJournal = hydratePendingVoucher({
    transaction_type: 'Journal',
    voucher_data: {
      voucher_type: 'Journal',
      voucher_date: '2026-12-01',
      ledger_entries: [
        { ledger_name: 'Office Rent', amount: 1500, type: 'Dr' },
        { ledger_name: 'Cash', amount: 1500, type: 'Cr' },
      ],
    },
  });
  assert.deepEqual(pendingJournal.accountingEntries, [
    { ledger_name: 'Office Rent', is_debit: true, amount: 1500 },
    { ledger_name: 'Cash', is_debit: false, amount: 1500 },
  ]);
});

test('synced Receipt hydrates cashBankLedger and GST state key detects Rajasthan vs Gujarat', () => {
  const syncedReceipt = hydrateSyncedVoucher(
    { id: 'r1', voucher_type: 'Receipt', voucher_date: '2026-12-01', party_name: 'Customer A', total_amount: 500 },
    [
      { ledger_name: 'Customer A', amount: 500, is_debit: false },
      { ledger_name: 'HDFC Bank', amount: 500, is_debit: true },
    ],
    [],
    [],
    effectiveGstRate
  );
  assert.equal(syncedReceipt.cashBankLedger, 'HDFC Bank');

  assert.equal(stateNameFromGstin('24AABCU9603R1ZM'), 'Gujarat');
  assert.equal(resolvePartyStateKey({ state: 'Rajasthan' }), 'rajasthan');
  assert.equal(resolvePartyStateKey({ gstin: '24AABCU9603R1ZM' }), 'gujarat');
  assert.equal(resolvePartyStateName({ address: 'Ring Road, Surat, Gujarat' }), 'Gujarat');
});

test('custom series invoices keep Tally name and Sales item calculations through pending edits',()=>{
    for(const transaction_type of ['Sales','RETAIL INVOICE']) {
        const row={transaction_type,voucher_data:{syncora_series:'1',voucher_type_name:'RETAIL INVOICE',
            inventory_entries:[],items:[{stock_item_name:'Goods',quantity:'100',rate:'300',gst_rate:18,
                taxable_amount:30000,amount:35400}],cgst_amount:2700,sgst_amount:2700}};
        const form=hydratePendingVoucher(row);
        assert.equal(form.voucherType,'Sales');
        assert.equal(seriesSaleName(row),'RETAIL INVOICE');
        assert.equal(calculateVoucherEdit(form.items,form).grand_total,35400);
        assert.equal(seriesSaleName({...row,transaction_type:'VOUCHER_EDIT'}),'');
    }
});
