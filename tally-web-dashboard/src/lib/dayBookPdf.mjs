import { jsPDF } from 'jspdf';
import { autoTable } from 'jspdf-autotable';

const money = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export function createDayBookPdf({ company, from, to, tab, search, rows }) {
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    doc.setProperties({ title: 'Day Book - ' + company });
    const period = from === to ? from : from + ' to ' + to;
    const filter = [period, tab, search && 'Search: ' + search, rows.length + ' vouchers'].filter(Boolean).join('   |   ');
    const totals = new Map();
    for (const row of rows) {
        if (row.is_cancelled) continue;
        const type = row.vch_type || 'Other';
        totals.set(type, (totals.get(type) || 0) + Math.round(row.total_amount * 100));
    }
    const margin = { left: 12, right: 12, top: 30, bottom: 16 };
    autoTable(doc, {
        margin, startY: 30, theme: 'plain', rowPageBreak: 'avoid',
        head: [['Date','Voucher type','Number','Party','Narration','Amount (INR)']],
        body: rows.map(v => [
            v.vch_date, v.vch_type + (v.is_cancelled ? ' (Cancelled)' : ''), v.vch_number,
            v.party_name || '-', v.narration || '-', money.format(v.total_amount),
        ]),
        styles: { fontSize: 9, cellPadding: 2.4, textColor: '#203448', overflow: 'linebreak' },
        headStyles: { fillColor: '#123354', textColor: '#ffffff', fontStyle: 'bold' },
        alternateRowStyles: { fillColor: '#eff5fa' },
        columnStyles: { 0:{cellWidth:26}, 1:{cellWidth:35}, 2:{cellWidth:32}, 3:{cellWidth:61}, 4:{cellWidth:80}, 5:{cellWidth:39,halign:'right'} },
    });
    if (totals.size) autoTable(doc, {
        startY: doc.lastAutoTable.finalY + 5, margin, theme: 'plain', pageBreak: 'avoid',
        head: [['Totals by type (excluding cancelled vouchers)', 'Amount (INR)']],
        body: Array.from(totals, ([type, paise]) => [type, money.format(paise / 100)]),
        headStyles: { fillColor:'#dceaf5', textColor:'#123354' },
        columnStyles: { 1:{halign:'right',cellWidth:52} },
    });
    const pages = doc.getNumberOfPages();
    for (let i = 1; i <= pages; i++) {
        doc.setPage(i);
        doc.setTextColor('#123354').setFont('helvetica','bold').setFontSize(16);
        doc.text('Day Book',12,14);
        doc.setFontSize(12).text(company,285,14,{ align:'right', maxWidth:215 });
        doc.setFont('helvetica','normal').setFontSize(9).text(filter,12,23,{maxWidth:270});
        doc.setDrawColor('#cbd9e6').line(12,197,285,197);
        doc.setFontSize(8).text('SYNCORA   /   DAY BOOK',12,203);
        doc.text('Page ' + i + ' of ' + pages,285,203,{align:'right'});
    }
    return doc;
}
