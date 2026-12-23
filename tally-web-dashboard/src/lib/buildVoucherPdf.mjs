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

export async function buildVoucherPdf({invoice, companyInfo, items, ledgerLineEntries, columnVisibility, hsnSummary, hidden,
    generateQrDataUrl, upiId, formatDate, activeTemplate, template, renderStyledInvoicePDF, statusLabel}) {
    const doc = createInvoicePdf();
    const options = {invoice,company:companyInfo,items,visibility:columnVisibility,hsnSummary,hidden,
        qr:generateQrDataUrl,upiId,formatDate,numberToWords,theme:activeTemplate,themeId:template};
    if (classifyVoucherDocument(invoice,items).isAccountingVoucher) {
        renderAccountingVoucher(doc,{...options,ledgerEntries:ledgerLineEntries});
    } else if (template === 'classic') {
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
