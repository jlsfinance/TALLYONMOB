import {visibleReferences} from './invoicePreferences.mjs';
import { autoTable } from 'jspdf-autotable';
import {buildThemeDocumentData, formatMoneyIN, getInvoiceTheme} from './invoiceThemes.mjs';
import {numberToWords} from './amountInWords.mjs';
import {extractVoucherExtendedDetails, buildInvoiceMetaPairs, formatShortDate} from './tallyDetails.mjs';

const flagged = value => /^(true|yes|1)$/i.test(String(value ?? '').trim());

export function voucherSummary(invoice, kind, debit, credit) {
    const balanced = debit > 0 && Math.round(debit * 100) === Math.round(credit * 100);
    const amount = Math.abs(Number(invoice.net_amount) || Number(invoice.grand_total) ||
        Number(invoice.total_amount) || (balanced ? debit : 0));
    const status = flagged(invoice.is_cancelled) ? 'Cancelled' : flagged(invoice.is_optional) ? 'Optional'
        : flagged(invoice.is_deleted) ? 'Deleted' : /^(pending|draft|cancelled|failed)$/i.test(invoice.status || '') ? invoice.status : '';
    const direction = kind.isReceipt ? 'received' : kind.isPayment ? 'paid' : '';
    const money = 'Rs. ' + formatMoneyIN(amount);
    const confirmation = direction && !status && amount > 0 && kind.isAccountingVoucher
        ? 'Your amount has been ' + direction + '.'
        : '';
    const label = status ? status + ' voucher' : kind.isJournal ? 'Journal entry' :
        kind.isContra ? 'Account transfer' : confirmation || 'Voucher amount';
    const note = [invoice.narration, invoice.notes, invoice.voucher_notes]
        .filter(value => typeof value === 'string')
        .map(value => value.split(/\r?\n/).filter(line => line.trim() !== '[Sent from SYNCORA]').join('\n').trim())
        .find(Boolean) || '';
    const noteTitle = kind.isReceipt ? 'Receipt voucher notes' : kind.isPayment ? 'Payment voucher notes' : '';
    return {note, noteTitle, amount, money, label, status, confirmation, balanced,
        words: numberToWords(amount), debit: formatMoneyIN(debit), credit: formatMoneyIN(credit)};
}

export function renderAccountingVoucher(doc, {invoice, company, ledgerEntries, themeId, formatDate = formatShortDate, hidden = []}) {
    const show = key => !hidden.includes(key);
    const ext = extractVoucherExtendedDetails(invoice, invoice.party_ledger || null);
    const model = buildThemeDocumentData({invoice, company, ledgerEntries, themeId, ext});
    const {docKind: kind, ledgerRows, drTotal, crTotal} = model;
    const summary = voucherSummary(invoice, kind, drTotal, crTotal);
    const theme = getInvoiceTheme(themeId);
    const accent = theme.color;
    const w = doc.internal.pageSize.getWidth();
    const h = doc.internal.pageSize.getHeight();
    const left = 14, right = w-left, width = w-left*2;
    const ink = '#14263a', subtle = '#52657a';
    const font = (size, bold=false, color=ink) => {
        doc.setFont('helvetica', bold ? 'bold':'normal');
        doc.setFontSize(size);
        doc.setTextColor(color);
    };
    const line = y => {doc.setDrawColor('#cbd5df');doc.setLineWidth(.25);doc.line(left,y,right,y);};
    const end = (text,y) => doc.text(String(text),right,y,{align:'right'});
    const reference = String(invoice.invoice_number || invoice.voucher_number || 'Draft');
    const companyName = show('company') ? company?.name || company?.formal_name || 'Company' : '';
    doc.setFillColor(accent);
    doc.rect(left,13,width,1.4,'F');
    font(15,true,accent);
    const names=doc.splitTextToSize(companyName,width);
    doc.text(names,left,24);
    let y=24+(names.length-1)*6.3;
    font(9,false,subtle);
    const info=[show('address') && company?.address,show('gstin') && company?.gstin && 'GSTIN '+company.gstin,hidden.length > 0 && show('phone') && company?.phone,hidden.length > 0 && show('state') && company?.state,hidden.length > 0 && show('email') && company?.email].filter(Boolean).join('   |   ');
    if(info){
        const lines=doc.splitTextToSize(info,width);
        doc.text(lines,left,y+6);
        y+=lines.length*4+3;
    }
    line(y+5);
    font(19,true);doc.text(kind.heading,left,y+17);
    font(10,true,accent);
    const refs=doc.splitTextToSize('No. '+reference,79);
    doc.text(refs,right,y+14,{align:'right'});
    font(9,false,subtle);end(formatDate(invoice.invoice_date || invoice.voucher_date) || '-',y+16+refs.length*4);
    y+=25+Math.max(0,refs.length-1)*4;
    const party = invoice.party_ledger_name || invoice.party_name ||
        ledgerRows.find(row=>row.type===(kind.isReceipt?'Cr':'Dr'))?.ledgerName;
    const heading = kind.isJournal ? 'ACCOUNTING ADJUSTMENT' : kind.isContra ? 'TRANSFER BETWEEN ACCOUNTS' : kind.partyRoleLabel;
    const details = kind.isJournal || kind.isContra ? [hidden.length > 0 && (invoice.party_ledger_name || invoice.party_name),show('ledger') && ledgerRows.map(r=>r.ledgerName).slice(0,2).join(' / ')].filter(Boolean).join(' / ') :
        [party,show('mode') && invoice.payment_mode,show('partyGstin') && invoice.party_gstin,show('partyPhone') && invoice.party_phone].filter(Boolean).join('   |   ');
    font(11,true);
    const detailLines=doc.splitTextToSize(details || 'See ledger entries below',width-12);
    doc.setFillColor(...theme.tint);doc.rect(left,y,width,14+detailLines.length*5,'F');
    font(8,true,accent);doc.text(heading,left+5,y+6);
    font(11,true);doc.text(detailLines,left+5,y+13);
    y+=22+detailLines.length*5;
    const fields = ['ledger','debit','credit'];
    const visibleCells = cells => cells.filter((_,i)=>show(fields[i]));
    const hasLedger = show('ledger');
    if (fields.some(show)) {
    autoTable(doc,{
        startY:y,margin:{left,right:left,top:18,bottom:22},theme:'grid',
        head:[visibleCells([kind.isJournal?'Ledger account':'Particulars','Debit (Rs.)','Credit (Rs.)'])],
        body:ledgerRows.length ? ledgerRows.map(row=>visibleCells([row.ledgerName,row.debitAmount,row.creditAmount])) :
            [visibleCells(['No ledger entries available','',''])],
        foot:ledgerRows.length && show('ledgerTotals') ? [visibleCells(['Total',summary.debit,summary.credit])] : [],
        showFoot:'lastPage',rowPageBreak:'avoid',
        styles:{fontSize:10,cellPadding:4,lineColor:'#dae2e9',textColor:ink,overflow:'linebreak'},
        headStyles:{fillColor:accent,textColor:'#ffffff',fontStyle:'bold'},
        footStyles:{fillColor:'#eef3f6',textColor:ink,fontStyle:'bold'},
        columnStyles:hasLedger?{1:{halign:'right',cellWidth:42},2:{halign:'right',cellWidth:42}}:{},
        didParseCell: ({column,cell})=>{if(column.index)cell.styles.halign='right';},
    });
    y=doc.lastAutoTable.finalY+10;
    }
    const notes=[
        show('notes') && !summary.noteTitle && invoice.narration && ['Narration',invoice.narration],
        ...visibleReferences(buildInvoiceMetaPairs(ext),show).map(pair=>[pair.label,pair.value]),
        ...(show('bills') && ext.billAllocations||[]).map(b=>['Bill', [b.bill_name||b.bill_type,formatMoneyIN(b.amount)].join(' / ')]),
        ...(show('instruments') && ext.bankAllocations||[]).map(b=>['Instrument',[b.transaction_type,b.instrument_number,b.bank_name].filter(Boolean).join(' / ')]),
        ...(show('costs') && ext.costCentreAllocations||[]).map(c=>['Cost centre',[c.cost_centre,formatMoneyIN(c.amount)].join(' / ')])
    ].filter(Boolean);
    for(const [label,value] of notes){
        font(10);
        const lines=doc.splitTextToSize(String(value || '-'),width);
        if(y+14>h-20){doc.addPage();y=20;}
        font(8,true,subtle);doc.text(String(label).toUpperCase(),left,y);
        y+=6;font(10);
        for(const text of lines){
            if(y>h-20){doc.addPage();y=20;}
            doc.text(text,left,y);y+=5;
        }
        y+=5;
    }
    if (show('notes') && summary.noteTitle && summary.note) {
        font(10);
        const noteLines = doc.splitTextToSize(summary.note,width-12);
        let index = 0;
        while (index < noteLines.length) {
            const remaining = noteLines.length-index;
            if (y+14+5*Math.min(remaining,4)>h-20) {doc.addPage();y=20;}
            const chunk = noteLines.slice(index,index+Math.floor((h-20-y-14)/5));
            const height = 14+5*chunk.length;
            doc.setDrawColor('#cbd5df');doc.setLineWidth(.25);
            doc.roundedRect(left,y,width,height,1.5,1.5,'S');
            font(8,true,accent);
            doc.text(summary.noteTitle.toUpperCase()+(index?' (CONTINUED)':''),left+6,y+7);
            font(10);doc.text(chunk,left+6,y+14,{lineHeightFactor:1.4});
            index+=chunk.length;
            y+=height+7;
        }
    }
    font(10);
    const words = doc.splitTextToSize(summary.words,width-12);
    const posting = kind.isJournal || kind.isContra;
    const detail = !show('ledgerTotals') || !show('debit') || !show('credit') ? '' : ledgerRows.length ? 'Debit   Rs. '+summary.debit+'      /      Credit   Rs. '+summary.credit : 'No ledger totals available';
    const caption = posting ? detail : summary.words;
    const lines = posting ? doc.splitTextToSize(caption,width-12) : words;
    const boxHeight=28+lines.length*5;
    const top=Math.max(h-62-boxHeight,Math.min(y,h-38-boxHeight));
    if(y>top){doc.addPage();}
    if (posting || show('words') || show('total') || show('confirmation') || summary.status) {
    doc.setFillColor(...theme.tint);doc.rect(left,top,width,boxHeight,'F');
    doc.setFillColor(accent);doc.rect(left,top,1.4,boxHeight,'F');
    font(8,true,accent);
    if(posting || show('words')) doc.text(posting?'POSTING SUMMARY':'AMOUNT IN WORDS',left+6,top+7);
    font(10);if(posting || show('words')) doc.text(lines,left+6,top+14);
    const baseline=top+boxHeight-7;
    font(13,true,accent);if (summary.status || show('confirmation')) doc.text(summary.label,left+6,baseline);
    font(12,true,accent);
    const value=posting ? (summary.balanced?'Balanced':ledgerRows.length?'Check totals':'') : summary.money;
    if(show('total')) doc.text(value,right-6,baseline,{align:'right'});
    }
    if(!show('sign')) return summary;
    line(h-29);
    font(9,false,subtle);
    doc.text(posting?'Prepared by':kind.isPayment?'Recipient signature':'Received by',left,h-23);
    end(posting?'Approved by':'Authorised signatory',h-23);
    return summary;
}
