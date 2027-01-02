import {extractVoucherExtendedDetails} from './tallyDetails.mjs';
import {arInvoice} from './arInvoice.mjs';
import {pendingInvoice,isRaiGrid} from './pendingInvoice.mjs';
import {createInvoicePdf} from './invoicePdfDocument.mjs';
import {renderPersonalInvoice} from './personalInvoice.mjs';
import {renderAccountingVoucher} from './accountingVoucher.mjs';
import {classifyVoucherDocument} from './invoiceThemes.mjs';
import {resolveHsn} from './invoiceMasterFields.mjs';
import {addSyncoraPDFFooter} from './syncoraPdfFooter.mjs';
import {numberToWords} from './amountInWords.mjs';

export function pdfColumns(items, invoice, companyInfo, hidden) {
    const hasHSN = items.some(i => resolveHsn(i.hsn_code));
    const hasGST = !hidden.includes('gst') && items.some(i => Number(i.gst_rate) > 0);
    const hasCess = items.some(i => Number(i.cess_rate ?? i.raw_data?.cess_rate ?? 0) > 0) || Number(invoice?.cess_amount) > 0;
    const hasDiscount = items.some(i => Math.abs(Number(i.discount_percent)) > 0 || Math.abs(Number(i.discount)) > 0);
    const hasUnit = items.some(i => i.unit && i.unit.trim() !== '');
    const hasRate = items.some(i => Number(i.rate) > 0);
    const hasQty = items.some(i => Number(i.quantity) > 0);
    const isIGST = Number(invoice?.igst_amount) > 0;
    const hasCGST = Number(invoice?.cgst_amount) > 0;
    const hasSGST = Number(invoice?.sgst_amount) > 0;
    const hasRoundOff = Math.abs(Number(invoice?.round_off)) > 0.001;

    // Critical Fix: Use companyInfo instead of invoice.selectedCompany
    const hasBankDetails = !!(companyInfo?.bank_name || companyInfo?.bank_account);

    return { hasHSN, hasGST, hasCess, hasDiscount, hasUnit, hasRate, hasQty, isIGST, hasCGST, hasSGST, hasRoundOff, hasBankDetails };
}

// Use the same grid for saved invoices and the queue. Tally line amounts
// are net of discount. A purchase reverses seller and buyer roles.
async function prismGrid(invoice,company,items,hidden,kind,statusLabel,useAr,qr) {
    const details = invoice.tally_invoice_details || {};
    const v = {...details,...invoice,
        invoice_number:invoice.invoice_number || invoice.voucher_number,
        invoice_date:invoice.invoice_date || invoice.voucher_date,
        party_ledger_name:invoice.party_ledger_name || invoice.party_name,
        net_amount:invoice.net_amount ?? invoice.grand_total ?? invoice.total_amount};
    const rows=items.map(item=>({...item,
        stock_item_name:item.stock_item_name || item.item_name || item.description,
        quantity:Number(item.quantity ?? item.qty ?? 0),
        amount:Number(item.taxable_value ?? item.taxable_amount ?? item.amount ?? 0),
        gst_rate:Number(item.gst_rate ?? item.tax_rate ?? 0)}));
    v.taxable_amount ??= rows.length ? rows.reduce((sum,row)=>sum+row.amount,0) : v.net_amount;
    const purchase=kind.isPurchase;
    let seller={...company,bank_account_no:company.bank_account_no || company.bank_account};
    let visibility=hidden;
    if(purchase) {
        seller={name:v.party_mailing_name || v.party_ledger_name,address:v.party_address,
            state:v.party_state,gstin:v.party_gstin,phone:v.party_phone,email:v.party_email};
        Object.assign(v,{party_mailing_name:company.name,party_ledger_name:company.name,
            party_gstin:company.gstin,party_address:company.address,party_pincode:company.pincode,
            party_state:company.state});
        const swap={address:'partyAddress',state:'partyState',gstin:'partyGstin',phone:'partyPhone',email:'partyEmail'};
        const keys={...swap,...Object.fromEntries(Object.entries(swap).map(([a,b])=>[b,a]))};
        visibility=hidden.filter(key=>key!=='company').map(key=>keys[key]||key);
        if(hidden.includes('company')) v.party_mailing_name=v.party_ledger_name='';
    }
    if(useAr && isRaiGrid(rows) && rows.every(r=>/^pcs?$/i.test(r.unit||''))){
        const ar=arInvoice(v,seller,rows,visibility,statusLabel,purchase);
        if(ar)return ar;
    }
    const {eInvoice}=extractVoucherExtendedDetails(v,v.party_ledger);
    const eInvoiceQr=qr && !visibility.includes('irnQr') && eInvoice.qrCode
        ? await qr(eInvoice.qrCode,200) : '';
    return pendingInvoice({invoice:v,items:rows,statusLabel,purchase,eInvoiceQr,
        heading:purchase?'Purchase Voucher':kind.heading==='RETAIL INVOICE'?'Retail Invoice':'Tax Invoice'},seller,visibility);
}

export async function buildVoucherPdf({invoice, companyInfo, items, ledgerLineEntries, columnVisibility, hsnSummary, hidden,
    generateQrDataUrl, upiId, formatDate, activeTemplate, template, renderStyledInvoicePDF, statusLabel}) {
    const kind=classifyVoucherDocument(invoice,items);
    if ((template==='ar' || template==='prism-grid' || (template==='classic' && isRaiGrid(items) && (kind.isPurchase || /sale|invoice/i.test(invoice.voucher_type)))) && !kind.isAccountingVoucher && !kind.isCreditNote && !kind.isDebitNote && !kind.isJournal && (items.length || kind.isPurchase || /sale|invoice/i.test(invoice.voucher_type)))
        return prismGrid(invoice,companyInfo,items,hidden || [],kind,statusLabel,template!=='prism-grid',generateQrDataUrl);
    const doc = createInvoicePdf();
    const options = {invoice,company:companyInfo,items,visibility:columnVisibility,hsnSummary,hidden,
        qr:generateQrDataUrl,upiId,formatDate,numberToWords,theme:activeTemplate,themeId:template};
    if (kind.isAccountingVoucher) {
        renderAccountingVoucher(doc,{...options,ledgerEntries:ledgerLineEntries});
    } else if (template === 'classic' || template === 'ar' || template === 'prism-grid') {
        await renderPersonalInvoice(doc,options);
    } else {
        await renderStyledInvoicePDF(doc,{...options,ledgerEntries:ledgerLineEntries.filter(l => l.ledger_name && Math.abs(Number(l.amount)) > 0)});
    }
    if (!hidden.includes('footer')) addSyncoraPDFFooter(doc);
    if (statusLabel) {
        for (let page = 1; page <= doc.getNumberOfPages(); page++) {
            doc.setPage(page);
            doc.setTextColor(100, 110, 126).setFont('helvetica', 'normal').setFontSize(8);
            doc.text(statusLabel, doc.internal.pageSize.getWidth()/2, doc.internal.pageSize.getHeight()-6, {align:'center'});
        }
    }
    return doc;
}
