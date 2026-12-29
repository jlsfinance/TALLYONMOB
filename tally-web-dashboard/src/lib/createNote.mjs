import {calculateVoucherEdit,roundMoney,invoiceTaxCalculator,roundInvoice} from './voucherEditTotals.mjs';

// Use the same GST and rounding rules, but never send a fictitious stock item.
export function ledgerNoteTotals(amount, gst, options) {
    if (!(roundMoney(amount)>0) || !Number.isFinite(amount)) throw new Error('Enter the note amount before GST.');
    const totals = calculateVoucherEdit([{quantity:1,rate:amount,gst_rate:gst}], options);
    if (!(totals.grand_total>0)) throw new Error('Note total must be positive.');
    return {...totals,lines:[]};
}

export function noteParticular(v) {
    const credit = v.voucher_type === 'Credit Note';
    if (!credit && v.voucher_type !== 'Debit Note') return null;
    const name = credit ? v.sales_ledger : v.purchase_ledger;
    if (!name || !(Number(v.taxable_amount)>0)) return null;
    return {stock_item_name:name,amount:Number(v.taxable_amount),quantity:0,rate:0,unit:'',
        gst_rate:Number(v.note_gst_rate || 0),ledgerOnly:true};
}

// Calculate tax on the combined base, without changing any stock allocation.
export function taxOnCharges(totals,options) {
    const rates = new Set(totals.lines.map(row=>row.gst_rate));
    const [rate] = rates;
    if (rates.size!==1 || !(rate>0)) throw new Error('GST on charges requires one positive item GST rate.');
    const base = roundMoney(totals.subtotal+totals.freight_amount+totals.packing_amount);
    if (base<=0) throw new Error('Check the taxable value including charges.');
    const {cgst,sgst,igst,gst} = invoiceTaxCalculator(options.taxMode==='inter')(base,rate);
    const before = roundMoney(base+gst+totals.cess_amount-totals.discount_amount);
    const rounding = options.autoRound ? roundInvoice(before,options.roundMode) : totals.round_off;
    const grand = roundMoney(before+rounding);
    if (grand<=0) throw new Error('Check the invoice amount.');
    return {...totals,charge_gst_rate:rate,taxable_amount:base,cgst_amount:cgst,sgst_amount:sgst,
        igst_amount:igst,gst_amount:gst,round_off:rounding,grand_total:grand,total_amount:grand};
}
