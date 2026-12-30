import {invoiceTaxCalculator} from './voucherEditTotals.mjs';
import {summaryHsn} from './invoiceMasterFields.mjs';

const money = value => Math.round((value + Number.EPSILON) * 100) / 100;
const positive = value => Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : 0;

export function gstDisabled(record) {
    const flag = record?.gstEnabled ?? record?.gst_enabled;
    return flag === false || flag === 0 || flag === 'false' || flag === '0';
}

// Only evidence attached to this voucher line can set its printed rate.
// Master defaults are for new invoices. A shared HSN or tax ledger does not identify a line.
export function invoiceLineGst(item, interState = false) {
    if (gstDisabled(item)) return 0;
    const explicit = item.gst_rate ?? item.GSTRate ?? item.gstRate ?? item.tax_percent;
    if (explicit != null && explicit !== '') return positive(explicit);

    const entries = Array.isArray(item.tax_entries) ? item.tax_entries : [item.tax_entries];
    let rate = 0;
    for (const entry of entries) {
        if (!entry) continue;
        const name = String(entry.ledger_name || entry.LedgerName || '').toUpperCase();
        const part = positive(entry.rate ?? entry.Rate ?? entry.rate_percent ?? entry.RatePercent);
        if (/CGST|SGST|UTGST|CENTRAL GST|STATE GST/.test(name)) rate = Math.max(rate, part * 2);
        else if (/IGST|INTEGRATED GST/.test(name)) rate = Math.max(rate, part);
    }
    if (rate) return money(rate);
    // Preserve the connector's component-rate convention for 2.5, 9 and 14.
    const raw = money(positive(item.tax_rate));
    return !interState && [2.5, 9, 14].includes(raw) ? raw * 2 : raw;
}

export function invoiceGstSummary(items, invoice) {
    const groups = new Map();
    for (const item of items) {
        const rate = positive(item.gst_rate);
        if (!rate) continue;
        const hsn = summaryHsn(item.hsn_code);
        const key = JSON.stringify([hsn, rate]);
        const row = groups.get(key) ?? { hsn, gst_rate:rate, taxable:0 };
        row.taxable += Math.abs(Number(item.taxable_value ?? item.amount) || 0);
        groups.set(key, row);
    }
    for (const row of invoice?.additional_ledgers || []) {
        if (Number(row.gst_rate)>0) groups.set(Symbol(), {hsn:row.ledger_name, gst_rate:Number(row.gst_rate), taxable:Number(row.amount)});
    }
    if (groups.size === 1 && invoice?.item_subtotal != null) {
        const [group] = groups.values();
        if (money(group.taxable) === money(invoice.item_subtotal)) group.taxable = invoice.taxable_amount;
    }
    const inter = positive(invoice?.igst_amount) > 0;
    const lineTax = invoiceTaxCalculator(inter);
    const rows = [...groups.values()].map(row => {
        const {cgst,sgst,igst,gst} = lineTax(row.taxable,row.gst_rate);
        return {...row,cgst,sgst,igst,total:money(row.taxable+gst)};
    });
    // Keep the posted amounts on the bill. Do not invent an allocation when
    // the available item details cannot explain those amounts.
    const posted = ['cgst_amount','sgst_amount','igst_amount'].reduce((s,k) => s + positive(invoice?.[k]), 0);
    const calculated = rows.reduce((s,r) => s + r.cgst + r.sgst + r.igst, 0);
    return posted && money(Math.abs(posted - calculated)) > 0 ? [] : rows;
}
