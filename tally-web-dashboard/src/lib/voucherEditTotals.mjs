export const roundMoney = n => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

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
  const discountAmount = roundMoney(gross * discountPercent / 100);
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

export function calculateVoucherEdit(items, { taxMode = 'intra', roundOff = 0, billDiscount = 0, freight = 0, packing = 0, unallocatedCess = 0, autoRound = false } = {}) {
  const lines = items.map(item => {
    const quantity = Number(item.quantity), rate = Number(item.rate), gstRate = Number(item.gst_rate);
    const discountType = String(item.discount_type || item.discountType || 'PERCENTAGE').toUpperCase() === 'AMOUNT' ? 'AMOUNT' : 'PERCENTAGE';
    const rawDiscount = discountType === 'AMOUNT'
      ? Number(item.discount_value ?? item.discount_amount ?? 0)
      : Number(item.discount_value ?? item.discount ?? item.discount_percent ?? 0);
    if (![quantity, rate, rawDiscount, gstRate].every(Number.isFinite) || quantity <= 0 || rate < 0 || rawDiscount < 0 || gstRate < 0 || gstRate > 100 || item.gst_rate === '')
      throw new Error('Check item quantity, rate, discount and GST %.');
    const disc = computeItemDiscount(quantity, rate, discountType, rawDiscount);
    const gst = roundMoney(disc.taxable_amount * gstRate / 100);
    const cgst = taxMode === 'intra' ? roundMoney(gst / 2) : 0;
    const sgst = taxMode === 'intra' ? roundMoney(gst - cgst) : 0;
    const cessRate = item.cess_rate == null || item.cess_rate === '' ? null : Number(item.cess_rate);
    const cess = cessRate == null ? Number(item.cess_amount ?? 0) : roundMoney(disc.taxable_amount * cessRate / 100);
    if ((cessRate != null && (!Number.isFinite(cessRate) || cessRate < 0)) || !Number.isFinite(cess) || cess < 0)
      throw new Error('Check item Cess rate and amount.');
    return { ...item, quantity, rate, ...disc, gst_rate: gstRate, cgst_amount: cgst, sgst_amount: sgst, igst_amount: taxMode === 'inter' ? gst : 0, gst_amount: gst, cess_rate: cessRate, cess_amount: roundMoney(cess) };
  });
  const sum = key => roundMoney(lines.reduce((total, line) => total + line[key], 0));
  const taxable = sum('taxable_amount'), cgst = sum('cgst_amount'), sgst = sum('sgst_amount'), igst = sum('igst_amount');
  if (!Number.isFinite(Number(unallocatedCess)) || Number(unallocatedCess) < 0) throw new Error('Check the voucher Cess amount.');
  const cess = roundMoney(sum('cess_amount') + Number(unallocatedCess));
  const freightAmt = roundMoney(Number(freight || 0));
  const packingAmt = roundMoney(Number(packing || 0));
  if (!Number.isFinite(freightAmt) || !Number.isFinite(packingAmt)) throw new Error('Check freight and packing amounts.');
  const discountVal = Number(billDiscount || 0);
  const maxDiscount = roundMoney(taxable + Math.max(0, freightAmt) + Math.max(0, packingAmt));
  if (!Number.isFinite(discountVal) || discountVal < 0 || discountVal > maxDiscount) throw new Error('Bill discount must be between zero and the taxable value.');
  const beforeRound = roundMoney(taxable + cgst + sgst + igst + cess + freightAmt + packingAmt - discountVal);
  const rounding = autoRound ? roundMoney(Math.round(beforeRound) - beforeRound) : roundMoney(Number(roundOff));
  if (!Number.isFinite(rounding)) throw new Error('Check round off amount.');
  return { lines, taxable_amount: taxable, subtotal: taxable, item_discount_amount: sum('discount_amount'), cgst_amount: cgst, sgst_amount: sgst,
    igst_amount: igst, gst_amount: roundMoney(cgst + sgst + igst), cess_amount: cess, unallocated_cess: roundMoney(unallocatedCess), freight_amount: freightAmt, packing_amount: packingAmt, discount_amount: roundMoney(discountVal), round_off: rounding,
    total_amount: roundMoney(beforeRound + rounding), grand_total: roundMoney(beforeRound + rounding), tax_mode: taxMode };
}
