import DeletePendingInvoice from '@/components/vouchers/DeletePendingInvoice';
import {useCompanyPayments} from '../hooks/useCompanyPayments';
import { useState, useEffect, useMemo } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { supabase as insforgeClient, voucherApi } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import {
    ArrowLeft, MessageCircle, Share2, Download,
    Calendar, User, FileText, Edit, RefreshCw, CheckCircle2,
    MoreVertical, Info, Package, Hash, Tag, Trash2, Printer,
    ArrowUpRight, Share, Box, Send, Truck, ShieldCheck, MapPin
} from 'lucide-react';
import { extractVoucherExtendedDetails, extractItemMeta, formatShortDate } from '@/lib/tallyDetails.mjs';
import { useQrDataUrl } from '@/lib/qrCodeDataUrl';
import { Badge, Button } from '@/components/ui/GlassUI';
import {invoiceItems} from '@/lib/saleChecks.mjs';
import { pendingTransactionApi } from '@/lib/supabase';
import { format } from 'date-fns';
import { motion, AnimatePresence } from 'framer-motion';
import { HeaderPortal } from '@/components/layout/HeaderPortal';
import toast from 'react-hot-toast';
import { shareVoucherOnWhatsApp } from '@/lib/whatsappInvoice';
import { generateTallyVoucherXml, sendToTally } from '@/services/tallyExportService';
import { VoucherEditHistory } from '@/components/vouchers/VoucherEditHistory';
import { hasTallyPushMarker } from '@/lib/tallyPushNarration';
import { logActivity, ActivityActions } from '@/services/activityLogService';

const formatCurrency = (amount: number) => new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0
}).format(Math.abs(Number(amount)) || 0);

const DR_TYPES = new Set(['Sales', 'Sales Invoice', 'Payment', 'Debit Note']);
const CR_TYPES = new Set(['Purchase', 'Purchase Invoice', 'Receipt', 'Credit Note']);

export default function VoucherDetailPage() {
    const { voucherId } = useParams();
    const navigate = useNavigate();
    const { selectedCompany, can } = useAuth() as any;
    const paymentProfile = useCompanyPayments();
    const canEditVoucher = typeof can === 'function' ? can('Vouchers:Edit') : true;
    const canDeleteVoucher = typeof can === 'function' ? can('Vouchers:Delete') : true;
    const canExportReport = typeof can === 'function' ? can('Reports:Export') : true;
    const canShareReport = typeof can === 'function' ? can('Reports:Share') : true;
    const canSyncTally = typeof can === 'function' ? can('Tally:Sync') : true;
    const supabase: any = insforgeClient;
    const [voucher, setVoucher] = useState<any>(null);
    const [saleData, setSaleData] = useState<any>(null);
    const [purchaseData, setPurchaseData] = useState<any>(null);
    const [loading, setLoading] = useState(true);
    const [syncing, setSyncing] = useState(false);
    const [generatingPdf, setGeneratingPdf] = useState(false);

    useEffect(() => {
        if (voucherId && selectedCompany) loadVoucherDetails();
    }, [voucherId, selectedCompany]);

    const ext = useMemo(
        () => extractVoucherExtendedDetails(voucher || {}, voucher?.party_ledger || null),
        [voucher]
    );
    const eInvoiceQrUrl = useQrDataUrl(ext.eInvoice.qrCode, 150);

    const loadVoucherDetails = async () => {
        setLoading(true);
        try {
            const decodedId = decodeURIComponent(voucherId!);


            if (decodedId === 'undefined' || !decodedId) {
                toast.error('Invalid Voucher ID');
                navigate(-1);
                return;
            }

            // Find voucher by id (primary key)
            const { data: vData, error: vError } = await supabase
                .from('vouchers')
                .select('*')
                .eq('id', decodedId)
                .single();

            if (vError || !vData) {
                console.error('Voucher query error:', vError);

                // Try to find in pending_transactions as fallback
                const { data: pData } = await supabase
                    .from('pending_transactions')
                    .select('*')
                    .eq('id', decodedId)
                    .single();

                if (pData) {
                    const vDataRaw = (pData.voucher_data && typeof pData.voucher_data === 'object') ? pData.voucher_data : {};
                    const vType = pData.transaction_type || vDataRaw.voucherType || vDataRaw.voucher_type || 'Sales';
                    const mappedVoucher = {
                        ...vDataRaw,
                        queueRow: pData,
                        id: pData.id,
                        status: pData.status,
                        voucher_type: vType,
                        voucher_number: vDataRaw.voucher_number || vDataRaw.voucherNumber || vDataRaw.invoiceNumber || 'NEW',
                        voucher_date: vDataRaw.voucher_date || vDataRaw.date || pData.created_at,
                        party_name: vDataRaw.party_name || vDataRaw.customerName || vDataRaw.partyName || (['Journal', 'Contra'].includes(vType) ? vType : 'Pending Customer'),
                        total_amount: Number(vDataRaw.grand_total ?? vDataRaw.grandTotal ?? vDataRaw.total_amount ?? vDataRaw.total ?? vDataRaw.amount ?? 0),
                        narration: vDataRaw.narration,
                        reference_number: vDataRaw.reference_number ?? vDataRaw.reference ?? null,
                        reference_date: vDataRaw.reference_date ?? null,
                        effective_date: vDataRaw.effective_date ?? null,
                        eway_bill_number: vDataRaw.eway_bill_number ?? null,
                        buyer_name: vDataRaw.buyer_name ?? null,
                        consignee_name: vDataRaw.consignee_name ?? null,
                        tally_invoice_details: vDataRaw.tally_invoice_details || vDataRaw,
                        inventory_entries: invoiceItems(vDataRaw),
                        ledger_entries: Array.isArray(vDataRaw.ledger_entries) ? vDataRaw.ledger_entries : [],
                        sync_status: pData.status === 'failed' ? 'Sync Failed' : 'Pending Sync',
                        created_at: pData.created_at
                    };
                    setVoucher(mappedVoucher);
                    setLoading(false);
                    return;
                }
                throw new Error('Voucher not found');
            }

            let mainVoucher = vData;
            let partyLedgerData: any = null;

            // Fetch party ledger (supports ID or name fallback) so party GSTIN/address/details are available
            if (mainVoucher.party_ledger_id) {
                const { data: pData } = await supabase
                    .from('ledgers')
                    .select('id, name, gstin, address, email, phone, tally_party_details')
                    .eq('id', mainVoucher.party_ledger_id)
                    .maybeSingle();
                if (pData) partyLedgerData = pData;
            } else if (mainVoucher.party_name) {
                const { data: pData } = await supabase
                    .from('ledgers')
                    .select('id, name, gstin, address, email, phone, tally_party_details')
                    .eq('company_id', selectedCompany.id)
                    .ilike('name', mainVoucher.party_name.trim())
                    .maybeSingle();

                if (pData) {
                    partyLedgerData = pData;
                    mainVoucher = { ...mainVoucher, party_ledger_id: pData.id };
                }
            }

            const ctxRes = await voucherApi.getWithContext(vData.id, {
                companyId: selectedCompany.id,
                ledgerName: mainVoucher.party_name
            } as any);

            setVoucher({
                ...mainVoucher,
                party_ledger: partyLedgerData,
                context: ctxRes.data?.context || null,
                inventory_entries: Array.isArray(mainVoucher.inventory_entries) ? mainVoucher.inventory_entries : [],
                ledger_entries: Array.isArray(mainVoucher.ledger_entries) ? mainVoucher.ledger_entries : []
            });

            // Fetch stock entries, ledger entries, and stock items in PARALLEL
            const voucherLookupIds = Array.from(new Set([vData.id, vData.voucher_id, decodedId].filter(Boolean)));
            const [stockResult, ledgerResult, stockItemsResult] = await Promise.all([
                supabase.from('voucher_stock_entries').select('*').eq('is_deleted', false).in('voucher_id', voucherLookupIds),
                supabase.from('voucher_ledger_entries').select('*').eq('is_deleted', false).in('voucher_id', voucherLookupIds),
                supabase.from('stock_items').select('id, name, hsn_code, unit, gst_rate').eq('company_id', selectedCompany.id)
            ]);
            const stockEntries = stockResult.data;
            const stockError = stockResult.error;
            const ledgerEntries = ledgerResult.data;
            const stockItems = stockItemsResult.data;
            console.log('[VoucherDetail] voucher_id=' + vData.id + ' stockEntries=' + (stockEntries?.length ?? 'null') + ' ledgerEntries=' + (ledgerEntries?.length ?? 'null'));

            const stockLookup: Record<string, any> = {};
            if (stockItems) {
                stockItems.forEach((item: any) => {
                    stockLookup[item.name] = item;
                    stockLookup[String(item.name || '').toLowerCase()] = item;
                });
            }

                        // Use voucher_stock_entries if available, otherwise fall back to raw payload.
            let inventoryItems = stockEntries || [];

            const parsedRawData = (() => {
                if (!vData?.raw_data) return {};
                if (typeof vData.raw_data === 'object') return vData.raw_data;
                if (typeof vData.raw_data === 'string') {
                    try {
                        return JSON.parse(vData.raw_data);
                    } catch (_) {
                        return {};
                    }
                }
                return {};
            })();

            if (inventoryItems.length === 0) {
                inventoryItems = invoiceItems(parsedRawData);
                if (!inventoryItems.length) inventoryItems = invoiceItems(vData);
            }
            // Fallback to sales_items / purchase_items for older sync datasets.
            const loadItemsFromRelatedTable = async (parentTable: string, childTable: string, childForeignKey: string) => {
                const parentIds = new Set<string>();

                const addParentIds = (rows: any[] | null | undefined) => {
                    (rows || []).forEach((row: any) => row?.id && parentIds.add(row.id));
                };

                const matchCompany = supabase.from(parentTable).select('id').eq('company_id', selectedCompany.id);

                const { data: byVoucherId } = await matchCompany.in('voucher_id', voucherLookupIds);
                addParentIds(byVoucherId);

                const { data: byParentId } = await supabase
                    .from(parentTable)
                    .select('id')
                    .eq('company_id', selectedCompany.id)
                    .in('id', voucherLookupIds);
                addParentIds(byParentId);

                if (vData.master_id) {
                    const { data: byMasterId } = await supabase
                        .from(parentTable)
                        .select('id')
                        .eq('company_id', selectedCompany.id)
                        .eq('master_id', vData.master_id);
                    addParentIds(byMasterId);
                }

                if (vData.alter_id) {
                    const { data: byAlterId } = await supabase
                        .from(parentTable)
                        .select('id')
                        .eq('company_id', selectedCompany.id)
                        .eq('alter_id', vData.alter_id);
                    addParentIds(byAlterId);
                }

                if (vData.voucher_number) {
                    let invoiceQuery = supabase
                        .from(parentTable)
                        .select('id')
                        .eq('company_id', selectedCompany.id)
                        .eq('invoice_number', vData.voucher_number);

                    if (vData.voucher_date) {
                        invoiceQuery = invoiceQuery.eq('invoice_date', vData.voucher_date);
                    }

                    if (vData.party_name) {
                        invoiceQuery = invoiceQuery.ilike('party_ledger_name', String(vData.party_name).trim());
                    }

                    const { data: byInvoiceIdentity } = await invoiceQuery;
                    addParentIds(byInvoiceIdentity);
                }

                const parentIdList = Array.from(parentIds);
                if (parentIdList.length === 0) return [];

                const { data: childRows } = await supabase
                    .from(childTable)
                    .select('*')
                    .in(childForeignKey, parentIdList);

                return childRows || [];
            };

            if (inventoryItems.length === 0 && String(vData.voucher_type || '').toLowerCase().includes('sale')) {
                inventoryItems = await loadItemsFromRelatedTable('sales', 'sales_items', 'sale_id');
            }

            if (inventoryItems.length === 0 && String(vData.voucher_type || '').toLowerCase().includes('purchase')) {
                inventoryItems = await loadItemsFromRelatedTable('purchases', 'purchase_items', 'purchase_id');
            }
            // Enrich items with HSN and unit
            const enrichedItems = (inventoryItems).map((item: any) => {
                const itemName = item.item_name || item.stock_item_name || item.StockItemName || item.name || 'Unknown';
                const stockData = stockLookup[itemName] || stockLookup[String(itemName).toLowerCase()] || {};

                const rawGst = item.gst_rate ?? item.tax_rate ?? item.GSTRate ?? item.gst ?? stockData.gst_rate ?? 0;
                const rawDiscount = item.discount_percent ?? item.DiscountPercent ?? item.discount_amount ?? item.discount ?? item.disc ?? 0;
                const rawQty = item.quantity ?? item.Quantity ?? item.qty ?? item.billed_qty ?? item.actual_qty ?? 0;
                const rawRate = item.rate ?? item.Rate ?? item.unit_price ?? 0;
                const rawAmount = item.amount ?? item.Amount ?? item.line_total ?? (Number(rawQty) * Number(rawRate));

                return {
                    ...item,
                    stock_item_id: stockData.id,
                    stock_item_name: itemName,
                    hsn_code: item.hsn_code || item.hsn || item.HsnCode || stockData.hsn_code || '-',
                    unit: item.unit || item.Unit || stockData.unit || 'pcs',
                    quantity: Number(rawQty),
                    rate: Number(rawRate),
                    gst_rate: Number(rawGst),
                    discount: Number(rawDiscount),
                    amount: Number(rawAmount)
                };
            });

            setVoucher((current: any) => current ? ({
                ...current,
                inventory_entries: enrichedItems,
                ledger_entries: ledgerEntries || current.ledger_entries || []
            }) : current);

            // Create sale/purchase data based on voucher type
            const baseData = {
                id: vData.id,
                net_amount: Math.abs(Number(vData.grand_total) || Number(vData.total_amount) || 0),
                gross_amount: Math.abs(Number(vData.grand_total) || Number(vData.total_amount) || 0),
                party_name: vData.party_name,
                voucher_number: vData.voucher_number,
                voucher_date: vData.voucher_date
            };

            const normalizedVoucherType = String(vData.voucher_type || '').toLowerCase();
            if (normalizedVoucherType.includes('sale')) {
                setSaleData({ ...baseData, sales_items: enrichedItems });
            } else if (normalizedVoucherType.includes('purchase')) {
                setPurchaseData({ ...baseData, purchase_items: enrichedItems });
            }

        } catch (error) {
            console.error('Error loading voucher:', error);
            toast.error('Failed to load bill details');
        } finally {
            setLoading(false);
        }
    };

    const handleWhatsApp = () => {
        if (!canShareReport) {
            toast.error('You do not have permission to share vouchers');
            return;
        }
        if (!voucher) return;
        shareVoucherOnWhatsApp(voucher, paymentProfile.details);
    };

    const handleDownloadPDF = () => {
        if (!canExportReport) {
            toast.error('You do not have permission to export PDF');
            return;
        }
        // Navigate to the proper PDF page which uses jsPDF for professional PDF generation
        navigate(`/invoice/${voucherId}`);
    };

    const handleSync = async () => {
        if (!voucher || syncing) return;
        setSyncing(true);
        const toastId = toast.loading('Syncing to Cloud...');
        try {
            await pendingTransactionApi.create(selectedCompany.id, 'VOUCHERS', voucher);
            setVoucher({ ...voucher, sync_status: 'Pending Sync' });
            toast.success('Sync Request Sent', { id: toastId });
        } catch (err: any) {
            console.error(err);
            toast.error('Sync Failed. Check Tally connection.', { id: toastId });
        } finally {
            setSyncing(false);
        }
    };

    const handleSyncToTally = async () => {
        if (!canSyncTally) {
            toast.error('You do not have permission to sync to Tally');
            return;
        }
        if (!voucher) return;
        const toastId = toast.loading('Sending to Tally...');
        try {
            const xml = generateTallyVoucherXml({
                ...voucher,
                company_name: selectedCompany?.name || '',
                items: saleData?.sales_items || purchaseData?.purchase_items || voucher.inventory_entries || [],
                ledger_entries: voucher.ledger_entries || []
            });
            const result = await sendToTally(xml);
            if (result.success) {
                toast.success('Synced to Tally!', { id: toastId });
            } else {
                toast.error(`Tally Error: ${result.error}`, { id: toastId });
            }
        } catch (err: any) {
            toast.error('Sync failed: ' + err.message, { id: toastId });
        }
    };

    const handleDelete = async () => {
        if (!canDeleteVoucher) {
            toast.error('You do not have permission to delete vouchers');
            return;
        }
        if (!voucher) return;
        if (!voucher.guid) {
            toast.error('Ye voucher Tally me sync nahi hua, delete queue nahi ho sakta.');
            return;
        }
        if (!window.confirm(`Voucher #${voucher.voucher_number || ''} delete karein? Tally se bhi delete hoga.`)) return;

        const toastId = toast.loading('Delete queue ho raha hai...');
        try {
            // Cloud row ko yahin delete nahi karte; Tally delete hone ke baad sync reconcile karega.
            const { error } = await supabase.from('pending_transactions').insert([{
                company_id: selectedCompany.id,
                transaction_type: 'VOUCHER_DELETE',
                status: 'pending',
                voucher_data: {
                    voucher_type_name: voucher.voucher_type,
                    voucher_number: voucher.voucher_number,
                    voucher_date: voucher.voucher_date,
                    tally_guid: voucher.guid,
                    tally_master_id: voucher.master_id,
                    party_name: voucher.party_name
                }
            }]);
            if (error) throw error;
            void logActivity({
                company_id: selectedCompany.id,
                action: ActivityActions.VOUCHER_DELETED,
                entity_type: 'voucher',
                entity_id: voucher.id,
                entity_name: `${voucher.voucher_type || 'Voucher'} #${voucher.voucher_number || ''}`,
            });
            toast.success('Delete queued. Connector next sync par Tally se voucher delete karega.', { id: toastId });
            navigate(-1);
        } catch (err: any) {
            toast.error('Delete failed: ' + (err.message || 'Unknown error'), { id: toastId });
        }
    };

    if (loading) return (
        <div className="min-h-screen flex flex-col items-center justify-center space-y-4 bg-[var(--background)]">
            <RefreshCw className="w-8 h-8 text-[var(--primary)] animate-spin" />
            <p className="text-[10px] font-black uppercase tracking-[3px] text-[var(--text-muted)]">Loading...</p>
        </div>
    );

    if (!voucher) return (
        <div className="min-h-screen p-10 flex flex-col items-center justify-center text-center space-y-4 bg-[var(--background)]">
            <Info size={48} className="text-[var(--text-muted)] opacity-50" />
            <p className="font-black text-xl text-[var(--on-surface)] uppercase tracking-tighter">Bill Not Found</p>
            <Button onClick={() => navigate(-1)}>Go Back</Button>
        </div>
    );

    const items = saleData?.sales_items || purchaseData?.purchase_items || voucher?.inventory_entries || [];
    const accountingVoucherWithoutItems = Boolean(voucher?.is_accounting_voucher) && items.length === 0;
    const status = (voucher.sync_status || 'Synced') === 'Synced' ? 'SYNCED' : 'PENDING';
    const voucherAmount = Math.abs(Number(voucher.total_amount || voucher.grand_total || 0));
    const fallbackIsDebit = DR_TYPES.has(voucher.voucher_type);
    const fallbackIsCredit = CR_TYPES.has(voucher.voucher_type);
    const voucherEffect = voucher.context?.voucher_effect || {
        debit: fallbackIsDebit ? voucherAmount : 0,
        credit: fallbackIsCredit ? voucherAmount : 0,
        net: (fallbackIsDebit ? voucherAmount : 0) - (fallbackIsCredit ? voucherAmount : 0)
    };


    return (
        <div className="min-h-screen bg-[var(--background)] pb-32 font-['Inter',sans-serif]">
            {/* Header Actions Portal */}
            <HeaderPortal type="actions">
                <div className="flex items-center gap-0.5 md:gap-1">
                    {canShareReport && (
                        <button
                            onClick={handleWhatsApp}
                            className="p-2 rounded-xl text-[var(--on-surface)] hover:bg-[var(--surface-variant)] transition-all"
                            title="WhatsApp"
                        >
                            <MessageCircle size={18} />
                        </button>
                    )}
                    {canExportReport && (
                        <button
                            onClick={handleDownloadPDF}
                            disabled={generatingPdf}
                            className="p-2 rounded-xl text-[var(--on-surface)] hover:bg-[var(--surface-variant)] transition-all"
                            title="Share PDF"
                        >
                            {generatingPdf ? <RefreshCw size={18} className="animate-spin" /> : <Share size={18} />}
                        </button>
                    )}
                    {canEditVoucher && (
                        <button
                            onClick={() => navigate(`/edit-invoice/${voucherId}`)}
                            className="p-2 rounded-xl text-[var(--on-surface)] hover:bg-[var(--surface-variant)] transition-all"
                            title="Edit Invoice"
                        >
                            <Edit size={18} />
                        </button>
                    )}
                    {voucher.queueRow ? (
                        <DeletePendingInvoice compact row={voucher.queueRow}
                            onDeleted={() => navigate('/vouchers', {replace:true})} />
                    ) : canDeleteVoucher && (
                        <button
                            onClick={handleDelete}
                            className="p-2 rounded-xl text-rose-500 hover:bg-rose-500/10 transition-all"
                            title="Delete voucher (Tally se bhi)"
                        >
                            <Trash2 size={18} />
                        </button>
                    )}
                    {canSyncTally && (
                        <button
                            onClick={handleSyncToTally}
                            className="p-2 rounded-xl text-white bg-[var(--primary)] hover:bg-[var(--primary-hover)] shadow-sm transition-all"
                            title="Sync to Tally"
                        >
                            <Send size={18} />
                        </button>
                    )}
                </div>
            </HeaderPortal>

            {/* Local Sticky Header - Simplified with only Back Button */}
            <header className="sticky top-0 z-50 px-4 py-3 flex items-center justify-between bg-[var(--background)]/80 backdrop-blur-md border-b border-[var(--border)]/50">
                <button
                    onClick={() => navigate(-1)}
                    className="p-2 -ml-2 rounded-full active:bg-[var(--surface-variant)] text-[var(--on-surface)] transition-all"
                >
                    <ArrowLeft size={20} />
                </button>
                <div className="flex-1 px-4">
                    <p className="text-[10px] font-black uppercase tracking-[2px] text-[var(--text-muted)] truncate">
                        {voucher.voucher_type} #{voucher.voucher_number}
                    </p>
                </div>
            </header>

            <main className="px-5 space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500">

                {/* 1. Hero Amount Section - Centered & Bold */}
                <div className="text-center space-y-2 py-4">
                    <p className="text-[10px] font-extrabold uppercase tracking-[3px] text-[var(--text-muted)] opacity-60">Total Payable</p>
                    <h1 className="text-5xl md:text-6xl font-black text-[var(--on-surface)] tracking-tighter tabular-nums leading-none">
                        {formatCurrency(voucher.total_amount || voucher.grand_total || 0).replace('.00', '')}
                    </h1>
                    <div className="flex flex-wrap justify-center gap-2 pt-2">
                        <div className={`px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest border flex items-center gap-1.5 ${status === 'SYNCED' ? 'border-emerald-500/30 text-emerald-500 bg-emerald-500/5' : 'border-amber-500/30 text-amber-500 bg-amber-500/5'}`}>
                            <div className={`w-1.5 h-1.5 rounded-full ${status === 'SYNCED' ? 'bg-emerald-500' : 'bg-amber-500 animate-pulse'}`} />
                            {status === 'SYNCED' ? (hasTallyPushMarker(voucher.narration) ? 'Sent to Tally' : 'Synced') : 'Pending'}
                        </div>
                        {ext.isCancelled && (
                            <span className="px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest border border-rose-500/40 text-rose-500 bg-rose-500/10">Cancelled</span>
                        )}
                        {ext.isOptional && (
                            <span className="px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest border border-amber-500/40 text-amber-500 bg-amber-500/10">Optional</span>
                        )}
                        {ext.isPostDated && (
                            <span className="px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest border border-amber-500/40 text-amber-500 bg-amber-500/10">Post-Dated</span>
                        )}
                        {ext.statutory.isReverseCharge && (
                            <span className="px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest border border-indigo-500/40 text-indigo-400 bg-indigo-500/10">Reverse Charge (RCM)</span>
                        )}
                    </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-4">
                        <p className="text-[10px] font-black uppercase tracking-wider text-[var(--text-muted)] mb-1">Voucher Effect</p>
                        <p className={"text-sm font-black " + ((voucherEffect.net || 0) >= 0 ? 'text-emerald-500' : 'text-rose-500')}>
                            {(voucherEffect.net || 0) >= 0 ? 'Dr +' : 'Cr -'} {formatCurrency(voucherEffect.net || 0)}
                        </p>
                    </div>
                    <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-4">
                        <p className="text-[10px] font-black uppercase tracking-wider text-[var(--text-muted)] mb-1">Debit</p>
                        <p className="text-sm font-black text-emerald-500">{formatCurrency(voucherEffect.debit || 0)}</p>
                    </div>
                    <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-4">
                        <p className="text-[10px] font-black uppercase tracking-wider text-[var(--text-muted)] mb-1">Credit</p>
                        <p className="text-sm font-black text-rose-500">{formatCurrency(voucherEffect.credit || 0)}</p>
                    </div>
                </div>

                {voucher.context?.running_balance_after !== null && voucher.context?.running_balance_after !== undefined && (
                    <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-4">
                        <p className="text-[10px] font-black uppercase tracking-wider text-[var(--text-muted)] mb-1">Running Balance After This Voucher</p>
                        <p className={"text-lg font-black " + (Number(voucher.context.running_balance_after) >= 0 ? 'text-emerald-500' : 'text-rose-500')}>
                            {formatCurrency(voucher.context.running_balance_after)} {Number(voucher.context.running_balance_after) >= 0 ? 'Dr' : 'Cr'}
                        </p>
                    </div>
                )}

                {/* 2. Bill Context Card */}
                <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[32px] p-6 shadow-sm relative overflow-hidden group">
                    <div className="absolute top-0 right-0 p-6 opacity-5 group-hover:opacity-10 transition-opacity">
                        <Hash size={120} />
                    </div>

                    <div className="relative z-10 space-y-6">
                        <div>
                            <p className="text-[10px] font-black uppercase tracking-wider text-[var(--text-muted)] mb-1">Bill To</p>
                            <h3
                                className="text-2xl font-black text-[var(--on-surface)] leading-tight cursor-pointer hover:text-[var(--primary)] transition-colors"
                                onClick={() => voucher.party_ledger_id && navigate(`/ledgers/${voucher.party_ledger_id}`)}
                            >
                                {voucher.party_name}
                            </h3>
                            {ext.partyGstin && (
                                <p className="text-[10px] font-bold text-[var(--text-muted)] mt-1 uppercase tracking-wide">GSTIN: {ext.partyGstin}</p>
                            )}
                            {(ext.partyAddress || ext.partyState || ext.partyPincode) && (
                                <p className="text-xs text-[var(--text-muted)] mt-1 leading-relaxed flex items-start gap-1.5">
                                    <MapPin size={12} className="shrink-0 mt-0.5" />
                                    <span>{[ext.partyAddress, ext.partyState, ext.partyPincode].filter(Boolean).join(', ')}</span>
                                </p>
                            )}
                        </div>

                        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                            <div className="space-y-1">
                                <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">Invoice No</p>
                                <p className="text-sm font-black text-[var(--on-surface)]">#{voucher.voucher_number}</p>
                            </div>
                            <div className="space-y-1">
                                <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">Date</p>
                                <p className="text-sm font-black text-[var(--on-surface)]">{format(new Date(voucher.voucher_date), 'dd MMM, yyyy')}</p>
                            </div>
                            {ext.referenceNumber && (
                                <div className="space-y-1">
                                    <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">Reference No</p>
                                    <p className="text-sm font-black text-[var(--on-surface)]">
                                        {ext.referenceNumber}{ext.referenceDate ? ` (${formatShortDate(ext.referenceDate)})` : ''}
                                    </p>
                                </div>
                            )}
                            {ext.placeOfSupply && (
                                <div className="space-y-1">
                                    <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">Place of Supply</p>
                                    <p className="text-sm font-black text-[var(--on-surface)]">{ext.placeOfSupply}</p>
                                </div>
                            )}
                            {ext.distinctEffectiveDate && (
                                <div className="space-y-1">
                                    <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">Effective Date</p>
                                    <p className="text-sm font-black text-[var(--on-surface)]">{formatShortDate(ext.distinctEffectiveDate)}</p>
                                </div>
                            )}
                            {ext.hasOriginalInvoice && (
                                <div className="space-y-1">
                                    <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">Original Invoice</p>
                                    <p className="text-sm font-black text-[var(--on-surface)]">
                                        {ext.originalInvoice.number}{ext.originalInvoice.date ? ` (${formatShortDate(ext.originalInvoice.date)})` : ''}
                                    </p>
                                </div>
                            )}
                            {ext.originalInvoice.reason && (
                                <div className="space-y-1">
                                    <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">Reason for Issue</p>
                                    <p className="text-sm font-black text-[var(--on-surface)]">{ext.originalInvoice.reason}</p>
                                </div>
                            )}
                        </div>

                        {/* Company Bank Details (If visible/available) */}
                        {(selectedCompany.bank_name || selectedCompany.account_number) && (
                            <div className="pt-4 border-t border-[var(--border)]/50">
                                <p className="text-[10px] font-black uppercase tracking-wider text-[var(--text-muted)] mb-1">Pay To</p>
                                {selectedCompany.bank_name && <p className="text-xs font-bold text-[var(--on-surface)]">{selectedCompany.bank_name}</p>}
                                {(selectedCompany.account_number || selectedCompany.ifsc_code) && (
                                    <p className="text-[10px] text-[var(--text-muted)] uppercase tracking-wide">
                                        {[selectedCompany.account_number ? `A/C: ${selectedCompany.account_number}` : '', selectedCompany.ifsc_code ? `IFSC: ${selectedCompany.ifsc_code}` : ''].filter(Boolean).join(' • ')}
                                    </p>
                                )}
                            </div>
                        )}
                    </div>
                </div>

                {/* 2b. e-Invoice IRN & QR Card (only when synced) */}
                {ext.hasEInvoice && (
                    <div className="bg-[var(--surface)] border border-emerald-500/30 rounded-[24px] p-5 shadow-sm">
                        <div className="flex items-center justify-between mb-3">
                            <div className="flex items-center gap-2">
                                <ShieldCheck size={16} className={ext.eInvoice.cancelled ? 'text-rose-500' : 'text-emerald-500'} />
                                <h4 className="text-xs font-black uppercase tracking-widest text-[var(--on-surface)]">
                                    GST e-Invoice {ext.eInvoice.cancelled ? '(Cancelled)' : 'Details'}
                                </h4>
                            </div>
                            {ext.eInvoice.irpSource && (
                                <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-500">
                                    {ext.eInvoice.irpSource}
                                </span>
                            )}
                        </div>
                        <div className="flex flex-col sm:flex-row gap-4 items-start justify-between">
                            <div className="space-y-2 text-xs flex-1 min-w-0">
                                {ext.eInvoice.irn && (
                                    <div>
                                        <span className="text-[10px] font-bold uppercase text-[var(--text-muted)] block">IRN</span>
                                        <span className="font-mono text-[11px] font-bold text-[var(--on-surface)] break-all">{ext.eInvoice.irn}</span>
                                    </div>
                                )}
                                <div className="flex flex-wrap gap-x-6 gap-y-2">
                                    {ext.eInvoice.ackNo && (
                                        <div>
                                            <span className="text-[10px] font-bold uppercase text-[var(--text-muted)] block">Ack No</span>
                                            <span className="font-mono font-bold text-[var(--on-surface)]">{ext.eInvoice.ackNo}</span>
                                        </div>
                                    )}
                                    {ext.eInvoice.ackDate && (
                                        <div>
                                            <span className="text-[10px] font-bold uppercase text-[var(--text-muted)] block">Ack Date</span>
                                            <span className="font-bold text-[var(--on-surface)]">{formatShortDate(ext.eInvoice.ackDate)}</span>
                                        </div>
                                    )}
                                </div>
                                {ext.eInvoice.cancelReason && (
                                    <p className="text-[11px] text-rose-500 font-semibold">Cancel Reason: {ext.eInvoice.cancelReason}</p>
                                )}
                            </div>
                            {eInvoiceQrUrl && (
                                <div className="bg-white p-2 rounded-xl border border-slate-200 shrink-0">
                                    <img src={eInvoiceQrUrl} alt="e-Invoice IRN QR" className="w-24 h-24 object-contain" />
                                </div>
                            )}
                        </div>
                    </div>
                )}

                {/* 2c. Consignee, Dispatch, Order, Export/Statutory, Bank & E-Way Bill Cards (only populated blocks render) */}
                {(ext.hasConsignee || ext.hasDispatch || ext.hasOrder || ext.hasEwayBill || ext.hasExportImport || ext.hasBankAllocations) && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {ext.hasConsignee && (
                            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-4 space-y-1.5">
                                <p className="text-[10px] font-black uppercase tracking-wider text-[var(--text-muted)]">Consignee (Ship To)</p>
                                {ext.consignee.name && <p className="text-sm font-black text-[var(--on-surface)]">{ext.consignee.name}</p>}
                                {ext.consignee.address && <p className="text-xs text-[var(--text-muted)] whitespace-pre-line">{ext.consignee.address}</p>}
                                {(ext.consignee.state || ext.consignee.pincode || ext.consignee.country) && (
                                    <p className="text-xs text-[var(--text-muted)]">{[ext.consignee.state, ext.consignee.pincode, ext.consignee.country].filter(Boolean).join(', ')}</p>
                                )}
                                {ext.consignee.gstin && <p className="text-[11px] font-mono font-bold text-[var(--on-surface)]">GSTIN: {ext.consignee.gstin}</p>}
                            </div>
                        )}

                        {ext.hasDispatch && (
                            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-4 space-y-1.5">
                                <p className="text-[10px] font-black uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-1.5">
                                    <Truck size={12} /> Dispatch & Transport
                                </p>
                                <div className="grid grid-cols-2 gap-2 text-xs">
                                    {ext.dispatch.deliveryNote && <div><span className="text-[10px] text-[var(--text-muted)] block">Delivery Note</span><span className="font-bold text-[var(--on-surface)]">{ext.dispatch.deliveryNote}{ext.dispatch.deliveryNoteDate ? ` (${formatShortDate(ext.dispatch.deliveryNoteDate)})` : ''}</span></div>}
                                    {ext.dispatch.dispatchDocNo && <div><span className="text-[10px] text-[var(--text-muted)] block">Dispatch Doc</span><span className="font-bold text-[var(--on-surface)]">{ext.dispatch.dispatchDocNo}</span></div>}
                                    {ext.dispatch.dispatchThrough && <div><span className="text-[10px] text-[var(--text-muted)] block">Dispatch Through</span><span className="font-bold text-[var(--on-surface)]">{ext.dispatch.dispatchThrough}</span></div>}
                                    {ext.dispatch.destination && <div><span className="text-[10px] text-[var(--text-muted)] block">Destination</span><span className="font-bold text-[var(--on-surface)]">{ext.dispatch.destination}</span></div>}
                                    {ext.dispatch.carrierName && <div><span className="text-[10px] text-[var(--text-muted)] block">Carrier</span><span className="font-bold text-[var(--on-surface)]">{ext.dispatch.carrierName}</span></div>}
                                    {ext.dispatch.lrNumber && <div><span className="text-[10px] text-[var(--text-muted)] block">LR / RR No</span><span className="font-bold text-[var(--on-surface)]">{ext.dispatch.lrNumber}{ext.dispatch.lrDate ? ` (${formatShortDate(ext.dispatch.lrDate)})` : ''}</span></div>}
                                    {ext.dispatch.vehicleNumber && <div><span className="text-[10px] text-[var(--text-muted)] block">Vehicle No</span><span className="font-mono font-bold text-[var(--on-surface)]">{ext.dispatch.vehicleNumber}</span></div>}
                                    {ext.dispatch.dispatchFrom && <div className="col-span-2"><span className="text-[10px] text-[var(--text-muted)] block">Dispatch From</span><span className="font-bold text-[var(--on-surface)]">{ext.dispatch.dispatchFrom}</span></div>}
                                </div>
                            </div>
                        )}

                        {ext.hasEwayBill && (
                            <div className="bg-[var(--surface)] border border-blue-500/30 rounded-2xl p-4 space-y-1.5">
                                <p className="text-[10px] font-black uppercase tracking-wider text-blue-400">E-Way Bill Details</p>
                                <div className="grid grid-cols-2 gap-2 text-xs">
                                    {ext.ewayBill.billNumber && <div><span className="text-[10px] text-[var(--text-muted)] block">EWB No</span><span className="font-mono font-bold text-[var(--on-surface)]">{ext.ewayBill.billNumber}</span></div>}
                                    {ext.ewayBill.billDate && <div><span className="text-[10px] text-[var(--text-muted)] block">EWB Date</span><span className="font-bold text-[var(--on-surface)]">{formatShortDate(ext.ewayBill.billDate)}</span></div>}
                                    {ext.ewayBill.docNo && <div><span className="text-[10px] text-[var(--text-muted)] block">Transport Doc No.</span><span className="font-bold text-[var(--on-surface)]">{ext.ewayBill.docNo}</span></div>}
                                    {ext.ewayBill.docDate && <div><span className="text-[10px] text-[var(--text-muted)] block">Transport Doc Date</span><span className="font-bold text-[var(--on-surface)]">{formatShortDate(ext.ewayBill.docDate)}</span></div>}
                                    {ext.ewayBill.distanceKm && <div><span className="text-[10px] text-[var(--text-muted)] block">Distance</span><span className="font-bold text-[var(--on-surface)]">{ext.ewayBill.distanceKm} km</span></div>}
                                    {ext.ewayBill.transportMode && <div><span className="text-[10px] text-[var(--text-muted)] block">Mode</span><span className="font-bold text-[var(--on-surface)]">{ext.ewayBill.transportMode}</span></div>}
                                    {ext.ewayBill.transporterName && <div><span className="text-[10px] text-[var(--text-muted)] block">Transporter</span><span className="font-bold text-[var(--on-surface)]">{ext.ewayBill.transporterName}</span></div>}
                                    {ext.ewayBill.transporterId && <div><span className="text-[10px] text-[var(--text-muted)] block">Transporter ID</span><span className="font-mono font-bold text-[var(--on-surface)]">{ext.ewayBill.transporterId}</span></div>}
                                    {ext.ewayBill.vehicleNumber && <div><span className="text-[10px] text-[var(--text-muted)] block">Vehicle No</span><span className="font-mono font-bold text-[var(--on-surface)]">{ext.ewayBill.vehicleNumber}</span></div>}
                                    {[
                                        ['Document type', ext.ewayBill.docType],
                                        ['Sub type', ext.ewayBill.subType],
                                        ['Vehicle type', ext.ewayBill.vehicleType],
                                        ['Dispatch from', [ext.ewayBill.consignorPlace, ext.ewayBill.consignorPincode].filter(Boolean).join(' · ')],
                                        ['Delivery to', [ext.ewayBill.consigneePlace, ext.ewayBill.consigneePincode].filter(Boolean).join(' · ')],
                                    ].map(([label, value]) => value && (
                                        <div key={label}>
                                            <span className="text-[10px] text-[var(--text-muted)] block">{label}</span>
                                            <span className="font-bold break-words text-[var(--on-surface)]">{value}</span>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}

                        {ext.hasOrder && (
                            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-4 space-y-1.5">
                                <p className="text-[10px] font-black uppercase tracking-wider text-[var(--text-muted)]">Order & Terms</p>
                                <div className="grid grid-cols-2 gap-2 text-xs">
                                    {ext.order.buyersOrderNumber && <div><span className="text-[10px] text-[var(--text-muted)] block">Buyer's Order No</span><span className="font-bold text-[var(--on-surface)]">{ext.order.buyersOrderNumber}{ext.order.buyersOrderDate ? ` (${formatShortDate(ext.order.buyersOrderDate)})` : ''}</span></div>}
                                    {ext.order.paymentTerms && <div><span className="text-[10px] text-[var(--text-muted)] block">Mode / Payment Terms</span><span className="font-bold text-[var(--on-surface)]">{ext.order.paymentTerms}</span></div>}
                                    {ext.order.otherReferences && <div><span className="text-[10px] text-[var(--text-muted)] block">Other References</span><span className="font-bold text-[var(--on-surface)]">{ext.order.otherReferences}</span></div>}
                                    {ext.order.termsOfDelivery && <div className="col-span-2"><span className="text-[10px] text-[var(--text-muted)] block">Terms of Delivery</span><span className="font-medium text-[var(--on-surface)]">{ext.order.termsOfDelivery}</span></div>}
                                </div>
                            </div>
                        )}

                        {ext.hasExportImport && (
                            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-4 space-y-1.5">
                                <p className="text-[10px] font-black uppercase tracking-wider text-[var(--text-muted)]">Export / Import & GST Statutory</p>
                                <div className="grid grid-cols-2 gap-2 text-xs">
                                    {ext.statutory.gstSupplyType && <div><span className="text-[10px] text-[var(--text-muted)] block">Supply Type</span><span className="font-bold text-[var(--on-surface)]">{ext.statutory.gstSupplyType}</span></div>}
                                    {ext.statutory.isReverseCharge && <div><span className="text-[10px] text-[var(--text-muted)] block">Reverse Charge</span><span className="font-bold text-indigo-400">Applicable</span></div>}
                                    {ext.statutory.ecommerceGstin && <div><span className="text-[10px] text-[var(--text-muted)] block">E-Commerce GSTIN</span><span className="font-mono font-bold text-[var(--on-surface)]">{ext.statutory.ecommerceGstin}</span></div>}
                                    {ext.statutory.shippingBillNo && <div><span className="text-[10px] text-[var(--text-muted)] block">Shipping Bill No</span><span className="font-bold text-[var(--on-surface)]">{ext.statutory.shippingBillNo}{ext.statutory.shippingBillDate ? ` (${formatShortDate(ext.statutory.shippingBillDate)})` : ''}</span></div>}
                                    {ext.statutory.portCode && <div><span className="text-[10px] text-[var(--text-muted)] block">Port Code</span><span className="font-mono font-bold text-[var(--on-surface)]">{ext.statutory.portCode}</span></div>}
                                    {(ext.statutory.lutNumber || ext.statutory.bondNumber) && (
                                        <div><span className="text-[10px] text-[var(--text-muted)] block">LUT / Bond No</span><span className="font-bold text-[var(--on-surface)]">{[ext.statutory.lutNumber, ext.statutory.bondNumber].filter(Boolean).join(' / ')}{ext.statutory.lutExpiryDate ? ` (till ${formatShortDate(ext.statutory.lutExpiryDate)})` : ''}</span></div>
                                    )}
                                    {ext.statutory.billOfEntryNo && <div><span className="text-[10px] text-[var(--text-muted)] block">Bill of Entry No</span><span className="font-bold text-[var(--on-surface)]">{ext.statutory.billOfEntryNo}{ext.statutory.billOfEntryDate ? ` (${formatShortDate(ext.statutory.billOfEntryDate)})` : ''}</span></div>}
                                </div>
                            </div>
                        )}

                        {ext.hasBankAllocations && (
                            <div className="bg-[var(--surface)] border border-emerald-500/30 rounded-2xl p-4 space-y-2 md:col-span-2">
                                <p className="text-[10px] font-black uppercase tracking-wider text-emerald-500">Bank / Instrument Details</p>
                                <div className="space-y-2">
                                    {ext.bankAllocations.map((b: any, idx: number) => (
                                        <div key={idx} className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs bg-[var(--surface-variant)]/40 rounded-xl p-2.5">
                                            {b.transaction_type && <div><span className="text-[10px] text-[var(--text-muted)] block">Mode</span><span className="font-bold text-[var(--on-surface)]">{b.transaction_type}</span></div>}
                                            {b.instrument_number && <div><span className="text-[10px] text-[var(--text-muted)] block">Instrument No</span><span className="font-mono font-bold text-[var(--on-surface)]">{b.instrument_number}</span></div>}
                                            {b.instrument_date && <div><span className="text-[10px] text-[var(--text-muted)] block">Date</span><span className="font-bold text-[var(--on-surface)]">{formatShortDate(b.instrument_date)}</span></div>}
                                            {b.bank_name && <div><span className="text-[10px] text-[var(--text-muted)] block">Bank</span><span className="font-bold text-[var(--on-surface)]">{b.bank_name}</span></div>}
                                            {b.payment_favouring && <div><span className="text-[10px] text-[var(--text-muted)] block">Favouring</span><span className="font-bold text-[var(--on-surface)]">{b.payment_favouring}</span></div>}
                                            {b.ifsc_code && <div><span className="text-[10px] text-[var(--text-muted)] block">IFSC</span><span className="font-mono font-bold text-[var(--on-surface)]">{b.ifsc_code}</span></div>}
                                            {b.account_number && <div><span className="text-[10px] text-[var(--text-muted)] block">Account No</span><span className="font-mono font-bold text-[var(--on-surface)]">{b.account_number}</span></div>}
                                            {Number(b.amount) > 0 && <div><span className="text-[10px] text-[var(--text-muted)] block">Amount</span><span className="font-bold text-[var(--on-surface)]">{formatCurrency(Number(b.amount))}</span></div>}
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>
                )}

                {/* 3. Items List - Minimal Cards */}
                <div className="space-y-4">
                    <div className="flex items-center justify-between px-2">
                        <h4 className="text-xs font-black uppercase tracking-widest text-[var(--text-muted)]">Items Included ({items.length})</h4>
                    </div>

                    <div className="space-y-3">
                        {items.length === 0 ? (
                            <div className="py-12 text-center border-2 border-dashed border-[var(--border)] rounded-[24px] px-5">
                                <Package size={32} className="mx-auto text-[var(--text-muted)] opacity-20 mb-3" />
                                <p className="text-[10px] font-black uppercase tracking-widest text-[var(--text-muted)]">No Items Found</p>
                                {accountingVoucherWithoutItems && (
                                    <p className="mt-3 text-[11px] leading-5 text-[var(--text-muted)] max-w-xs mx-auto">
                                        This voucher is currently synced as an accounting voucher. Item lines were not available in the saved source payload.
                                    </p>
                                )}
                            </div>
                        ) : (
                            items.map((item: any, idx: number) => {
                                const meta = extractItemMeta(item);
                                const itemDesc = meta.description;
                                const hasHsn = item.hsn_code && item.hsn_code !== '-';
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
                                    <div
                                        key={idx}
                                        className="bg-[var(--surface)] border border-[var(--border)] rounded-[24px] p-5 active:scale-[0.98] transition-transform flex justify-between items-start gap-4"
                                    >
                                        <div className="space-y-1.5 flex-1">
                                            <p
                                                className="text-sm font-bold text-[var(--on-surface)] leading-snug cursor-pointer hover:text-[var(--primary)] transition-colors"
                                                onClick={() => item.stock_item_id && navigate(`/stock/${item.stock_item_id}`)}
                                            >
                                                {item.stock_item_name || item.name}
                                            </p>
                                            {itemDesc && (
                                                <p className="text-xs text-[var(--text-muted)] whitespace-pre-line">{itemDesc}</p>
                                            )}
                                            {subChips.length > 0 && (
                                                <p className="text-[10px] text-[var(--text-muted)] font-medium">{subChips.join(' • ')}</p>
                                            )}
                                            <div className="flex flex-wrap items-center gap-2">
                                                {Number(item.quantity) > 0 && (
                                                    <div className="bg-[var(--surface-variant)] px-2.5 py-1 rounded-lg text-[10px] font-bold text-[var(--on-surface)]">
                                                        {item.quantity} {item.unit}
                                                    </div>
                                                )}
                                                {Number(item.rate) > 0 && (
                                                    <span className="text-[10px] text-[var(--text-muted)] font-medium">@ {formatCurrency(item.rate)}</span>
                                                )}
                                                {item.gst_rate > 0 && <span className="text-[9px] font-black text-amber-500 uppercase">GST {item.gst_rate}%</span>}
                                                {meta.cessRate && <span className="text-[9px] font-black text-purple-400 uppercase">Cess {meta.cessRate}%</span>}
                                                {hasHsn && <span className="text-[9px] font-black text-[var(--text-muted)] uppercase">HSN {item.hsn_code}</span>}
                                            </div>
                                        </div>
                                        <div className="text-right">
                                            <p className="text-sm font-black text-[var(--on-surface)]">
                                                {formatCurrency(item.amount || (item.quantity * item.rate))}
                                            </p>
                                            {item.discount > 0 && (
                                                <p className="text-[9px] font-bold text-emerald-500 mt-1">Disc -{item.discount}%</p>
                                            )}
                                        </div>
                                    </div>
                                );
                            })
                        )}
                    </div>
                </div>

                {/* 3b. Bill-by-Bill References (only when present) */}
                {ext.billAllocations.length > 0 && (
                    <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-4 space-y-2">
                        <p className="text-[10px] font-black uppercase tracking-wider text-[var(--text-muted)]">Bill-by-Bill References</p>
                        <div className="flex flex-wrap gap-2">
                            {ext.billAllocations.map((b: any, i: number) => (
                                <span key={i} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--surface-variant)] text-[11px] font-semibold text-[var(--on-surface)]">
                                    <span>{b.bill_name || b.bill_type}</span>
                                    {b.bill_type && <span className="text-[var(--text-muted)]">({b.bill_type})</span>}
                                    {b.credit_period && <span className="text-[var(--text-muted)]">[{b.credit_period}]</span>}
                                    {Number(b.amount) > 0 && <span className="font-mono font-bold">{formatCurrency(Number(b.amount))}</span>}
                                </span>
                            ))}
                        </div>
                    </div>
                )}

                {/* 3c. Cost Centre Allocations (only when present) */}
                {ext.hasCostCentres && (
                    <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-4 space-y-2">
                        <p className="text-[10px] font-black uppercase tracking-wider text-[var(--text-muted)]">Cost Centre Allocations</p>
                        <div className="flex flex-wrap gap-2">
                            {ext.costCentreAllocations.map((c: any, i: number) => (
                                <span key={i} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--surface-variant)] text-[11px] font-semibold text-[var(--on-surface)]">
                                    <span>{c.category ? `${c.category} / ` : ''}{c.cost_centre}</span>
                                    {c.ledger_name && <span className="text-[var(--text-muted)]">({c.ledger_name})</span>}
                                    {Number(c.amount) > 0 && <span className="font-mono font-bold">{formatCurrency(Number(c.amount))}</span>}
                                </span>
                            ))}
                        </div>
                    </div>
                )}

                {/* 4. Notes Section */}
                <VoucherEditHistory companyId={selectedCompany?.id} voucherId={voucher.id} voucherGuid={voucher.guid || voucher.tally_guid} />
                {voucher.narration && (
                    <div className="px-2">
                        <div className="bg-[var(--surface-variant)]/30 rounded-2xl p-5 border border-[var(--border)]">
                            <div className="flex items-center gap-2 mb-2 text-[var(--text-muted)]">
                                <Info size={12} />
                                <p className="text-[10px] font-black uppercase tracking-widest">Notes</p>
                            </div>
                            <p className="text-xs font-medium text-[var(--on-surface)] italic leading-relaxed opacity-80">"{voucher.narration}"</p>
                        </div>
                    </div>
                )}
            </main>


            {/* Sync Overlay Logic */}
            {canSyncTally && (
                <motion.button
                    initial={{ scale: 0.8, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    onClick={handleSyncToTally}
                    className="fixed bottom-24 right-6 w-12 h-12 bg-[var(--primary)] text-white rounded-full shadow-xl shadow-[var(--primary)]/30 flex items-center justify-center z-30"
                >
                    <Send size={20} />
                </motion.button>
            )}
        </div>
    );
}






