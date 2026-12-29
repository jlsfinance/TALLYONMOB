import {noteTitle} from './noteLines.mjs';
import {addMark} from './invoiceMarks.mjs';
import {drawPaymentQr,invoiceUpiUri} from './invoiceUpi.mjs';
import { autoTable } from 'jspdf-autotable';
import {extractVoucherExtendedDetails, buildInvoiceMetaPairs, formatItemSubLine, formatShortDate} from './tallyDetails.mjs';
import {printFields,visibleReferences} from './invoicePreferences.mjs';
import {getInvoiceTheme} from './invoiceThemes.mjs';
import {numberToWords} from './amountInWords.mjs';

// The original Classic renderer is shared by normal and customised exports.
export async function renderPersonalInvoice(doc, {invoice:source, company, items, visibility, hsnSummary, hidden=[], qr, upiId:upi, formatDate=formatShortDate}) {
    const {invoice,company:companyInfo,columns:columnVisibility,ext:extPdf,show} =
        printFields(source,company,visibility,extractVoucherExtendedDetails(source,source.party_ledger),hidden,items);
    const activeTemplate = getInvoiceTheme('classic');
    const upiId = show('upi') ? upi : '';
    const formatNumber = num => new Intl.NumberFormat('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2}).format(num || 0);
    const metaPairsPdf = visibleReferences(buildInvoiceMetaPairs(extPdf),show);
    if (companyInfo.email) metaPairsPdf.push({label:'Email',value:companyInfo.email});
    if (invoice.party_email) metaPairsPdf.push({label:'Party email',value:invoice.party_email});
    const eInvoiceQrPng = extPdf.eInvoice.qrCode ? await qr(extPdf.eInvoice.qrCode, 150) : '';
    const paymentUri = invoiceUpiUri(source,company?.business_name || company?.name,upiId);
    const upiQrPng = paymentUri ? await qr(paymentUri,400) : '';
    if (paymentUri && !upiQrPng) throw new Error('UPI QR could not be generated.');
    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    const margin = 10;
    let y = 15;



    // --- STYLES ---
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(16);
    doc.setTextColor(0, 0, 0);

    // --- HEADER ---
    // Header Box

    // Vertical Divider
    const midX = margin + (pageWidth - 2 * margin) * 0.55; // 55% Left, 45% Right for better balance

    // LEFT: Header info — sale = apna company, purchase = supplier (party) upar
    const vTypePdf = invoice?.voucher_type?.toLowerCase() || '';
    const isPurchase = vTypePdf.includes('purchase');
    const hfName = isPurchase ? (invoice?.party_mailing_name || invoice?.party_ledger_name || invoice.party_name || 'Supplier') : (show('company') ? companyInfo.name || 'Company Name' : '');
    const hfSrc = isPurchase ? {
        gstin: invoice?.party_gstin,
        state: invoice?.party_state || invoice?.place_of_supply,
        phone: invoice.party_phone,
        address: invoice?.party_address
    } : {
        gstin: companyInfo?.gstin,
        state: companyInfo?.state,
        phone: companyInfo?.phone || companyInfo?.phone_number,
        address: companyInfo?.address
    };
    let leftY = y + 5;
    const leftX = margin + 4;
    const maxLeftW = midX - leftX - 2;

    doc.setFontSize(12); // Slightly smaller but bold
    doc.setFont('helvetica', 'bold');

    // Handle long names by wrapping
    const nameLines = doc.splitTextToSize(hfName, maxLeftW);
    doc.text(nameLines, leftX, leftY);
    leftY += (nameLines.length * 5); // Dynamic height adjustment

    doc.setFontSize(9);
    doc.setFont('helvetica', 'normal');
    if (hfSrc.phone) {
        doc.text(`Contact: ${hfSrc.phone}`, leftX, leftY);
        leftY += 4;
    }
    if (hfSrc.gstin) {
        doc.text(`GSTIN/UIN: ${hfSrc.gstin}`, leftX, leftY);
        leftY += 4;
    }
    if (hfSrc.state) {
        doc.text(`State: ${hfSrc.state}`, leftX, leftY);
        leftY += 4;
    }
    if (hfSrc.address) {
        const addrLines = doc.splitTextToSize(hfSrc.address, maxLeftW);
        doc.text(addrLines, leftX, leftY);
        leftY += addrLines.length * 4;

    }

    const headerH = Math.max(30, leftY - y + 1);
    doc.rect(margin, y, pageWidth - 2 * margin, headerH);
    doc.line(midX, y, midX, y + headerH);

    // RIGHT: Invoice Title & Details
    let rightY = y + 6;
    const rightX = midX + 4;
    const title = vTypePdf.includes('receipt') ? 'RECEIPT VOUCHER'
        : vTypePdf.includes('payment') ? 'PAYMENT VOUCHER'
        : vTypePdf.includes('contra') ? 'CONTRA VOUCHER'
        : vTypePdf.includes('journal') ? 'JOURNAL VOUCHER'
        : vTypePdf.includes('credit note') ? 'CREDIT NOTE'
        : vTypePdf.includes('debit note') ? 'DEBIT NOTE'
        : vTypePdf === 'retail invoice' ? 'RETAIL INVOICE' : (isPurchase ? 'PURCHASE VOUCHER' : 'TAX INVOICE');
    const pdfBadges = [
        extPdf.isCancelled && 'CANCELLED',
        extPdf.isOptional && 'OPTIONAL',
        extPdf.isPostDated && 'POST-DATED',
        extPdf.statutory.isReverseCharge && 'RCM',
    ].filter(Boolean).join(' • ');

    doc.setFontSize(10);
    doc.setFont('helvetica', 'bold');
    doc.text(pdfBadges ? `${title} [${pdfBadges}]` : title, midX + ((pageWidth - margin - midX) / 2), rightY, { align: 'center' });

    const subY1 = y + 10;
    const headerBottom = y + headerH;
    const note = noteTitle(invoice.voucher_type);
    const original = note && extPdf.originalInvoice?.number && show('reference') ? extPdf.originalInvoice : null;
    const reference = original?.number || extPdf.referenceNumber;
    const referenceDate = original ? original.date : extPdf.referenceDate;
    const refLabel = original ? 'Original Invoice No. & Date' : 'Reference No.';
    const hasHeaderRow2 = Boolean(extPdf.order.paymentTerms || reference);
    const subY2 = y + 20;

    doc.line(midX, subY1, pageWidth - margin, subY1);
    if (hasHeaderRow2) doc.line(midX, subY2, pageWidth - margin, subY2);

    // Invoice No | Date
    const subMidX = midX + ((pageWidth - margin - midX) / 2);
    doc.line(subMidX, subY1, subMidX, hasHeaderRow2 ? subY2 : headerBottom);

    // Row 1: Invoice No | Date
    doc.setFontSize(8);
    doc.setFont('helvetica', 'normal');
    doc.text((note || 'Invoice') + ' No.', rightX, subY1 + 3.8);
    doc.text("Dated", subMidX + 2, subY1 + 3.8);

    doc.setFontSize(9);
    doc.setFont('helvetica', 'bold');
    doc.text(String(invoice.invoice_number || invoice.voucher_number || '-'), rightX, subY1 + 8.5);
    doc.text(formatDate(invoice.invoice_date || invoice.voucher_date), subMidX + 2, subY1 + 8.5);

    // Row 2: Payment Terms / Reference No (only if populated; no blank box!)
    if (hasHeaderRow2) {
        doc.setFontSize(7.5);
        doc.setFont('helvetica', 'normal');
        if (extPdf.order.paymentTerms && reference) {
            doc.line(subMidX, subY2, subMidX, headerBottom);
            doc.text("Payment Terms", rightX, subY2 + 3.5);
            doc.text(refLabel, subMidX + 2, subY2 + 3.5);
            doc.setFont('helvetica', 'bold');
            doc.text(String(extPdf.order.paymentTerms).slice(0, 24), rightX, subY2 + 7.5);
            doc.text(`${reference}${referenceDate ? ` (${formatShortDate(referenceDate)})` : ''}`.slice(0, 24), subMidX + 2, subY2 + 7.5);
        } else {
            const lbl = extPdf.order.paymentTerms ? "Mode/Terms of Payment" : refLabel;
            const val = extPdf.order.paymentTerms || `${reference}${referenceDate ? ` (${formatShortDate(referenceDate)})` : ''}`;
            doc.text(lbl, rightX, subY2 + 3.5);
            doc.setFont('helvetica', 'bold');
            doc.text(String(val).slice(0, 44), rightX, subY2 + 7.5);
        }
    }

    y += headerH;

    // --- BORDERS & GRID ---
    const contentStartY = y;

    // --- SECOND INFO BAND: sale = Buyer (+ optional Consignee side-by-side), purchase = apna firm details ---
    doc.setFontSize(9);
    const bandName = isPurchase ? (show('company') ? companyInfo.name || 'Purchaser' : '') : (extPdf.partyMailingName || invoice.party_ledger_name || invoice.party_name || 'Cash');
    const bandGstin = isPurchase ? companyInfo?.gstin : extPdf.partyGstin;
    const bandState = isPurchase ? companyInfo?.state : [extPdf.partyState, extPdf.partyPincode].filter(Boolean).join(' - ');
    const bandPhone = isPurchase ? companyInfo.phone || companyInfo.phone_number : invoice.party_phone;
    const bandAddr = isPurchase ? companyInfo?.address : extPdf.partyAddress;
    const showConsigneePdf = !isPurchase && extPdf.hasConsignee;
    const contentWidth = pageWidth - 2 * margin;
    const billWidth = showConsigneePdf ? contentWidth / 2 : contentWidth;
    const buyerBoxW = billWidth - 10 - (upiQrPng ? 30 : 0);
    const shipWidth = contentWidth / 2 - 10;
    doc.setFontSize(9.5);
    const buyerLines = doc.splitTextToSize(bandName,buyerBoxW);
    const shipLines = doc.splitTextToSize(extPdf.consignee.name || '',shipWidth);
    doc.setFontSize(8.5);
    const bandAddrLines = bandAddr ? doc.splitTextToSize(bandAddr, buyerBoxW) : [];
    const shipAddrJoined = [extPdf.consignee.address, [extPdf.consignee.state, extPdf.consignee.pincode, extPdf.consignee.country].filter(Boolean).join(', ')].filter(Boolean).join('\n');
    const shipAddrLines = showConsigneePdf && shipAddrJoined ? doc.splitTextToSize(shipAddrJoined, shipWidth) : [];
    const buyerH = 15 + Math.max(0,buyerLines.length-1)*4.5 + bandAddrLines.length * 3.8 + (bandPhone ? 4 : 0) + (bandGstin || bandState ? 4 : 0) + (extPdf.placeOfSupply ? 4 : 0);
    const shipH = showConsigneePdf ? (15 + Math.max(0,shipLines.length-1)*4.5 + shipAddrLines.length * 3.8 + (extPdf.consignee.gstin ? 4 : 0)) : 0;
    const partySectionH = Math.max(upiQrPng ? 33 : 22, buyerH, shipH);

    doc.rect(margin, y, contentWidth, partySectionH);
    if (showConsigneePdf) {
        doc.line(margin + contentWidth / 2, y, margin + contentWidth / 2, y + partySectionH);
    }

    drawPaymentQr(doc,upiQrPng,margin+billWidth-2,y+2);
    doc.setTextColor(0,0,0);
    let partyY = y + 4.5;
    doc.setFontSize(8);
    doc.setFont('helvetica', 'bold');
    const partyLabel = isPurchase ? 'FIRM DETAILS (PURCHASER)' : 'BUYER (BILL TO)';
    doc.text(partyLabel, leftX, partyY);
    partyY += 4.5;

    doc.setFontSize(9.5);
    doc.text(buyerLines, leftX, partyY);
    partyY += 4.5 * Math.max(1,buyerLines.length);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    if (bandAddrLines.length > 0) {
        doc.text(bandAddrLines, leftX, partyY);
        partyY += (bandAddrLines.length * 3.8) + 1;
    }
    if (bandPhone) {
        doc.setFont('helvetica', 'bold');
        doc.text(`Contact: ${bandPhone}`, leftX, partyY);
        doc.setFont('helvetica', 'normal');
        partyY += 4;
    }
    if (bandGstin) {
        doc.text(`GSTIN/UIN: ${bandGstin}`, leftX, partyY);
        partyY += 4;
    }
    if (bandState || extPdf.placeOfSupply) {
        const locText = [bandState ? `State: ${bandState}` : '', extPdf.placeOfSupply ? `Place of Supply: ${extPdf.placeOfSupply}` : ''].filter(Boolean).join('  |  ');
        doc.text(doc.splitTextToSize(locText, buyerBoxW), leftX, partyY);
    }

    if (showConsigneePdf) {
        let sy = y + 4.5;
        const sx = margin + (contentWidth / 2) + 4;
        doc.setFontSize(8);
        doc.setFont('helvetica', 'bold');
        doc.text('CONSIGNEE (SHIP TO)', sx, sy);
        sy += 4.5;
        if (extPdf.consignee.name) {
            doc.setFontSize(9.5);
            doc.text(shipLines, sx, sy);
            sy += 4.5 * Math.max(1,shipLines.length);
        }
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.5);
        if (shipAddrLines.length > 0) {
            doc.text(shipAddrLines, sx, sy);
            sy += (shipAddrLines.length * 3.8) + 1;
        }
        if (extPdf.consignee.gstin) {
            doc.text(`GSTIN/UIN: ${extPdf.consignee.gstin}`, sx, sy);
        }
    }

    y += partySectionH; // Move Y past party section

    // --- POPULATED DISPATCH / ORDER / REFERENCE METADATA (zero blank boxes) ---
    if (metaPairsPdf.length > 0) {
        const metaRows = [];
        for (let i = 0; i < metaPairsPdf.length; i += 2) {
            const a = metaPairsPdf[i];
            const b = metaPairsPdf[i + 1];
            metaRows.push([
                `${a.label}: ${a.value}`,
                b ? `${b.label}: ${b.value}` : '',
            ]);
        }
        autoTable(doc, {
            startY: y,
            body: metaRows,
            theme: 'grid',
            styles: { fontSize: 7.5, cellPadding: 1.4, textColor: [0, 0, 0], lineWidth: 0.1, lineColor: [0, 0, 0] },
            margin: { left: margin, right: margin },
        });
        y = doc.lastAutoTable.finalY;
    }

    // --- GST E-INVOICE & E-WAY BILL BANDS (only when present) ---
    if (extPdf.hasEInvoice) {
        const eTextW = eInvoiceQrPng ? (contentWidth - 28) : (contentWidth - 6);
        const irnLines = extPdf.eInvoice.irn ? doc.splitTextToSize(`IRN: ${extPdf.eInvoice.irn}`, eTextW) : [];
        const ackLine = [
            extPdf.eInvoice.ackNo ? `Ack No: ${extPdf.eInvoice.ackNo}` : '',
            extPdf.eInvoice.ackDate ? `Ack Date: ${formatShortDate(extPdf.eInvoice.ackDate)}` : '',
            extPdf.eInvoice.irpSource ? `Source: ${extPdf.eInvoice.irpSource}` : '',
        ].filter(Boolean).join('   |   ');
        const eBoxH = Math.max(eInvoiceQrPng ? 24 : 11, 8 + irnLines.length * 3.6 + (ackLine ? 4.2 : 0));
        doc.rect(margin, y, contentWidth, eBoxH);
        let ey = y + 4;
        doc.setFontSize(8);
        doc.setFont('helvetica', 'bold');
        doc.text(`GST e-Invoice${extPdf.eInvoice.cancelled ? ' (Cancelled)' : ''}`, margin + 3, ey);
        ey += 4;
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.5);
        if (irnLines.length > 0) {
            doc.text(irnLines, margin + 3, ey);
            ey += irnLines.length * 3.6;
        }
        if (ackLine) doc.text(ackLine, margin + 3, ey);
        if (eInvoiceQrPng) {
            doc.addImage(eInvoiceQrPng, 'PNG', pageWidth - margin - 23, y + 2, 20, 20);
        }
        y += eBoxH;
    }

    if (extPdf.hasEwayBill) {
        const ewbText = [
            extPdf.ewayBill.billNumber ? `E-Way Bill No: ${extPdf.ewayBill.billNumber}` : 'E-Way Bill',
            extPdf.ewayBill.billDate ? `Date: ${formatShortDate(extPdf.ewayBill.billDate)}` : '',
            extPdf.ewayBill.distanceKm ? `Distance: ${extPdf.ewayBill.distanceKm} km` : '',
            extPdf.ewayBill.transportMode ? `Mode: ${extPdf.ewayBill.transportMode}` : '',
            extPdf.ewayBill.vehicleNumber ? `Vehicle: ${extPdf.ewayBill.vehicleNumber}` : '',
            extPdf.ewayBill.transporterName ? `Transporter: ${extPdf.ewayBill.transporterName}` : '',
            extPdf.ewayBill.transporterId ? `Transporter ID: ${extPdf.ewayBill.transporterId}` : '',
        ].filter(Boolean).join('  |  ');
        const ewbLines = doc.splitTextToSize(ewbText, contentWidth - 6);
        const ewbH = 5 + ewbLines.length * 3.6;
        doc.rect(margin, y, contentWidth, ewbH);
        doc.setFontSize(7.5);
        doc.setFont('helvetica', 'normal');
        doc.text(ewbLines, margin + 3, y + 4);
        y += ewbH;
    }


    // --- ITEMS TABLE ---
    const _hasDisc = columnVisibility.hasDiscount;

    const tableColumns = [
        { header: 'SI No.', dataKey: 'sno' },
        { header: note ? 'Particulars' : 'Description of Goods', dataKey: 'desc' },
    ];

    if (columnVisibility.hasHSN) tableColumns.push({ header: 'HSN/SAC', dataKey: 'hsn' });
    if (columnVisibility.hasGST) tableColumns.push({ header: 'GST Rate', dataKey: 'gst' });
    if (columnVisibility.hasCess) tableColumns.push({ header: 'Cess %', dataKey: 'cess' });
    if (columnVisibility.hasQty) tableColumns.push({ header: 'Quantity', dataKey: 'qty' });
    if (columnVisibility.mrpValues) tableColumns.push({ header: 'MRP', dataKey: 'mrp' });
    if (columnVisibility.hasRate) tableColumns.push({ header: 'Rate', dataKey: 'rate' });
    if (columnVisibility.hasUnit) tableColumns.push({ header: 'Per', dataKey: 'unit' });
    if (_hasDisc) tableColumns.push({ header: 'Disc %', dataKey: 'disc' });
    tableColumns.push({ header: 'Amount', dataKey: 'amount' });

    const tableBody = items.map((item, index) => {
        const displayGst = Number(item.gst_rate) || 0;
        const subLine = formatItemSubLine(item,hidden);
        const descLines = [show('name') && (item.stock_item_name || item.item_name || item.name || 'Item'), subLine].filter(Boolean).join('\n');
        const cessVal = Number(item.cess_rate ?? item.raw_data?.cess_rate ?? 0);

        return {
            sno: index + 1,
            desc: descLines,
            hsn: item.hsn_code && item.hsn_code !== '-' ? item.hsn_code : '',
            gst: displayGst > 0 ? `${displayGst}%` : '',
            cess: cessVal > 0 ? `${cessVal}%` : '',
            qty: item.quantity || 0,
            mrp: columnVisibility.mrpValues?.[index] ? formatNumber(columnVisibility.mrpValues[index]) : '',
            rate: formatNumber(item.rate),
            unit: item.unit || '',
            disc: (Number(item.discount) || Number(item.discount_percent)) ? `${item.discount || item.discount_percent}%` : '',
            amount: formatNumber(item.amount)
        };
    });

    const totalQtyVal = items.reduce((sum, i) => sum + (Number(i.quantity) || 0), 0);
    const footRow = {
        sno: '',
        desc: 'Total',
        ...(columnVisibility.hasHSN ? { hsn: '' } : {}),
        ...(columnVisibility.hasGST ? { gst: '' } : {}),
        ...(columnVisibility.hasCess ? { cess: '' } : {}),
        ...(columnVisibility.hasQty ? { qty: totalQtyVal.toString() } : {}),
        ...(columnVisibility.hasRate ? { rate: '' } : {}),
        ...(columnVisibility.hasUnit ? { unit: '' } : {}),
        ...(_hasDisc ? { disc: '' } : {}),
        amount: show('taxable') ? formatNumber(invoice.item_subtotal ?? invoice.taxable_amount) : '',
    };

    const visibleColumns = tableColumns.filter(c => c.dataKey === 'desc'
        ? show('name') || tableBody.some(row => row.desc) : show(c.dataKey));
    if (visibleColumns.length) autoTable(doc, {
        startY: y,
        columns: visibleColumns,
        body: tableBody,
        foot: [footRow],
        showFoot: 'lastPage',
        theme: 'plain',
        styles: {
            lineWidth: 0.1,
            lineColor: [0, 0, 0],
            textColor: [0, 0, 0],
            fontSize: 9,
            valign: 'middle', // Better vertical alignment
            cellPadding: 2,   // More breathing room
        },
        headStyles: {
            fillColor: activeTemplate.tint,
            textColor: [0, 0, 0],
            fontStyle: 'bold',
            halign: 'center',
            lineWidth: 0.1,
            lineColor: [0, 0, 0]
        },
        footStyles: {
            fillColor: [245, 247, 250],
            textColor: [0, 0, 0],
            fontStyle: 'bold',
            lineWidth: 0.1,
            lineColor: [0, 0, 0],
        },
        columnStyles: {
            sno: { halign: 'center', cellWidth: 10 },
            desc: { halign: 'left' },
            hsn: { halign: 'center', cellWidth: 20 },
            gst: { halign: 'center', cellWidth: 15 },
            qty: { halign: 'right', cellWidth: 20 },
            mrp: { halign: 'right', cellWidth: 18 },
            rate: { halign: 'right', cellWidth: columnVisibility.mrpValues ? 18 : 25 },
            unit: { halign: 'center', cellWidth: 15 },
            disc: { halign: 'center', cellWidth: 15 },
            amount: { halign: 'right', cellWidth: 30 }
        },
        margin: { left: margin, right: margin },
        tableLineWidth: 0.1,
        tableLineColor: [0, 0, 0],
    });

    if (visibleColumns.length) y = doc.lastAutoTable.finalY;
    if (y > pageHeight - 64) {doc.addPage(); y = margin;}

    // --- AMOUNT IN WORDS & TAXES ---
    const bottomSectionStart = y;

    // Left: Amount in words
    doc.setFontSize(9);
    if (show('words')) doc.text('Amount Chargeable (in words)', margin + 2, y + 4);
    doc.setFont('helvetica', 'bold');

    const words = numberToWords(invoice?.net_amount || 0);
    const wordLines = doc.splitTextToSize(words, (pageWidth / 2) - 10);
    if (show('words')) doc.text(wordLines, margin + 2, y + 9);

    // Right: Tax Breakdown
    let taxY = y + 2;
    const rightXStart = pageWidth - 80;

    doc.line(rightXStart, y, rightXStart, y + 40);

    const drawTaxRow = (label, amount) => {
        if (amount !== 0) {
            doc.setFont('helvetica', 'normal');
            doc.text(label, rightXStart + 2, taxY + 3);
            doc.setFont('helvetica', 'bold');
            doc.text(formatNumber(amount), pageWidth - margin - 2, taxY + 3, { align: 'right' });
            taxY += 5;
        }
    };

    if (invoice?.cgst_amount) drawTaxRow('CGST Amount', invoice.cgst_amount);
    if (invoice?.sgst_amount) drawTaxRow('SGST Amount', invoice.sgst_amount);
    if (invoice?.igst_amount) drawTaxRow('IGST Amount', invoice.igst_amount);
    if (invoice?.cess_amount) drawTaxRow('Cess Amount', invoice.cess_amount);
    for (const { label, amount } of invoice?.adjustments || []) drawTaxRow(label, amount);
    if (invoice?.round_off) drawTaxRow('Round Off', invoice.round_off);

    // Grand Total Line
    doc.line(rightXStart, taxY, pageWidth - margin, taxY);
    taxY += 5;
    if (show('total')) doc.text('Total (INR)', rightXStart + 2, taxY);
    if (show('total')) doc.text(formatNumber(invoice.net_amount), pageWidth - margin - 2, taxY, { align: 'right' });

    y = Math.max(y + 10, taxY + 2);
    y = Math.max(y, bottomSectionStart + 30); // Reduced min height

    doc.line(margin, y, pageWidth - margin, y);

    if (extPdf.billAllocations.length > 0) {
        const billLine = `Bill References: ${extPdf.billAllocations.map(b => `${b.bill_name || b.bill_type}${b.amount > 0 ? ` (Rs. ${formatNumber(b.amount)})` : ''}`).join('  |  ')}`;
        const billWrapped = doc.splitTextToSize(billLine, pageWidth - 2 * margin - 4);
        doc.setFontSize(7.5);
        doc.setFont('helvetica', 'normal');
        doc.text(billWrapped, margin + 2, y + 4);
        y += billWrapped.length * 3.8 + 2;
        doc.line(margin, y, pageWidth - margin, y);
    }
    if (extPdf.hasBankAllocations) {
        const bankLine = `Bank / Instrument: ${extPdf.bankAllocations.map(b => [b.transaction_type, b.instrument_number ? `Inst ${b.instrument_number}` : '', b.instrument_date ? formatShortDate(b.instrument_date) : '', b.bank_name, b.payment_favouring ? `Favouring ${b.payment_favouring}` : '', b.ifsc_code ? `IFSC ${b.ifsc_code}` : '', b.account_number ? `A/C ${b.account_number}` : ''].filter(Boolean).join(' • ')).join('  |  ')}`;
        const bankWrapped = doc.splitTextToSize(bankLine, pageWidth - 2 * margin - 4);
        doc.setFontSize(7.5);
        doc.setFont('helvetica', 'normal');
        doc.text(bankWrapped, margin + 2, y + 4);
        y += bankWrapped.length * 3.8 + 2;
        doc.line(margin, y, pageWidth - margin, y);
    }
    if (extPdf.hasCostCentres) {
        const ccLine = `Cost Centres: ${extPdf.costCentreAllocations.map(c => `${c.category ? `${c.category} / ` : ''}${c.cost_centre}${c.amount > 0 ? ` (Rs. ${formatNumber(c.amount)})` : ''}`).join('  |  ')}`;
        const ccWrapped = doc.splitTextToSize(ccLine, pageWidth - 2 * margin - 4);
        doc.setFontSize(7.5);
        doc.setFont('helvetica', 'normal');
        doc.text(ccWrapped, margin + 2, y + 4);
        y += ccWrapped.length * 3.8 + 2;
        doc.line(margin, y, pageWidth - margin, y);
    }

    if (invoice.narration && (companyInfo.bank_name || companyInfo.bank_account || companyInfo.bank_ifsc)) {
        const lines = doc.splitTextToSize('Narration: ' + invoice.narration, pageWidth - margin * 2 - 4);
        doc.setFontSize(8);
        for (const line of lines) {
            if (y > pageHeight - 18) { doc.addPage(); y = margin; }
            doc.text(line, margin + 2, y + 4);
            y += 4;
        }
        y += 2;
    }

    // --- TAX ANALYSIS (HSN SUMMARY) ---
    if (show('summary') && columnVisibility.hasHSN && columnVisibility.hasGST && hsnSummary.length > 0) {
        y += 4;
        doc.setFontSize(8);
        doc.setFont('helvetica', 'bold');
        doc.text("Tax Analysis:", margin, y);
        y += 2;

        const taxColumns = [
            { header: 'HSN/SAC', dataKey: 'hsn' },
            { header: 'Taxable Value', dataKey: 'taxable', halign: 'right' },
        ];

        if (columnVisibility.isIGST) {
            taxColumns.push({ header: 'IGST Rate', dataKey: 'rate', halign: 'center' });
            taxColumns.push({ header: 'IGST Amount', dataKey: 'tax', halign: 'right' });
        } else {
            taxColumns.push({ header: 'CGST Rate', dataKey: 'crate', halign: 'center' });
            taxColumns.push({ header: 'CGST Amount', dataKey: 'cval', halign: 'right' });
            taxColumns.push({ header: 'SGST Rate', dataKey: 'srate', halign: 'center' });
            taxColumns.push({ header: 'SGST Amount', dataKey: 'sval', halign: 'right' });
        }
        taxColumns.push({ header: 'Total Tax', dataKey: 'total_tax', halign: 'right' });

        const taxBody = hsnSummary.map(row => {
            const base = {
                hsn: row.hsn,
                taxable: formatNumber(row.taxable),
                total_tax: formatNumber(row.total - row.taxable)
            };

            if (columnVisibility.isIGST) {
                return { ...base, rate: `${row.gst_rate}%`, tax: formatNumber(row.igst) };
            } else {
                return {
                    ...base,
                    crate: `${row.gst_rate / 2}%`,
                    cval: formatNumber(row.cgst),
                    srate: `${row.gst_rate / 2}%`,
                    sval: formatNumber(row.sgst)
                };
            }
        });

        autoTable(doc, {
            startY: y,
            columns: taxColumns.filter(({dataKey:k}) => {
                if (k === 'total_tax') return ['cgst','sgst','igst'].every(show);
                if (['crate','cval'].includes(k)) return show('cgst');
                if (['srate','sval'].includes(k)) return show('sgst');
                if (['tax','rate'].includes(k)) return show('igst');
                return show(k);
            }),
            body: taxBody,
            theme: 'plain',
            styles: { lineWidth: 0.1, lineColor: [0, 0, 0], textColor: [0, 0, 0], fontSize: 7, cellPadding: 1, overflow: 'linebreak' },
            headStyles: { fillColor: activeTemplate.tint, textColor: [0, 0, 0], fontStyle: 'bold', lineWidth: 0.1, lineColor: [0, 0, 0], halign: 'center' },
            columnStyles: {
                hsn: { halign: 'center' },
                taxable: { halign: 'right' },
                rate: { halign: 'center' },
                tax: { halign: 'right' },
                crate: { halign: 'center' },
                cval: { halign: 'right' },
                srate: { halign: 'center' },
                sval: { halign: 'right' },
                total_tax: { halign: 'right' }
            },
            margin: { left: margin, right: margin },
            tableLineWidth: 0.1,
            tableLineColor: [0, 0, 0],
        });

        y = doc.lastAutoTable.finalY + 2;
    } else {
        y += 2;
    }

    // --- FOOTER (Bank & Sign) ---
    if (y > pageHeight - 44) {doc.addPage(); y = margin;}
    const footerY = y;
    const footerH = 30;
    const contentW = pageWidth - 2 * margin;

    doc.line(pageWidth/2, footerY, pageWidth/2, footerY + footerH);

    // Left: Bank Details (only render populated bank lines, otherwise show narration/declaration)
    doc.setFontSize(8.5);
    let bankCursorY = footerY + 4.5;
    if (companyInfo?.bank_name || companyInfo?.bank_account || companyInfo?.bank_ifsc) {
        doc.setFont('helvetica', 'bold');
        doc.text("Company's Bank Details", margin + 2, bankCursorY);
        bankCursorY += 4.5;
        doc.setFont('helvetica', 'normal');
        if (companyInfo?.bank_name) { doc.text(`Bank Name: ${companyInfo.bank_name}`, margin + 2, bankCursorY); bankCursorY += 4.2; }
        if (companyInfo?.bank_account) { doc.text(`A/C No: ${companyInfo.bank_account}`, margin + 2, bankCursorY); bankCursorY += 4.2; }
        if (companyInfo?.bank_ifsc) { doc.text(`IFS Code: ${companyInfo.bank_ifsc}`, margin + 2, bankCursorY); bankCursorY += 4.2; }
        if (companyInfo?.bank_branch) { doc.text(`Branch: ${companyInfo.bank_branch}`, margin + 2, bankCursorY); }
    } else if (invoice?.narration) {
        doc.setFont('helvetica', 'bold');
        doc.text('Narration:', margin + 2, bankCursorY);
        bankCursorY += 4.2;
        doc.setFont('helvetica', 'normal');
        doc.text(doc.splitTextToSize(String(invoice.narration), (contentW * 0.5) - 6).slice(0, 4), margin + 2, bankCursorY);
    } else if (show('declaration')) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.5);
        doc.text(doc.splitTextToSize('We declare that this invoice shows the actual price of the goods described and that all particulars are true and correct.', (contentW * 0.5) - 6), margin + 2, bankCursorY);
    }
    doc.setFont('helvetica', 'normal');

    // Right: Signature
    if (show('sign') && show('company')) doc.text(`for ${hfName}`, pageWidth - margin - 2, footerY + 4, { align: 'right' });
    doc.setFontSize(8);
    if (show('sign')) doc.text('Authorized Signatory', pageWidth - margin - 2, footerY + 28, { align: 'right' });

    if(!isPurchase) addMark(doc,company,pageWidth-margin-79,footerY+5,76,hidden);
    // Bottom border
    if (doc.getNumberOfPages() === 1) doc.rect(margin, contentStartY, pageWidth - 2 * margin, (footerY + 30) - contentStartY); // Re-draw outer box to be sure it covers all

}
