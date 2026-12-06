import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { ArrowLeft, Printer, Share2, MessageCircle, Edit, MapPin, Hash, ShieldCheck, Truck } from 'lucide-react';
import { format } from 'date-fns';
import { toast } from 'react-hot-toast';
import { shareVoucherOnWhatsApp } from '@/lib/whatsappInvoice';
import { extractVoucherExtendedDetails, buildInvoiceMetaPairs, extractItemMeta, formatShortDate } from '@/lib/tallyDetails.mjs';
import { useQrDataUrl } from '@/lib/qrCodeDataUrl';

export default function InvoiceDetailPage() {
    const { id } = useParams();
    const navigate = useNavigate();
    const { selectedCompany } = useAuth() as any;
    const [invoice, setInvoice] = useState<any>(null);
    const [loading, setLoading] = useState(true);
    const [upiId, setUpiId] = useState('');
    const [isEditingUpi, setIsEditingUpi] = useState(false);

    useEffect(() => {
        if (id) loadInvoice();
    }, [id]);

    useEffect(() => {
        if (selectedCompany?.id) {
            const savedUpi = localStorage.getItem(`upi_${selectedCompany.id}`);
            if (savedUpi) setUpiId(savedUpi);
        }
    }, [selectedCompany]);

    const saveUpiId = () => {
        if (selectedCompany?.id) {
            localStorage.setItem(`upi_${selectedCompany.id}`, upiId);
            setIsEditingUpi(false);
            toast.success('UPI ID Saved');
        }
    };

    const loadInvoice = async () => {
        try {
            // First try to find by id or voucher_id in vouchers table
            let { data: voucherData } = await supabase
                .from('vouchers')
                .select('*')
                .eq('id', id)
                .single();
            // Legacy voucher_id fallback removed because current vouchers schema uses only id.

            if (voucherData) {
                // Map voucher fields to invoice format
                const salesData: any = {
                    ...voucherData,
                    invoice_number: voucherData.voucher_number,
                    invoice_date: voucherData.voucher_date,
                    party_ledger_name: voucherData.party_name,
                    party_ledger_id: voucherData.party_ledger_id,
                    party_gstin: voucherData.party_gstin || voucherData.party_gst_number || '',
                    net_amount: Math.abs(Number(voucherData.grand_total) || Number(voucherData.total_amount) || 0),
                    gross_amount: Math.abs(Number(voucherData.grand_total) || Number(voucherData.total_amount) || 0),
                    taxable_amount: Math.abs(Number(voucherData.taxable_value) || Number(voucherData.total_amount) || 0),
                    place_of_supply: voucherData.place_of_supply || '',
                    cgst_amount: Number(voucherData.cgst_amount) || 0,
                    sgst_amount: Number(voucherData.sgst_amount) || 0,
                    igst_amount: Number(voucherData.igst_amount) || 0,
                    round_off: Number(voucherData.round_off) || 0,
                    narration: voucherData.narration || '',
                    voucher_id: voucherData.voucher_id || voucherData.id
                };

                // Fetch voucher_stock_entries
                const { data: stockEntries } = await supabase
                    .from('voucher_stock_entries')
                    .select('*').eq('is_deleted', false)
                    .eq('voucher_id', voucherData.id);

                // Get stock items lookup
                const { data: stockItems } = await supabase
                    .from('stock_items')
                    .select('id, name, hsn_code, unit, gst_rate')
                    .eq('company_id', voucherData.company_id);

                const stockLookup: any = {};
                stockItems?.forEach((item: any) => { stockLookup[item.name] = item; });

                // Map entries to items format
                const finalItems = (stockEntries || []).map((item: any, idx: number) => ({
                    ...item,
                    stock_item_id: stockLookup[item.item_name || item.stock_item_name]?.id,
                    stock_item_name: item.item_name || item.stock_item_name || 'Unknown',
                    hsn_code: item.hsn_code || stockLookup[item.item_name || item.stock_item_name]?.hsn_code || '-',
                    unit: item.unit || stockLookup[item.item_name || item.stock_item_name]?.unit || '',
                    quantity: item.quantity || item.billed_qty || 0,
                    rate: item.rate || item.unit_price || 0,
                    amount: item.amount || (item.quantity * item.rate) || 0,
                    discount_percent: item.discount_percent || 0,
                    tax_rate: item.gst_rate || stockLookup[item.item_name || item.stock_item_name]?.gst_rate || item.tax_rate || 0
                }));

                salesData.sales_items = finalItems;

                // Fetch party ledger (by ID or name) for full Tally address/details fallback
                if (salesData.party_ledger_id) {
                    const { data: pData } = await supabase
                        .from('ledgers')
                        .select('id, name, gstin, address, state, pincode, country, email, phone, tally_party_details')
                        .eq('id', salesData.party_ledger_id)
                        .maybeSingle();
                    if (pData) salesData.party_ledger = pData;
                } else if (salesData.party_ledger_name) {
                    const { data: pData } = await supabase
                        .from('ledgers')
                        .select('id, name, gstin, address, state, pincode, country, email, phone, tally_party_details')
                        .eq('company_id', voucherData.company_id)
                        .ilike('name', salesData.party_ledger_name.trim())
                        .maybeSingle();
                    if (pData) {
                        salesData.party_ledger_id = pData.id;
                        salesData.party_ledger = pData;
                    }
                }

                setInvoice(salesData);
            } else {
                setInvoice(null);
            }
        } catch (err) {
            console.error('Error loading invoice:', err);
        }
        setLoading(false);
    };

    const formatCurrency = (amount: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(amount || 0);

    const handlePrint = () => window.print();

    const handleWhatsApp = () => {
        if (!invoice) return;
        shareVoucherOnWhatsApp(invoice, selectedCompany);
    };

    const handleShare = async () => {
        const text = `Invoice: ${invoice.invoice_number}\nParty: ${invoice.party_ledger_name}\nAmount: ${formatCurrency(invoice.net_amount)}`;
        if (navigator.share) {
            try {
                await navigator.share({ title: `Invoice ${invoice.invoice_number}`, text });
            } catch (err) { }
        } else {
            navigator.clipboard.writeText(text);
        }
    };

    if (loading) {
        return (
            <div className="flex flex-col items-center justify-center min-h-screen bg-gray-50">
                <div className="w-8 h-8 border-4 border-gray-900 border-t-transparent rounded-full animate-spin mb-4" />
                <p className="text-xs uppercase font-bold tracking-widest text-gray-500">Generating Invoice...</p>
            </div>
        );
    }

    if (!invoice) return null;

    const ext = extractVoucherExtendedDetails(invoice, invoice?.party_ledger || null);
    const metaPairs = buildInvoiceMetaPairs(ext);
    const eInvoiceQrUrl = useQrDataUrl(ext.eInvoice.qrCode, 150);

    // Dynamic column visibility: never render empty columns when data is missing
    const lineItems = invoice.sales_items || [];
    const hasHsn = lineItems.some((item: any) => item.hsn_code && item.hsn_code !== '-');
    const hasQty = lineItems.some((item: any) => Number(item.quantity) > 0);
    const hasRate = lineItems.some((item: any) => Number(item.rate) > 0);
    const hasGst = lineItems.some((item: any) => Number(item.tax_rate ?? item.gst_rate ?? 0) > 0);
    const hasCess = lineItems.some((item: any) => Number(item.cess_rate ?? item.raw_data?.cess_rate ?? 0) > 0);
    const hasBank = Boolean(selectedCompany?.bank_name || selectedCompany?.account_number || selectedCompany?.ifsc_code);

    // QR Code Generation
    const upiLink = `upi://pay?pa=${upiId}&pn=${encodeURIComponent(selectedCompany.name)}&am=${invoice.net_amount}&cu=INR`;
    const upiQrUrl = useQrDataUrl(upiId ? upiLink : '', 150);

    return (
        <div className="min-h-screen bg-gray-100 flex flex-col items-center py-8 font-sans text-gray-900 md:py-12 px-4 print:p-0 print:bg-white box-border">
            {/* Header Actions (No Print) */}
            <div className="w-full max-w-[210mm] flex justify-between items-center mb-6 print:hidden">
                <button onClick={() => navigate(-1)} className="flex items-center gap-2 text-sm font-bold text-gray-600 hover:text-gray-900">
                    <ArrowLeft size={18} /> Back
                </button>
                <div className="flex gap-3">
                    <button onClick={() => navigate(`/edit-invoice/${id}`)} className="px-4 py-2 bg-amber-500 text-white rounded-lg text-xs font-bold uppercase tracking-wider hover:bg-amber-600 transition-colors flex items-center gap-2">
                        <Edit size={14} /> Edit
                    </button>
                    <button onClick={handlePrint} className="px-4 py-2 bg-gray-900 text-white rounded-lg text-xs font-bold uppercase tracking-wider hover:bg-black transition-colors flex items-center gap-2">
                        <Printer size={14} /> Print / Save PDF
                    </button>
                    <button onClick={handleWhatsApp} className="px-4 py-2 bg-emerald-500 text-white rounded-lg text-xs font-bold uppercase tracking-wider hover:bg-emerald-600 transition-colors flex items-center gap-2">
                        <MessageCircle size={14} /> WhatsApp
                    </button>
                </div>
            </div>

            {/* A4 Invoice Paper */}
            <div className="bg-white w-full max-w-[210mm] min-h-[297mm] shadow-2xl print:shadow-none print:w-full print:max-w-none print:min-h-0 relative flex flex-col">

                {/* 1. Header Area */}
                <div className="p-8 md:p-12 border-b-2 border-gray-100 flex justify-between items-start">
                    <div className="space-y-4">
                        <div>
                            <h1 className="text-3xl font-black text-gray-900 tracking-tight uppercase">{selectedCompany?.name || 'Company Name'}</h1>
                            <div className="flex items-center gap-2 text-xs font-medium text-gray-500 mt-2">
                                {selectedCompany?.address && <span className="flex items-center gap-1"><MapPin size={12} /> {selectedCompany.address}</span>}
                            </div>
                            <div className="flex flex-wrap gap-4 mt-1 text-xs font-bold text-gray-600 uppercase tracking-wide">
                                {selectedCompany?.gstin && <span>GSTIN: {selectedCompany.gstin}</span>}
                                {(selectedCompany?.phone || selectedCompany?.phone_number) && <span>Ph: {selectedCompany.phone || selectedCompany.phone_number}</span>}
                            </div>
                        </div>
                    </div>
                    <div className="text-right">
                        <h2 className="text-xl font-black text-gray-400 uppercase tracking-[0.2em] mb-2">TAX INVOICE</h2>
                        {ext.hasStatusBadges && (
                            <div className="flex flex-wrap justify-end gap-1.5 mb-2">
                                {ext.isCancelled && <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-700 text-[10px] font-black uppercase">Cancelled</span>}
                                {ext.isOptional && <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-black uppercase">Optional</span>}
                                {ext.isPostDated && <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-black uppercase">Post-Dated</span>}
                                {ext.statutory.isReverseCharge && <span className="px-2 py-0.5 rounded bg-indigo-100 text-indigo-800 text-[10px] font-black uppercase">Reverse Charge (RCM)</span>}
                            </div>
                        )}
                        <div className="space-y-1">
                            <p className="text-xs font-bold text-gray-500 uppercase tracking-wider">Invoice No</p>
                            <p className="text-lg font-black text-gray-900">#{invoice.invoice_number}</p>
                        </div>
                        <div className="space-y-1 mt-3">
                            <p className="text-xs font-bold text-gray-500 uppercase tracking-wider">Date</p>
                            <p className="text-base font-bold text-gray-900">{format(new Date(invoice.invoice_date), 'dd MMM yyyy')}</p>
                        </div>
                    </div>
                </div>

                {/* 2. Bill To, Consignee & Invoice Meta Section (omits empty blocks) */}
                <div className="p-8 md:p-12 bg-gray-50 border-b border-gray-100 space-y-6">
                    <div className="flex flex-col md:flex-row gap-10">
                        <div className="flex-1 space-y-2">
                            <p className="text-xs font-black text-gray-400 uppercase tracking-widest border-b border-gray-200 pb-2 mb-2">Bill To (Buyer)</p>
                            <h3
                                className="text-xl font-black text-gray-900 cursor-pointer hover:text-blue-600 transition-colors"
                                onClick={() => invoice.party_ledger_id && navigate(`/ledgers/${invoice.party_ledger_id}`)}
                            >
                                {ext.partyMailingName || invoice.party_ledger_name}
                            </h3>
                            <div className="text-xs font-medium text-gray-600 space-y-1">
                                {(ext.partyAddress || ext.partyState || ext.partyPincode) && (
                                    <p className="flex items-start gap-2 whitespace-pre-line">
                                        <MapPin size={12} className="shrink-0 mt-0.5 text-gray-400" />
                                        <span>{[ext.partyAddress, [ext.partyState, ext.partyPincode].filter(Boolean).join(' - ')].filter(Boolean).join('\n')}</span>
                                    </p>
                                )}
                                {ext.partyGstin && (
                                    <p className="font-bold flex items-center gap-2"><Hash size={12} /> GSTIN: {ext.partyGstin}</p>
                                )}
                                {ext.placeOfSupply && (
                                    <p className="font-semibold text-gray-700">Place of Supply: {ext.placeOfSupply}</p>
                                )}
                            </div>
                        </div>

                        {ext.hasConsignee && (
                            <div className="flex-1 space-y-2">
                                <p className="text-xs font-black text-gray-400 uppercase tracking-widest border-b border-gray-200 pb-2 mb-2">Consignee (Ship To)</p>
                                {ext.consignee.name && <p className="text-base font-black text-gray-900">{ext.consignee.name}</p>}
                                <div className="text-xs font-medium text-gray-600 space-y-1">
                                    {(ext.consignee.address || ext.consignee.state || ext.consignee.pincode) && (
                                        <p className="whitespace-pre-line">
                                            {[ext.consignee.address, [ext.consignee.state, ext.consignee.pincode, ext.consignee.country].filter(Boolean).join(', ')].filter(Boolean).join('\n')}
                                        </p>
                                    )}
                                    {ext.consignee.gstin && <p className="font-bold">GSTIN: {ext.consignee.gstin}</p>}
                                </div>
                            </div>
                        )}
                    </div>

                    {metaPairs.length > 0 && (
                        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3 pt-4 border-t border-gray-200">
                            {metaPairs.map((pair: any, idx: number) => (
                                <div key={idx} className="bg-white border border-gray-200 rounded-lg px-3 py-2">
                                    <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">{pair.label}</p>
                                    <p className="text-xs font-bold text-gray-900 mt-0.5">{pair.value}</p>
                                </div>
                            ))}
                        </div>
                    )}

                    {ext.hasEInvoice && (
                        <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-4 flex flex-col sm:flex-row gap-4 justify-between items-start">
                            <div className="space-y-1.5 text-xs flex-1 min-w-0">
                                <p className="text-[11px] font-black uppercase tracking-wider text-emerald-800 flex items-center gap-1.5">
                                    <ShieldCheck size={14} /> GST e-Invoice {ext.eInvoice.cancelled ? '(Cancelled)' : ''}
                                </p>
                                {ext.eInvoice.irn && <p className="font-mono text-[11px] font-bold text-gray-900 break-all">IRN: {ext.eInvoice.irn}</p>}
                                <div className="flex flex-wrap gap-4 text-gray-700 font-semibold">
                                    {ext.eInvoice.ackNo && <span>Ack No: <strong className="font-mono">{ext.eInvoice.ackNo}</strong></span>}
                                    {ext.eInvoice.ackDate && <span>Ack Date: <strong>{formatShortDate(ext.eInvoice.ackDate)}</strong></span>}
                                </div>
                            </div>
                            {eInvoiceQrUrl && (
                                <img src={eInvoiceQrUrl} alt="e-Invoice QR" className="w-24 h-24 bg-white p-1.5 rounded-lg border border-emerald-200 shrink-0" />
                            )}
                        </div>
                    )}

                    {ext.hasEwayBill && (
                        <div className="bg-blue-50/70 border border-blue-200 rounded-xl px-4 py-3 flex flex-wrap gap-x-6 gap-y-2 text-xs text-gray-800">
                            <span className="font-black uppercase tracking-wider text-blue-800 flex items-center gap-1.5">
                                <Truck size={13} /> E-Way Bill
                            </span>
                            {ext.ewayBill.billNumber && <span>No: <strong className="font-mono">{ext.ewayBill.billNumber}</strong></span>}
                            {ext.ewayBill.billDate && <span>Date: <strong>{formatShortDate(ext.ewayBill.billDate)}</strong></span>}
                            {ext.ewayBill.distanceKm && <span>Distance: <strong>{ext.ewayBill.distanceKm} km</strong></span>}
                            {ext.ewayBill.transportMode && <span>Mode: <strong>{ext.ewayBill.transportMode}</strong></span>}
                            {ext.ewayBill.vehicleNumber && <span>Vehicle: <strong className="font-mono">{ext.ewayBill.vehicleNumber}</strong></span>}
                            {ext.ewayBill.transporterName && <span>Transporter: <strong>{ext.ewayBill.transporterName}</strong></span>}
                        </div>
                    )}
                </div>

                {/* 3. Items Table (omits empty columns) */}
                <div className="p-8 md:p-12 flex-1">
                    <table className="w-full text-sm">
                        <thead className="bg-gray-100 print:bg-gray-100">
                            <tr>
                                <th className="py-3 px-4 text-left font-black text-gray-900 uppercase tracking-wider text-xs w-12 rounded-l-lg">#</th>
                                <th className="py-3 text-left font-black text-gray-900 uppercase tracking-wider text-xs">Description</th>
                                {hasHsn && <th className="py-3 text-center font-black text-gray-900 uppercase tracking-wider text-xs">HSN</th>}
                                {hasQty && <th className="py-3 text-center font-black text-gray-900 uppercase tracking-wider text-xs">Qty</th>}
                                {hasRate && <th className="py-3 text-right font-black text-gray-900 uppercase tracking-wider text-xs">Rate</th>}
                                {hasGst && <th className="py-3 text-center font-black text-gray-900 uppercase tracking-wider text-xs">GST %</th>}
                                {hasCess && <th className="py-3 text-center font-black text-gray-900 uppercase tracking-wider text-xs">Cess %</th>}
                                <th className="py-3 px-4 text-right font-black text-gray-900 uppercase tracking-wider text-xs rounded-r-lg">Amount</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100">
                            {lineItems.map((item: any, idx: number) => {
                                const meta = extractItemMeta(item);
                                const itemDesc = meta.description;
                                const subChips = [
                                    meta.batchName ? `Batch: ${meta.batchName}` : '',
                                    meta.godownName ? `Godown: ${meta.godownName}` : '',
                                    meta.mfgDate ? `Mfg: ${formatShortDate(meta.mfgDate)}` : '',
                                    meta.expiryDate ? `Exp: ${formatShortDate(meta.expiryDate)}` : '',
                                    meta.trackingNumber ? `Track: ${meta.trackingNumber}` : '',
                                    meta.orderNumber ? `Order: ${meta.orderNumber}` : '',
                                    meta.costCentre ? `CC: ${meta.costCentre}` : '',
                                ].filter(Boolean);
                                return (
                                    <tr key={idx}>
                                        <td className="py-4 px-4 text-gray-500 font-medium">{idx + 1}</td>
                                        <td className="py-4">
                                            <p
                                                className="font-bold text-gray-900 cursor-pointer hover:text-blue-600 transition-colors"
                                                onClick={() => item.stock_item_id && navigate(`/stock/${item.stock_item_id}`)}
                                            >
                                                {item.stock_item_name}
                                            </p>
                                            {itemDesc && (
                                                <p className="text-[11px] text-gray-500 mt-0.5 whitespace-pre-line">{itemDesc}</p>
                                            )}
                                            {subChips.length > 0 && (
                                                <p className="text-[10px] text-gray-400 mt-0.5">{subChips.join(' • ')}</p>
                                            )}
                                            {Number(item.discount_percent) > 0 && (
                                                <p className="text-[10px] text-emerald-600 font-bold mt-1">Includes Discount: {item.discount_percent}%</p>
                                            )}
                                        </td>
                                        {hasHsn && <td className="py-4 text-center text-gray-500 text-xs font-mono">{item.hsn_code && item.hsn_code !== '-' ? item.hsn_code : ''}</td>}
                                        {hasQty && <td className="py-4 text-center font-bold text-gray-700">{item.quantity} {item.unit}</td>}
                                        {hasRate && <td className="py-4 text-right font-medium text-gray-600">{formatCurrency(item.rate)}</td>}
                                        {hasGst && <td className="py-4 text-center text-xs font-bold text-gray-500">{Number(item.tax_rate ?? item.gst_rate ?? 0) > 0 ? `${item.tax_rate ?? item.gst_rate}%` : ''}</td>}
                                        {hasCess && <td className="py-4 text-center text-xs font-bold text-gray-500">{meta.cessRate ? `${meta.cessRate}%` : ''}</td>}
                                        <td className="py-4 px-4 text-right font-black text-gray-900">{formatCurrency(item.amount)}</td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>

                {/* 4. Footer & Totals */}
                <div className="bg-gray-50 p-8 md:p-12 border-t border-gray-200 break-inside-avoid">
                    <div className="flex flex-col md:flex-row gap-12">
                        {/* Left: Bank, Bill References & Notes */}
                        <div className="flex-1 space-y-6">
                            {hasBank && (
                                <div>
                                    <h4 className="text-xs font-black uppercase tracking-widest text-gray-400 mb-3">Bank Details</h4>
                                    <div className="bg-white border border-gray-200 p-4 rounded-xl space-y-1 shadow-sm">
                                        {selectedCompany.bank_name && <p className="text-sm font-bold text-gray-900 uppercase">{selectedCompany.bank_name}</p>}
                                        <div className="text-xs font-medium text-gray-500 grid grid-cols-2 gap-2 mt-2">
                                            {selectedCompany.account_number && <span>A/C No: {selectedCompany.account_number}</span>}
                                            {selectedCompany.ifsc_code && <span>IFSC: {selectedCompany.ifsc_code}</span>}
                                            {selectedCompany.branch_name && <span className="col-span-2">Branch: {selectedCompany.branch_name}</span>}
                                        </div>
                                    </div>
                                </div>
                            )}
                            {ext.billAllocations.length > 0 && (
                                <div>
                                    <h4 className="text-xs font-black uppercase tracking-widest text-gray-400 mb-2">Bill References</h4>
                                    <div className="flex flex-wrap gap-2">
                                        {ext.billAllocations.map((b: any, i: number) => (
                                            <span key={i} className="text-[11px] bg-white border border-gray-200 px-2.5 py-1 rounded-md font-semibold text-gray-700">
                                                {b.bill_name || b.bill_type}{b.amount > 0 ? `: ${formatCurrency(b.amount)}` : ''}
                                            </span>
                                        ))}
                                    </div>
                                </div>
                            )}
                            {ext.hasBankAllocations && (
                                <div>
                                    <h4 className="text-xs font-black uppercase tracking-widest text-gray-400 mb-2">Instrument / Payment Details</h4>
                                    <div className="space-y-1">
                                        {ext.bankAllocations.map((b: any, i: number) => (
                                            <p key={i} className="text-xs text-gray-700 font-medium">
                                                {[b.transaction_type, b.instrument_number ? `No: ${b.instrument_number}` : '', b.instrument_date ? formatShortDate(b.instrument_date) : '', b.bank_name, b.ifsc_code ? `IFSC ${b.ifsc_code}` : ''].filter(Boolean).join(' • ')}
                                            </p>
                                        ))}
                                    </div>
                                </div>
                            )}
                            {ext.hasCostCentres && (
                                <div>
                                    <h4 className="text-xs font-black uppercase tracking-widest text-gray-400 mb-2">Cost Centres</h4>
                                    <div className="flex flex-wrap gap-2">
                                        {ext.costCentreAllocations.map((c: any, i: number) => (
                                            <span key={i} className="text-[11px] bg-white border border-gray-200 px-2.5 py-1 rounded-md font-semibold text-gray-700">
                                                {c.cost_centre}{c.amount > 0 ? `: ${formatCurrency(c.amount)}` : ''}
                                            </span>
                                        ))}
                                    </div>
                                </div>
                            )}
                            <div>
                                <h4 className="text-xs font-black uppercase tracking-widest text-gray-400 mb-2">Terms & Notes</h4>
                                <p className="text-xs text-gray-500 italic leading-relaxed">
                                    {invoice.narration || "Thank you for doing business with us."}
                                </p>
                            </div>
                        </div>

                        {/* MIDDLE: QR CODE */}
                        <div className="w-32 flex flex-col items-center justify-end pb-2">
                            {upiId && !isEditingUpi && upiQrUrl ? (
                                <div className="text-center group relative">
                                    <div className="bg-white p-2 rounded-lg border border-gray-200 shadow-sm inline-block">
                                        <img src={upiQrUrl} alt="UPI QR" className="w-24 h-24 mix-blend-multiply" />
                                    </div>
                                    <p className="text-[10px] font-bold text-gray-500 mt-2 uppercase tracking-wide">Scan to Pay</p>

                                    {/* Edit Button (Hidden in Print) */}
                                    <button
                                        onClick={() => setIsEditingUpi(true)}
                                        className="absolute -top-2 -right-2 bg-gray-900 text-white rounded-full p-1 opacity-0 group-hover:opacity-100 transition-opacity print:hidden"
                                        title="Change UPI ID"
                                    >
                                        <Edit size={12} />
                                    </button>
                                </div>
                            ) : (
                                <div className="h-full flex flex-col justify-end items-center print:hidden">
                                    {isEditingUpi ? (
                                        <div className="bg-white p-3 rounded-xl border border-gray-200 shadow-lg w-48">
                                            <p className="text-[10px] font-bold uppercase mb-2">Company UPI ID</p>
                                            <input
                                                type="text"
                                                placeholder="e.g. name@upi"
                                                value={upiId}
                                                onChange={(e) => setUpiId(e.target.value)}
                                                className="w-full text-xs p-2 border rounded-lg mb-2"
                                            />
                                            <button onClick={saveUpiId} className="w-full bg-emerald-500 text-white text-xs font-bold py-1.5 rounded-lg active:scale-95 transition-transform">
                                                {upiId ? 'Update & Apply to All' : 'Save for All Invoices'}
                                            </button>
                                            <button onClick={() => setIsEditingUpi(false)} className="w-full mt-1 text-[10px] font-bold text-gray-400 hover:text-gray-600">Cancel</button>
                                        </div>
                                    ) : (
                                        <button
                                            onClick={() => setIsEditingUpi(true)}
                                            className="text-xs font-bold text-emerald-600 bg-emerald-50 px-3 py-2 rounded-lg border border-emerald-100 hover:bg-emerald-100 transition-colors"
                                        >
                                            + Add Payment QR
                                        </button>
                                    )}
                                </div>
                            )}
                        </div>

                        {/* Right: Totals (W-64 to accommodate QR) */}
                        <div className="w-full md:w-64 space-y-3">
                            <div className="flex justify-between text-sm font-bold text-gray-500">
                                <span>Sub Total</span>
                                <span>{formatCurrency(invoice.net_amount - (invoice.cgst_amount + invoice.sgst_amount + invoice.igst_amount))}</span>
                            </div>

                            {(invoice.cgst_amount > 0 || invoice.sgst_amount > 0) ? (
                                <>
                                    <div className="flex justify-between text-xs font-medium text-gray-500">
                                        <span>CGST</span>
                                        <span>{formatCurrency(invoice.cgst_amount)}</span>
                                    </div>
                                    <div className="flex justify-between text-xs font-medium text-gray-500">
                                        <span>SGST</span>
                                        <span>{formatCurrency(invoice.sgst_amount)}</span>
                                    </div>
                                </>
                            ) : invoice.igst_amount > 0 && (
                                <div className="flex justify-between text-xs font-medium text-gray-500">
                                    <span>IGST</span>
                                    <span>{formatCurrency(invoice.igst_amount)}</span>
                                </div>
                            )}

                            {Number(invoice.cess_amount) > 0 && (
                                <div className="flex justify-between text-xs font-medium text-gray-500">
                                    <span>Cess</span>
                                    <span>{formatCurrency(invoice.cess_amount)}</span>
                                </div>
                            )}

                            <div className="border-t-2 border-gray-900 pt-4 mt-2 flex justify-between items-end">
                                <div className="text-left">
                                    <p className="text-xs font-black text-gray-400 uppercase tracking-widest">Total Payable</p>
                                    <p className="text-[10px] text-gray-400 font-medium">Incl. of all taxes</p>
                                </div>
                                <p className="text-3xl font-black text-gray-900 leading-none">{formatCurrency(invoice.net_amount)}</p>
                            </div>

                            {/* Sign Area */}
                            <div className="pt-12 mt-8 border-t border-gray-200 text-center">
                                <p className="text-[10px] font-black uppercase tracking-widest text-gray-400">Authorized Signatory</p>
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            <p className="mt-8 text-xs font-medium text-gray-400 print:hidden">Generated via BillBook Web</p>
        </div>
    );
}

