import {invoiceItems} from './saleChecks.mjs';
import {invoiceAdjustments} from './invoiceAdjustments.mjs';
import {invoiceLineGst} from './invoiceLineGst.mjs';
import {resolveHsn} from './invoiceMasterFields.mjs';

export function noteTitle(type) {
    return /credit note/i.test(type) ? 'Credit Note' : /debit note/i.test(type) ? 'Debit Note' : '';
}

// Synced stock and embedded inventory are alternative copies, never additive.
export function documentStock(stock, raw, voucher) {
    if (stock?.length) return stock;
    for (const source of [raw,voucher]) {
        const rows = invoiceItems(source);
        if (rows.length) return rows;
        if (!noteTitle(voucher.voucher_type)) continue;
        for (const key of ['InventoryEntries','StockEntries','stockEntries','all_inventory_entries','voucher_stock_entries']) {
            if (Array.isArray(source?.[key]) && source[key].length) return source[key];
        }
    }
    return [];
}

const cents = n => Math.round(n * 100);
export function noteLines(items, entries, type, party, net, tax, rounding, taxOff=false) {
    const subtotal = items.reduce((sum,i)=>sum+Math.abs(i.amount),0);
    const expected = net-tax-subtotal;
    const adj = invoiceAdjustments(entries,type,party,subtotal,expected);
    if (!noteTitle(type)) return {items,adj};
    if (items.length) {
        // Multiple ledger postings may represent the same returned goods.
        // Only remove matching copies if the remaining charges balance.
        const target = cents(expected-(adj.roundOff ?? rounding ?? 0));
        const total = rows => rows.reduce((n,r)=>n+cents(r.amount),0);
        if (total(adj.rows) !== target) {
            const rest = [...adj.rows];
            for (const item of items) {
                const index = rest.findIndex(r=>cents(Math.abs(r.amount))===cents(Math.abs(item.amount)));
                if (index < 0) break;
                rest.splice(index,1);
            }
            if (total(rest)===target) adj.rows=rest;
            else if (target===0 && Math.abs(total(adj.rows))===cents(subtotal)) adj.rows=[];
        }
        return {items,adj};
    }

    // A ledger-only note can reverse the usual posting direction. Reconcile
    // against the posted amount before using a direction for the whole note.
    const base = Math.round((net-tax-(adj.roundOff ?? rounding ?? 0))*100)/100;
    const sum = adj.rows.reduce((s,r)=>s+r.amount,0);
    const direction = cents(sum) === -cents(base) ? -1 : 1;
    const rows = adj.rows.map(({label,amount})=>{
        const entry = entries.find(e=>e.ledger_name?.trim()===label && cents(Math.abs(e.amount))===cents(Math.abs(amount))) || {};
        const namedRate = label.match(/\bGST\s*@\s*(\d+(?:\.\d+)?)\s*%/i);
        const value = amount*direction;
        return {stock_item_name:label, amount:value, taxable_value:value,
            hsn_code:resolveHsn(entry.hsn_code,entry.hsn,entry.raw_data?.hsn_code),
            gst_rate:taxOff ? 0 : invoiceLineGst(entry) || Number(namedRate?.[1] || 0),
            quantity:0,rate:0,unit:'',ledgerOnly:true};
    });
    // Do not invent a product or a tax classification when details are absent.
    if (!rows.length && base>0) rows.push({stock_item_name:'Amount (details unavailable)',
        amount:base,taxable_value:base,quantity:0,rate:0,unit:'',gst_rate:0,ledgerOnly:true});
    return {items:rows,adj:{rows:[],roundOff:adj.roundOff}};
}
