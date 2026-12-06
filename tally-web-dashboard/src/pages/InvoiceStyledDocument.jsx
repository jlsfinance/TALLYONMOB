import { autoTable } from 'jspdf-autotable';
import './InvoiceStyledDocument.css';
import { extractVoucherExtendedDetails, buildInvoiceMetaPairs, extractItemMeta, formatItemSubLine, formatShortDate } from '../lib/tallyDetails.mjs';
import { generateQrDataUrl, useQrDataUrl } from '../lib/qrCodeDataUrl';

const money = value => Number(value || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const itemSubText = item => formatItemSubLine(item);
const details = (invoice, items, visibility) => {
    const showCess = Boolean(visibility.hasCess || items.some(i => (extractItemMeta(i).cessRate || 0) > 0));
    const columns = [ { key: 'name', title: 'Description' } ];
    if (visibility.hasHSN) columns.push({ key: 'hsn', title: 'HSN' });
    if (visibility.hasGST) columns.push({ key: 'gst', title: 'GST %' });
    if (showCess) columns.push({ key: 'cess', title: 'Cess %' });
    if (visibility.hasQty) columns.push({ key: 'qty', title: 'Qty' });
    if (visibility.hasRate) columns.push({ key: 'rate', title: 'Rate' });
    if (visibility.hasUnit) columns.push({ key: 'unit', title: 'Unit' });
    if (visibility.hasDiscount) columns.push({ key: 'discount', title: 'Disc %' });
    columns.push({ key: 'amount', title: 'Amount' });
    const rows = items.map(item => {
        const meta = extractItemMeta(item);
        const sub = itemSubText(item);
        const hsn = item.hsn_code && item.hsn_code !== '-' ? item.hsn_code : '';
        const gst = Number(item.gst_rate) > 0 ? `${item.gst_rate}%` : '';
        const disc = Number(item.discount_percent || item.discount || 0);
        return {
            name: item.stock_item_name || item.item_name || item.name || 'Item',
            sub,
            hsn,
            gst,
            cess: meta.cessRate ? `${meta.cessRate}%` : '',
            qty: item.quantity || 0,
            rate: money(item.rate),
            unit: item.unit || '',
            discount: disc > 0 ? `${disc}%` : '',
            amount: money(item.amount),
        };
    });
    const totals = [
        ['Taxable value', invoice.taxable_amount],
        ['CGST', invoice.cgst_amount], ['SGST', invoice.sgst_amount], ['IGST', invoice.igst_amount],
        ['Cess', invoice.cess_amount],
        ...(invoice.adjustments || []).map(({ label, amount }) => [label, amount]),
        ['Round off', invoice.round_off],
    ].filter(([label, value]) => label === 'Taxable value' || Number(value));
    return { columns, rows, totals };
};

function invoiceParties(invoice, company, ext) {
    const purchase = String(invoice.voucher_type || '').toLowerCase().includes('purchase');
    const firm = {
        name: company?.name,
        address: company?.address,
        gstin: company?.gstin,
        phone: company?.phone,
    };
    const party = {
        name: ext.partyMailingName || invoice.party_ledger_name,
        address: [ext.partyAddress, [ext.partyState, ext.partyPincode].filter(Boolean).join(' - ')].filter(Boolean).join('\n'),
        gstin: ext.partyGstin,
        phone: invoice.party_phone,
    };
    return {
        purchase,
        seller: purchase ? party : firm,
        buyer: purchase ? firm : party,
    };
}

function voucherHeading(invoice) {
    const vt = String(invoice?.voucher_type || '').toLowerCase();
    if (vt.includes('credit note')) return 'CREDIT NOTE';
    if (vt.includes('debit note')) return 'DEBIT NOTE';
    if (vt.includes('purchase')) return 'PURCHASE VOUCHER';
    if (vt.includes('contra')) return 'CONTRA VOUCHER';
    if (vt.includes('journal')) return 'JOURNAL VOUCHER';
    return 'TAX INVOICE';
}

export function InvoiceStyledDocument({ invoice, company, items, visibility, theme, formatDate, numberToWords, hsnSummary }) {
    const { columns, rows, totals } = details(invoice, items, visibility);
    const ext = extractVoucherExtendedDetails(invoice, invoice?.party_ledger || null);
    const metaPairs = buildInvoiceMetaPairs(ext);
    const eInvoiceQrUrl = useQrDataUrl(ext.eInvoice.qrCode, 140);
    const { seller, buyer } = invoiceParties(invoice, company, ext);
    return <article className={`styled-invoice styled-invoice-${theme.id}`} style={{ '--style-accent': theme.color, '--style-tint': `rgb(${theme.tint.join(' ')})` }}>
        <header className="styled-invoice-header">
            <div>
                <strong>{seller.name || 'Company'}</strong>
                {seller.address && <small>{seller.address}</small>}
                {seller.gstin && <small>GSTIN: {seller.gstin}</small>}
                {seller.phone && <small>Contact: {seller.phone}</small>}
            </div>
            <div className="styled-invoice-meta">
                <b>{voucherHeading(invoice)}</b>
                <span>#{invoice.invoice_number || '—'}</span>
                <span>{formatDate(invoice.invoice_date)}</span>
                {ext.hasStatusBadges && (
                    <div className="styled-invoice-badges">
                        {ext.isCancelled && <span className="styled-invoice-badge styled-invoice-badge-red">Cancelled</span>}
                        {ext.isOptional && <span className="styled-invoice-badge styled-invoice-badge-amber">Optional</span>}
                        {ext.isPostDated && <span className="styled-invoice-badge styled-invoice-badge-amber">Post-Dated</span>}
                        {ext.statutory.isReverseCharge && <span className="styled-invoice-badge styled-invoice-badge-indigo">RCM</span>}
                    </div>
                )}
            </div>
        </header>
        <div className={ext.hasConsignee ? 'styled-invoice-parties' : ''}>
            <div className="styled-invoice-buyer">
                <small>{purchase ? 'PURCHASER' : 'BILL TO'}</small>
                <strong>{buyer.name || 'Cash'}</strong>
                {buyer.address && <span style={{ whiteSpace: 'pre-line' }}>{buyer.address}</span>}
                {buyer.gstin && <span>GSTIN: {buyer.gstin}</span>}
                {buyer.phone && <span>Contact: {buyer.phone}</span>}
                {ext.placeOfSupply && <span>Place of Supply: {ext.placeOfSupply}</span>}
            </div>
            {ext.hasConsignee && (
                <div className="styled-invoice-buyer">
                    <small>CONSIGNEE (SHIP TO)</small>
                    {ext.consignee.name && <strong>{ext.consignee.name}</strong>}
                    {(ext.consignee.address || ext.consignee.state || ext.consignee.pincode) && (
                        <span style={{ whiteSpace: 'pre-line' }}>{[ext.consignee.address, [ext.consignee.state, ext.consignee.pincode, ext.consignee.country].filter(Boolean).join(', ')].filter(Boolean).join('\n')}</span>
                    )}
                    {ext.consignee.gstin && <span>GSTIN: {ext.consignee.gstin}</span>}
                </div>
            )}
        </div>
        {metaPairs.length > 0 && (
            <div className="styled-invoice-meta-grid">
                {metaPairs.map((p, idx) => <div key={idx}><small>{p.label}</small><span>{p.value}</span></div>)}
            </div>
        )}
        {ext.hasEInvoice && (
            <div className="styled-invoice-compliance">
                <div className="styled-invoice-compliance-text">
                    <b>GST e-Invoice {ext.eInvoice.cancelled ? '(Cancelled)' : ''}</b>
                    {ext.eInvoice.irn && <span>IRN: {ext.eInvoice.irn}</span>}
                    {(ext.eInvoice.ackNo || ext.eInvoice.ackDate) && (
                        <span>{[ext.eInvoice.ackNo ? `Ack No: ${ext.eInvoice.ackNo}` : '', ext.eInvoice.ackDate ? `Ack Date: ${formatShortDate(ext.eInvoice.ackDate)}` : ''].filter(Boolean).join('  •  ')}</span>
                    )}
                </div>
                {eInvoiceQrUrl && <img src={eInvoiceQrUrl} alt="e-Invoice QR" />}
            </div>
        )}
        {ext.hasEwayBill && (
            <div className="styled-invoice-ewb">
                <b>E-Way Bill:</b>
                {ext.ewayBill.billNumber && <span>No. {ext.ewayBill.billNumber}</span>}
                {ext.ewayBill.billDate && <span>Dt. {formatShortDate(ext.ewayBill.billDate)}</span>}
                {ext.ewayBill.distanceKm && <span>{ext.ewayBill.distanceKm} km</span>}
                {ext.ewayBill.transportMode && <span>Mode: {ext.ewayBill.transportMode}</span>}
                {ext.ewayBill.vehicleNumber && <span>Vehicle: {ext.ewayBill.vehicleNumber}</span>}
                {ext.ewayBill.transporterName && <span>Transporter: {ext.ewayBill.transporterName}</span>}
            </div>
        )}
        <div className="styled-invoice-table-wrap"><table><thead><tr>{columns.map(c => <th key={c.key}>{c.title}</th>)}</tr></thead><tbody>{rows.map((row, index) => <tr key={index}>{columns.map(c => <td key={c.key}>{c.key === 'name' ? <><span>{row.name}</span>{row.sub && <small className="styled-invoice-item-sub">{row.sub}</small>}</> : row[c.key]}</td>)}</tr>)}</tbody></table></div>
        <div className="styled-invoice-bottom"><div className="styled-invoice-bank">{(company?.bank_name || company?.bank_account || company?.bank_ifsc) && <><b>Bank details</b>{company.bank_name && <span>{company.bank_name}</span>}{company.bank_account && <span>A/C: {company.bank_account}</span>}{company.bank_ifsc && <span>IFSC: {company.bank_ifsc}</span>}</>}</div><div className="styled-invoice-totals">{totals.map(([label, value]) => <div key={label}><span>{label}</span><span>{money(value)}</span></div>)}<div className="styled-invoice-total"><b>Total</b><b>₹{money(invoice.net_amount)}</b></div></div></div>
        <p className="styled-invoice-narration"><b>Amount in words:</b> {numberToWords(invoice.net_amount)}</p>
        {ext.billAllocations.length > 0 && (
            <div className="styled-invoice-bills">
                <b>Bill References: </b>
                {ext.billAllocations.map(b => `${b.bill_name || b.bill_type}${b.credit_period ? ` [${b.credit_period}]` : ''}${b.amount > 0 ? ` (Rs. ${money(b.amount)})` : ''}`).join('  |  ')}
            </div>
        )}
        {ext.hasBankAllocations && (
            <div className="styled-invoice-bills">
                <b>Bank / Instrument: </b>
                {ext.bankAllocations.map(b => [b.transaction_type, b.instrument_number ? `Inst ${b.instrument_number}` : '', b.instrument_date ? formatShortDate(b.instrument_date) : '', b.bank_name, b.ifsc_code ? `IFSC ${b.ifsc_code}` : ''].filter(Boolean).join(' • ')).join('  |  ')}
            </div>
        )}
        {ext.hasCostCentres && (
            <div className="styled-invoice-bills">
                <b>Cost Centres: </b>
                {ext.costCentreAllocations.map(c => `${c.category ? `${c.category} / ` : ''}${c.cost_centre}${c.amount > 0 ? ` (Rs. ${money(c.amount)})` : ''}`).join('  |  ')}
            </div>
        )}
        {visibility.hasGST && hsnSummary?.length > 0 && <div className="styled-invoice-table-wrap"><table><thead><tr><th>HSN</th><th>Taxable</th><th>CGST</th><th>SGST</th><th>IGST</th></tr></thead><tbody>{hsnSummary.map((row, index) => <tr key={index}><td>{row.hsn}</td><td>{money(row.taxable)}</td><td>{money(row.cgst)}</td><td>{money(row.sgst)}</td><td>{money(row.igst)}</td></tr>)}</tbody></table></div>}
        {invoice.narration && <p className="styled-invoice-narration">{invoice.narration}</p>}<p className="styled-invoice-sign">for {company?.name || 'Company'}<br />Authorized Signatory</p><footer>Sent by SYNCORA Tally on Mobile</footer>
    </article>;
}

export async function renderStyledInvoicePDF(doc, { invoice, company, items, visibility, theme, formatDate, numberToWords, hsnSummary }) {
    const { columns, rows, totals } = details(invoice, items, visibility);
    const ext = extractVoucherExtendedDetails(invoice, invoice?.party_ledger || null);
    const metaPairs = buildInvoiceMetaPairs(ext);
    const eInvoiceQrPng = ext.eInvoice.qrCode ? await generateQrDataUrl(ext.eInvoice.qrCode, 140) : '';
    const width = doc.internal.pageSize.getWidth(), margin = theme.id === 'green' ? 16 : 12;
    const { purchase, seller, buyer } = invoiceParties(invoice, company, ext);
    const heading = voucherHeading(invoice);
    const statusFlags = [
        ext.isCancelled && 'CANCELLED',
        ext.isOptional && 'OPTIONAL',
        ext.isPostDated && 'POST-DATED',
        ext.statutory.isReverseCharge && 'REVERSE CHARGE',
    ].filter(Boolean).join(' • ');
    const headerHeight = seller.phone || statusFlags ? 35 : 28;
    doc.setFillColor(...theme.tint); doc.rect(margin, 12, width - 2 * margin, headerHeight, 'F');
    doc.setFillColor(theme.color); doc.rect(margin, 12, width - 2 * margin, 1.5, 'F');
    const center = ['desi', 'gold', 'retro'].includes(theme.id);
    const x = center ? width / 2 : margin + 3;
    doc.setTextColor(20, 35, 45); doc.setFont('helvetica', 'bold'); doc.setFontSize(12);
    doc.text(doc.splitTextToSize(seller.name || 'Company', center ? 130 : 100), x, 19, { align: center ? 'center' : 'left', maxWidth: center ? 130 : 100 });
    doc.setFontSize(8); doc.setFont('helvetica', 'normal');
    if (seller.address) doc.text(doc.splitTextToSize(String(seller.address), center ? 130 : 100).slice(0, 2), x, 25, { align: center ? 'center' : 'left' });
    if (seller.gstin) doc.text(`GSTIN: ${seller.gstin}`, x, 35, { align: center ? 'center' : 'left' });
    if (seller.phone) doc.text(`Contact: ${seller.phone}`, x, 40, { align: center ? 'center' : 'left' });
    if (!center) { doc.setFont('helvetica', 'bold'); doc.text(heading, width - margin - 3, 19, { align: 'right' }); doc.setFont('helvetica', 'normal'); doc.text(`#${invoice.invoice_number || '—'} | ${formatDate(invoice.invoice_date)}`, width - margin - 3, 25, { align: 'right' }); if (statusFlags) { doc.setFontSize(7); doc.setFont('helvetica', 'bold'); doc.text(statusFlags, width - margin - 3, 30, { align: 'right' }); doc.setFontSize(8); } }
    else { doc.setFont('helvetica', 'bold'); doc.text(`${heading}  #${invoice.invoice_number || '—'}  |  ${formatDate(invoice.invoice_date)}${statusFlags ? `  [${statusFlags}]` : ''}`, width / 2, headerHeight + 18, { align: 'center' }); }
    let y = headerHeight + (center ? 26 : 19);

    const colW = ext.hasConsignee ? (width - 2 * margin - 8) / 2 : (width - 2 * margin);
    let buyerY = y;
    doc.setFont('helvetica', 'bold'); doc.text(purchase ? 'PURCHASER' : 'BILL TO', margin, buyerY); buyerY += 5;
    doc.setFont('helvetica', 'normal');
    const buyerLines = [
        buyer.name || 'Cash',
        buyer.address,
        buyer.gstin && `GSTIN: ${buyer.gstin}`,
        buyer.phone && `Contact: ${buyer.phone}`,
        ext.placeOfSupply && `Place of Supply: ${ext.placeOfSupply}`,
    ];
    for (const line of buyerLines.filter(Boolean)) {
        const wrapped = doc.splitTextToSize(String(line), colW);
        doc.text(wrapped, margin, buyerY);
        buyerY += wrapped.length * 4 + 1;
    }

    let shipY = y;
    if (ext.hasConsignee) {
        const shipX = margin + colW + 8;
        doc.setFont('helvetica', 'bold'); doc.text('CONSIGNEE (SHIP TO)', shipX, shipY); shipY += 5;
        doc.setFont('helvetica', 'normal');
        const shipLines = [
            ext.consignee.name,
            [ext.consignee.address, [ext.consignee.state, ext.consignee.pincode, ext.consignee.country].filter(Boolean).join(', ')].filter(Boolean).join('\n'),
            ext.consignee.gstin && `GSTIN: ${ext.consignee.gstin}`,
        ];
        for (const line of shipLines.filter(Boolean)) {
            const wrapped = doc.splitTextToSize(String(line), colW);
            doc.text(wrapped, shipX, shipY);
            shipY += wrapped.length * 4 + 1;
        }
    }
    y = Math.max(buyerY, shipY) + 1;

    if (metaPairs.length > 0) {
        const metaRows = [];
        for (let i = 0; i < metaPairs.length; i += 2) {
            const left = metaPairs[i];
            const right = metaPairs[i + 1];
            metaRows.push([
                `${left.label}: ${left.value}`,
                right ? `${right.label}: ${right.value}` : '',
            ]);
        }
        autoTable(doc, { startY: y, body: metaRows, theme: 'grid', styles: { fontSize: 7.5, cellPadding: 1.5, textColor: [20, 35, 45] }, margin: { left: margin, right: margin } });
        y = doc.lastAutoTable.finalY + 3;
    }

    if (ext.hasEInvoice) {
        const textW = eInvoiceQrPng ? (width - 2 * margin - 30) : (width - 2 * margin - 6);
        const irnLines = ext.eInvoice.irn ? doc.splitTextToSize(`IRN: ${ext.eInvoice.irn}`, textW) : [];
        const ackStr = [ext.eInvoice.ackNo ? `Ack No: ${ext.eInvoice.ackNo}` : '', ext.eInvoice.ackDate ? `Ack Date: ${formatShortDate(ext.eInvoice.ackDate)}` : ''].filter(Boolean).join('   |   ');
        const boxH = Math.max(eInvoiceQrPng ? 24 : 12, 9 + irnLines.length * 3.8 + (ackStr ? 4.5 : 0));
        doc.setFillColor(...theme.tint); doc.rect(margin, y, width - 2 * margin, boxH, 'F');
        doc.setDrawColor(180, 195, 205); doc.rect(margin, y, width - 2 * margin, boxH);
        let ey = y + 4.5;
        doc.setFontSize(8); doc.setFont('helvetica', 'bold');
        doc.text(`GST e-Invoice${ext.eInvoice.cancelled ? ' (Cancelled)' : ''}`, margin + 3, ey); ey += 4.2;
        doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5);
        if (irnLines.length) { doc.text(irnLines, margin + 3, ey); ey += irnLines.length * 3.8; }
        if (ackStr) doc.text(ackStr, margin + 3, ey);
        if (eInvoiceQrPng) doc.addImage(eInvoiceQrPng, 'PNG', width - margin - 23, y + 2, 20, 20);
        y += boxH + 3;
    }

    if (ext.hasEwayBill) {
        const ewbParts = [
            ext.ewayBill.billNumber && `EWB No: ${ext.ewayBill.billNumber}`,
            ext.ewayBill.billDate && `Date: ${formatShortDate(ext.ewayBill.billDate)}`,
            ext.ewayBill.distanceKm && `${ext.ewayBill.distanceKm} km`,
            ext.ewayBill.transportMode && `Mode: ${ext.ewayBill.transportMode}`,
            ext.ewayBill.vehicleNumber && `Vehicle: ${ext.ewayBill.vehicleNumber}`,
            ext.ewayBill.transporterName && `Transporter: ${ext.ewayBill.transporterName}`,
        ].filter(Boolean).join('   |   ');
        const ewbLines = doc.splitTextToSize(ewbParts, width - 2 * margin - 4);
        doc.setFontSize(7.5); doc.setFont('helvetica', 'bold');
        doc.text(ewbLines, margin, y + 2);
        y += ewbLines.length * 3.8 + 2;
    }

    autoTable(doc, { startY: y + 1, head: [columns.map(c => c.title)], body: rows.map(row => columns.map(c => c.key === 'name' && row.sub ? `${row.name}\n${row.sub}` : String(row[c.key] ?? ''))), theme: theme.id === 'green' ? 'striped' : 'grid', styles: { fontSize: 8, cellPadding: 2, textColor: [20, 35, 45], overflow: 'linebreak' }, headStyles: { fillColor: theme.tint, textColor: [20, 35, 45], fontStyle: 'bold' }, margin: { left: margin, right: margin, bottom: 24 }, columnStyles: { [columns.length - 1]: { halign: 'right' } } });
    y = doc.lastAutoTable.finalY + 6;
    const pageHeight = doc.internal.pageSize.getHeight();
    if (y + totals.length * 6 + 38 > pageHeight - 15) { doc.addPage(); y = 18; }
    doc.setFontSize(9); doc.setFont('helvetica', 'normal');
    totals.forEach(([label, value]) => { doc.text(label, width - margin - 70, y); doc.text(money(value), width - margin, y, { align: 'right' }); y += 6; });
    doc.setFont('helvetica', 'bold'); doc.text('Total (INR)', width - margin - 70, y); doc.text(money(invoice.net_amount), width - margin, y, { align: 'right' }); y += 7;
    doc.setFont('helvetica', 'normal'); const words = doc.splitTextToSize(`Amount in words: ${numberToWords(invoice.net_amount)}`, width - 2 * margin); doc.text(words, margin, y); y += words.length * 4 + 4;
    if (ext.billAllocations.length > 0) {
        const billText = `Bill References: ${ext.billAllocations.map(b => `${b.bill_name || b.bill_type}${b.amount > 0 ? ` (Rs. ${money(b.amount)})` : ''}`).join(' | ')}`;
        const billLines = doc.splitTextToSize(billText, width - 2 * margin);
        doc.setFontSize(7.5); doc.text(billLines, margin, y); y += billLines.length * 3.8 + 3;
        doc.setFontSize(9);
    }
    if (ext.hasBankAllocations) {
        const bText = `Bank / Instrument: ${ext.bankAllocations.map(b => [b.transaction_type, b.instrument_number ? `Inst ${b.instrument_number}` : '', b.instrument_date ? formatShortDate(b.instrument_date) : '', b.bank_name, b.ifsc_code ? `IFSC ${b.ifsc_code}` : ''].filter(Boolean).join(' • ')).join(' | ')}`;
        const bLines = doc.splitTextToSize(bText, width - 2 * margin);
        doc.setFontSize(7.5); doc.text(bLines, margin, y); y += bLines.length * 3.8 + 3;
        doc.setFontSize(9);
    }
    if (ext.hasCostCentres) {
        const cText = `Cost Centres: ${ext.costCentreAllocations.map(c => `${c.category ? `${c.category} / ` : ''}${c.cost_centre}${c.amount > 0 ? ` (Rs. ${money(c.amount)})` : ''}`).join(' | ')}`;
        const cLines = doc.splitTextToSize(cText, width - 2 * margin);
        doc.setFontSize(7.5); doc.text(cLines, margin, y); y += cLines.length * 3.8 + 3;
        doc.setFontSize(9);
    }
    if (visibility.hasGST && hsnSummary?.length) { autoTable(doc, { startY: y, head: [['HSN', 'Taxable', 'CGST', 'SGST', 'IGST']], body: hsnSummary.map(row => [row.hsn, money(row.taxable), money(row.cgst), money(row.sgst), money(row.igst)]), theme: 'grid', styles: { fontSize: 8, cellPadding: 2 }, headStyles: { fillColor: theme.tint, textColor: [20, 35, 45] }, margin: { left: margin, right: margin, bottom: 24 } }); y = doc.lastAutoTable.finalY + 8; }
    if (y + 22 > pageHeight - 15) { doc.addPage(); y = 18; }
    if (company?.bank_name || company?.bank_account || company?.bank_ifsc) {
        doc.setFont('helvetica', 'normal');
        let by = y;
        if (company.bank_name) { doc.text(`Bank: ${company.bank_name}`, margin, by); by += 5; }
        if (company.bank_account) { doc.text(`A/C: ${company.bank_account}`, margin, by); by += 5; }
        if (company.bank_ifsc) { doc.text(`IFSC: ${company.bank_ifsc}`, margin, by); }
    }
    doc.text(`for ${company?.name || 'Company'}`, width - margin, y, { align: 'right' }); doc.text('Authorized Signatory', width - margin, y + 10, { align: 'right' });
    if (invoice.narration) { y += 17; if (y > pageHeight - 30) { doc.addPage(); y = 18; } doc.text(doc.splitTextToSize(String(invoice.narration), width - 2 * margin), margin, y); }
}

export function addSyncoraPDFFooter(doc) {
    const pages = doc.internal.getNumberOfPages();
    for (let page = 1; page <= pages; page++) { doc.setPage(page); doc.setFont('helvetica', 'normal'); doc.setFontSize(7); doc.setTextColor(100, 116, 139); doc.text('Sent by SYNCORA Tally on Mobile', doc.internal.pageSize.getWidth() / 2, doc.internal.pageSize.getHeight() - 6, { align: 'center' }); }
}
