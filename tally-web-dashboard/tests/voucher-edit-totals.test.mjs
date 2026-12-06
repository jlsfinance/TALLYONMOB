import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculateVoucherEdit } from '../src/lib/voucherEditTotals.mjs';
const row = { quantity: 1, rate: 100, discount: 0, gst_rate: 18 };
test('quantity and rate edits rebuild taxable value GST and total together', () => {
  const result = calculateVoucherEdit([{ ...row, quantity: 2, rate: 1000 }]);
  assert.equal(result.taxable_amount, 2000); assert.equal(result.cgst_amount, 180); assert.equal(result.sgst_amount, 180); assert.equal(result.grand_total, 2360);
});
test('discount reduces the taxable value before GST', () => {
  const r = calculateVoucherEdit([{ ...row, quantity: 2, discount: 10 }]);
  assert.equal(r.taxable_amount, 180); assert.equal(r.gst_amount, 32.4); assert.equal(r.grand_total, 212.4);
});
test('interstate and changed GST rate use IGST only', () => {
  const r = calculateVoucherEdit([{ ...row, gst_rate: 12 }], { taxMode: 'inter' });
  assert.equal(r.igst_amount, 12); assert.equal(r.cgst_amount, 0); assert.equal(r.sgst_amount, 0); assert.equal(r.grand_total, 112);
});
test('mixed rates, bill discount and automatic round off remain balanced to paise', () => {
  const r = calculateVoucherEdit([{ ...row, rate: 99.99 }, { ...row, gst_rate: 5, quantity: 3 }], { billDiscount: 5, autoRound: true });
  assert.equal(r.grand_total, Math.round(r.taxable_amount + r.gst_amount - 5));
  assert.equal(Math.round((r.taxable_amount+r.gst_amount-5+r.round_off)*100), Math.round(r.grand_total*100));
});
test('unknown tax rates are blocked rather than silently becoming zero', () => assert.throws(() => calculateVoucherEdit([{ ...row, gst_rate: '' }])));
test('per-item rupee AMOUNT discount reduces taxable before GST and validates bounds', () => {
  const r = calculateVoucherEdit([
    { quantity: 2, rate: 100, discount_type: 'AMOUNT', discount_value: 25, gst_rate: 18 },
    { quantity: 1, rate: 100, discount_type: 'PERCENTAGE', discount_value: 10, gst_rate: 12 },
  ]);
  assert.equal(r.lines[0].discount_amount, 25);
  assert.equal(r.lines[0].discount_percent, 12.5);
  assert.equal(r.lines[0].taxable_amount, 175);
  assert.equal(r.lines[1].taxable_amount, 90);
  assert.equal(r.taxable_amount, 265);
  assert.equal(r.item_discount_amount, 35);
  assert.throws(() => calculateVoucherEdit([{ quantity: 1, rate: 100, discount_type: 'AMOUNT', discount_value: 120, gst_rate: 18 }]));
});
test('freight, packing, bill discount and negative round off stay balanced to paise', () => {
  const r1 = calculateVoucherEdit([{ quantity: 3, rate: 100, discount: 0, gst_rate: 18 }], { freight: 8, packing: 2 });
  assert.equal(r1.freight_amount, 8);
  assert.equal(r1.packing_amount, 2);
  assert.equal(r1.grand_total, 364);

  const r2 = calculateVoucherEdit(
    [{ quantity: 1, rate: 190, discount: 0, gst_rate: 18 }],
    { freight: 8, packing: 2, billDiscount: 10, roundOff: -0.5 }
  );
  assert.equal(r2.round_off, -0.5);
  assert.equal(r2.grand_total, 223.7);
});
test('Cess stays in edited totals and keeps amount-only Cess from older vouchers', () => {
  const line = { quantity: 1, rate: 100, gst_rate: 18, cess_rate: 12 };
  const edited = calculateVoucherEdit([line], { unallocatedCess: 3 });
  assert.equal(edited.lines[0].cess_amount, 12);
  assert.equal(edited.cess_amount, 15);
  assert.equal(edited.grand_total, 133);
  assert.equal(calculateVoucherEdit([{ ...line, cess_rate: null, cess_amount: 5 }]).grand_total, 123);
});
