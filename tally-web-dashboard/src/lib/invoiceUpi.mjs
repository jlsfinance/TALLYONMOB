export function validUpi(value) {
    return /^[a-z0-9][a-z0-9._-]{0,127}@[a-z0-9][a-z0-9.-]{0,63}$/i.test(String(value || '').trim());
}

export function canCollect(invoice) {
    return /^sales(?: invoice| voucher)?$/i.test(String(invoice?.voucher_type || '').trim())
        && !invoice.is_cancelled && !invoice.is_optional
        && Number.isFinite(Number(invoice.net_amount)) && Number(invoice.net_amount) >= .01;
}

export function invoiceUpiUri(invoice, merchant, address) {
    if (!canCollect(invoice) || !validUpi(address)) return '';
    const fields = new URLSearchParams({
        pa:address.trim(), pn:String(merchant || 'Merchant').trim(), am:Number(invoice.net_amount).toFixed(2), cu:'INR'
    });
    const number = invoice.invoice_number || invoice.voucher_number;
    if (number) fields.set('tn','Inv ' + number);
    return 'upi://pay?' + fields.toString().replaceAll('+','%20');
}

export function drawPaymentQr(doc, png, right, top) {
    if (!png) return;
    const size = 27;
    doc.addImage(png,'PNG',right-size,top,size,size);
    doc.setFont('helvetica','bold');
    doc.setFontSize(7);
    doc.setTextColor(27,49,70);
    doc.text('Scan to pay',right-size/2,top+size+2,{align:'center'});
}
