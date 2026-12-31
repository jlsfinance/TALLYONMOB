import {priceLedgers} from './additionalLedgers.mjs';
export const roundMoney = n => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

// A posted rate already includes the MRP reduction.
// Keep it separate from ordinary Tally line discounts to avoid deducting twice.
export function salePrice(row) {
  const mrp = Number(row.mrp_rate);
  const value = Number(row.discount_value);
  if (!(mrp > 0 && value > 0)) return row;
  const amount = row.discount_type === 'AMOUNT';
  const reduction = amount ? roundMoney(value) : percentageAmount(mrp, value);
  const rate = roundMoney(mrp - reduction);
  return {...row, rate, mrp_discount_value:value, mrp_discount_type:row.discount_type || 'PERCENTAGE',
    discount_value:0, discount_percent:0, discount_amount:0, discount:0,
    invalidMrpDiscount: amount ? value > mrp : value > 100};
}

// Restore only explicit web discounts. An imported selling rate below MRP
// does not tell us whether the customer received a discount.
export function editPriceInput(line) {
  const {mrp_discount_value, mrp_discount_type, ...row} = line;
  // Equal Tally quantities follow the main Qty via the form's placeholder and save fallback.
  for (const key of ['actual_quantity', 'billed_quantity']) {
    if (row[key] != null && Number(row[key]) === Number(row.quantity)) row[key] = null;
  }
  if (!(row.mrp_rate > 0 && mrp_discount_value > 0)) return row;
  return {...row, rate:Number(row.mrp_rate), priceEdited:true, discount_value:Number(mrp_discount_value),
    discount_type:mrp_discount_type || 'PERCENTAGE'};
}

export function editPrice({priceEdited = false, ...row}) {
  // Preserve existing Tally line discounts until the user edits pricing.
  return priceEdited ? salePrice(row) : row;
}

export function computeItemDiscount(quantity, rate, discountType = 'PERCENTAGE', discountValue = 0) {
  const qty = Number(quantity) || 0;
  const unitRate = Number(rate) || 0;
  const gross = roundMoney(qty * unitRate);
  const type = String(discountType || 'PERCENTAGE').toUpperCase() === 'AMOUNT' ? 'AMOUNT' : 'PERCENTAGE';
  const rawVal = Number(discountValue || 0);
  if (!Number.isFinite(rawVal) || rawVal < 0) {
    throw new Error('Check item quantity, rate, discount and GST %.');
  }
  if (type === 'AMOUNT') {
    if (rawVal > gross) throw new Error('Item discount amount cannot exceed gross line total.');
    const discountAmount = roundMoney(rawVal);
    const discountPercent = gross > 0 ? roundMoney((discountAmount / gross) * 100) : 0;
    const taxable = roundMoney(gross - discountAmount);
    return {
      gross_amount: gross,
      discount_type: 'AMOUNT',
      discount_value: discountAmount,
      discount_amount: discountAmount,
      discount_percent: discountPercent,
      discount: discountPercent,
      taxable_amount: taxable,
      amount: taxable,
    };
  }
  if (rawVal > 100) throw new Error('Check item quantity, rate, discount and GST %.');
  const discountPercent = rawVal;
  const discountAmount = percentageAmount(gross,discountPercent);
  const taxable = roundMoney(gross - discountAmount);
  return {
    gross_amount: gross,
    discount_type: 'PERCENTAGE',
    discount_value: discountPercent,
    discount_amount: discountAmount,
    discount_percent: discountPercent,
    discount: discountPercent,
    taxable_amount: taxable,
    amount: taxable,
  };
}

export function percentageAmount(subtotal, percent) {
  const paise = Math.round(subtotal * 100);
  return Math.round(paise * percent / 100 + 1e-8) / 100;
}

// Apply the bill percentage once, after posted taxes and before charges or rounding.
export function billDiscountAmount(taxable, tax, percent) {
  return percentageAmount(roundMoney(taxable + tax), percent);
}

export function roundInvoice(value, mode='nearest') {
  const before = roundMoney(value);
  const whole = mode==='up' ? Math.ceil(before) : mode==='down' ? Math.floor(before) : Math.round(before);
  return roundMoney(whole-before);
}

// Round each half-rate on the cumulative taxable amount for its GST slab.
// Differences between successive totals allocate whole paise to each line
// without ever giving one tax head an extra paisa.
export function invoiceTaxCalculator(interstate) {
  const slabs = new Map();
  return (taxable, rate) => {
    const percent = Number(rate);
    if (interstate) {
      const igst = percentageAmount(taxable, percent);
      return {cgst:0, sgst:0, igst, gst:igst};
    }
    const previous = slabs.get(percent) || {base:0, tax:0};
    const base = previous.base + Math.round(taxable * 100);
    const tax = Math.round(base * percent / 200 + 1e-8);
    slabs.set(percent, {base,tax});
    const half = (tax - previous.tax) / 100;
    return {cgst:half, sgst:half, igst:0, gst:half*2};
  };
}

export function calculateVoucherEdit(items, { additionalLedgers = [], taxMode = 'intra', roundOff = 0, billDiscount = 0, billDiscountPercent = null, freight = 0, packing = 0, unallocatedCess = 0, autoRound = false, roundMode = 'nearest' } = {}) {
  const lineTax = invoiceTaxCalculator(taxMode === 'inter');
  const lines = items.map(item => {
    if (item.invalidMrpDiscount) throw new Error('Item discount cannot exceed MRP.');
    if (item.mrp_modified && !(Number(item.mrp_rate)>0)) throw new Error('Enter a positive MRP.');
    const quantity = Number(item.quantity), rate = Number(item.rate), gstRate = Number(item.gst_rate);
    const discountType = String(item.discount_type || item.discountType || 'PERCENTAGE').toUpperCase() === 'AMOUNT' ? 'AMOUNT' : 'PERCENTAGE';
    const rawDiscount = discountType === 'AMOUNT'
      ? Number(item.discount_value ?? item.discount_amount ?? 0)
      : Number(item.discount_value ?? item.discount ?? item.discount_percent ?? 0);
    if (![quantity, rate, rawDiscount, gstRate].every(Number.isFinite) || quantity <= 0 || rate < 0 || rawDiscount < 0 || gstRate < 0 || gstRate > 100 || item.gst_rate === '')
      throw new Error('Check item quantity, rate, discount and GST %.');
    const disc = computeItemDiscount(quantity, rate, discountType, rawDiscount);
    const {cgst,sgst,igst,gst} = lineTax(disc.taxable_amount,gstRate);
    const cessRate = item.cess_rate == null || item.cess_rate === '' ? null : Number(item.cess_rate);
    const cess = cessRate == null ? Number(item.cess_amount ?? 0) : roundMoney(disc.taxable_amount * cessRate / 100);
    if ((cessRate != null && (!Number.isFinite(cessRate) || cessRate < 0)) || !Number.isFinite(cess) || cess < 0)
      throw new Error('Check item Cess rate and amount.');
    return { ...item, quantity, rate, ...disc, gst_rate: gstRate, cgst_amount: cgst, sgst_amount: sgst, igst_amount: igst, gst_amount: gst, cess_rate: cessRate, cess_amount: roundMoney(cess) };
  });
  const sum = key => roundMoney(lines.reduce((total, line) => total + line[key], 0));
  const taxable = sum('taxable_amount');
  const extra = priceLedgers(additionalLedgers,taxable);
  const chargeSum = k => roundMoney(extra.reduce((total,row)=>total+row[k],0));
  const extraAmount = chargeSum('amount');
  const half = taxMode==='inter' ? 0 : chargeSum('half');
  const cgst = roundMoney(sum('cgst_amount')+half), sgst = roundMoney(sum('sgst_amount')+half);
  const igst = roundMoney(sum('igst_amount')+(taxMode==='inter' ? chargeSum('full') : 0));
  if (Math.min(cgst,sgst,igst)<0) throw new Error('Ledger deductions exceed the GST on this bill.');
  if (!Number.isFinite(Number(unallocatedCess)) || Number(unallocatedCess) < 0) throw new Error('Check the voucher Cess amount.');
  const cess = roundMoney(sum('cess_amount') + Number(unallocatedCess));
  const freightAmt = roundMoney(Number(freight || 0));
  const packingAmt = roundMoney(Number(packing || 0));
  if (!Number.isFinite(freightAmt) || !Number.isFinite(packingAmt)) throw new Error('Check freight and packing amounts.');
  if (billDiscountPercent != null && (!Number.isFinite(billDiscountPercent) || billDiscountPercent < 0 || billDiscountPercent > 100))
    throw new Error('Enter a bill discount between 0 and 100%.');
  const discountVal = billDiscountPercent == null ? roundMoney(Math.abs(Number(billDiscount || 0)))
    : billDiscountAmount(taxable, cgst + sgst + igst + cess, billDiscountPercent);
  const maxDiscount = roundMoney(taxable + cgst + sgst + igst + cess + Math.max(0, freightAmt) + Math.max(0, packingAmt) + extraAmount);
  if (!Number.isFinite(discountVal) || discountVal > maxDiscount) throw new Error('Bill discount must be between zero and the invoice value.');
  const beforeRound = roundMoney(taxable + cgst + sgst + igst + cess + freightAmt + packingAmt + extraAmount - discountVal);
  const rounding = autoRound ? roundInvoice(beforeRound, roundMode) : roundMoney(Number(roundOff));
  if (!Number.isFinite(rounding)) throw new Error('Check round off amount.');
  return { lines, taxable_amount: taxable, subtotal: taxable, item_discount_amount: sum('discount_amount'), cgst_amount: cgst, sgst_amount: sgst,
    ...(extra.length ? {additional_ledgers: extra.map(({half,full,...r})=>r)} : {}),
    igst_amount: igst, gst_amount: roundMoney(cgst + sgst + igst), cess_amount: cess, unallocated_cess: roundMoney(unallocatedCess), freight_amount: freightAmt, packing_amount: packingAmt, discount_amount: roundMoney(discountVal), round_off: rounding,
    total_amount: roundMoney(beforeRound + rounding), grand_total: roundMoney(beforeRound + rounding), tax_mode: taxMode };
}
