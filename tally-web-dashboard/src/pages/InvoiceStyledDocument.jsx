import {addMark} from '../lib/invoiceMarks.mjs';
import {drawPaymentQr,invoiceUpiUri} from '../lib/invoiceUpi.mjs';
import {PaymentQr} from '../components/shared/PaymentQr';

import {printFields, visibleReferences} from '../lib/invoicePreferences.mjs';
import {formatItemSubLine} from '../lib/tallyDetails.mjs';
import { voucherSummary } from '../lib/accountingVoucher.mjs';
import React, { useMemo } from 'react';
import { autoTable } from 'jspdf-autotable';
import './InvoiceStyledDocument.css';
import {
    buildThemeDocumentData,
    companyMonogram,
    formatMoneyIN,
    getInvoiceTheme,
} from '../lib/invoiceThemes.mjs';
import {
    buildInvoiceMetaPairs,
    extractVoucherExtendedDetails,
} from '../lib/tallyDetails.mjs';
import { generateQrDataUrl, useQrDataUrl } from '../lib/qrCodeDataUrl';

function pickStr(...values) {
    for (const val of values) {
        const s = String(val ?? '').trim();
        if (s && s !== '-' && s !== 'null' && s !== 'undefined') return s;
    }
    return '';
}

function resolveDocumentExtras(invoice, company, ext, docKind, upiIdProp, formatDate) {
    const dateFmt = typeof formatDate === 'function' ? formatDate : (v) => String(v || '');
    const metaPairs = buildInvoiceMetaPairs(ext) || [];
    const docNumber = pickStr(invoice?.invoice_number, invoice?.voucher_number, '-');
    const docDateRaw = pickStr(invoice?.invoice_date, invoice?.voucher_date);

    const irn = pickStr(ext?.eInvoice?.irn, invoice?.irn);
    const ackNo = pickStr(ext?.eInvoice?.ackNo, invoice?.ack_no);
    const ackDateRaw = pickStr(ext?.eInvoice?.ackDate, invoice?.ack_date);
    const ackDate = ackDateRaw ? dateFmt(ackDateRaw) : '';
    const irnQrText = pickStr(ext?.eInvoice?.qrCode, invoice?.irn_qr_code, irn);

    const ewayPairs = [
        ['E-Way Bill No', pickStr(ext?.ewayBill?.billNumber, invoice?.eway_bill_number)],
        ['Transport / Mode', pickStr(ext?.dispatch?.dispatchThrough, ext?.ewayBill?.transportMode)],
        ['Vehicle / LR No', pickStr(ext?.ewayBill?.vehicleNumber, ext?.dispatch?.vehicleNumber, ext?.dispatch?.lrNumber)],
        ['Destination', pickStr(ext?.dispatch?.destination)],
        ['Place of Supply', pickStr(ext?.placeOfSupply, invoice?.place_of_supply, ext?.partyState)],
    ].filter(([, val]) => Boolean(val));

    const consignee = {
        name: pickStr(ext?.consignee?.name),
        address: [
            pickStr(ext?.consignee?.address),
            [pickStr(ext?.consignee?.state), pickStr(ext?.consignee?.pincode)].filter(Boolean).join(' - '),
        ]
            .filter(Boolean)
            .join('\n'),
        gstin: pickStr(ext?.consignee?.gstin),
        state: pickStr(ext?.consignee?.state),
    };

    const bank = {
        name: company?.bank_name || '',
        accountNo: company?.bank_account_no || company?.bank_account || '',
        ifsc: company?.bank_ifsc || '',
        branch: company?.bank_branch || '',
    };

    const terms = pickStr(ext?.order?.termsOfDelivery, ext?.order?.paymentTerms, company?.invoice_terms, company?.terms);
    const address = upiIdProp ?? company?.upi_id;
    const upiUri = invoiceUpiUri(invoice,company?.business_name || company?.name,address);
    const effectiveUpiId = upiUri ? address.trim() : '';

    const statusBadges = [];
    if (ext?.isCancelled || invoice?.is_cancelled) statusBadges.push({ text: 'Cancelled', cls: 'si-badge si-badge-red' });
    if (ext?.isOptional || invoice?.is_optional) statusBadges.push({ text: 'Optional', cls: 'si-badge si-badge-amber' });
    if (ext?.isPostDated || invoice?.is_post_dated) statusBadges.push({ text: 'Post Dated', cls: 'si-badge si-badge-amber' });
    if (invoice?.payment_mode) statusBadges.push({ text: String(invoice.payment_mode), cls: 'si-badge si-badge-indigo' });

    const allocations = Array.isArray(ext?.billAllocations)
        ? ext.billAllocations
        : Array.isArray(invoice?.bill_allocations)
            ? invoice.bill_allocations
            : [];

    const primaryMeta = [
        { label: docKind.isAccountingVoucher ? 'Voucher No' : 'Invoice No', value: docNumber },
        { label: 'Date', value: docDateRaw ? dateFmt(docDateRaw) : '-' },
    ];
    for (const pair of metaPairs) {
        const k = pair?.label;
        const v = pair?.value;
        const lower = String(k || '').toLowerCase();
        if (v && !lower.includes('invoice no') && !lower.includes('voucher no') && lower !== 'date' && lower !== 'dated') {
            primaryMeta.push({ label: k, value: String(v) });
        }
    }

    return {
        docNumber,
        docDateRaw,
        metaPairs: primaryMeta,
        irn,
        ackNo,
        ackDate,
        irnQrText,
        ewayPairs,
        consignee,
        bank,
        terms,
        effectiveUpiId,
        upiUri,
        statusBadges,
        allocations,
    };
}

function StatusBadges({ badges }) {
    if (!badges?.length) return null;
    return (
        <div className="si-badges">
            {badges.map((b, i) => (
                <span key={`${b.text}-${i}`} className={b.cls}>
                    {b.text}
                </span>
            ))}
        </div>
    );
}

function BillTo({party,qr}) {
    if (!qr) return <PartyTextLines party={party}/>;
    return <div className="bill-payment-layout"><div className="flex flex-col"><PartyTextLines party={party}/></div><PaymentQr src={qr}/></div>;
}

function PartyTextLines({ party, showEmail = true }) {
    return (
        <>
            <strong>{pickStr(party?.name, 'Cash')}</strong>
            {party?.address && <span className="si-pre">{party.address}</span>}
            {party?.gstin && <span>GSTIN: {party.gstin}</span>}
            {party?.state && <span>State: {party.state}</span>}
            {party?.phone && <span>Ph: {party.phone}</span>}
            {showEmail && party?.email && <span>Email: {party.email}</span>}
        </>
    );
}

function ComplianceBlock({ info, irnQrDataUrl }) {
    if (!info.irn && !info.ewayPairs.length) return null;
    return (
        <>
            {info.irn && (
                <div className="si-compliance">
                    <div className="si-compliance-text">
                        <strong>e-Invoice (IRN) Details</strong>
                        <span>IRN: {info.irn}</span>
                        {(info.ackNo || info.ackDate) && (
                            <span>
                                {info.ackNo ? `Ack No: ${info.ackNo}` : ''}
                                {info.ackNo && info.ackDate ? '  |  ' : ''}
                                {info.ackDate ? `Ack Date: ${info.ackDate}` : ''}
                            </span>
                        )}
                    </div>
                    {irnQrDataUrl && <img src={irnQrDataUrl} alt="e-Invoice QR Code" />}
                </div>
            )}
            {info.ewayPairs.length > 0 && (
                <div className="si-ewb">
                    {info.ewayPairs.map(([label, val]) => (
                        <span key={label}>
                            <strong>{label}:</strong> {val}
                        </span>
                    ))}
                </div>
            )}
        </>
    );
}

export function VoucherNotes({details}) {
    if (!details.noteTitle || !details.note) return null;
    return <section style={{border:'1px solid #cbd5df',borderRadius:5,padding:'10px 12px',margin:'10px 0',textAlign:'left',color:'#14263a',background:'#fff'}}>
        <strong style={{fontSize:'0.9em',letterSpacing:'0.06em',textTransform:'uppercase'}}>{details.noteTitle}</strong>
        <div style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere',lineHeight:1.5,marginTop:4}}>{details.note}</div>
    </section>;
}

function PostingSummary({invoice,docData}) {
    const {docKind,drTotal,crTotal} = docData;
    if (!docKind.isAccountingVoucher) return null;
    const details = voucherSummary(invoice,docKind,drTotal,crTotal);
    return <><VoucherNotes details={details}/><div className="si-vch-statement" style={{flexWrap:"wrap",gap:6,display:'flex',justifyContent:'space-between'}}>
        <strong>{details.label}</strong>
        <strong>{docKind.isJournal || docKind.isContra
            ? (details.balanced ? 'Balanced' : 'Check ledger totals') : details.money}</strong>
    </div></>;
}

function ItemsOrVoucherTable({ docData, netAmount }) {
    const { docKind, columns, rows, totalQty, ledgerRows, drTotal, crTotal } = docData;
    const isItemized = !docKind.isAccountingVoucher && rows.length > 0;

    if (isItemized) {
        const qtyIdx = columns.findIndex((c) => c.key === 'qty');
        const labelSpan = qtyIdx > 0 ? qtyIdx : Math.max(1, columns.length - 1);
        const midSpan = qtyIdx > 0 ? Math.max(0, columns.length - qtyIdx - 2) : 0;

        return (
            <div className="si-table-wrap">
                <table>
                    <thead>
                        <tr>
                            {columns.map((col) => (
                                <th key={col.key} style={{ textAlign: col.align }}>
                                    {col.title}
                                </th>
                            ))}
                        </tr>
                    </thead>
                    <tbody>
                        {rows.map((row) => (
                            <tr key={row.sno}>
                                {columns.map((col) => {
                                    if (col.key === 'name') {
                                        return (
                                            <td key={col.key} style={{ textAlign: 'left' }}>
                                                <strong>{row.name}</strong>
                                                {row.sub && <span className="si-item-sub">{row.sub}</span>}
                                            </td>
                                        );
                                    }
                                    const isNumeric = ['sno', 'qty', 'rate', 'discount', 'gst', 'cess', 'amount'].includes(col.key);
                                    return (
                                        <td
                                            key={col.key}
                                            className={isNumeric ? 'si-num' : undefined}
                                            style={{ textAlign: col.align }}
                                        >
                                            {row[col.key] === 0 && col.key !== 'qty' ? '' : row[col.key]}
                                        </td>
                                    );
                                })}
                            </tr>
                        ))}
                    </tbody>
                    <tfoot>
                        <tr>
                            <td colSpan={labelSpan} style={{ textAlign: 'right' }}>
                                Total
                            </td>
                            {qtyIdx > 0 && (
                                <td className="si-num" style={{ textAlign: 'right' }}>
                                    {totalQty}
                                </td>
                            )}
                            {midSpan > 0 && <td colSpan={midSpan} />}
                            <td className="si-num" style={{ textAlign: 'right' }}>
                                ₹{formatMoneyIN(netAmount)}
                            </td>
                        </tr>
                    </tfoot>
                </table>
            </div>
        );
    }

    return (
        <div className="si-table-wrap">
            <table>
                <thead>
                    <tr>
                        <th style={{ textAlign: 'center', width: '40px' }}>#</th>
                        <th style={{ textAlign: 'left' }}>Particulars / Ledger Account</th>
                        <th style={{ textAlign: 'center', width: '58px' }}>Dr/Cr</th>
                        <th style={{ textAlign: 'right', width: '115px' }}>Debit (₹)</th>
                        <th style={{ textAlign: 'right', width: '115px' }}>Credit (₹)</th>
                    </tr>
                </thead>
                <tbody>
                    {ledgerRows.length > 0 ? (
                        ledgerRows.map((entry) => (
                            <tr key={`${entry.sno}-${entry.ledgerName}`}>
                                <td className="si-num" style={{ textAlign: 'center' }}>{entry.sno}</td>
                                <td style={{ textAlign: 'left' }}>
                                    <strong>{entry.ledgerName}</strong>
                                </td>
                                <td style={{ textAlign: 'center', fontWeight: 700 }}>{entry.type}</td>
                                <td className="si-num" style={{ textAlign: 'right' }}>
                                    {entry.debitAmount}
                                </td>
                                <td className="si-num" style={{ textAlign: 'right' }}>
                                    {entry.creditAmount}
                                </td>
                            </tr>
                        ))
                    ) : (
                        <tr>
                            <td className="si-num" style={{ textAlign: 'center' }}>1</td>
                            <td>
                                <strong>{pickStr(docData.parties?.buyer?.name, 'Account / Party')}</strong>
                            </td>
                            <td style={{ textAlign: 'center' }}>Dr/Cr</td>
                            <td className="si-num" style={{ textAlign: 'right' }}>
                                {formatMoneyIN(netAmount)}
                            </td>
                            <td className="si-num" style={{ textAlign: 'right' }}>
                                {formatMoneyIN(netAmount)}
                            </td>
                        </tr>
                    )}
                </tbody>
                <tfoot>
                    <tr>
                        <td colSpan={3} style={{ textAlign: 'right' }}>
                            Total
                        </td>
                        <td className="si-num" style={{ textAlign: 'right' }}>
                            ₹{formatMoneyIN(ledgerRows.length ? drTotal : netAmount)}
                        </td>
                        <td className="si-num" style={{ textAlign: 'right' }}>
                            ₹{formatMoneyIN(ledgerRows.length ? crTotal : netAmount)}
                        </td>
                    </tr>
                </tfoot>
            </table>
        </div>
    );
}

function HsnTaxTable({ hsnSummary, docKind }) {
    if (docKind?.isAccountingVoucher || !Array.isArray(hsnSummary) || hsnSummary.length === 0) {
        return null;
    }
    return (
        <div className="si-table-wrap" style={{ marginTop: 6 }}>
            <table>
                <thead>
                    <tr>
                        <th style={{ textAlign: 'left' }}>HSN/SAC</th>
                        <th style={{ textAlign: 'right' }}>Taxable (₹)</th>
                        <th style={{ textAlign: 'right' }}>CGST</th>
                        <th style={{ textAlign: 'right' }}>SGST</th>
                        <th style={{ textAlign: 'right' }}>IGST</th>
                        <th style={{ textAlign: 'right' }}>Total Tax</th>
                    </tr>
                </thead>
                <tbody>
                    {hsnSummary.map((row, idx) => {
                        const taxable = Number(row.taxable_value ?? row.taxable ?? 0);
                        const cgst = Number(row.cgst_amount ?? row.cgst ?? 0);
                        const sgst = Number(row.sgst_amount ?? row.sgst ?? 0);
                        const igst = Number(row.igst_amount ?? row.igst ?? 0);
                        const totalTax = Number(row.total_tax ?? cgst + sgst + igst);
                        return (
                            <tr key={`${row.hsn || 'hsn'}-${idx}`}>
                                <td style={{ textAlign: 'left' }}>{row.hsn || '-'}</td>
                                <td className="si-num" style={{ textAlign: 'right' }}>{formatMoneyIN(taxable)}</td>
                                <td className="si-num" style={{ textAlign: 'right' }}>{formatMoneyIN(cgst)}</td>
                                <td className="si-num" style={{ textAlign: 'right' }}>{formatMoneyIN(sgst)}</td>
                                <td className="si-num" style={{ textAlign: 'right' }}>{formatMoneyIN(igst)}</td>
                                <td className="si-num" style={{ textAlign: 'right', fontWeight: 700 }}>{formatMoneyIN(totalTax)}</td>
                            </tr>
                        );
                    })}
                </tbody>
            </table>
        </div>
    );
}

function BankAndQrBlock({ bank, upiId, upiQr, terms }) {
    const hasBank = Boolean(bank.name || bank.accountNo || bank.ifsc || bank.branch);
    if (!hasBank && !upiQr && !terms) return null;

    return (
        <div className="si-bank-qr-row">
            <div className="si-bank-lines">
                {hasBank && (
                    <>
                        <strong>Bank Details</strong>
                        {bank.name && <span>Bank: {bank.name}{bank.branch ? ` (${bank.branch})` : ''}</span>}
                        {bank.accountNo && <span>A/c No: {bank.accountNo}</span>}
                        {bank.ifsc && <span>IFSC: {bank.ifsc}</span>}
                    </>
                )}
                {upiId && <span>UPI ID: {upiId}</span>}
                {terms && (
                    <span className="si-pre" style={{ marginTop: hasBank ? 4 : 0 }}>
                        <strong>Terms &amp; Conditions:</strong> {terms}
                    </span>
                )}
            </div>
            {upiQr && (
                <div className="si-qr-box">
                    <img src={upiQr} alt="Scan to Pay UPI" />
                    <span>Scan to Pay</span>
                </div>
            )}
        </div>
    );
}

function AllocationsAndNarration({ allocations, narration }) {
    const hasAlloc = Array.isArray(allocations) && allocations.length > 0;
    const cleanNarration = pickStr(narration);
    if (!hasAlloc && !cleanNarration) return null;

    return (
        <>
            {hasAlloc && (
                <div className="si-alloc-strip">
                    <strong>Bill-wise Adjustments:</strong>{' '}
                    {allocations
                        .map((a) => `${pickStr(a.bill_name, a.name, 'Ref')} (${a.bill_type || ''} ₹${formatMoneyIN(a.amount || 0)})`.trim())
                        .join('  |  ')}
                </div>
            )}
            {cleanNarration && (
                <div className="si-narration-box">
                    <strong>Narration / Notes:</strong> <span className="si-pre">{cleanNarration}</span>
                </div>
            )}
        </>
    );
}

function TotalsList({ totals, rowClassName }) {
    return totals.map(([label, value]) => (
        <div key={label} className={rowClassName}>
            <span>{label}</span>
            <span className="si-num">₹{formatMoneyIN(value)}</span>
        </div>
    ));
}

function MyBillBookDocument({ invoice, company, docData, info, hsnSummary, irnQr, upiQr, amountWords }) {
    const { docKind, parties, totals, totalSaved } = docData;
    const voucherStatement = docKind.isReceipt || docKind.isPayment ? null : docData.voucherStatement;
    const netAmount = Number(invoice?.net_amount || 0);
    const firmName = pickStr(company?.name, parties.seller?.name, 'Company');

    return (
        <div className="styled-invoice styled-invoice-mybillbook" style={{ '--style-accent': '#3f3d8f' }}>
            <div className="mbb-top-bar" />
            <div className="mbb-body">
                <div className="mbb-sub-strip">
                    <span className="mbb-doc-pill">{docKind.heading}</span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <StatusBadges badges={info.statusBadges} />
                        <span className="mbb-copy-tag">Original for Recipient</span>
                    </div>
                </div>

                <div className="mbb-header">
                    <div className="mbb-brand">
                        <span className="si-monogram si-white-text">{companyMonogram(firmName)}</span>
                        <div>
                            <PartyTextLines party={parties.seller} />
                        </div>
                    </div>

                    <div className="mbb-meta-card">
                        {info.metaPairs.slice(0, 5).map((pair) => (
                            <div key={pair.label} className="mbb-meta-row">
                                <span>{pair.label}</span>
                                <strong className="si-num">{pair.value}</strong>
                            </div>
                        ))}
                    </div>
                </div>

                <ComplianceBlock info={info} irnQrDataUrl={irnQr} />

                <div className="mbb-parties">
                    <div className="mbb-party-card">
                        <small>{parties.purchase && !docKind.isAccountingVoucher ? 'BILL FROM / SUPPLIER' : docKind.partyRoleLabel}</small>
                        <BillTo party={parties.buyer} qr={upiQr} />
                    </div>
                    {info.consignee.name && (
                        <div className="mbb-party-card">
                            <small>SHIP TO / CONSIGNEE</small>
                            <PartyTextLines party={info.consignee} showEmail={false} />
                        </div>
                    )}
                </div>

                {info.metaPairs.length > 5 && (
                    <div className="mbb-extra-grid">
                        {info.metaPairs.slice(5).map((pair) => (
                            <div key={pair.label}>
                                <small>{pair.label}</small>
                                <span>{pair.value}</span>
                            </div>
                        ))}
                    </div>
                )}

                {voucherStatement && <div className="si-vch-statement">{voucherStatement}</div>}

                <ItemsOrVoucherTable docData={docData} netAmount={netAmount} />
            <PostingSummary invoice={invoice} docData={docData} />

                <div className="mbb-bottom-grid">
                    <div className="mbb-left-card">
                        <div className="mbb-words">
                            <strong>Amount in Words:</strong> {amountWords}
                        </div>
                        <HsnTaxTable hsnSummary={hsnSummary} docKind={docKind} />
                        <BankAndQrBlock bank={info.bank} upiId={info.effectiveUpiId} terms={info.terms} />
                        <AllocationsAndNarration allocations={info.allocations} narration={docKind.isReceipt || docKind.isPayment ? null : invoice?.narration} />
                    </div>

                    <div className="mbb-right-card">
                        <div className="mbb-totals-box">
                            {!docKind.isAccountingVoucher && (
                                <TotalsList totals={totals} rowClassName="mbb-total-row" />
                            )}
                            <div className="mbb-grand-pill si-white-text">
                                <span className="si-white-text">{docKind.isAccountingVoucher ? 'Voucher Amount' : 'Total Amount'}</span>
                                <span className="si-num si-white-text">₹{formatMoneyIN(netAmount)}</span>
                            </div>
                            {totalSaved > 0 && (
                                <div className="si-badge-saved">
                                    <span>Discount Saved</span>
                                    <span className="si-num">₹{formatMoneyIN(totalSaved)}</span>
                                </div>
                            )}
                        </div>

                        <div className="mbb-sign">
                            <div>For <strong>{parties.seller?.name || firmName}</strong></div>
                            <div style={{ marginTop: 26, color: '#64748b', fontSize: '0.88em' }}>Authorised Signatory</div>
                        </div>
                    </div>
                </div>

                <div className="si-doc-footer">
                    This is a computer generated document · Powered by Syncora
                </div>
            </div>
        </div>
    );
}

function VyaparDocument({ invoice, company, docData, info, hsnSummary, irnQr, upiQr, amountWords }) {
    const { docKind, parties, totals, totalSaved } = docData;
    const voucherStatement = docKind.isReceipt || docKind.isPayment ? null : docData.voucherStatement;
    const netAmount = Number(invoice?.net_amount || 0);
    const firmName = pickStr(company?.name, parties.seller?.name, 'Company');

    return (
        <div className="styled-invoice styled-invoice-vyapar" style={{ '--style-accent': '#d82e42' }}>
            <div className="vy-banner si-white-text">
                <h2 className="si-white-text">{docKind.heading}</h2>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <StatusBadges badges={info.statusBadges} />
                    <span className="si-white-text" style={{ fontSize: '0.82em', fontWeight: 700, opacity: 0.92 }}>
                        ORIGINAL FOR RECIPIENT
                    </span>
                </div>
            </div>

            <div className="vy-header-grid">
                <div className="vy-company-cell">
                    <span className="si-monogram">{companyMonogram(firmName)}</span>
                    <div>
                        <PartyTextLines party={parties.seller} />
                    </div>
                </div>
                <div className="vy-meta-cell">
                    {info.metaPairs.slice(0, 6).map((pair) => (
                        <div key={pair.label} className="vy-meta-kv">
                            <small>{pair.label}</small>
                            <strong className="si-num">{pair.value}</strong>
                        </div>
                    ))}
                </div>
            </div>

            <div className="vy-party-grid">
                <div className="vy-party-box">
                    <div className="vy-strip-title">
                        {parties.purchase && !docKind.isAccountingVoucher ? 'Bill From' : docKind.partyRoleLabel}
                    </div>
                    <div className="vy-party-content">
                        <BillTo party={parties.buyer} qr={upiQr} />
                    </div>
                </div>
                {(info.consignee.name || info.ewayPairs.length > 0) && (
                    <div className="vy-party-box">
                        <div className="vy-strip-title">
                            {info.consignee.name ? 'Ship To' : 'Transportation & Supply'}
                        </div>
                        <div className="vy-party-content">
                            {info.consignee.name ? (
                                <PartyTextLines party={info.consignee} showEmail={false} />
                            ) : (
                                info.ewayPairs.map(([label, val]) => (
                                    <div key={label}>
                                        <strong>{label}:</strong> {val}
                                    </div>
                                ))
                            )}
                        </div>
                    </div>
                )}
            </div>

            {(info.irn || voucherStatement) && (
                <div style={{ padding: '0 10px' }}>
                    <ComplianceBlock info={info} irnQrDataUrl={irnQr} />
                    {voucherStatement && <div className="si-vch-statement">{voucherStatement}</div>}
                </div>
            )}

            <ItemsOrVoucherTable docData={docData} netAmount={netAmount} />
            <PostingSummary invoice={invoice} docData={docData} />

            <div className="vy-footer-grid">
                <div className="vy-footer-left">
                    <div>
                        <div style={{ fontSize: '0.78em', fontWeight: 800, color: '#9f1239', textTransform: 'uppercase' }}>
                            Invoice Amount In Words
                        </div>
                        <div style={{ fontWeight: 600 }}>{amountWords}</div>
                    </div>
                    <HsnTaxTable hsnSummary={hsnSummary} docKind={docKind} />
                    <BankAndQrBlock bank={info.bank} upiId={info.effectiveUpiId} terms={info.terms} />
                    <AllocationsAndNarration allocations={info.allocations} narration={docKind.isReceipt || docKind.isPayment ? null : invoice?.narration} />
                </div>

                <div className="vy-footer-right">
                    <div className="vy-amounts-box">
                        {!docKind.isAccountingVoucher && (
                            <TotalsList totals={totals} rowClassName="vy-amount-row" />
                        )}
                        <div className="vy-total-band si-white-text">
                            <span className="si-white-text">Total</span>
                            <span className="si-num si-white-text">₹{formatMoneyIN(netAmount)}</span>
                        </div>
                        {totalSaved > 0 && (
                            <div className="si-badge-saved">
                                <span>You Saved</span>
                                <span className="si-num">₹{formatMoneyIN(totalSaved)}</span>
                            </div>
                        )}
                    </div>

                    <div className="vy-sign-box">
                        <div>For <strong>{parties.seller?.name || firmName}</strong></div>
                        <div style={{ marginTop: 26, color: '#64748b' }}>Authorised Signatory</div>
                    </div>
                </div>
            </div>

            <div className="si-doc-footer" style={{ padding: '6px 10px', marginTop: 0 }}>
                Powered by Syncora · Crimson
            </div>
        </div>
    );
}

function BusyDocument({ invoice, company, docData, info, hsnSummary, irnQr, upiQr, amountWords }) {
    const { docKind, parties, totals, totalSaved } = docData;
    const voucherStatement = docKind.isReceipt || docKind.isPayment ? null : docData.voucherStatement;
    const netAmount = Number(invoice?.net_amount || 0);
    const firmName = pickStr(company?.name, parties.seller?.name, 'Company');

    return (
        <div className="styled-invoice styled-invoice-busy" style={{ '--style-accent': '#1e3a5f' }}>
            <div className="busy-top-compliance">
                <span>{parties.seller?.gstin ? `GSTIN : ${parties.seller.gstin}` : 'ACCOUNTING DOCUMENT'}</span>
                <h2>{docKind.heading}</h2>
                <span>Original for Recipient</span>
            </div>

            <div className="busy-masthead">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span />
                    <strong>{firmName}</strong>
                    <StatusBadges badges={info.statusBadges} />
                </div>
                {parties.seller?.address && <small className="si-pre">{parties.seller.address}</small>}
                {(parties.seller?.phone || parties.seller?.email) && (
                    <small>
                        {[
                            parties.seller?.phone ? `Tel: ${parties.seller.phone}` : '',
                            parties.seller?.email ? `Email: ${parties.seller.email}` : '',
                        ]
                            .filter(Boolean)
                            .join('  |  ')}
                    </small>
                )}
            </div>

            <div className="busy-party-meta">
                <div className="busy-party-col">
                    <div className="busy-party-block">
                        <small>{parties.purchase && !docKind.isAccountingVoucher ? 'Billed From (Supplier)' : `Billed To (${docKind.partyRoleLabel})`}</small>
                        <BillTo party={parties.buyer} qr={upiQr} />
                    </div>
                    {info.consignee.name && (
                        <div className="busy-party-block">
                            <small>Shipped To (Consignee)</small>
                            <PartyTextLines party={info.consignee} showEmail={false} />
                        </div>
                    )}
                </div>

                <div className="busy-kv-col">
                    {[
                        ...info.metaPairs,
                        ...info.ewayPairs.map(([label, value]) => ({ label, value })),
                    ].slice(0, 8).map((pair) => (
                        <div key={pair.label} className="busy-kv-row">
                            <span>{pair.label}</span>
                            <strong className="si-num">{pair.value}</strong>
                        </div>
                    ))}
                </div>
            </div>

            {(info.irn || voucherStatement) && (
                <div style={{ padding: '0 8px' }}>
                    <ComplianceBlock info={{ ...info, ewayPairs: [] }} irnQrDataUrl={irnQr} />
                    {voucherStatement && <div className="si-vch-statement">{voucherStatement}</div>}
                </div>
            )}

            <ItemsOrVoucherTable docData={docData} netAmount={netAmount} />
            <PostingSummary invoice={invoice} docData={docData} />

            <div className="busy-summary-band">
                <div className="busy-tax-panel">
                    {!docKind.isAccountingVoucher && Array.isArray(hsnSummary) && hsnSummary.length > 0 ? (
                        <HsnTaxTable hsnSummary={hsnSummary} docKind={docKind} />
                    ) : (
                        <AllocationsAndNarration allocations={info.allocations} narration={docKind.isReceipt || docKind.isPayment ? null : invoice?.narration} />
                    )}
                </div>
                <div className="busy-totals-panel">
                    {!docKind.isAccountingVoucher && (
                        <TotalsList totals={totals} rowClassName="busy-total-line" />
                    )}
                    <div className="busy-grand-row">
                        <span>Grand Total</span>
                        <span className="si-num">₹{formatMoneyIN(netAmount)}</span>
                    </div>
                    {totalSaved > 0 && (
                        <div className="si-badge-saved">
                            <span>Total Savings</span>
                            <span className="si-num">₹{formatMoneyIN(totalSaved)}</span>
                        </div>
                    )}
                </div>
            </div>

            <div className="busy-words-bar">
                <strong>Rupees :</strong> {amountWords}
            </div>

            {!docKind.isAccountingVoucher && Array.isArray(hsnSummary) && hsnSummary.length > 0 && (
                <div style={{ padding: '0 8px' }}>
                    <AllocationsAndNarration allocations={info.allocations} narration={docKind.isReceipt || docKind.isPayment ? null : invoice?.narration} />
                </div>
            )}

            <div className="busy-footer-3col">
                <div className="busy-footer-cell">
                    {info.bank.name || info.bank.accountNo || info.effectiveUpiId ? (
                        <>
                            <strong>Bank &amp; Payment</strong>
                            {info.bank.name && <div>Bank: {info.bank.name}</div>}
                            {info.bank.accountNo && <div>A/c: {info.bank.accountNo}</div>}
                            {info.bank.ifsc && <div>IFSC: {info.bank.ifsc}</div>}
                            {info.effectiveUpiId && <div>UPI: {info.effectiveUpiId}</div>}
                        </>
                    ) : null}
                    <div style={{ marginTop: 4 }}>
                        <strong>Terms &amp; Conditions</strong>
                        <div className="si-pre">{info.terms || 'E. & O.E. Goods once sold will not be taken back.'}</div>
                    </div>
                </div>

                <div className="busy-footer-cell" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <span style={{ color: '#64748b', fontSize: '0.85em' }}>Receiver&apos;s Signature</span>
                </div>

                <div className="busy-footer-cell">
                    <div>For <strong>{parties.seller?.name || firmName}</strong></div>
                    <div style={{ marginTop: 28 }}>Authorised Signatory</div>
                </div>
            </div>
        </div>
    );
}

function MargDocument({ invoice, company, docData, info, hsnSummary, irnQr, upiQr, amountWords }) {
    const { docKind, parties, totals, totalSaved } = docData;
    const voucherStatement = docKind.isReceipt || docKind.isPayment ? null : docData.voucherStatement;
    const netAmount = Number(invoice?.net_amount || 0);
    const firmName = pickStr(company?.name, parties.seller?.name, 'Company');

    return (
        <div className="styled-invoice styled-invoice-marg" style={{ '--style-accent': '#0f5c4d' }}>
            <div className="marg-banner si-white-text">
                <div>
                    <strong className="si-white-text">{firmName}</strong>
                    {parties.seller?.address && <small className="si-pre si-white-text">{parties.seller.address}</small>}
                    <small className="si-white-text">
                        {[
                            parties.seller?.gstin ? `GSTIN: ${parties.seller.gstin}` : '',
                            parties.seller?.phone ? `Ph: ${parties.seller.phone}` : '',
                        ]
                            .filter(Boolean)
                            .join('  |  ')}
                    </small>
                </div>
                <div className="marg-title-box">
                    <span className="marg-title-pill">{docKind.heading}</span>
                    <div style={{ marginTop: 4, fontSize: '0.9em' }} className="si-white-text">
                        No: <strong style={{ display: 'inline', fontSize: '1em' }} className="si-white-text">{info.docNumber}</strong>
                        {'  |  '}
                        Date: {info.metaPairs.find((p) => p.label === 'Date')?.value || '-'}
                    </div>
                    <div style={{ marginTop: 4 }}>
                        <StatusBadges badges={info.statusBadges} />
                    </div>
                </div>
            </div>

            <div className="marg-3col">
                <div>
                    <h4>{parties.purchase && !docKind.isAccountingVoucher ? 'Supplier Details' : docKind.partyRoleLabel}</h4>
                    <BillTo party={parties.buyer} qr={upiQr} />
                </div>
                <div>
                    <h4>Ship / Dispatch Details</h4>
                    {info.consignee.name ? (
                        <PartyTextLines party={info.consignee} showEmail={false} />
                    ) : info.ewayPairs.length > 0 ? (
                        info.ewayPairs.map(([label, val]) => (
                            <div key={label}>
                                <strong>{label}:</strong> {val}
                            </div>
                        ))
                    ) : (
                        <span style={{ color: '#475569' }}>Same as Billing Address</span>
                    )}
                </div>
                <div>
                    <h4>Bill Details</h4>
                    {info.metaPairs.slice(0, 6).map((pair) => (
                        <div key={pair.label}>
                            <strong>{pair.label}:</strong> <span className="si-num">{pair.value}</span>
                        </div>
                    ))}
                </div>
            </div>

            {(info.irn || voucherStatement) && (
                <div style={{ padding: '0 8px' }}>
                    <ComplianceBlock info={{ ...info, ewayPairs: [] }} irnQrDataUrl={irnQr} />
                    {voucherStatement && <div className="si-vch-statement">{voucherStatement}</div>}
                </div>
            )}

            <ItemsOrVoucherTable docData={docData} netAmount={netAmount} />
            <PostingSummary invoice={invoice} docData={docData} />

            <div className="marg-bottom-split">
                <div className="marg-bottom-left">
                    <HsnTaxTable hsnSummary={hsnSummary} docKind={docKind} />
                    <BankAndQrBlock bank={info.bank} upiId={info.effectiveUpiId} terms={info.terms} />
                    <AllocationsAndNarration allocations={info.allocations} narration={docKind.isReceipt || docKind.isPayment ? null : invoice?.narration} />
                </div>
                <div className="marg-bottom-right">
                    <div className="marg-calc-rows">
                        {!docKind.isAccountingVoucher && (
                            <TotalsList totals={totals} rowClassName="marg-calc-row" />
                        )}
                        {totalSaved > 0 && (
                            <div className="si-badge-saved">
                                <span>Discount Saved</span>
                                <span className="si-num">₹{formatMoneyIN(totalSaved)}</span>
                            </div>
                        )}
                    </div>
                    <div className="marg-net-band si-white-text">
                        <span className="si-white-text">NET PAYABLE</span>
                        <span className="si-num si-white-text">₹{formatMoneyIN(netAmount)}</span>
                    </div>
                </div>
            </div>

            <div className="marg-words-footer">
                <div>
                    <div>
                        <strong>Rs. In Words:</strong> {amountWords}
                    </div>
                    <div style={{ color: '#475569', fontSize: '0.88em', marginTop: 2 }}>
                        E. &amp; O.E. · Subject to Local Jurisdiction · Powered by Syncora
                    </div>
                </div>
                <div style={{ textAlign: 'right', flex: 'none' }}>
                    <div>For <strong>{parties.seller?.name || firmName}</strong></div>
                    <div style={{ marginTop: 22, color: '#475569', fontSize: '0.88em' }}>Authorised Signatory</div>
                </div>
            </div>
        </div>
    );
}

export function InvoiceStyledDocument({
    invoice,
    company,
    items = [],
    ledgerEntries = [],
    visibility = {},
    theme,
    formatDate,
    numberToWords,
    hsnSummary = [],
    upiId,
    upiQrUrl = '',
}) {
    const ext = useMemo(
        () => extractVoucherExtendedDetails(invoice || {}, invoice?.party_ledger || null),
        [invoice]
    );
    const docData = useMemo(
        () =>
            buildThemeDocumentData({
                invoice,
                company,
                items,
                ledgerEntries,
                visibility,
                ext,
                themeId: theme?.id,
                hsnSummary,
            }),
        [invoice, company, items, ledgerEntries, visibility, ext, theme?.id, hsnSummary]
    );
    const info = useMemo(
        () => resolveDocumentExtras(invoice, company, ext, docData.docKind, upiId, formatDate),
        [invoice, company, ext, docData.docKind, upiId, formatDate]
    );
    const computedIrnQr = useQrDataUrl(info.irnQrText, 140);
    const computedUpiQr = useQrDataUrl(upiQrUrl ? '' : info.upiUri, 400);

    if (!invoice) return null;

    const effectiveUpiQr = upiQrUrl || computedUpiQr;
    const netAmount = Number(invoice.net_amount || 0);
    const amountWords = typeof numberToWords === 'function' ? numberToWords(netAmount) : `${formatMoneyIN(netAmount)} Only`;

    const props = {
        invoice,
        company,
        docData,
        info,
        hsnSummary,
        irnQr: computedIrnQr,
        upiQr: effectiveUpiQr,
        amountWords,
    };

    if (docData.themeId === 'vyapar') return <VyaparDocument {...props} />;
    if (docData.themeId === 'busy') return <BusyDocument {...props} />;
    if (docData.themeId === 'marg') return <MargDocument {...props} />;
    return <MyBillBookDocument {...props} />;
}

const PDF_THEMES = {
    mybillbook: {
        primary: [63, 61, 143],
        secondary: [245, 158, 11],
        tint: [238, 240, 251],
        headFill: [63, 61, 143],
        headText: [255, 255, 255],
        lineColor: [199, 210, 254],
        footFill: [238, 240, 251],
    },
    vyapar: {
        primary: [216, 46, 66],
        secondary: [159, 18, 57],
        tint: [255, 241, 242],
        headFill: [216, 46, 66],
        headText: [255, 255, 255],
        lineColor: [254, 205, 211],
        footFill: [255, 241, 242],
    },
    busy: {
        primary: [30, 58, 95],
        secondary: [51, 65, 85],
        tint: [239, 244, 249],
        headFill: [239, 244, 249],
        headText: [30, 58, 95],
        lineColor: [71, 85, 105],
        footFill: [239, 244, 249],
    },
    marg: {
        primary: [15, 92, 77],
        secondary: [6, 78, 59],
        tint: [244, 251, 248],
        headFill: [209, 250, 229],
        headText: [6, 78, 59],
        lineColor: [15, 92, 77],
        footFill: [236, 253, 245],
    },
};

function drawPartyLinesPdf(doc, x, startY, width, party, maxLines = 4) {
    let y = startY;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(15, 23, 42);
    doc.text(doc.splitTextToSize(party?.name ?? 'Cash', width).slice(0, 2), x, y);
    y += 4.3;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(51, 65, 85);
    const details = [
        party?.address ? party.address.replace(/\n+/g, ', ') : '',
        party?.gstin ? `GSTIN: ${party.gstin}` : '',
        party?.phone ? `Ph: ${party.phone}` : '',
    ].filter(Boolean);
    for (const d of details.slice(0, maxLines)) {
        const lines = doc.splitTextToSize(d, width).slice(0, 2);
        doc.text(lines, x, y);
        y += lines.length * 3.4;
    }
    return y;
}

export async function renderStyledInvoicePDF(
    doc,
    { invoice:source, company:business, items = [], ledgerEntries = [], visibility:original = {}, theme, formatDate, numberToWords, hsnSummary = [], upiId, hidden=[] }
) {
    const {invoice, company, columns:visibility, ext, show} = printFields(source,business,original,
        extractVoucherExtendedDetails(source,source?.party_ledger),hidden,items);
    const resolvedTheme = getInvoiceTheme(theme?.id);
    const palette = PDF_THEMES[resolvedTheme.id] || PDF_THEMES.mybillbook;
    const docData = buildThemeDocumentData({
        invoice,
        company,
        items,
        ledgerEntries,
        visibility,
        ext,
        themeId: resolvedTheme.id,
        hsnSummary,
    });
    const info = resolveDocumentExtras(invoice, company, ext, docData.docKind, upiId, formatDate);
    info.upiUri = invoiceUpiUri(source,business?.business_name || business?.name,upiId ?? business?.upi_id);
    if (hidden.length) {
        info.metaPairs = [...info.metaPairs.slice(0,2), ...visibleReferences(info.metaPairs.slice(2),show)];
        if (!show('ship')) info.consignee = {};
        if (!show('irn')) info.irn = '';
        if (!show('irnQr')) info.irnQrText = '';
        if (!show('upi')) {info.upiUri = ''; info.effectiveUpiId = '';}
        if (!show('terms')) info.terms = '';
        for (const [key,prop] of Object.entries({bank:'name',account:'accountNo',ifsc:'ifsc',branch:'branch'})) {
            if (!show(key)) info.bank[prop] = '';
        }
        const totals = {'Item Subtotal':'taxable','Taxable Value':'taxable',CGST:'cgst',SGST:'sgst',IGST:'igst',Cess:'cessTotal','Round Off':'round'};
        docData.totals = docData.totals.filter(([label]) => show(totals[label] || 'adjustments'));
        const hasBatch = docData.columns.some(c => c.key === 'batch');
        docData.rows.forEach((row,i) => {
            if (!show('name')) row.name = '';
            row.sub = formatItemSubLine(items[i],[...hidden,'mfg','expiry',...(hasBatch ? ['batch'] : [])]);
            if (!show('mfg') || !show('expiry')) {
                row.mfgExp = formatItemSubLine(items[i],[...hidden,'batch','description','godown','track','order','cost']);
            }
        });
        docData.columns = docData.columns.filter(c => c.key === 'name'
            ? show('name') || docData.rows.some(r=>r.sub)
            : c.key === 'mfgExp' ? show('mfg') || show('expiry') : show(c.key));
    }
    const party = docData.docKind.isPurchase ? docData.parties.seller : docData.parties.buyer;
    party.name = invoice.party_ledger_name || invoice.party_name || party.name;
    const [irnQrImg, upiQrImg] = await Promise.all([
        info.irnQrText ? generateQrDataUrl(info.irnQrText, 140) : Promise.resolve(''),
        info.upiUri ? generateQrDataUrl(info.upiUri, 400) : Promise.resolve(''),
    ]);

    if (info.upiUri && !upiQrImg) throw new Error('UPI QR could not be generated.');
    function billTo(x,top,width,offset=4.5) {
        const end = drawPartyLinesPdf(doc,x,top+offset,width-(upiQrImg ? 30 : 0),docData.parties.buyer);
        if (!upiQrImg) return end;
        drawPaymentQr(doc,upiQrImg,x+width,top+2);
        return Math.max(end,top+32);
    }
    const M = 10;
    const pageW = doc.internal.pageSize.getWidth();
    const contentW = pageW - M * 2;
    const firmName = docData.docKind.isPurchase ? docData.parties.seller.name : show('company') ? pickStr(company?.name,'Company') : '';
    const netAmount = Number(invoice?.net_amount || 0);
    const amountWords = typeof numberToWords === 'function' ? numberToWords(netAmount) : `Rs. ${formatMoneyIN(netAmount)} Only`;

    let y = 10;

    if (resolvedTheme.id === 'vyapar') {
        doc.setFillColor(...palette.primary);
        doc.rect(M, y, contentW, 9, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(12);
        doc.setTextColor(255, 255, 255);
        doc.text(docData.docKind.heading, M + 4, y + 6);
        doc.setFontSize(7.5);
        doc.text('ORIGINAL FOR RECIPIENT', pageW - M - 4, y + 6, { align: 'right' });
        y += 9;

        const leftEnd = drawPartyLinesPdf(doc, M + 3, y + 5, 96, docData.parties.seller);
        let metaY = y + 5;
        doc.setFontSize(8);
        for (const pair of info.metaPairs.slice(0, 4)) {
            doc.setFont('helvetica', 'normal');
            doc.setTextColor(159, 18, 57);
            doc.text(`${pair.label}:`, M + 106, metaY);
            doc.setFont('helvetica', 'bold');
            doc.setTextColor(15, 23, 42);
            doc.text(String(pair.value), pageW - M - 3, metaY, { align: 'right' });
            metaY += 4.3;
        }
        const rowH = Math.max(leftEnd, metaY) - y + 2;
        doc.setDrawColor(...palette.primary);
        doc.setLineWidth(0.35);
        doc.rect(M, y, contentW, rowH);
        doc.line(M + 103, y, M + 103, y + rowH);
        y += rowH;

        doc.setFillColor(...palette.tint);
        doc.rect(M, y, contentW, 5.5, 'FD');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.5);
        doc.setTextColor(159, 18, 57);
        doc.text(docData.docKind.partyRoleLabel, M + 3, y + 4);
        if (info.consignee.name) doc.text('SHIP TO', M + contentW / 2 + 3, y + 4);
        y += 5.5;

        const p1 = billTo(M + 3,y,info.consignee.name ? contentW / 2 - 6 : contentW - 6);
        const p2 = info.consignee.name
            ? drawPartyLinesPdf(doc, M + contentW / 2 + 3, y + 4.5, contentW / 2 - 6, info.consignee, 3)
            : y + 4.5;
        const pH = Math.max(p1, p2) - y + 2;
        doc.setDrawColor(...palette.primary);
        doc.rect(M, y, contentW, pH);
        y += pH + 3;
    } else if (resolvedTheme.id === 'busy') {
        doc.setFillColor(...palette.tint);
        doc.setDrawColor(...palette.primary);
        doc.rect(M, y, contentW, 7, 'FD');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8);
        doc.setTextColor(...palette.primary);
        doc.text(docData.parties.seller?.gstin ? `GSTIN : ${docData.parties.seller.gstin}` : 'TAX DOCUMENT', M + 3, y + 4.8);
        doc.setFontSize(10.5);
        doc.setTextColor(15, 23, 42);
        doc.text(docData.docKind.heading, pageW / 2, y + 4.8, { align: 'center' });
        doc.setFontSize(7.5);
        doc.setTextColor(...palette.primary);
        doc.text('Original for Recipient', pageW - M - 3, y + 4.8, { align: 'right' });
        y += 7;

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(12);
        doc.setTextColor(...palette.primary);
        doc.text(firmName.toUpperCase(), pageW / 2, y + 5.5, { align: 'center' });
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.8);
        doc.setTextColor(51, 65, 85);
        const addrLine = String(docData.parties.seller?.address || '').replace(/\n+/g, ', ');
        if (addrLine) doc.text(doc.splitTextToSize(addrLine, contentW - 10).slice(0, 1), pageW / 2, y + 9.8, { align: 'center' });
        doc.rect(M, y, contentW, 13);
        y += 13;

        const pEnd = billTo(M + 3,y,96);
        let kvY = y + 4.5;
        doc.setFontSize(7.8);
        for (const pair of info.metaPairs.slice(0, 5)) {
            doc.setFont('helvetica', 'normal');
            doc.setTextColor(71, 85, 105);
            doc.text(pair.label, M + 105, kvY);
            doc.setFont('helvetica', 'bold');
            doc.setTextColor(15, 23, 42);
            doc.text(String(pair.value), pageW - M - 3, kvY, { align: 'right' });
            kvY += 4.2;
        }
        const boxH = Math.max(pEnd, kvY) - y + 2;
        doc.setDrawColor(...palette.primary);
        doc.rect(M, y, contentW, boxH);
        doc.line(M + 102, y, M + 102, y + boxH);
        y += boxH + 3;
    } else if (resolvedTheme.id === 'marg') {
        doc.setFillColor(...palette.primary);
        doc.rect(M, y, contentW, 18, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(12);
        doc.setTextColor(255, 255, 255);
        doc.text(firmName.toUpperCase(), M + 4, y + 6);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.8);
        const sub = [String(docData.parties.seller?.address || '').replace(/\n+/g, ', '), docData.parties.seller?.gstin ? `GSTIN: ${docData.parties.seller.gstin}` : '']
            .filter(Boolean)
            .join(' | ');
        if (sub) doc.text(doc.splitTextToSize(sub, 118).slice(0, 2), M + 4, y + 11);

        doc.setFillColor(255, 255, 255);
        doc.roundedRect(pageW - M - 52, y + 2.5, 48, 6, 1, 1, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.5);
        doc.setTextColor(...palette.primary);
        doc.text(docData.docKind.heading, pageW - M - 28, y + 6.7, { align: 'center' });
        doc.setTextColor(255, 255, 255);
        doc.setFontSize(8);
        doc.text(
            `No: ${info.docNumber} | ${info.metaPairs.find((p) => p.label === 'Date')?.value || '-'}`,
            pageW - M - 4,
            y + 13.5,
            { align: 'right' }
        );
        y += 18;

        doc.setFillColor(...palette.tint);
        doc.rect(M, y, contentW, 22, 'F');
        doc.setDrawColor(...palette.primary);
        const colW = upiQrImg ? 54 : contentW / 3;
        const billW = contentW-2*colW;
        const buyerEnd = billTo(M+2.5,y,billW-5);
        let shipEnd = y;
        if (info.consignee.name) {
            shipEnd = drawPartyLinesPdf(doc, M + billW + 2.5, y + 4.5, colW - 5, info.consignee, 3);
        } else {
            doc.setFontSize(7.6);
            doc.setTextColor(51, 65, 85);
            if (show('ship')) doc.text('Same as Billing Address', M + billW + 2.5, y + 7);
        }
        let mY = y + 4.5;
        doc.setFontSize(7.5);
        for (const pair of info.metaPairs.slice(0, 4)) {
            doc.setFont('helvetica', 'normal');
            doc.setTextColor(51, 65, 85);
            const lines = doc.splitTextToSize(`${pair.label}: ${pair.value}`,colW - 5);
            doc.text(lines, M + billW + colW + 2.5, mY);
            mY += lines.length * 4.1;
        }
        const boxH = Math.max(22,Math.max(buyerEnd,shipEnd,mY)-y+1);
        doc.rect(M,y,contentW,boxH);
        doc.line(M+billW,y,M+billW,y+boxH);
        doc.line(M+billW+colW,y,M+billW+colW,y+boxH);
        y += boxH + 3;
    } else {
        // MyBillBook PDF Header
        doc.setFillColor(...palette.primary);
        doc.rect(M, y, contentW * 0.72, 2.2, 'F');
        doc.setFillColor(...palette.secondary);
        doc.rect(M + contentW * 0.72, y, contentW * 0.28, 2.2, 'F');
        y += 6;

        doc.setFillColor(...palette.tint);
        doc.roundedRect(M, y, 42, 6, 3, 3, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.5);
        doc.setTextColor(...palette.primary);
        doc.text(docData.docKind.heading, M + 21, y + 4.2, { align: 'center' });
        y += 9;

        const leftEnd = drawPartyLinesPdf(doc, M, y + 3, 108, docData.parties.seller);
        doc.setFillColor(...palette.tint);
        doc.setDrawColor(...palette.lineColor);
        const metaCardW = 70;
        const metaH = Math.max(18, info.metaPairs.slice(0, 4).length * 4.5 + 4);
        doc.roundedRect(pageW - M - metaCardW, y, metaCardW, metaH, 2, 2, 'FD');
        let mY = y + 4.5;
        doc.setFontSize(8);
        for (const pair of info.metaPairs.slice(0, 4)) {
            doc.setFont('helvetica', 'normal');
            doc.setTextColor(71, 85, 105);
            doc.text(pair.label, pageW - M - metaCardW + 3, mY);
            doc.setFont('helvetica', 'bold');
            doc.setTextColor(30, 27, 75);
            doc.text(String(pair.value), pageW - M - 3, mY, { align: 'right' });
            mY += 4.4;
        }
        y = Math.max(leftEnd, y + metaH) + 3;

        doc.setDrawColor(...palette.secondary);
        doc.setLineWidth(0.5);
        doc.line(M, y, pageW - M, y);
        y += 4;

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.5);
        doc.setTextColor(...palette.primary);
        doc.text(docData.docKind.partyRoleLabel, M + 2, y + 3);
        const partyEnd = billTo(M + 2,y,upiQrImg ? contentW-5 : 110,7);
        doc.setFillColor(...palette.primary);
        doc.rect(M, y, 1.2, partyEnd - y + 1, 'F');
        y = partyEnd + 4;
    }

    if (docData.voucherStatement) {
        doc.setFillColor(248, 250, 252);
        doc.rect(M, y, contentW, 7, 'F');
        doc.setFillColor(...palette.primary);
        doc.rect(M, y, 1.3, 7, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.2);
        doc.setTextColor(15, 23, 42);
        doc.text(doc.splitTextToSize(docData.voucherStatement, contentW - 6).slice(0, 1), M + 4, y + 4.8);
        y += 9;
    }

    if (irnQrImg) {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.5);
        doc.setTextColor(51, 65, 85);
        if (show('irn')) doc.text(`IRN: ${info.irn}`, M, y + 3.5);
        doc.addImage(irnQrImg, 'PNG', pageW - M - 16, y - 1, 16, 16);
        y += 17;
    }

    const isItemized = !docData.docKind.isAccountingVoucher && docData.rows.length > 0;
    const head = isItemized
        ? [docData.columns.map((c) => c.title)]
        : [['#', 'Particulars / Ledger Account', 'Dr/Cr', 'Debit (Rs.)', 'Credit (Rs.)']];
    const body = isItemized
        ? docData.rows.map((row) =>
              docData.columns.map((c) => {
                  if (c.key === 'name') return row.sub ? `${row.name}\n${row.sub}` : row.name;
                  return row[c.key] === 0 && c.key !== 'qty' ? '' : String(row[c.key] ?? '');
              })
          )
        : (docData.ledgerRows.length
              ? docData.ledgerRows.map((r) => [r.sno, r.ledgerName, r.type, r.debitAmount, r.creditAmount])
              : [[1, pickStr(docData.parties?.buyer?.name, 'Account / Party'), 'Dr/Cr', formatMoneyIN(netAmount), formatMoneyIN(netAmount)]]);

    const columnStyles = {};
    if (isItemized) {
        docData.columns.forEach((col, i) => {
            columnStyles[i] = { halign: col.align };
        });
    } else {
        columnStyles[0] = { halign: 'center', cellWidth: 12 };
        columnStyles[2] = { halign: 'center', cellWidth: 18 };
        columnStyles[3] = { halign: 'right', cellWidth: 32 };
        columnStyles[4] = { halign: 'right', cellWidth: 32 };
    }

    if (head[0].length) autoTable(doc, {
        startY: y,
        margin: { left: M, right: M },
        head,
        body,
        theme: resolvedTheme.id === 'mybillbook' ? 'striped' : 'grid',
        styles: {
            fontSize: 7.8,
            cellPadding: 2.2,
            textColor: [15, 23, 42],
            lineColor: palette.lineColor,
            lineWidth: 0.18,
            overflow: 'linebreak',
        },
        headStyles: {
            fillColor: palette.headFill,
            textColor: palette.headText,
            fontStyle: 'bold',
        },
        columnStyles,
    });

    y = (doc.lastAutoTable?.finalY || y + 20) + 5;
    if (y > 235) {
        doc.addPage();
        y = 14;
    }

    if (show('summary') && show('hsn') && !docData.docKind.isAccountingVoucher && Array.isArray(hsnSummary) && hsnSummary.length > 0) {
        const taxKeys = ['hsn','taxable','cgst','sgst','igst'];
        const include = (_,i) => i === taxKeys.length ? taxKeys.slice(2).every(show) : show(taxKeys[i]);
        autoTable(doc, {
            startY: y,
            margin: { left: M, right: M },
            head: [['HSN/SAC', 'Taxable (Rs.)', 'CGST', 'SGST', 'IGST', 'Total Tax'].filter(include)],
            body: hsnSummary.map((r) => {
                const c = Number(r.cgst_amount ?? r.cgst ?? 0);
                const s = Number(r.sgst_amount ?? r.sgst ?? 0);
                const ig = Number(r.igst_amount ?? r.igst ?? 0);
                return [
                    r.hsn || '-',
                    formatMoneyIN(r.taxable_value ?? r.taxable ?? 0),
                    formatMoneyIN(c),
                    formatMoneyIN(s),
                    formatMoneyIN(ig),
                    formatMoneyIN(r.total_tax ?? c + s + ig),
                ].filter(include);
            }),
            styles: { fontSize: 7.2, cellPadding: 1.8, lineColor: palette.lineColor, lineWidth: 0.15 },
            headStyles: { fillColor: palette.tint, textColor: [15, 23, 42], fontStyle: 'bold' },
            columnStyles: { 1: { halign: 'right' }, 2: { halign: 'right' }, 3: { halign: 'right' }, 4: { halign: 'right' }, 5: { halign: 'right' } },
        });
        y = (doc.lastAutoTable?.finalY || y + 14) + 5;
    }

    if (invoice.narration) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        doc.setTextColor(51, 65, 85);
        for (const line of doc.splitTextToSize('Notes: ' + invoice.narration,contentW)) {
            if (y > 276) { doc.addPage(); y = 14; }
            doc.text(line, M, y + 3);
            y += 4;
        }
        y += 4;
    }
    if (y > 226) { doc.addPage(); y = 14; }
    const leftX = M;
    let leftY = y;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(15, 23, 42);
    if (show('words')) doc.text('Amount in Words:', leftX, leftY);
    doc.setFont('helvetica', 'normal');
    const wordsLines = doc.splitTextToSize(amountWords, 108);
    if (show('words')) doc.text(wordsLines, leftX, leftY + 4);
    leftY += 4 + wordsLines.length * 3.6 + 2;

    if (info.bank.name || info.bank.accountNo || info.effectiveUpiId) {
        doc.setFont('helvetica', 'bold');
        doc.text('Bank / Payment Details:', leftX, leftY);
        doc.setFont('helvetica', 'normal');
        const bankLines = [
            info.bank.name ? `Bank: ${info.bank.name}` : '',
            info.bank.accountNo ? `A/c: ${info.bank.accountNo}` : '',
            info.bank.ifsc ? `IFSC: ${info.bank.ifsc}` : '',
            info.effectiveUpiId ? `UPI: ${info.effectiveUpiId}` : '',
        ].filter(Boolean);
        for (const line of bankLines) {
            leftY += 3.6;
            doc.text(line, leftX, leftY);
        }
        leftY += 4;
    }



    let rightY = y;
    const rightLabelX = pageW - M - 72;
    const rightValX = pageW - M;
    doc.setFontSize(8.2);
    if (!docData.docKind.isAccountingVoucher) {
        for (const [label, val] of docData.totals) {
            doc.setFont('helvetica', 'normal');
            doc.setTextColor(51, 65, 85);
            doc.text(label, rightLabelX, rightY);
            doc.setFont('helvetica', 'bold');
            doc.setTextColor(15, 23, 42);
            doc.text(`Rs. ${formatMoneyIN(val)}`, rightValX, rightY, { align: 'right' });
            rightY += 4.4;
        }
    }

    if (show('total')) {
    if (resolvedTheme.id === 'busy') {
        doc.setDrawColor(...palette.primary);
        doc.setLineWidth(0.45);
        doc.line(rightLabelX, rightY, rightValX, rightY);
        rightY += 4.5;
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9.5);
        doc.setTextColor(...palette.primary);
        doc.text('Grand Total', rightLabelX, rightY);
        doc.text(`Rs. ${formatMoneyIN(netAmount)}`, rightValX, rightY, { align: 'right' });
        rightY += 2;
        doc.line(rightLabelX, rightY, rightValX, rightY);
        rightY += 1;
        doc.line(rightLabelX, rightY, rightValX, rightY);
        rightY += 5;
    } else {
        doc.setFillColor(...palette.primary);
        doc.rect(rightLabelX - 2, rightY, 74, 7.5, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9.5);
        doc.setTextColor(255, 255, 255);
        doc.text(resolvedTheme.id === 'marg' ? 'NET PAYABLE' : 'Total Amount', rightLabelX, rightY + 5);
        doc.text(`Rs. ${formatMoneyIN(netAmount)}`, rightValX - 1.5, rightY + 5, { align: 'right' });
        rightY += 10;
    }

    }
    if (show('discount') && docData.totalSaved > 0) {
        doc.setFillColor(220, 252, 231);
        doc.rect(rightLabelX - 2, rightY, 74, 5.5, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.8);
        doc.setTextColor(22, 101, 52);
        doc.text(resolvedTheme.id === 'vyapar' ? 'You Saved' : 'Discount Saved', rightLabelX, rightY + 4);
        doc.text(`Rs. ${formatMoneyIN(docData.totalSaved)}`, rightValX - 1.5, rightY + 4, { align: 'right' });
        rightY += 8;
    }

    let sigY = Math.max(leftY, rightY) + 8;
    const stamp = business.invoiceMark && show('sign') && show('company') && !docData.docKind.isPurchase;
    if(stamp && sigY+23>doc.internal.pageSize.getHeight()-11) {
        doc.addPage();
        sigY=18;
    }
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(51, 65, 85);
    if (show('company') && show('sign')) doc.text(`For ${firmName}`, pageW - M, sigY, { align: 'right' });
    if (show('sign')) doc.text('Authorised Signatory', pageW - M, sigY + (stamp ? 22 : 10), { align: 'right' });

    if(stamp) addMark(doc,business,pageW-M-69,sigY+1,68,hidden);
    if (info.terms) {
        doc.setFontSize(7.5);
        doc.text(`Terms: ${info.terms}`, M, sigY, { maxWidth: 115 });
    }
}

export { addSyncoraPDFFooter } from '../lib/syncoraPdfFooter.mjs';

export default InvoiceStyledDocument;
