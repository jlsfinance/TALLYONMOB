import {invoiceStockLookup} from './invoiceLoading.mjs';
import {masterNameKey} from './invoiceMasterFields.mjs';
import {isPendingWebSale} from './pendingSale.mjs';
import {pendingInvoice} from './pendingInvoice.mjs';
import {buildVoucherPdf, pdfColumns} from './buildVoucherPdf.mjs';
import {classifyVoucherDocument, getInvoiceTheme} from './invoiceThemes.mjs';
import {gstDisabled, invoiceLineGst, invoiceGstSummary} from './invoiceLineGst.mjs';

export function queuedDocument(v, status) {
    const synced = ['Saved in Tally','Synced to Tally'].includes(status);
    const number = v.voucher_number || v.invoiceNumber;
    const rows = [v.stock_entries,v.inventory_entries,v.items].find(a => a?.length) || [];
    const items = rows.map(row => {
        const quantity = Number(row.quantity ?? row.qty ?? 0);
        const rate = Number(row.rate || 0);
        return {
            ...row, quantity, rate,
            stock_item_name: row.stock_item_name || row.item_name || row.description || row.name,
            amount: Number(row.taxable_amount ?? row.base_amount ?? row.taxable_value ?? row.amount ?? quantity * rate),
            hsn_code: row.hsn_code || row.hsn,
            discount_percent: row.discount_percent ?? (row.discount_type === 'AMOUNT' ? 0 : row.discount_value || 0),
            gst_rate: gstDisabled(v) ? 0 : invoiceLineGst(row, Number(v.igst_amount)>0),
        };
    });
    const invoice = {
        ...v, invoice_number: number && !number.startsWith('MOBILE-') ? number : synced ? '-' : 'Pending',
        invoice_date: v.voucher_date, party_ledger_name: v.party_name || v.party_ledger_name,
        party_gstin: v.party_gstin || v.customerGstin, party_state: v.party_state || v.customerState,
        net_amount: v.grand_total, taxable_amount: v.taxable_amount ?? items.reduce((sum,r)=>sum+r.amount,0),
        status: synced ? 'synced' : /failed/i.test(status) ? 'failed' : 'pending',
        adjustments: v.adjustments || [['Freight',v.freight_amount],['Packing',v.packing_amount],
            ['Discount',-Math.abs(v.discount_amount || 0)]].filter(([,n])=>Number(n)).map(([label,n])=>({label,amount:Number(n)})),
    };
    invoice.voucher_number = invoice.invoice_number;
    const ledgerLineEntries = (v.ledger_entries || []).map(row=>({...row,
        is_debit: row.is_debit ?? /^(dr|debit)$/i.test(row.type), amount: Math.abs(row.amount)}));
    if (!ledgerLineEntries.length && v.cash_bank_ledger && /^(Receipt|Payment)$/i.test(v.voucher_type)) {
        const receipt = /^receipt$/i.test(v.voucher_type);
        ledgerLineEntries.push({ledger_name:v.cash_bank_ledger,is_debit:receipt,amount:v.grand_total},
            {ledger_name:invoice.party_ledger_name,is_debit:!receipt,amount:v.grand_total});
    }
    return {invoice, items, ledgerLineEntries, statusLabel: synced ? '' : status.replace('·','-')};
}

export async function buildQueuedPdf(voucher, companyInfo, status, preferences, renderStyledInvoicePDF, generateQrDataUrl, db, companyId) {
    const model = queuedDocument(voucher,status);
    const {invoice,items} = model;
    const accounting = classifyVoucherDocument(invoice,items).isAccountingVoucher;
    const {style:template,hidden} = preferences[accounting ? 'voucher' : 'invoice'];
    if (hidden.includes('actualMrp') && db && companyId) {
        const stock = await invoiceStockLookup(db,companyId,items);
        for (const item of items) {
            const master = stock[item.stock_item_name] || stock[masterNameKey(item.stock_item_name)];
            if (master && !master.is_deleted) item.master_mrp = master.master_mrp;
        }
    }
    const columnVisibility = pdfColumns(items,invoice,companyInfo,hidden);
    const doc = isPendingWebSale(voucher,status) ? pendingInvoice(model, companyInfo, hidden) : await buildVoucherPdf({...model, companyInfo, columnVisibility, hidden, template,
        activeTemplate:getInvoiceTheme(template), generateQrDataUrl, renderStyledInvoicePDF,
        upiId:companyInfo.qr_enabled ? companyInfo.upi_id : '',
        hsnSummary:columnVisibility.hasGST ? invoiceGstSummary(items,invoice) : [],
        formatDate:d=>d ? new Date(d).toLocaleDateString('en-IN',{day:'2-digit',month:'short',year:'numeric'}) : '-',
    });
    const basename = (voucher.voucher_type+'-'+invoice.invoice_number+'-'+voucher.voucher_date).replace(/[^a-zA-Z0-9_-]/g,'_');
    return {doc,filename:basename+'.pdf'};
}
