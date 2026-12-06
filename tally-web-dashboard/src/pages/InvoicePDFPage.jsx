import { useState, useEffect, useRef, useMemo } from 'react';
import { VoucherEditHistory } from '@/components/vouchers/VoucherEditHistory';
import { TallyPushBadge } from '@/components/vouchers/TallyPushBadge';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../lib/insforge';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { HeaderPortal } from '../components/layout/HeaderPortal';
import { shareVoucherOnWhatsApp, formatFullWhatsAppMessage } from '../lib/whatsappInvoice';
import { Capacitor } from '@capacitor/core';
import toast from 'react-hot-toast';
import { removeMirroredStockEntries } from '../lib/invoiceStockEntries';
import { masterNameKey, resolveHsn, summaryHsn } from '../lib/invoiceMasterFields.mjs';
import { invoiceAdjustments } from '../lib/invoiceAdjustments.mjs';
import {
    ArrowLeft, Edit, Trash2, MoreVertical, Pencil, MessageCircle, Share2, Download, Printer, Share, Settings2, X, Check
} from 'lucide-react';
import '../styles/Material3.css';
import './InvoicePreview.css';
import { InvoiceStyledDocument, renderStyledInvoicePDF, addSyncoraPDFFooter } from './InvoiceStyledDocument';
import { extractVoucherExtendedDetails, buildInvoiceMetaPairs, extractItemMeta, formatItemSubLine, formatShortDate } from '../lib/tallyDetails.mjs';
import { generateQrDataUrl, useQrDataUrl } from '../lib/qrCodeDataUrl';
import { INVOICE_STYLES, resolveInvoiceStyleId, getInvoiceTheme } from '../lib/invoiceThemes.mjs';

const toNumber = (value) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
};

const absNumber = (value) => Math.abs(toNumber(value));

const round2 = (value) => Math.round((value + Number.EPSILON) * 100) / 100;

const parseStateCodeFromGstin = (gstin) => {
    const text = String(gstin || '').trim().toUpperCase();
    const match = text.match(/^(\d{2})/);
    return match ? match[1] : '';
};

const normalizeStateKey = (value) => String(value || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');

const isTrueish = (value) => (
    value === true
    || value === 1
    || value === '1'
    || String(value || '').trim().toLowerCase() === 'true'
);

const areDifferentStates = (companyState, partyState, companyGstin, partyGstin) => {
    const companyStateCode = parseStateCodeFromGstin(companyGstin);
    const partyStateCode = parseStateCodeFromGstin(partyGstin);

    if (companyStateCode && partyStateCode) {
        return companyStateCode !== partyStateCode;
    }

    const normalizedCompanyState = normalizeStateKey(companyState);
    const normalizedPartyState = normalizeStateKey(partyState);

    if (normalizedCompanyState && normalizedPartyState) {
        return normalizedCompanyState !== normalizedPartyState;
    }

    return false;
};

const queryErrorText = (error) => `${error?.message || ''} ${error?.details || ''} ${error?.hint || ''}`.toLowerCase();

const isMissingColumnError = (error, table, column) => {
    const text = queryErrorText(error);
    return (
        String(error?.code || '') === '42703'
        || text.includes(`column ${table}.${column}`)
        || text.includes(`'${column}' column`)
    );
};

const withOptionalLedgerState = async (buildQuery, ...fieldAttempts) => {
    const attempts = ['*', ...fieldAttempts.filter(Boolean)];
    let lastResult = null;

    for (const fields of attempts) {
        const result = await buildQuery(fields);
        lastResult = result;

        if (!result?.error) {
            if (result?.data) {
                if (Array.isArray(result.data)) {
                    result.data = result.data.map((row) => ({ ...row, state: row?.state || '' }));
                } else if (typeof result.data === 'object') {
                    result.data = { ...result.data, state: result.data?.state || '' };
                }
            }
            return result;
        }

        const missingAnyOptionalLedgerField = ['state', 'gstin', 'address', 'email', 'phone']
            .some((column) => isMissingColumnError(result.error, 'ledgers', column));

        if (!missingAnyOptionalLedgerField) {
            return result;
        }
    }

    return lastResult;
};

const buildInvoiceSeed = (voucherData) => {
    if (!voucherData) return null;

    const netAmount = absNumber(voucherData.net_amount ?? voucherData.grand_total ?? voucherData.total_amount);

    return {
        ...voucherData,
        invoice_number: voucherData.invoice_number || voucherData.voucher_number || '---',
        invoice_date: voucherData.invoice_date || voucherData.voucher_date || voucherData.date,
        party_ledger_name: voucherData.party_ledger_name || voucherData.party_name || voucherData.customerName || 'Unknown party',
        net_amount: netAmount,
        taxable_amount: absNumber(voucherData.taxable_amount ?? voucherData.total_amount ?? voucherData.grand_total),
        voucher_type: voucherData.voucher_type || voucherData.transaction_type || 'Sales'
    };
};

const isSalesVoucherType = (value) => {
    const type = String(value || '').trim().toLowerCase();
    return type === 'sales' || type === 'sales invoice';
};

export default function InvoicePDFPage() {
    const { id } = useParams();
    const navigate = useNavigate();
    const location = useLocation();
    const { selectedCompany } = useAuth();
    const printRef = useRef();
    const navigationVoucher = location.state?.voucher || null;
    const backTarget = location.state?.from || (isSalesVoucherType(navigationVoucher?.voucher_type || navigationVoucher?.transaction_type) ? '/sales' : '/vouchers');

    const [invoice, setInvoice] = useState(() => buildInvoiceSeed(navigationVoucher));
    const [companyInfo, setCompanyInfo] = useState(() => selectedCompany || null);
    const [items, setItems] = useState([]);
    const [ledgerLineEntries, setLedgerLineEntries] = useState([]);
    const [loading, setLoading] = useState(!navigationVoucher);
    const [template, setTemplate] = useState('classic');
    const [templateSettingsOpen, setTemplateSettingsOpen] = useState(false);
    const [actionsOpen, setActionsOpen] = useState(false);
    const activeTemplate = getInvoiceTheme(template);
    const [upiId, setUpiId] = useState('');
    const [scale, setScale] = useState(1);
    const [isMobile, setIsMobile] = useState(false);

    useEffect(() => {
        const handleResize = () => {
            if (typeof window !== 'undefined') {
                const mobile = window.innerWidth < 768;
                setIsMobile(mobile);
                if (mobile) {
                    setScale(1);
                } else {
                    const sidebarWidth = 240;
                    const padding = 48;
                    const availableWidth = window.innerWidth - sidebarWidth - padding;
                    const s = Math.min(availableWidth / (210 * 3.7795), 1.15);
                    setScale(s);
                }
            }
        };
        handleResize();
        window.addEventListener('resize', handleResize);
        return () => window.removeEventListener('resize', handleResize);
    }, []);

    useEffect(() => {
        if (id && selectedCompany?.id) {
            loadInvoice();
            const savedTemplate = localStorage.getItem(`syncora_invoice_style_${selectedCompany.id}`);
            setTemplate(resolveInvoiceStyleId(savedTemplate));
            const savedUpi = localStorage.getItem(`upi_${selectedCompany.id}`);
            if (savedUpi) setUpiId(savedUpi);
        }
    }, [id, selectedCompany?.id]);

    useEffect(() => {
        const seededInvoice = buildInvoiceSeed(navigationVoucher);
        if (seededInvoice) {
            setInvoice((current) => current || seededInvoice);
        }
    }, [id, navigationVoucher]);

    const loadInvoice = async () => {
        setLoading((current) => current || !invoice);
        try {
            const decodedId = decodeURIComponent(id || '');
            const navigationIds = [navigationVoucher?.id, navigationVoucher?.voucher_id].filter(Boolean).map(String);
            let voucherData = navigationIds.includes(decodedId) ? navigationVoucher : null;

            const { data: primaryVoucher } = await supabase
                .from('vouchers')
                .select('*')
                .eq('id', decodedId)
                .maybeSingle();

            if (primaryVoucher) {
                voucherData = { ...(voucherData || {}), ...primaryVoucher };
            }

            if (!voucherData) {
                const { data: fallback } = await supabase
                    .from('vouchers')
                    .select('*')
                    .eq('voucher_id', decodedId)
                    .maybeSingle();
                voucherData = fallback;
            }

            if (voucherData) {
                setInvoice((current) => current || buildInvoiceSeed(voucherData));

                const baseCompanyInfo = { ...(selectedCompany || {}) };
                const companyName = baseCompanyInfo?.name || voucherData.company_name || '';
                const partyQuery = voucherData.party_ledger_id
                    ? withOptionalLedgerState(
                        (fields) => supabase
                            .from('ledgers')
                            .select(fields)
                            .eq('id', voucherData.party_ledger_id)
                            .eq('company_id', voucherData.company_id)
                            .maybeSingle(),
                        'id, address, gstin, state, pincode, country, email, phone, tally_party_details',
                        'id, address, gstin, email, phone'
                    )
                    : voucherData.party_name
                        ? withOptionalLedgerState(
                            (fields) => supabase
                                .from('ledgers')
                                .select(fields)
                                .eq('company_id', voucherData.company_id)
                                .ilike('name', voucherData.party_name.trim())
                                .maybeSingle(),
                            'id, address, gstin, state, pincode, country, email, phone, tally_party_details',
                            'id, address, gstin, email, phone'
                        )
                        : Promise.resolve({ data: null });

                const [
                    companyResult,
                    partyResult,
                    companyLedgerResult,
                    bankResult
                ] = await Promise.all([
                    supabase
                        .from('companies')
                        .select('*')
                        .eq('id', voucherData.company_id)
                        .maybeSingle(),
                    partyQuery,
                    withOptionalLedgerState(
                        (fields) => supabase
                            .from('ledgers')
                            .select(fields)
                            .eq('company_id', voucherData.company_id)
                            .ilike('name', companyName)
                            .maybeSingle(),
                        'gstin, address, email, phone, state',
                        'gstin, address, email, phone'
                    ),
                    supabase
                        .from('ledgers')
                        .select('name, address')
                        .eq('company_id', voucherData.company_id)
                        .or('parent.eq.Bank Accounts,parent_group.eq.Bank Accounts')
                        .limit(1)
                        .maybeSingle()
                ]);

                const companyData = companyResult.data;
                let partyDetails = partyResult.data || {};
                const partyName = voucherData.party_name || voucherData.party_ledger_name || '';
                if (!partyDetails.gstin && partyName) {
                    const { data: candidates, error } = await supabase.from('ledgers').select('*')
                        .eq('company_id', voucherData.company_id).eq('is_deleted', false)
                        .ilike('name', partyName.trim().replace(/[\\%_]/g, '\\$&')).limit(20);
                    if (error) throw error;
                    const exact = (candidates || []).filter(l => masterNameKey(l.name) === masterNameKey(partyName));
                    const matched = exact.find(l => String(l.gstin || '').trim()) || exact[0];
                    if (matched) partyDetails = { ...partyDetails, ...matched };
                }
                const cLedger = companyLedgerResult.data;
                const bLedger = bankResult.data;
                let resolvedCompanyInfo = companyData
                    ? {
                        ...baseCompanyInfo,
                        ...Object.fromEntries(
                            Object.entries(companyData).filter(([_, v]) => v != null && v !== '')
                        )
                    }
                    : baseCompanyInfo;

                if (cLedger) {
                    resolvedCompanyInfo = {
                        ...resolvedCompanyInfo,
                        gstin: resolvedCompanyInfo?.gstin || cLedger.gstin,
                        address: resolvedCompanyInfo?.address || cLedger.address,
                        email: resolvedCompanyInfo?.email || cLedger.email,
                        phone: resolvedCompanyInfo?.phone || cLedger.phone,
                        state: resolvedCompanyInfo?.state || cLedger.state
                    };
                }

                if (bLedger) {
                    resolvedCompanyInfo = {
                        ...resolvedCompanyInfo,
                        bank_name: resolvedCompanyInfo?.bank_name || bLedger.name,
                        bank_account: resolvedCompanyInfo?.bank_account || (bLedger.address?.match(/\d{10,}/)?.[0] || '')
                    };
                }

                setCompanyInfo(resolvedCompanyInfo);

                // Fetch ledger entries to get GST amounts (CGST, SGST, IGST are posted as ledgers in Tally)
                const voucherLookupIds = Array.from(new Set([voucherData.id, voucherData.voucher_id, decodedId].filter(Boolean)));

                // Fetch stock entries, ledger entries, and stock items in PARALLEL
                const loadStockMasters = async () => {
                    const rows = [];
                    for (let start = 0; ; start += 1000) {
                        const { data, error } = await supabase.from('stock_items')
                            .select('id, name, hsn_code, unit, gst_rate').eq('company_id', voucherData.company_id)
                            .order('id').range(start, start + 999);
                        if (error) throw error;
                        rows.push(...(data || []));
                        if (!data || data.length < 1000) return { data: rows };
                    }
                };
                const [stockResult, ledgerResult, stockItemsResult] = await Promise.all([
                    supabase.from('voucher_stock_entries').select('*').eq('is_deleted', false).in('voucher_id', voucherLookupIds),
                    supabase.from('voucher_ledger_entries').select('*').eq('is_deleted', false).in('voucher_id', voucherLookupIds),
                    loadStockMasters()
                ]);

                const stockEntries = stockResult.data;
                const ledgerEntries = ledgerResult.data;
                const stockItems = stockItemsResult.data;
                setLedgerLineEntries(ledgerEntries || []);

                const stockLookup = {};
                stockItems?.forEach(item => {
                    const name = String(item.name || '').trim();
                    if (name) {
                        stockLookup[name] = item;
                        stockLookup[name.toLowerCase()] = item;
                        stockLookup[name.toLowerCase().replace(/\s+/g, ' ')] = item;
                    }
                });

                // Robust item detection: voucher_stock_entries -> raw_data -> inventory_entries
                let inventoryItems = stockEntries || [];

                if (inventoryItems.length === 0) {
                    const parsedRawData = (() => {
                        if (!voucherData.raw_data) return {};
                        if (typeof voucherData.raw_data === 'object') return voucherData.raw_data;
                        if (typeof voucherData.raw_data === 'string') {
                            try { return JSON.parse(voucherData.raw_data); } catch (_) { return {}; }
                        }
                        return {};
                    })();

                    inventoryItems =
                        parsedRawData.inventory_entries ||
                        parsedRawData.inventoryEntries ||
                        parsedRawData.items ||
                        parsedRawData.stock_entries ||
                        voucherData.inventory_entries ||
                        voucherData.items ||
                        [];
                }

                // Final Fallback: Check related Sales/Purchase tables for items
                if (inventoryItems.length === 0) {
                    const isSales = voucherData.voucher_type === 'Sales' || (!voucherData.voucher_type && voucherData.grand_total > 0);
                    const isPurchase = voucherData.voucher_type === 'Purchase' || voucherData.voucher_type === 'Purchase Voucher';

                    if (isSales || isPurchase) {
                        try {
                            const parentTable = isSales ? 'sales' : 'purchases';
                            const childTable = isSales ? 'sales_items' : 'purchase_items';
                            const childFK = isSales ? 'sale_id' : 'purchase_id';

                            // Try lookup by voucher lookup IDs in parent table first
                            const { data: parents } = await supabase
                                .from(parentTable)
                                .select('id')
                                .in('voucher_id', voucherLookupIds);

                            const parentIdList = (parents || []).map(p => p.id);
                            if (parentIdList.length > 0) {
                                const { data: relatedItems } = await supabase
                                    .from(childTable)
                                    .select('*')
                                    .in(childFK, parentIdList);
                                if (relatedItems?.length > 0) inventoryItems = relatedItems;
                            }
                        } catch (e) {
                            console.error('Error fetching related items:', e);
                        }
                    }
                }

                // Collapse matching copies only when one copy agrees with the voucher total.
                const ledgerGstForDedup = (ledgerEntries || []).reduce((sum, entry) => {
                    const name = String(entry.ledger_name || '').toUpperCase();
                    return /CGST|SGST|UTGST|IGST|CENTRAL GST|STATE GST|INTEGRATED GST/.test(name)
                        ? sum + Math.abs(Number(entry.amount) || 0) : sum;
                }, 0);
                const voucherGstForDedup = ['cgst_amount', 'sgst_amount', 'igst_amount']
                    .reduce((sum, field) => sum + Math.abs(Number(voucherData[field]) || 0), 0);
                inventoryItems = removeMirroredStockEntries(
                    inventoryItems,
                    Math.abs(Number(voucherData.grand_total) || Number(voucherData.total_amount) || 0),
                    ledgerGstForDedup || voucherGstForDedup
                );

                // Detect if this voucher has CGST/SGST (intra-state) or IGST (inter-state)
                // This is critical: Tally's RATEOFTAXCALCULATION stores the per-component rate
                // (e.g., 2.5% for CGST when total GST is 5%). We need to double it for intra-state.
                let hasIntraStateLedgers = false;  // CGST+SGST = intra-state
                let hasInterStateLedgers = false;  // IGST = inter-state
                if (ledgerEntries && ledgerEntries.length > 0) {
                    ledgerEntries.forEach(entry => {
                        const name = (entry.ledger_name || '').toUpperCase();
                        if (name.includes('CGST') || name.includes('SGST') || name.includes('UTGST')) {
                            hasIntraStateLedgers = true;
                        }
                        if (name.includes('IGST')) {
                            hasInterStateLedgers = true;
                        }
                    });
                }

                // Enrich items with GST info and handle various field name conventions
                const enrichedItems = inventoryItems.map((item) => {
                    const itemName = item.item_name || item.stock_item_name || item.item_label || item.StockItemName || 'Item';
                    const master = stockLookup[itemName] || stockLookup[masterNameKey(itemName)] || {};

                    // --- GST RATE DETECTION ---
                    // tax_rate from voucher_stock_entries = Tally's RATEOFTAXCALCULATION
                    // CRITICAL: This is the PER-COMPONENT rate (e.g., 2.5% CGST, not 5% total)
                    // For intra-state (CGST+SGST): multiply by 2 to get total GST rate
                    // For inter-state (IGST): use as-is (it's already the total rate)
                    let rawTaxRate = Number(item.tax_rate || 0);
                    let gstRate = 0;

                    if (rawTaxRate > 0) {
                        // Tally's RATEOFTAXCALCULATION is the TOTAL rate (5/12/18/28).
                        // It is per-component (2.5/9/14) only when the total isn't a standard rate.
                        const r = Math.round(rawTaxRate * 100) / 100;
                        const d = Math.round(rawTaxRate * 2 * 100) / 100;
                        const stdRates = [0.25, 1, 1.5, 3, 5, 6, 12, 18, 28];
                        if (stdRates.includes(r)) gstRate = r;
                        else if (stdRates.includes(d)) gstRate = d;
                        else gstRate = r;
                    }

                    // Fallback: check other direct field names
                    if (gstRate === 0) {
                        const directGst = Number(item.gst_rate || item.GSTRate || item.tax_percent || 0);
                        if (directGst > 0) gstRate = directGst;
                    }
                    // Fallback: master stock item gst_rate
                    if (gstRate === 0) gstRate = Number(master.gst_rate || 0);

                    // Fallback: Scan nested tax_entries for rates (Common in Tally JSON/raw_data)
                    if (gstRate === 0 && item.tax_entries) {
                        const taxEntries = Array.isArray(item.tax_entries) ? item.tax_entries : [item.tax_entries];
                        taxEntries.forEach(te => {
                            const rate = Number(te.rate ?? te.Rate ?? te.rate_percent ?? te.RatePercent ?? 0);
                            if (rate > 0) {
                                const name = (te.ledger_name || te.LedgerName || '').toUpperCase();
                                if (name.includes('CGST') || name.includes('SGST') || name.includes('UTGST')) {
                                    gstRate = Math.max(gstRate, rate * 2);
                                } else {
                                    gstRate = Math.max(gstRate, rate);
                                }
                            }
                        });
                    }

                    // Last resort: Derive GST rate from voucher_ledger_entries by parsing % from name
                    if (gstRate === 0 && ledgerEntries && ledgerEntries.length > 0) {
                        let totalGstFromLedgers = 0;
                        ledgerEntries.forEach(entry => {
                            const name = (entry.ledger_name || '').toUpperCase();
                            const amt = Math.abs(Number(entry.amount) || 0);
                            const rateMatch = name.match(/(\d+\.?\d*)\s*%/);
                            if (rateMatch) {
                                const parsedRate = Number(rateMatch[1]);
                                if (name.includes('CGST') || name.includes('SGST') || name.includes('UTGST')) {
                                    gstRate = Math.max(gstRate, parsedRate * 2);
                                } else if (name.includes('IGST')) {
                                    gstRate = Math.max(gstRate, parsedRate);
                                }
                            }
                            if (name.includes('CGST') || name.includes('SGST') || name.includes('UTGST') || name.includes('IGST')) {
                                totalGstFromLedgers += amt;
                            }
                        });
                        // Ratio fallback: if still 0 and single item
                        if (gstRate === 0 && totalGstFromLedgers > 0 && inventoryItems.length === 1) {
                            const itemAmt = Math.abs(Number(item.amount || 0));
                            if (itemAmt > 0) {
                                const derivedRate = (totalGstFromLedgers / itemAmt) * 100;
                                const stdRates = [5, 12, 18, 28];
                                const nearest = stdRates.reduce((a, b) => Math.abs(b - derivedRate) < Math.abs(a - derivedRate) ? b : a);
                                if (Math.abs(nearest - derivedRate) < 2) gstRate = nearest;
                            }
                        }
                    }

                    // --- QUANTITY, RATE, AMOUNT ---
                    const quantity = Number(item.quantity ?? item.billed_qty ?? item.Quantity ?? 0);
                    const rate = Number(item.rate ?? item.unit_price ?? item.Rate ?? 0);
                    const amount = Number(item.amount ?? item.Amount ?? (quantity * rate));

                    // --- DISCOUNT DETECTION ---
                    // discount_percent comes from voucher_stock_entries (synced from Tally's DISCOUNT field)
                    let discountVal = 0;
                    const rawDiscount = item.discount_percent ?? item.discount ?? item.Discount ?? item.DiscountPercent ?? item.discount_amount;
                    if (rawDiscount !== undefined && rawDiscount !== null) {
                        discountVal = Math.abs(Number(String(rawDiscount).replace(/[^0-9.-]/g, '')) || 0);
                    }

                    // Legacy rows without a stored discount can contain a net item amount.
                    if ((rawDiscount == null || rawDiscount === '') && quantity > 0 && rate > 0) {
                        const grossAmount = Math.abs(quantity * rate);
                        const netAmount = Math.abs(amount);
                        if (grossAmount > netAmount && (grossAmount - netAmount) > 0.5) {
                            // There's an implicit discount
                            discountVal = Math.round(((grossAmount - netAmount) / grossAmount) * 100 * 100) / 100;
                        }
                    }

                    // Tally's amount is already post-discount, so taxable = amount
                    const taxable = amount;

                    const itemMeta = extractItemMeta(item);
                    return {
                        ...item,
                        stock_item_id: master.id,
                        stock_item_name: itemName,
                        item_description: itemMeta.description,
                        batch_name: itemMeta.batchName,
                        godown_name: itemMeta.godownName,
                        mfg_date: itemMeta.mfgDate,
                        expiry_date: itemMeta.expiryDate,
                        tracking_number: itemMeta.trackingNumber,
                        order_number: itemMeta.orderNumber,
                        cost_centre: itemMeta.costCentre,
                        cess_rate: itemMeta.cessRate || 0,
                        cess_amount: itemMeta.cessAmount || 0,
                        hsn_code: resolveHsn(item.hsn_code, item.hsn, item.HsnCode, master.hsn_code),
                        unit: item.unit || item.Unit || master.unit || 'pcs',
                        gst_rate: gstRate,
                        quantity: quantity,
                        rate: rate,
                        amount: amount,
                        discount: discountVal,
                        discount_percent: discountVal, // keep both names for columnVisibility check
                        taxable_value: taxable
                    };
                });

                // Rate reconciliation: Tally's actual tax total is ground truth. A bad master
                // stock gst_rate fallback can inflate item rates; if the item-wise sum then
                // misses the real tax, pick the single standard rate that best matches it.
                const actualGst = (() => {
                    let g = (Number(voucherData.cgst_amount) || 0) + (Number(voucherData.sgst_amount) || 0) + (Number(voucherData.igst_amount) || 0);
                    if (g > 0) return g;
                    // Voucher row khali ho to GST ledger entries se (Tally ground truth)
                    let lg = 0;
                    (ledgerEntries || []).forEach(e => {
                        const n = (e.ledger_name || '').toUpperCase();
                        if (n.includes('CGST') || n.includes('SGST') || n.includes('UTGST') || n.includes('IGST')) lg += Math.abs(Number(e.amount) || 0);
                    });
                    return lg;
                })();
                if (actualGst > 0 && enrichedItems.length > 0) {
                    const itemTaxSum = enrichedItems.reduce((s, it) => s + (Number(it.taxable_value) || 0) * (Number(it.gst_rate) || 0) / 100, 0);
                    if (itemTaxSum > 0 && Math.abs(itemTaxSum - actualGst) / actualGst > 0.02) {
                        const totTaxable = enrichedItems.reduce((s, it) => s + (Number(it.taxable_value) || 0), 0);
                        const stdRates = [0.25, 1, 1.5, 3, 5, 12, 18, 28];
                        let best = null;
                        stdRates.forEach(r => {
                            const err = Math.abs(totTaxable * r / 100 - actualGst);
                            if (!best || err < best.err) best = { r, err };
                        });
                        if (best && best.err / actualGst < 0.02) {
                            enrichedItems.forEach(it => { it.gst_rate = best.r; });
                        }
                    }
                }

                setItems(enrichedItems);



                const voucherTax = {
                    cgst: absNumber(voucherData.cgst_amount),
                    sgst: absNumber(voucherData.sgst_amount),
                    igst: absNumber(voucherData.igst_amount)
                };
                const ledgerTax = { cgst: 0, sgst: 0, igst: 0 };
                // Extract posted GST. Freight, packing and discounts are separate adjustments.
                if (ledgerEntries) {
                    ledgerEntries.forEach(entry => {
                        const ledgerName = (entry.ledger_name || '').toUpperCase();
                        const amount = absNumber(entry.amount);

                        if (ledgerName.includes('CGST') || ledgerName.includes('CENTRAL GST')) {
                            ledgerTax.cgst += amount;
                        } else if (ledgerName.includes('SGST') || ledgerName.includes('STATE GST') || ledgerName.includes('UTGST')) {
                            ledgerTax.sgst += amount;
                        } else if (ledgerName.includes('IGST') || ledgerName.includes('INTEGRATED GST')) {
                            ledgerTax.igst += amount;
                        }
                    });
                }

                const voucherTaxTotal = voucherTax.cgst + voucherTax.sgst + voucherTax.igst;
                const ledgerTaxTotal = ledgerTax.cgst + ledgerTax.sgst + ledgerTax.igst;
                const companyState = resolvedCompanyInfo?.state || '';
                const tallyDetails = voucherData.tally_invoice_details || {};
                const placeOfSupply = tallyDetails.place_of_supply || voucherData.place_of_supply || '';
                const partyState = tallyDetails.party_state || voucherData.party_state || partyDetails.state || '';
                const companyGstin = resolvedCompanyInfo?.gstin || '';
                const partyGstin = tallyDetails.party_gstin || voucherData.party_gstin || partyDetails.gstin || '';
                const explicitVoucherInterState =
                    isTrueish(voucherData.is_inter_state)
                    || isTrueish(voucherData.is_interstate)
                    || (voucherTax.igst > 0 && (voucherTax.cgst + voucherTax.sgst) === 0);

                const resolvedIsInterState =
                    hasInterStateLedgers
                    || (!hasIntraStateLedgers && (
                        ledgerTax.igst > 0
                        || explicitVoucherInterState
                        || areDifferentStates(companyState, placeOfSupply || partyState, companyGstin, partyGstin)
                    ));

                const preferredTax = ledgerTaxTotal > 0 ? ledgerTax : voucherTax;
                let cgstAmount = 0;
                let sgstAmount = 0;
                let igstAmount = 0;
                let totalGST = preferredTax.cgst + preferredTax.sgst + preferredTax.igst;

                if (totalGST <= 0) {
                    totalGST = voucherTaxTotal > 0 ? voucherTaxTotal : ledgerTaxTotal;
                }

                if (totalGST > 0) {
                    if (resolvedIsInterState) {
                        igstAmount = round2(preferredTax.igst > 0 ? preferredTax.igst : totalGST);
                    } else {
                        const explicitIntraTotal = preferredTax.cgst + preferredTax.sgst;
                        if (explicitIntraTotal > 0) {
                            cgstAmount = round2(preferredTax.cgst);
                            sgstAmount = round2(preferredTax.sgst);
                        } else {
                            cgstAmount = round2(totalGST / 2);
                            sgstAmount = round2(totalGST - cgstAmount);
                        }
                    }
                }

                // If GST totals are absent, calculate them from item values or voucher totals.
                if (cgstAmount === 0 && sgstAmount === 0 && igstAmount === 0) {
                    totalGST = 0;
                    let hasGSTRates = false;

                    enrichedItems.forEach(item => {
                        const itemAmount = absNumber(item.amount);
                        const gstRate = toNumber(item.gst_rate);
                        if (gstRate > 0 && itemAmount > 0) {
                            hasGSTRates = true;
                            totalGST += (itemAmount * gstRate) / 100;
                        }
                    });

                    if (!hasGSTRates || totalGST === 0) {
                        const grandTotal = absNumber(voucherData.grand_total);
                        const taxableValue = absNumber(voucherData.taxable_value || voucherData.taxable_amount);
                        const totalAmount = absNumber(voucherData.total_amount);

                        if (grandTotal > taxableValue && taxableValue > 0) {
                            totalGST = grandTotal - taxableValue;
                        } else if (grandTotal > totalAmount && totalAmount > 0) {
                            totalGST = grandTotal - totalAmount;
                        }
                    }

                    totalGST = round2(totalGST);

                    if (totalGST > 0) {
                        if (resolvedIsInterState) {
                            igstAmount = totalGST;
                        } else {
                            cgstAmount = round2(totalGST / 2);
                            sgstAmount = round2(totalGST - cgstAmount);
                        }
                    }
                }

                // Calculate taxable amount (excluding GST).
                // Prefer the voucher's own taxable value; fall back to the REAL sum of
                // line-item amounts. (The live vouchers table has no `taxable_amount`
                // or `grand_total` column - grand_total is NULL here - so back-computing
                // taxable as `net - tax` absorbs the round-off and the item-table
                // Total row no longer matches the sum of the line amounts.)
                const ledgerCessAmount = (ledgerEntries || []).reduce((sum, entry) => {
                    const name = String(entry.ledger_name || '').toUpperCase();
                    return name.includes('CESS') ? sum + absNumber(entry.amount) : sum;
                }, 0);
                const itemCessAmount = enrichedItems.reduce((sum, it) => sum + absNumber(it.cess_amount), 0);
                const cessAmount = round2(ledgerCessAmount > 0 ? ledgerCessAmount : (Number(voucherData.cess_amount) || itemCessAmount));
                const totalGSTAmount = cgstAmount + sgstAmount + igstAmount + cessAmount;
                const netAmount = Math.abs(Number(voucherData.grand_total) || Number(voucherData.total_amount) || 0);
                const lineItemTotal = enrichedItems.reduce((s, it) => s + absNumber(it.amount), 0);
                const adjustments = invoiceAdjustments(ledgerEntries, voucherData.voucher_type, partyName);
                const adjustmentTotal = adjustments.rows.reduce((sum, row) => sum + row.amount, 0);
                let taxableAmount;
                if (adjustments.rows.length && lineItemTotal > 0) taxableAmount = round2(lineItemTotal);
                else if (Number(voucherData.taxable_amount) > 0) taxableAmount = absNumber(voucherData.taxable_amount);
                else if (Number(voucherData.taxable_value) > 0) taxableAmount = absNumber(voucherData.taxable_value);
                else taxableAmount = round2(lineItemTotal);
                const residual = round2(netAmount - (taxableAmount + totalGSTAmount + adjustmentTotal));
                const roundOff = adjustments.roundOff ?? (
                    voucherData.round_off != null ? round2(toNumber(voucherData.round_off))
                        : Math.abs(residual) <= 10 ? residual : 0
                );

                const extLoaded = extractVoucherExtendedDetails(voucherData, partyDetails);
                const sale = {
                    ...voucherData,
                    invoice_number: voucherData.voucher_number,
                    invoice_date: voucherData.voucher_date,
                    party_ledger_name: voucherData.party_name,
                    party_ledger_id: partyDetails.id || voucherData.party_ledger_id,
                    party_ledger: partyDetails,
                    party_gstin: extLoaded.partyGstin || partyGstin,
                    party_address: extLoaded.partyAddress || '',
                    party_state: extLoaded.partyState || partyState,
                    party_pincode: extLoaded.partyPincode || '',
                    party_email: partyDetails.email || '',
                    party_phone: partyDetails.phone || '',
                    place_of_supply: extLoaded.placeOfSupply || placeOfSupply,
                    net_amount: netAmount,
                    taxable_amount: taxableAmount,
                    cgst_amount: cgstAmount,
                    sgst_amount: sgstAmount,
                    igst_amount: igstAmount,
                    cess_amount: cessAmount,
                    adjustments: adjustments.rows,
                    round_off: roundOff,
                    voucher_type: voucherData.voucher_type || 'Sales'
                };
                setInvoice(sale);


            }
        } catch (error) {
            console.error('Error loading invoice:', error);
        }
        setLoading(false);
    };

    // Smart column detection - Tally-style: hide every column with no data
    const columnVisibility = useMemo(() => {
        if (!items || !invoice) return {};

        const hasHSN = items.some(i => resolveHsn(i.hsn_code));
        const hasGST = items.some(i => Number(i.gst_rate) > 0) || Number(invoice?.cgst_amount) > 0 || Number(invoice?.igst_amount) > 0;
        const hasCess = items.some(i => Number(i.cess_rate ?? i.raw_data?.cess_rate ?? 0) > 0) || Number(invoice?.cess_amount) > 0;
        const hasDiscount = items.some(i => absNumber(i.discount_percent) > 0 || absNumber(i.discount) > 0);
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
    }, [items, invoice, companyInfo]);

    // HSN Summary - RECONCILED to the actual posted tax.
    // Source of truth for tax = the CGST/SGST/IGST posted on the invoice ledgers
    // (the invoice totals), NOT the per-item master rate. The sync currently stores
    // tax_rate=0 on every line, so per-item rates fall back to the stock-item master,
    // which can disagree with the rate actually billed (e.g. footwear master=12% but
    // the invoice was billed 5% flat). When item rates are missing OR their implied
    // tax diverges from the posted tax, we distribute the ACTUAL posted tax
    // proportionally so the HSN table always reconciles to the top CGST/SGST boxes
    // and the grand total.
    const hsnSummary = useMemo(() => {
        const summary = {};
        let totalTaxable = 0;

        // First pass: taxable amounts grouped by HSN
        items.forEach(item => {
            const hsn = summaryHsn(item.hsn_code);
            const gstRate = item.gst_rate || 0;
            const key = `${hsn}_${gstRate}`;
            if (!summary[key]) {
                summary[key] = { hsn, gst_rate: gstRate, taxable: 0, cgst: 0, sgst: 0, igst: 0, total: 0 };
            }
            const taxable = item.amount || 0;
            summary[key].taxable += taxable;
            totalTaxable += taxable;
        });

        const rows = Object.values(summary);
        const isIGST = !!columnVisibility.isIGST;

        // Posted tax = the invoice's ACTUAL tax (ledger-derived, same source as the top boxes)
        const invoiceCGST = absNumber(invoice?.cgst_amount) || 0;
        const invoiceSGST = absNumber(invoice?.sgst_amount) || 0;
        const invoiceIGST = absNumber(invoice?.igst_amount) || 0;
        const postedTotal = invoiceCGST + invoiceSGST + invoiceIGST;

        // Tax implied by per-item master rates (only trustworthy when the sync
        // captured real line rates; currently always 0 -> itemRateTax stays 0).
        let itemRateTax = 0;
        rows.forEach(row => {
            if (row.gst_rate > 0) {
                if (isIGST) {
                    row.igst = (row.taxable * row.gst_rate) / 100;
                } else {
                    row.cgst = (row.taxable * row.gst_rate) / 200;
                    row.sgst = row.cgst;
                }
                itemRateTax += row.cgst + row.sgst + row.igst;
            }
        });

        // Reconcile: if item rates are missing OR their tax doesn't match what was
        // actually billed (beyond a ₹1 tolerance), fall back to the posted tax.
        const TOLERANCE = 1;
        const needsReconcile = postedTotal > 0 &&
            (itemRateTax === 0 || Math.abs(itemRateTax - postedTotal) > TOLERANCE);

        if (needsReconcile) {
            // Distribute the ACTUAL posted tax proportionally, with a residual
            // adjustment on the largest row so HSN total == posted tax EXACTLY.
            const distribute = (posted) => {
                const alloc = {};
                let sum = 0;
                rows.forEach(r => {
                    const part = totalTaxable > 0 ? r.taxable / totalTaxable : 0;
                    alloc[r.hsn] = round2(posted * part);
                    sum += alloc[r.hsn];
                });
                const residual = round2(posted - sum);
                if (residual !== 0 && rows.length) {
                    const biggest = [...rows].sort((a, b) => b.taxable - a.taxable)[0];
                    alloc[biggest.hsn] = round2(alloc[biggest.hsn] + residual);
                }
                return alloc;
            };
            const cgstBy = distribute(invoiceCGST);
            const sgstBy = distribute(invoiceSGST);
            const igstBy = distribute(invoiceIGST);
            rows.forEach(row => {
                row.cgst = cgstBy[row.hsn];
                row.sgst = sgstBy[row.hsn];
                row.igst = igstBy[row.hsn];
                // Effective flat rate that reconciles to the invoice's actual tax
                const itemGST = row.cgst + row.sgst + row.igst;
                row.gst_rate = row.taxable > 0 ? round2((itemGST / row.taxable) * 100) : 0;
                row.total = round2(row.taxable + row.cgst + row.sgst + row.igst);
            });
        } else {
            // Item rates reconcile with posted tax (or no posted tax) -> keep them.
            rows.forEach(row => {
                row.total = round2(row.taxable + row.cgst + row.sgst + row.igst);
            });
        }

        return rows;
    }, [items, invoice, columnVisibility.isIGST]);

    const formatCurrency = (amount) => {
        return new Intl.NumberFormat('en-IN', {
            style: 'currency',
            currency: 'INR',
            minimumFractionDigits: 2
        }).format(amount || 0);
    };

    const formatNumber = (num) => {
        return new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(num || 0);
    };

    const formatDate = (date) => {
        return new Date(date).toLocaleDateString('en-IN', {
            day: '2-digit',
            month: 'short',
            year: 'numeric'
        });
    };

    const numberToWords = (num) => {
        const ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten',
            'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
        const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

        const minorUnits = Math.round(absNumber(num) * 100);
        const rupees = Math.floor(minorUnits / 100);
        const paise = minorUnits % 100;
        const paiseWords = paise ? ` and ${convertLessThanHundred(paise)} Paise` : '';
        return `${wholeRupees(rupees)} Rupees${paiseWords} Only`;

        function wholeRupees(n) {
            if (n === 0) return 'Zero';
            const crore = Math.floor(n / 10000000);
            const lakh = Math.floor((n % 10000000) / 100000);
            const thousand = Math.floor((n % 100000) / 1000);
            const hundred = Math.floor((n % 1000) / 100);
            const remainder = n % 100;
            return [
                crore > 0 && `${wholeRupees(crore)} Crore`,
                lakh > 0 && `${convertLessThanHundred(lakh)} Lakh`,
                thousand > 0 && `${convertLessThanHundred(thousand)} Thousand`,
                hundred > 0 && `${ones[hundred]} Hundred`,
                remainder > 0 && convertLessThanHundred(remainder),
            ].filter(Boolean).join(' ');
        }

        function convertLessThanHundred(n) {
            if (n < 20) return ones[n];
            return tens[Math.floor(n / 10)] + (n % 10 ? ' ' + ones[n % 10] : '');
        }
    };

    const finishPDF = async (doc, action) => {
        addSyncoraPDFFooter(doc);
        const filename = `Invoice_${invoice?.invoice_number || 'Draft'}.pdf`;
        if (action === 'share') {
            const message = formatFullWhatsAppMessage({
                voucherType: invoice?.voucher_type || 'Sales', voucherNumber: String(invoice?.invoice_number || ''),
                voucherDate: invoice?.invoice_date || '', partyName: invoice?.party_ledger_name || 'Customer',
                partyGstin: invoice?.party_gstin, grandTotal: Number(invoice?.net_amount) || 0,
                taxableAmount: Number(invoice?.taxable_amount) || 0, cgstAmount: Number(invoice?.cgst_amount) || 0,
                sgstAmount: Number(invoice?.sgst_amount) || 0, igstAmount: Number(invoice?.igst_amount) || 0,
                roundOff: Number(invoice?.round_off) || 0, narration: invoice?.narration,
                items: (items || []).map(i => ({ name: i.stock_item_name || i.item_name || i.name || 'Item',
                    quantity: i.quantity, unit: i.unit || '', rate: Number(i.rate) || 0,
                    amount: Number(i.amount) || (Number(i.quantity) * Number(i.rate)) || 0,
                    gstRate: Number(i.gst_rate) || 0, hsnCode: i.hsn_code || '', discount: Number(i.discount_percent || i.discount) || 0 }))
            }, { name: companyInfo?.name || selectedCompany?.name, gstin: companyInfo?.gstin || selectedCompany?.gstin,
                phone: companyInfo?.phone || companyInfo?.phone_number || selectedCompany?.phone });
            if (Capacitor.getPlatform() === 'android') {
                const [{ Filesystem, Directory }, { Share }] = await Promise.all([import('@capacitor/filesystem'), import('@capacitor/share')]);
                const safeName = filename.replace(/[^a-zA-Z0-9._-]/g, '_');
                const data = doc.output('datauristring').split(',')[1];
                if (!data) throw new Error('Could not prepare invoice PDF');
                const file = await Filesystem.writeFile({ path: `invoice-share/${safeName}`, data, directory: Directory.Cache, recursive: true });
                await Share.share({ title: filename, text: message, files: [file.uri], dialogTitle: 'Share invoice PDF' });
                return;
            }
            const file = new File([doc.output('blob')], filename, { type: 'application/pdf' });
            if (navigator.share && navigator.canShare?.({ files: [file] })) {
                await navigator.share({ files: [file], title: filename, text: message });
                return;
            }
        }
        const { savePdf } = await import('../lib/savePdf');
        await savePdf(doc, filename);
    };

    // Generate Professional PDF using jsPDF
    const generatePDF = async (action = 'download') => {
        const doc = new jsPDF('p', 'mm', 'a4');
        if (template !== 'classic') {
            const pdfLedgers = ledgerLineEntries.filter(l => l.ledger_name && Math.abs(Number(l.amount) || 0) > 0);
            await renderStyledInvoicePDF(doc, { invoice, company: companyInfo, items, ledgerEntries: pdfLedgers, visibility: columnVisibility, theme: activeTemplate, formatDate, numberToWords, hsnSummary, upiId });
            await finishPDF(doc, action);
            return;
        }
        const extPdf = extractVoucherExtendedDetails(invoice, invoice?.party_ledger || null);
        const metaPairsPdf = buildInvoiceMetaPairs(extPdf);
        const eInvoiceQrPng = extPdf.eInvoice.qrCode ? await generateQrDataUrl(extPdf.eInvoice.qrCode, 150) : '';
        const upiQrPng = upiId ? await generateQrDataUrl(`upi://pay?pa=${upiId}&pn=${encodeURIComponent(companyInfo?.name || '')}&am=${invoice?.net_amount || 0}&cu=INR`, 150) : '';
        const pageWidth = doc.internal.pageSize.getWidth();
        const pageHeight = doc.internal.pageSize.getHeight();
        const margin = 10;
        let y = 15;

        if (template !== 'classic') {
            doc.setFillColor(activeTemplate.color);
            doc.rect(margin, y - 2, pageWidth - 2 * margin, 1.2, 'F');
        }

        // --- STYLES ---
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(16);
        doc.setTextColor(0, 0, 0);

        // --- HEADER ---
        // Header Box
        const headerH = 30; // Compact height
        if (template !== 'classic') {
            doc.setFillColor(...activeTemplate.tint);
            doc.rect(margin, y, pageWidth - 2 * margin, headerH, 'F');
        }
        doc.rect(margin, y, pageWidth - 2 * margin, headerH);

        // Vertical Divider
        const midX = margin + (pageWidth - 2 * margin) * 0.55; // 55% Left, 45% Right for better balance
        doc.line(midX, y, midX, y + headerH);

        // LEFT: Header info — sale = apna company, purchase = supplier (party) upar
        const vTypePdf = invoice?.voucher_type?.toLowerCase() || '';
        const isPurchase = vTypePdf.includes('purchase');
        const isReceiptP = vTypePdf.includes('receipt');
        const isRcpPayP = vTypePdf.includes('receipt') || vTypePdf.includes('payment') || vTypePdf.includes('contra') || (vTypePdf.includes('journal') && items.length === 0);
        const isDrPdf = (l) => l.is_debit === true || l.is_debit === 'true';
        const rcpPartyNameP = invoice?.party_ledger_name
            || ledgerLineEntries.find(l => !isDrPdf(l))?.ledger_name
            || ledgerLineEntries.find(isDrPdf)?.ledger_name || '';
        const hfName = isPurchase ? (invoice?.party_ledger_name || 'Supplier') : (companyInfo?.name || 'Company Name');
        const hfSrc = isPurchase ? {
            gstin: invoice?.party_gstin,
            state: invoice?.party_state || invoice?.place_of_supply,
            phone: null,
            address: invoice?.party_address
        } : {
            gstin: companyInfo?.gstin,
            state: companyInfo?.state,
            phone: companyInfo?.phone,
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
        }

        // RIGHT: Invoice Title & Details
        let rightY = y + 6;
        const rightX = midX + 4;
        const title = vTypePdf.includes('receipt') ? 'RECEIPT VOUCHER'
            : vTypePdf.includes('payment') ? 'PAYMENT VOUCHER'
            : vTypePdf.includes('contra') ? 'CONTRA VOUCHER'
            : vTypePdf.includes('journal') ? 'JOURNAL VOUCHER'
            : vTypePdf.includes('credit note') ? 'CREDIT NOTE'
            : vTypePdf.includes('debit note') ? 'DEBIT NOTE'
            : (isPurchase ? 'PURCHASE VOUCHER' : 'TAX INVOICE');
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
        const hasHeaderRow2 = Boolean(extPdf.order.paymentTerms || extPdf.referenceNumber);
        const subY2 = y + 20;

        doc.line(midX, subY1, pageWidth - margin, subY1);
        if (hasHeaderRow2) doc.line(midX, subY2, pageWidth - margin, subY2);

        // Invoice No | Date
        const subMidX = midX + ((pageWidth - margin - midX) / 2);
        doc.line(subMidX, subY1, subMidX, hasHeaderRow2 ? subY2 : headerBottom);

        // Row 1: Invoice No | Date
        doc.setFontSize(8);
        doc.setFont('helvetica', 'normal');
        doc.text("Invoice No.", rightX, subY1 + 3.8);
        doc.text("Dated", subMidX + 2, subY1 + 3.8);

        doc.setFontSize(9);
        doc.setFont('helvetica', 'bold');
        doc.text(invoice?.invoice_number || '-', rightX, subY1 + 8.5);
        doc.text(formatDate(invoice?.invoice_date), subMidX + 2, subY1 + 8.5);

        // Row 2: Payment Terms / Reference No (only if populated; no blank box!)
        if (hasHeaderRow2) {
            doc.setFontSize(7.5);
            doc.setFont('helvetica', 'normal');
            if (extPdf.order.paymentTerms && extPdf.referenceNumber) {
                doc.line(subMidX, subY2, subMidX, headerBottom);
                doc.text("Payment Terms", rightX, subY2 + 3.5);
                doc.text("Reference No.", subMidX + 2, subY2 + 3.5);
                doc.setFont('helvetica', 'bold');
                doc.text(String(extPdf.order.paymentTerms).slice(0, 24), rightX, subY2 + 7.5);
                doc.text(`${extPdf.referenceNumber}${extPdf.referenceDate ? ` (${formatShortDate(extPdf.referenceDate)})` : ''}`.slice(0, 24), subMidX + 2, subY2 + 7.5);
            } else {
                const lbl = extPdf.order.paymentTerms ? "Mode/Terms of Payment" : "Reference No.";
                const val = extPdf.order.paymentTerms || `${extPdf.referenceNumber}${extPdf.referenceDate ? ` (${formatShortDate(extPdf.referenceDate)})` : ''}`;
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
        const bandName = isPurchase ? (companyInfo?.name || 'Purchaser') : (extPdf.partyMailingName || invoice?.party_ledger_name || 'Cash');
        const bandGstin = isPurchase ? companyInfo?.gstin : extPdf.partyGstin;
        const bandState = isPurchase ? companyInfo?.state : [extPdf.partyState, extPdf.partyPincode].filter(Boolean).join(' - ');
        const bandPhone = isPurchase ? companyInfo?.phone : null;
        const bandAddr = isPurchase ? companyInfo?.address : extPdf.partyAddress;
        const showConsigneePdf = !isPurchase && !isRcpPayP && extPdf.hasConsignee;
        const contentWidth = pageWidth - 2 * margin;
        const buyerBoxW = showConsigneePdf ? (contentWidth / 2) - 6 : contentWidth - 10;
        const bandAddrLines = bandAddr ? doc.splitTextToSize(bandAddr, buyerBoxW) : [];
        const shipAddrJoined = [extPdf.consignee.address, [extPdf.consignee.state, extPdf.consignee.pincode, extPdf.consignee.country].filter(Boolean).join(', ')].filter(Boolean).join('\n');
        const shipAddrLines = showConsigneePdf && shipAddrJoined ? doc.splitTextToSize(shipAddrJoined, buyerBoxW) : [];
        const buyerH = 14 + bandAddrLines.length * 3.8 + (bandPhone ? 4 : 0) + (bandGstin || bandState ? 4 : 0) + (extPdf.placeOfSupply ? 4 : 0);
        const shipH = showConsigneePdf ? (14 + shipAddrLines.length * 3.8 + (extPdf.consignee.gstin ? 4 : 0)) : 0;
        const partySectionH = Math.max(22, buyerH, shipH);

        doc.rect(margin, y, contentWidth, partySectionH);
        if (showConsigneePdf) {
            doc.line(margin + contentWidth / 2, y, margin + contentWidth / 2, y + partySectionH);
        }

        let partyY = y + 4.5;
        doc.setFontSize(8);
        doc.setFont('helvetica', 'bold');
        const partyLabel = isPurchase ? 'FIRM DETAILS (PURCHASER)' : isRcpPayP ? (isReceiptP ? 'PARTY (RECEIVED FROM)' : 'PARTY (PAID TO)') : 'BUYER (BILL TO)';
        doc.text(partyLabel, leftX, partyY);
        partyY += 4.5;

        doc.setFontSize(9.5);
        doc.text(doc.splitTextToSize(bandName, buyerBoxW), leftX, partyY);
        partyY += 4.5;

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
                doc.text(doc.splitTextToSize(extPdf.consignee.name, buyerBoxW), sx, sy);
                sy += 4.5;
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
        if (!isRcpPayP && metaPairsPdf.length > 0) {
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
        if (!isRcpPayP && extPdf.hasEInvoice) {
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

        if (!isRcpPayP && extPdf.hasEwayBill) {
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

        if (!isRcpPayP) {
        // --- ITEMS TABLE ---
        const _hasDisc = columnVisibility.hasDiscount;

        const tableColumns = [
            { header: 'SI No.', dataKey: 'sno' },
            { header: 'Description of Goods', dataKey: 'desc' },
        ];

        if (columnVisibility.hasHSN) tableColumns.push({ header: 'HSN/SAC', dataKey: 'hsn' });
        if (columnVisibility.hasGST) tableColumns.push({ header: 'GST Rate', dataKey: 'gst' });
        if (columnVisibility.hasCess) tableColumns.push({ header: 'Cess %', dataKey: 'cess' });
        if (columnVisibility.hasQty) tableColumns.push({ header: 'Quantity', dataKey: 'qty' });
        if (columnVisibility.hasRate) tableColumns.push({ header: 'Rate', dataKey: 'rate' });
        if (columnVisibility.hasUnit) tableColumns.push({ header: 'Per', dataKey: 'unit' });
        if (_hasDisc) tableColumns.push({ header: 'Disc %', dataKey: 'disc' });
        tableColumns.push({ header: 'Amount', dataKey: 'amount' });

        const tableBody = items.map((item, index) => {
            // Logic to find valid GST Rate: Item Rate > Master Rate > HSN Summary Rate
            let displayGst = 0;
            if (Number(item.gst_rate) > 0) {
                displayGst = Number(item.gst_rate);
            } else {
                const hsnMatch = hsnSummary.find(h => h.hsn === summaryHsn(item.hsn_code));
                if (hsnMatch && hsnMatch.gst_rate > 0) displayGst = hsnMatch.gst_rate;
            }
            const subLine = formatItemSubLine(item);
            const descLines = [item.stock_item_name || 'Item', subLine].filter(Boolean).join('\n');
            const cessVal = Number(item.cess_rate ?? item.raw_data?.cess_rate ?? 0);

            return {
                sno: index + 1,
                desc: descLines,
                hsn: item.hsn_code && item.hsn_code !== '-' ? item.hsn_code : '',
                gst: displayGst > 0 ? `${displayGst}%` : '',
                cess: cessVal > 0 ? `${cessVal}%` : '',
                qty: item.quantity || 0,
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
            amount: formatNumber(invoice.taxable_amount),
        };

        autoTable(doc, {
            startY: y,
            columns: tableColumns,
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
                rate: { halign: 'right', cellWidth: 25 },
                unit: { halign: 'center', cellWidth: 15 },
                disc: { halign: 'center', cellWidth: 15 },
                amount: { halign: 'right', cellWidth: 30 }
            },
            margin: { left: margin, right: margin },
            tableLineWidth: 0.1,
            tableLineColor: [0, 0, 0],
        });

        y = doc.lastAutoTable.finalY;
        } else {
            // --- RECEIPT/PAYMENT: Dr/Cr particulars table ---
            const rcpRows = ledgerLineEntries.filter(l => l.ledger_name && Math.abs(Number(l.amount) || 0) > 0);
            const drTotal = rcpRows.filter(isDrPdf).reduce((s, l) => s + Math.abs(Number(l.amount) || 0), 0);
            const crTotal = rcpRows.filter(l => !isDrPdf(l)).reduce((s, l) => s + Math.abs(Number(l.amount) || 0), 0);
            autoTable(doc, {
                startY: y,
                head: [['Particulars', 'Debit (Dr)', 'Credit (Cr)']],
                body: rcpRows.length === 0 ? [['No ledger entries', '', '']] : rcpRows.map(l => {
                    const dr = isDrPdf(l);
                    const amt = Math.abs(Number(l.amount) || 0);
                    return [dr ? `Dr ${l.ledger_name}` : `${l.ledger_name} Cr`, dr ? formatNumber(amt) : '', !dr ? formatNumber(amt) : ''];
                }),
                foot: [['Total', formatNumber(drTotal), formatNumber(crTotal)]],
                theme: 'grid',
                styles: { fontSize: 9, cellPadding: 2, lineColor: [0, 0, 0], lineWidth: 0.1, valign: 'middle' },
                headStyles: { fillColor: activeTemplate.tint, textColor: [0, 0, 0], fontStyle: 'bold', halign: 'center', lineWidth: 0.1, lineColor: [0, 0, 0] },
                footStyles: { fontStyle: 'bold', fillColor: [240, 240, 240] },
                columnStyles: {
                    0: { halign: 'left' },
                    1: { halign: 'right', cellWidth: 40 },
                    2: { halign: 'right', cellWidth: 40 }
                }
            });
            y = doc.lastAutoTable.finalY;
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(9);
            const stmtLine = isReceiptP
                ? `Received with thanks from ${rcpPartyNameP} a sum of Rs. ${formatNumber(invoice?.net_amount || 0)}${invoice?.payment_mode ? ` by ${invoice.payment_mode}` : ''}`
                : `Paid to ${rcpPartyNameP} a sum of Rs. ${formatNumber(invoice?.net_amount || 0)}${invoice?.payment_mode ? ` by ${invoice.payment_mode}` : ''}`;
            doc.text(doc.splitTextToSize(stmtLine, pageWidth - 2 * margin), margin + 2, y + 7);
            y += 11;
            if (invoice?.narration) {
                doc.setFontSize(8);
                doc.text(doc.splitTextToSize(`Narration: ${invoice.narration}`, pageWidth - 2 * margin), margin + 2, y + 2);
                y += 7;
            }
            if (metaPairsPdf.length > 0) {
                const refLine = metaPairsPdf.map(p => `${p.label}: ${p.value}`).join('  |  ');
                const refLines = doc.splitTextToSize(refLine, pageWidth - 2 * margin - 4);
                doc.setFontSize(7.5);
                doc.text(refLines, margin + 2, y + 1);
                y += refLines.length * 3.8 + 2;
            }
        }

        // --- AMOUNT IN WORDS & TAXES ---
        const bottomSectionStart = y;

        // Left: Amount in words
        doc.setFontSize(9);
        doc.text('Amount Chargeable (in words)', margin + 2, y + 4);
        doc.setFont('helvetica', 'bold');

        const words = numberToWords(invoice?.net_amount || 0);
        const wordLines = doc.splitTextToSize(words, (pageWidth / 2) - 10);
        doc.text(wordLines, margin + 2, y + 9);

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
        doc.text('Total (INR)', rightXStart + 2, taxY);
        doc.text(formatNumber(invoice.net_amount), pageWidth - margin - 2, taxY, { align: 'right' });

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

        // --- TAX ANALYSIS (HSN SUMMARY) ---
        if (columnVisibility.hasGST && hsnSummary.length > 0) {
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
                columns: taxColumns,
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
        const footerY = y;
        const footerH = 30;
        const contentW = pageWidth - 2 * margin;

        if (upiQrPng) {
            // 3 Columns: Bank (40%), QR (20%), Sign (40%)
            const col1X = margin + (contentW * 0.4);
            const col2X = margin + (contentW * 0.6);

            doc.line(col1X, footerY, col1X, footerY + footerH);
            doc.line(col2X, footerY, col2X, footerY + footerH);

            try {
                const qrSize = 20;
                const qrX = col1X + ((col2X - col1X) - qrSize) / 2;
                const qrY = footerY + (footerH - qrSize) / 2 - 2;
                doc.addImage(upiQrPng, 'PNG', qrX, qrY, qrSize, qrSize);
                doc.setFontSize(8);
                doc.text("Scan to Pay", col1X + ((col2X - col1X) / 2), qrY + qrSize + 4, { align: 'center' });
            } catch (err) {
                console.error("Failed to draw QR for PDF", err);
            }
        } else {
            const middleX = pageWidth / 2;
            doc.line(middleX, footerY, middleX, footerY + footerH); // Vertical split
        }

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
            doc.text(doc.splitTextToSize(String(invoice.narration), (upiQrPng ? contentW * 0.4 : contentW * 0.5) - 6).slice(0, 4), margin + 2, bankCursorY);
        } else {
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(7.5);
            doc.text(doc.splitTextToSize('We declare that this invoice shows the actual price of the goods described and that all particulars are true and correct.', (upiQrPng ? contentW * 0.4 : contentW * 0.5) - 6), margin + 2, bankCursorY);
        }
        doc.setFont('helvetica', 'normal');

        // Right: Signature
        doc.text(`for ${companyInfo?.name}`, pageWidth - margin - 2, footerY + 4, { align: 'right' });
        doc.setFontSize(8);
        doc.text('Authorized Signatory', pageWidth - margin - 2, footerY + 28, { align: 'right' });

        // Bottom border
        doc.rect(margin, contentStartY, pageWidth - 2 * margin, (footerY + 30) - contentStartY); // Re-draw outer box to be sure it covers all

        await finishPDF(doc, action);
    };

    const handleSharePDF = () => {
        void generatePDF('share').catch(error => {
            if (/cancel/i.test(String(error?.message || error))) return;
            console.error('Invoice share failed', error);
            toast.error('Invoice PDF share nahi ho saka. Dobara try karein.');
        });
    };

    const handleDeleteVoucher = async () => {
        if (!invoice) return;
        if (!invoice.guid) {
            toast.error('Ye voucher Tally me sync nahi hua, delete queue nahi ho sakta.');
            return;
        }
        if (!window.confirm(`Voucher #${invoice.invoice_number || ''} delete karein? Tally se bhi delete hoga.`)) return;

        const toastId = toast.loading('Delete queue ho raha hai...');
        try {
            // Cloud row yahin delete nahi karte; Tally delete ke baad sync reconcile karega.
            const { error } = await supabase.from('pending_transactions').insert([{
                company_id: selectedCompany.id,
                transaction_type: 'VOUCHER_DELETE',
                status: 'pending',
                voucher_data: {
                    voucher_type_name: invoice.voucher_type,
                    voucher_number: invoice.voucher_number,
                    voucher_date: String(invoice.invoice_date || invoice.voucher_date || '').slice(0, 10),
                    tally_guid: invoice.guid,
                    tally_master_id: invoice.master_id,
                    party_name: invoice.party_ledger_name
                }
            }]);
            if (error) throw error;
            toast.success('Delete queued. Connector next sync par Tally se voucher delete karega.', { id: toastId });
            navigate(backTarget);
        } catch (err) {
            toast.error('Delete failed: ' + (err?.message || 'Unknown error'), { id: toastId });
        }
    };

    const handleWhatsAppShare = () => {
        if (!invoice) return;
        if (Capacitor.getPlatform() === 'android') { handleSharePDF(); return; }
        const voucherData = {
            id: invoice.id || id,
            voucher_number: invoice.invoice_number,
            voucher_date: invoice.invoice_date,
            voucher_type: invoice.voucher_type || 'Sales',
            party_name: invoice.party_ledger_name,
            party_gstin: invoice.party_gstin,
            party_phone: invoice.party_phone || invoice.phone,
            party_address: invoice.party_address,
            taxable_amount: invoice.taxable_amount,
            cgst_amount: invoice.cgst_amount,
            sgst_amount: invoice.sgst_amount,
            igst_amount: invoice.igst_amount,
            round_off: invoice.round_off,
            grand_total: invoice.net_amount,
            narration: invoice.narration,
            items: (items || []).map(i => ({
                name: i.stock_item_name || i.item_name || i.name || 'Item',
                quantity: i.quantity,
                unit: i.unit || '',
                rate: i.rate || 0,
                amount: i.amount || (Number(i.quantity) * Number(i.rate)),
                gstRate: i.gst_rate || 0,
                hsnCode: i.hsn_code || '',
                discount: i.discount_percent || i.discount || 0
            }))
        };
        shareVoucherOnWhatsApp(voucherData, {
            name: companyInfo?.name || selectedCompany?.name,
            gstin: companyInfo?.gstin || selectedCompany?.gstin,
            phone: companyInfo?.phone || companyInfo?.phone_number || selectedCompany?.phone,
            address: companyInfo?.address || selectedCompany?.address,
            state: companyInfo?.state || selectedCompany?.state,
            bank_name: companyInfo?.bank_name || (companyInfo?.bank_details ? String(companyInfo.bank_details) : ''),
            account_number: companyInfo?.bank_account || '',
            ifsc_code: companyInfo?.bank_ifsc || '',
            upi_id: upiId || companyInfo?.upi_id || ''
        });
    };

    const ext = useMemo(() => extractVoucherExtendedDetails(invoice || {}, invoice?.party_ledger || null), [invoice]);
    const metaPairs = useMemo(() => buildInvoiceMetaPairs(ext), [ext]);
    const eInvoiceQrUrl = useQrDataUrl(ext.eInvoice.qrCode, 150);
    const upiQrUrl = useQrDataUrl(upiId && invoice ? `upi://pay?pa=${upiId}&pn=${encodeURIComponent(companyInfo?.name || '')}&am=${invoice.net_amount || 0}&cu=INR` : '', 150);

    if (!selectedCompany) {
        return <div className="page-m3 flex justify-center items-center"><p>Please select a company first</p></div>;
    }

    if (loading && !invoice) {
        return (
            <div className="page-m3">
                <div className="page-m3__loading">
                    <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-green-700 mb-2"></div>
                    <p className="text-sm text-gray-500">Loading Invoice...</p>
                </div>
            </div>
        );
    }

    if (!invoice) {
        return <div className="page-m3 flex justify-center items-center"><p>Invoice not found</p></div>;
    }

    const totalQty = items.reduce((sum, i) => sum + (i.quantity || 0), 0);
    const vTypeL = (invoice?.voucher_type || '').toLowerCase();
    const isPurchaseVch = vTypeL.includes('purchase');
    const isReceiptVch = vTypeL.includes('receipt');
    const isContraVch = vTypeL.includes('contra');
    const isJournalVch = vTypeL.includes('journal');
    const isRcpPay = vTypeL.includes('receipt') || vTypeL.includes('payment') || isContraVch || (isJournalVch && items.length === 0);
    const vchDocTitle = isReceiptVch ? 'Receipt Voucher'
        : vTypeL.includes('payment') ? 'Payment Voucher'
        : isContraVch ? 'Contra Voucher'
        : isJournalVch ? 'Journal Voucher'
        : vTypeL.includes('credit note') ? 'Credit Note'
        : vTypeL.includes('debit note') ? 'Debit Note'
        : (isPurchaseVch ? 'Purchase Voucher' : 'Tax Invoice');
    // Receipt/Payment: Dr/Cr ledger lines (Tally voucher view)
    const isDrRow = (l) => l.is_debit === true || l.is_debit === 'true';
    const rcpLedgers = ledgerLineEntries.filter(l => l.ledger_name && Math.abs(Number(l.amount) || 0) > 0);
    const rcpDrTotal = rcpLedgers.filter(isDrRow).reduce((s, l) => s + Math.abs(Number(l.amount) || 0), 0);
    const rcpCrTotal = rcpLedgers.filter(l => !isDrRow(l)).reduce((s, l) => s + Math.abs(Number(l.amount) || 0), 0);
    const rcpParty = invoice?.party_ledger_name
        || rcpLedgers.find(l => !isDrRow(l))?.ledger_name
        || rcpLedgers.find(isDrRow)?.ledger_name || '';

    return (
        <div className="invoice-preview-page bg-[#f8f9fa] min-h-screen pb-10 font-sans">
            {/* Header Actions Portal */}
            <HeaderPortal type="title">
                <div className="invoice-header-title flex items-center gap-1.5 min-w-0">
                    <button type="button" className="invoice-preview-back" aria-label="Back" onClick={() => navigate(backTarget)}><ArrowLeft size={18} /></button>
                    <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-nowrap">
                        <h1 className="text-sm md:text-xl font-black text-[var(--on-surface)] tracking-tighter uppercase leading-none whitespace-nowrap">Invoice #{invoice?.invoice_number}</h1>
                        <div className="hidden md:flex items-center gap-1.5 shrink-0">
                            <TallyPushBadge narration={invoice?.narration} />
                            <VoucherEditHistory compact companyId={selectedCompany?.id} voucherId={invoice?.id || id} voucherGuid={invoice?.guid} />
                        </div>
                    </div>
                    <div className="flex items-center gap-1.5 flex-wrap mt-0.5">
                        <p className="hidden md:block text-[9px] font-bold text-[var(--text-muted)] uppercase tracking-widest">{invoice?.voucher_type} - {formatDate(invoice?.invoice_date)}</p>
                        <div className="flex md:hidden items-center gap-1.5">
                            <TallyPushBadge narration={invoice?.narration} />
                            <VoucherEditHistory compact companyId={selectedCompany?.id} voucherId={invoice?.id || id} voucherGuid={invoice?.guid} />
                        </div>
                    </div>
                    </div>
                </div>
            </HeaderPortal>

            <HeaderPortal type="actions">
                <div className="invoice-header-actions flex items-center gap-1 md:gap-2">
                    <button
                        onClick={handleWhatsAppShare}
                        className="p-1.5 md:p-2 md:px-3 md:py-2 bg-emerald-500 hover:bg-emerald-600 text-white rounded-lg md:rounded-xl flex items-center gap-1.5 transition-all active:scale-95"
                        title="WhatsApp"
                        aria-label="Share on WhatsApp"
                    >
                        <MessageCircle size={16} />
                        <span className="hidden md:inline text-[10px] font-bold uppercase tracking-wider">WhatsApp</span>
                    </button>
                    <button
                        onClick={handleSharePDF}
                        className="p-1.5 md:p-2 md:px-3 md:py-2 bg-blue-500 hover:bg-blue-600 text-white rounded-lg md:rounded-xl flex items-center gap-1.5 transition-all active:scale-95"
                        title="Share"
                        aria-label="Share PDF"
                    >
                        <Share2 size={16} />
                        <span className="hidden md:inline text-[10px] font-bold uppercase tracking-wider">Share</span>
                    </button>
                    <button
                        onClick={() => generatePDF('download')}
                        className="p-1.5 md:p-2 md:px-3 md:py-2 bg-purple-500 hover:bg-purple-600 text-white rounded-lg md:rounded-xl flex items-center gap-1.5 transition-all active:scale-95"
                        title="Download"
                        aria-label="Download PDF"
                    >
                        <Download size={16} />
                        <span className="hidden md:inline text-[10px] font-bold uppercase tracking-wider">Download</span>
                    </button>
                    <button
                        onClick={() => setActionsOpen(o => !o)}
                        className="hidden md:flex p-1.5 md:p-2 bg-slate-600 hover:bg-slate-700 text-white rounded-lg md:rounded-xl items-center transition-all active:scale-95"
                        title="Edit / delete voucher"
                        aria-label="Edit or delete voucher"
                    >
                        <MoreVertical size={16} />
                    </button>
                    <button
                        onClick={() => setTemplateSettingsOpen(true)}
                        className="p-1.5 md:p-2 md:px-3 md:py-2 bg-amber-500 hover:bg-amber-600 text-white rounded-lg md:rounded-xl flex items-center gap-1.5 transition-all active:scale-95"
                        title="Invoice settings"
                        aria-label="Invoice settings"
                    >
                        <Settings2 size={16} />
                        <span className="hidden md:inline text-[10px] font-bold uppercase tracking-wider">Settings</span>
                    </button>
                </div>
            </HeaderPortal>

            {/* Edit / delete menu: desktop ⋮ in header, mobile pencil FAB */}
            {actionsOpen && (
                <>
                    <div className="fixed inset-0 z-[70] bg-black/20" onClick={() => setActionsOpen(false)} />
                    <div className="fixed z-[71] right-3 top-3 md:top-16 w-44 rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-2xl overflow-hidden">
                        <button
                            type="button"
                            onClick={() => { setActionsOpen(false); navigate(`/edit-invoice/${id}`); }}
                            className="w-full flex items-center gap-2 px-4 py-3 text-sm font-semibold text-[var(--on-surface)] hover:bg-[var(--surface-variant)]"
                        >
                            <Edit size={16} /> Edit voucher
                        </button>
                        <button
                            type="button"
                            onClick={() => { setActionsOpen(false); void handleDeleteVoucher(); }}
                            className="w-full flex items-center gap-2 px-4 py-3 text-sm font-semibold text-rose-500 hover:bg-rose-500/10"
                        >
                            <Trash2 size={16} /> Delete voucher
                        </button>
                    </div>
                </>
            )}

            <button
                type="button"
                onClick={() => setActionsOpen(o => !o)}
                aria-label="Edit or delete voucher"
                className="md:hidden fixed bottom-44 right-3 z-[60] h-11 w-11 rounded-full bg-slate-700/95 text-white shadow-xl flex items-center justify-center active:scale-95"
            >
                <Pencil size={18} />
            </button>

            {/* Universal Document Preview (Scales for Mobile) */}
            <div className="invoice-preview-label md:hidden"><span>INVOICE PREVIEW</span><span>#{invoice?.invoice_number || '—'}</span></div>
            <div className="invoice-preview-document w-full flex justify-center items-start overflow-x-auto pt-2">
                <div className="relative w-full">
                    {template !== 'classic' ? <InvoiceStyledDocument invoice={invoice} company={companyInfo} items={items} ledgerEntries={rcpLedgers} visibility={columnVisibility} theme={activeTemplate} formatDate={formatDate} numberToWords={numberToWords} hsnSummary={hsnSummary} upiId={upiId} upiQrUrl={upiQrUrl} /> : <div
                        className={`invoice-document-style invoice-style-${activeTemplate.id} shadow-[0_20px_60px_-15px_rgba(0,0,0,0.15)] bg-white border border-gray-300 printable-content text-slate-900 mx-auto`}
                        style={{
                            width: isMobile ? '100%' : `${210 * scale}mm`,
                            transformOrigin: 'top center',
                            transition: 'width 0.2s ease-out',
                            color: '#0f172a',
                            WebkitTextFillColor: '#0f172a',
                            '--invoice-accent': activeTemplate.color,
                            '--invoice-tint': `rgb(${activeTemplate.tint.join(' ')})`
                        }}
                    >
                        <div className={`${isMobile ? 'p-2' : 'p-6 md:p-8'} h-full flex flex-col relative`}>
                            {/* Tally Style Border Container */}
                            <div className="border-2 border-black h-full flex flex-col text-[10px] md:text-xs">

                                {/* Header Section - Tally Style: Only show fields that have data */}
                                <div className="border-b-2 border-black">
                                    {/* Mobile: All-in-one compact row */}
                                    <div className="md:hidden">
                                        <div className="flex items-center justify-between p-1 border-b border-black bg-gray-50">
                                            <span className="text-[8px] font-bold uppercase">{isPurchaseVch ? 'Purchase Voucher' : 'Tax Invoice'}</span>
                                            <span className="text-[7px] font-bold">#{invoice.invoice_number}</span>
                                            <span className="text-[7px]">{formatDate(invoice.invoice_date)}</span>
                                        </div>
                                        <div className="grid grid-cols-[1fr_auto] gap-x-2 p-1">
                                            <div className="min-w-0">
                                                {isPurchaseVch ? (
                                                    <>
                                                        <p className="text-[9px] font-black uppercase truncate">{invoice.party_ledger_name}</p>
                                                        {invoice.party_gstin && <p className="text-[7px]"><span className="font-semibold">GSTIN:</span> {invoice.party_gstin}</p>}
                                                        {(invoice.party_state || invoice.place_of_supply) && <p className="text-[7px]">{invoice.party_state || invoice.place_of_supply}</p>}
                                                    </>
                                                ) : (
                                                    <>
                                                        <p className="text-[9px] font-black uppercase truncate">{companyInfo?.name}</p>
                                                        {companyInfo?.gstin && <p className="text-[7px]"><span className="font-semibold">GSTIN:</span> {companyInfo.gstin}</p>}
                                                        {companyInfo?.state && <p className="text-[7px]">{companyInfo.state}</p>}
                                                        {companyInfo?.phone && <p className="text-[7px]">Contact: {companyInfo.phone}</p>}
                                                    </>
                                                )}
                                            </div>
                                            <div className="text-right text-[7px] space-y-px">
                                                {companyInfo?.address && <p className="truncate max-w-[120px]">{companyInfo.address}</p>}
                                                {invoice.payment_mode && <p className="font-semibold">{invoice.payment_mode}</p>}
                                            </div>
                                        </div>
                                    </div>

                                    {/* Desktop: Full Tally-style layout */}
                                    <div className="hidden md:grid md:grid-cols-2">
                                        {/* Header-left: sale firm info, purchase me party (supplier) upar */}
                                        <div className={`p-4 border-r-2 border-black flex flex-col justify-center ${isPurchaseVch ? 'bg-gray-50' : ''}`}>
                                            {isPurchaseVch ? (
                                                <>
                                                    <div className="text-[10px] font-bold text-gray-500 border-b border-gray-300 mb-1">Party (Supplier)</div>
                                                    <h1 className="text-lg font-bold uppercase tracking-tight mb-1">{invoice.party_ledger_name}</h1>
                                                    {invoice.party_address && <p className="text-xs whitespace-pre-wrap leading-tight mb-2">{invoice.party_address}</p>}
                                                    <div className="text-xs space-y-0">
                                                        {invoice.party_gstin && <p><span className="font-semibold">GSTIN/UIN:</span> {invoice.party_gstin}</p>}
                                                        {(invoice.party_state || invoice.place_of_supply) && <p><span className="font-semibold">State:</span> {invoice.party_state || invoice.place_of_supply}</p>}
                                                    </div>
                                                </>
                                            ) : (
                                                <>
                                                    <h1 className="text-lg font-bold uppercase tracking-tight mb-1">{companyInfo?.name}</h1>
                                                    {(companyInfo?.address) && (
                                                        <p className="text-xs whitespace-pre-wrap leading-tight mb-2">
                                                            {companyInfo?.address}
                                                        </p>
                                                    )}
                                                    <div className="text-xs space-y-0">
                                                        {(companyInfo?.gstin) && (
                                                            <p><span className="font-semibold">GSTIN/UIN:</span> {companyInfo.gstin}</p>
                                                        )}
                                                        {(companyInfo?.state) && (
                                                            <p><span className="font-semibold">State:</span> {companyInfo.state}</p>
                                                        )}
                                                        {(companyInfo?.email) && (
                                                            <p><span className="font-semibold">Email:</span> {companyInfo.email}</p>
                                                        )}
                                                        {(companyInfo?.phone) && (
                                                            <p><span className="font-semibold">Contact:</span> {companyInfo.phone}</p>
                                                        )}
                                                    </div>
                                                </>
                                            )}
                                        </div>

                                        {/* Invoice Info - Right (Tally: only show filled fields) */}
                                        <div className="flex flex-col">
                                            <div className="p-2 border-b-2 border-black text-center bg-gray-50">
                                                <h2 className="text-base font-bold uppercase tracking-wider">
                                                    {vchDocTitle}
                                                </h2>
                                                {ext.hasStatusBadges && (
                                                    <div className="flex flex-wrap justify-center gap-1 mt-1">
                                                        {ext.isCancelled && <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 text-[9px] font-bold uppercase">Cancelled</span>}
                                                        {ext.isOptional && <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[9px] font-bold uppercase">Optional</span>}
                                                        {ext.isPostDated && <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[9px] font-bold uppercase">Post-Dated</span>}
                                                        {ext.statutory.isReverseCharge && <span className="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 text-[9px] font-bold uppercase">RCM</span>}
                                                    </div>
                                                )}
                                            </div>
                                            <div className="flex-grow text-xs">
                                                {/* Invoice No & Date - always shown */}
                                                <div className="grid grid-cols-2">
                                                    <div className="p-2 border-r border-black border-b border-black">
                                                        <p className="font-semibold">Invoice No.</p>
                                                        <p className="font-bold text-sm">{invoice.invoice_number}</p>
                                                    </div>
                                                    <div className="p-2 border-b border-black">
                                                        <p className="font-semibold">Dated</p>
                                                        <p className="font-bold">{formatDate(invoice.invoice_date)}</p>
                                                    </div>
                                                </div>
                                                {/* Only populated Tally reference/dispatch/order pairs (zero blank boxes) */}
                                                {metaPairs.length > 0 && (
                                                    <div className="grid grid-cols-2 border-t border-black">
                                                        {metaPairs.map((pair, idx) => (
                                                            <div
                                                                key={idx}
                                                                className={`p-1.5 border-b border-black ${idx % 2 === 0 && idx + 1 < metaPairs.length ? 'border-r border-black' : ''} ${idx === metaPairs.length - 1 && idx % 2 === 0 ? 'col-span-2' : ''}`}
                                                            >
                                                                <p className="font-semibold text-[10px]">{pair.label}</p>
                                                                <p className="text-[11px]">{pair.value}</p>
                                                            </div>
                                                        ))}
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                    </div>
                                </div>

                                {!isRcpPay && (<>
                                {/* Band below header: sale = Buyer (party), purchase = Firm details (apna) */}
                                <div className="border-b-2 border-black p-0">
                                    {/* Mobile: Compact single-line */}
                                    <div className="md:hidden flex items-center justify-between p-1 bg-gray-100 border-b border-black">
                                        <div className="min-w-0 flex-1">
                                            <span className="text-[7px] font-bold uppercase">{isPurchaseVch ? 'Purchaser: ' : 'Buyer: '}</span>
                                            <span className="text-[8px] font-black uppercase truncate">{isPurchaseVch ? (companyInfo?.name || '') : invoice.party_ledger_name}</span>
                                            {isPurchaseVch
                                                ? companyInfo?.gstin && <span className="text-[7px] ml-1">GSTIN: {companyInfo.gstin}</span>
                                                : invoice.party_gstin && <span className="text-[7px] ml-1">GSTIN: {invoice.party_gstin}</span>}
                                        </div>
                                        {!isPurchaseVch && (invoice.party_state || invoice.place_of_supply) && (
                                            <span className="text-[7px] shrink-0 ml-1">{invoice.party_state || invoice.place_of_supply}</span>
                                        )}
                                    </div>
                                    <div className="md:hidden px-1 text-[8px] space-y-0.5 pb-1">
                                        {isPurchaseVch && companyInfo?.phone && <p>Contact: {companyInfo.phone}</p>}
                                        {!isPurchaseVch && ext.partyAddress && (
                                            <p className="whitespace-pre-wrap break-words">{ext.partyAddress}</p>
                                        )}
                                        {!isPurchaseVch && ext.hasConsignee && (
                                            <p className="pt-0.5 text-[7.5px] border-t border-gray-300">
                                                <b>Ship To:</b> {[ext.consignee.name, ext.consignee.address, ext.consignee.state, ext.consignee.pincode, ext.consignee.gstin ? `GSTIN ${ext.consignee.gstin}` : ''].filter(Boolean).join(', ')}
                                            </p>
                                        )}
                                        {metaPairs.length > 0 && (
                                            <p className="pt-0.5 text-[7.5px] border-t border-gray-300">
                                                {metaPairs.map((p) => `${p.label}: ${p.value}`).join(' • ')}
                                            </p>
                                        )}
                                    </div>
                                    {/* Desktop: Full details */}
                                    <div className="hidden md:block">
                                        <div className={(!isPurchaseVch && ext.hasConsignee) ? 'grid md:grid-cols-2' : ''}>
                                            <div className={(!isPurchaseVch && ext.hasConsignee) ? 'md:border-r-2 border-black' : ''}>
                                                <div className="bg-gray-100 px-2 py-1 text-[10px] font-bold border-b border-black uppercase">{isPurchaseVch ? 'Firm Details (Purchaser)' : 'Buyer (Bill to)'}</div>
                                                <div className="p-2 text-[10px]">
                                                    {isPurchaseVch ? (
                                                        <>
                                                            <p className="font-bold text-sm uppercase">{companyInfo?.name}</p>
                                                            {companyInfo?.address && <p className="whitespace-pre-wrap max-w-md my-1">{companyInfo.address}</p>}
                                                            <div className="flex flex-wrap gap-4 mt-2">
                                                                {companyInfo?.gstin && <p><span className="font-semibold">GSTIN/UIN:</span> {companyInfo.gstin}</p>}
                                                                {companyInfo?.phone && <p><span className="font-semibold">Contact:</span> {companyInfo.phone}</p>}
                                                                {companyInfo?.email && <p><span className="font-semibold">Email:</span> {companyInfo.email}</p>}
                                                            </div>
                                                        </>
                                                    ) : (
                                                        <>
                                                            <p
                                                                className="font-bold text-sm uppercase cursor-pointer hover:text-blue-600 transition-colors"
                                                                onClick={() => invoice.party_ledger_id && navigate(`/ledgers/${invoice.party_ledger_id}`)}
                                                            >
                                                                {ext.partyMailingName || invoice.party_ledger_name}
                                                            </p>
                                                            {ext.partyAddress && <p className="whitespace-pre-wrap max-w-md my-1">{ext.partyAddress}</p>}
                                                            <div className="flex flex-wrap gap-4 mt-1.5">
                                                                {ext.partyGstin && <p><span className="font-semibold">GSTIN/UIN:</span> {ext.partyGstin}</p>}
                                                                {(ext.partyState || ext.partyPincode || ext.placeOfSupply) && (
                                                                    <p><span className="font-semibold">State Name:</span> {[ext.partyState, ext.partyPincode].filter(Boolean).join(' - ') || ext.placeOfSupply}</p>
                                                                )}
                                                            </div>
                                                        </>
                                                    )}
                                                </div>
                                            </div>
                                            {!isPurchaseVch && ext.hasConsignee && (
                                                <div>
                                                    <div className="bg-gray-100 px-2 py-1 text-[10px] font-bold border-b border-t md:border-t-0 border-black uppercase">Consignee (Ship to)</div>
                                                    <div className="p-2 text-[10px]">
                                                        {ext.consignee.name && <p className="font-bold text-sm uppercase">{ext.consignee.name}</p>}
                                                        {ext.consignee.address && <p className="whitespace-pre-wrap max-w-md my-1">{ext.consignee.address}</p>}
                                                        <div className="flex flex-wrap gap-4 mt-1.5">
                                                            {ext.consignee.gstin && <p><span className="font-semibold">GSTIN/UIN:</span> {ext.consignee.gstin}</p>}
                                                            {(ext.consignee.state || ext.consignee.pincode || ext.consignee.country) && (
                                                                <p>{[ext.consignee.state, ext.consignee.pincode, ext.consignee.country].filter(Boolean).join(', ')}</p>
                                                            )}
                                                        </div>
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                    {ext.hasEInvoice && (
                                        <div className="border-t border-black bg-emerald-50/40 px-1.5 md:px-2 py-1 md:py-1.5 flex items-center justify-between gap-2 md:gap-3 text-[8px] md:text-[10px]">
                                            <div className="space-y-0.5 min-w-0">
                                                <p className="font-bold uppercase text-emerald-900">GST e-Invoice {ext.eInvoice.cancelled ? '(Cancelled)' : ''}</p>
                                                {ext.eInvoice.irn && <p className="font-mono break-all"><span className="font-semibold">IRN:</span> {ext.eInvoice.irn}</p>}
                                                {(ext.eInvoice.ackNo || ext.eInvoice.ackDate) && (
                                                    <p>
                                                        {[ext.eInvoice.ackNo ? `Ack No: ${ext.eInvoice.ackNo}` : '', ext.eInvoice.ackDate ? `Ack Date: ${formatShortDate(ext.eInvoice.ackDate)}` : ''].filter(Boolean).join('  •  ')}
                                                    </p>
                                                )}
                                            </div>
                                            {eInvoiceQrUrl && <img src={eInvoiceQrUrl} alt="e-Invoice QR" className="w-11 h-11 md:w-16 md:h-16 border border-black bg-white p-0.5 shrink-0" />}
                                        </div>
                                    )}
                                    {ext.hasEwayBill && (
                                        <div className="border-t border-black bg-blue-50/40 px-1.5 md:px-2 py-1 flex flex-wrap gap-x-3 md:gap-x-4 gap-y-0.5 text-[7.5px] md:text-[10px]">
                                            <span className="font-bold uppercase">E-Way Bill:</span>
                                            {ext.ewayBill.billNumber && <span className="font-mono">No. <b>{ext.ewayBill.billNumber}</b></span>}
                                            {ext.ewayBill.billDate && <span>Dt. <b>{formatShortDate(ext.ewayBill.billDate)}</b></span>}
                                            {ext.ewayBill.distanceKm && <span><b>{ext.ewayBill.distanceKm} km</b></span>}
                                            {ext.ewayBill.transportMode && <span>Mode: <b>{ext.ewayBill.transportMode}</b></span>}
                                            {ext.ewayBill.vehicleNumber && <span>Vehicle: <b className="font-mono">{ext.ewayBill.vehicleNumber}</b></span>}
                                            {ext.ewayBill.transporterName && <span>Transporter: <b>{ext.ewayBill.transporterName}</b></span>}
                                        </div>
                                    )}
                                    {invoice.place_of_supply && (
                                        <p className="px-1 py-0.5 text-[8px] md:px-2 md:text-[10px]">
                                            <span className="font-semibold">Place of Supply:</span> {invoice.place_of_supply}
                                        </p>
                                    )}
                                </div>

                                {/* Items Table - Tally Style: only show columns that have data */}
                                <div className="flex-grow border-b-2 border-black relative overflow-x-auto">
                                  <div className="min-w-[310px] md:min-w-[480px] h-full flex flex-col">
                                    {/* Table Header */}
                                    <div className="flex text-[7px] md:text-[10px] font-bold border-b border-black text-center bg-gray-50">
                                        <div className="w-5 md:w-10 p-0.5 md:p-1.5 border-r border-black">#</div>
                                        <div className="flex-1 min-w-[60px] p-0.5 md:p-1.5 border-r border-black text-left">Description</div>
                                        {columnVisibility.hasHSN && <div className="w-8 md:w-16 p-0.5 md:p-1.5 border-r border-black">HSN</div>}
                                        {columnVisibility.hasGST && <div className="w-7 md:w-12 p-0.5 md:p-1.5 border-r border-black">GST</div>}
                                        {columnVisibility.hasCess && <div className="w-7 md:w-12 p-0.5 md:p-1.5 border-r border-black">Cess</div>}
                                        {columnVisibility.hasQty && <div className="w-7 md:w-14 p-0.5 md:p-1.5 border-r border-black">Qty</div>}
                                        {columnVisibility.hasRate && <div className="w-10 md:w-20 p-0.5 md:p-1.5 border-r border-black">Rate</div>}
                                        {columnVisibility.hasUnit && <div className="w-5 md:w-10 p-0.5 md:p-1.5 border-r border-black">Per</div>}
                                        {columnVisibility.hasDiscount && <div className="w-8 md:w-16 p-0.5 md:p-1.5 border-r border-black">Disc %</div>}
                                        <div className="w-12 md:w-24 p-0.5 md:p-1.5 text-right">Amount</div>
                                    </div>

                                    {/* Table Body - Rows */}
                                    <div className="flex-grow text-[8px] md:text-[10px] relative">
                                        {items.map((item, idx) => {
                                            const hsnData = hsnSummary.find(h => h.hsn === summaryHsn(item.hsn_code));
                                            const displayGstRate = item.gst_rate > 0 ? item.gst_rate : (hsnData?.gst_rate || 0);
                                            const subText = formatItemSubLine(item);
                                            const itemCessRate = Number(item.cess_rate ?? item.raw_data?.cess_rate ?? 0);

                                            return (
                                                <div key={idx} className="flex border-b border-gray-300 last:border-0 sticky-row">
                                                    <div className="w-5 md:w-10 p-0.5 md:p-1.5 border-r border-black text-center">{idx + 1}</div>
                                                    <div className="flex-1 min-w-[60px] p-0.5 md:p-1.5 border-r border-black font-semibold text-left">
                                                        <span
                                                            className="cursor-pointer hover:text-blue-600 transition-colors"
                                                            onClick={() => item.stock_item_id && navigate(`/stock/${item.stock_item_id}`)}
                                                        >
                                                            {item.stock_item_name}
                                                        </span>
                                                        {subText && (
                                                            <div className="font-normal text-[7px] md:text-[9px] text-gray-600 mt-0.5 whitespace-pre-line">
                                                                {subText}
                                                            </div>
                                                        )}
                                                    </div>
                                                    {columnVisibility.hasHSN && <div className="w-8 md:w-16 p-0.5 md:p-1.5 border-r border-black text-center">{item.hsn_code && item.hsn_code !== '-' ? item.hsn_code : ''}</div>}
                                                    {columnVisibility.hasGST && <div className="w-7 md:w-12 p-0.5 md:p-1.5 border-r border-black text-center">{displayGstRate > 0 ? `${displayGstRate}%` : ''}</div>}
                                                    {columnVisibility.hasCess && <div className="w-7 md:w-12 p-0.5 md:p-1.5 border-r border-black text-center">{itemCessRate > 0 ? `${itemCessRate}%` : ''}</div>}
                                                    {columnVisibility.hasQty && <div className="w-7 md:w-14 p-0.5 md:p-1.5 border-r border-black text-center font-bold">{item.quantity}</div>}
                                                    {columnVisibility.hasRate && <div className="w-10 md:w-20 p-0.5 md:p-1.5 border-r border-black text-right">{formatNumber(item.rate)}</div>}
                                                    {columnVisibility.hasUnit && <div className="w-5 md:w-10 p-0.5 md:p-1.5 border-r border-black text-center">{item.unit}</div>}
                                                    {columnVisibility.hasDiscount && <div className="w-8 md:w-16 p-0.5 md:p-1.5 border-r border-black text-right">
                                                        {(Number(item.discount) > 0 || Number(item.discount_percent) > 0) ? (item.discount || item.discount_percent) + '%' : ''}
                                                    </div>}
                                                    <div className="w-12 md:w-24 p-0.5 md:p-1.5 text-right font-bold">{formatNumber(item.amount)}</div>
                                                </div>
                                            );
                                        })}
                                    </div>

                                    {/* Totals Row */}
                                    <div className="flex border-t-2 border-black font-bold text-[8px] md:text-[10px] bg-gray-50">
                                        <div className="w-5 md:w-10 p-0.5 md:p-1.5 border-r border-black text-center"></div>
                                        <div className="flex-1 min-w-[60px] p-0.5 md:p-1.5 border-r border-black text-right font-bold">Total</div>
                                        {columnVisibility.hasHSN && <div className="w-8 md:w-16 p-0.5 md:p-1.5 border-r border-black"></div>}
                                        {columnVisibility.hasGST && <div className="w-7 md:w-12 p-0.5 md:p-1.5 border-r border-black"></div>}
                                        {columnVisibility.hasCess && <div className="w-7 md:w-12 p-0.5 md:p-1.5 border-r border-black"></div>}
                                        {columnVisibility.hasQty && <div className="w-7 md:w-14 p-0.5 md:p-1.5 border-r border-black text-center font-bold">{totalQty}</div>}
                                        {columnVisibility.hasRate && <div className="w-10 md:w-20 p-0.5 md:p-1.5 border-r border-black"></div>}
                                        {columnVisibility.hasUnit && <div className="w-5 md:w-10 p-0.5 md:p-1.5 border-r border-black"></div>}
                                        {columnVisibility.hasDiscount && <div className="w-8 md:w-16 p-0.5 md:p-1.5 border-r border-black"></div>}
                                        <div className="w-12 md:w-24 p-0.5 md:p-1.5 text-right font-bold">{formatNumber(invoice.taxable_amount)}</div>
                                    </div>
                                  </div>
                                </div>

                                {/* Bottom Section: Words & Tax Breakdown */}
                                <div className="grid grid-cols-1 md:grid-cols-2 border-b-2 border-black text-[8px] md:text-[10px]">
                                    {/* Left: Amount in Words */}
                                    <div className="p-1 md:p-2 border-r-0 md:border-r-2 border-black">
                                        <p className="text-[7px] md:text-[10px] text-gray-500 mb-0.5">Amount Chargeable (in words)</p>
                                        <p className="font-bold italic text-[9px] md:text-sm">{numberToWords(invoice.net_amount)}</p>
                                    </div>

                                    {/* Right: Tax Amounts */}
                                    <div className="text-right">
                                        {invoice.cgst_amount > 0 && (
                                            <div className="flex justify-between p-0.5 md:p-1.5 border-b border-dotted border-gray-400">
                                                <span className="italic px-1 md:px-2">CGST Amount</span>
                                                <span className="font-semibold px-1 md:px-2">{formatNumber(invoice.cgst_amount)}</span>
                                            </div>
                                        )}
                                        {invoice.sgst_amount > 0 && (
                                            <div className="flex justify-between p-0.5 md:p-1.5 border-b border-dotted border-gray-400">
                                                <span className="italic px-1 md:px-2">SGST Amount</span>
                                                <span className="font-semibold px-1 md:px-2">{formatNumber(invoice.sgst_amount)}</span>
                                            </div>
                                        )}
                                        {invoice.igst_amount > 0 && (
                                            <div className="flex justify-between p-0.5 md:p-1.5 border-b border-dotted border-gray-400">
                                                <span className="italic px-1 md:px-2">IGST Amount</span>
                                                <span className="font-semibold px-1 md:px-2">{formatNumber(invoice.igst_amount)}</span>
                                            </div>
                                        )}
                                        {invoice.cess_amount > 0 && (
                                            <div className="flex justify-between p-0.5 md:p-1.5 border-b border-dotted border-gray-400">
                                                <span className="italic px-1 md:px-2">Cess Amount</span>
                                                <span className="font-semibold px-1 md:px-2">{formatNumber(invoice.cess_amount)}</span>
                                            </div>
                                        )}
                                        {(invoice.adjustments || []).map(({ label, amount }) => (
                                            <div key={label} className="flex justify-between p-0.5 md:p-1.5 border-b border-dotted border-gray-400">
                                                <span className="italic px-1 md:px-2">{label}</span>
                                                <span className="font-semibold px-1 md:px-2">{formatNumber(amount)}</span>
                                            </div>
                                        ))}
                                        {columnVisibility.hasRoundOff && (
                                            <div className="flex justify-between p-0.5 md:p-1.5 border-b border-dotted border-gray-400">
                                                <span className="italic px-1 md:px-2">Round Off</span>
                                                <span className="font-semibold px-1 md:px-2">{formatNumber(invoice.round_off)}</span>
                                            </div>
                                        )}
                                        <div className="flex justify-between p-1 md:p-2 bg-gray-100 font-bold text-[9px] md:text-sm border-t border-black">
                                            <span>Total (INR)</span>
                                            <span>INR {formatNumber(invoice.net_amount)}</span>
                                        </div>
                                </div>
                                </div>
                                {ext.billAllocations.length > 0 && (
                                    <div className="border-b-2 border-black px-2 py-1 text-[8px] md:text-[10px] bg-gray-50 flex flex-wrap gap-x-4 gap-y-0.5">
                                        <span className="font-bold">Bill References:</span>
                                        {ext.billAllocations.map((b, i) => (
                                            <span key={i}>
                                                {b.bill_name || b.bill_type}{b.credit_period ? ` [${b.credit_period}]` : ''}{b.amount > 0 ? ` (Rs. ${formatNumber(b.amount)})` : ''}
                                            </span>
                                        ))}
                                    </div>
                                )}
                                {ext.hasBankAllocations && (
                                    <div className="border-b-2 border-black px-2 py-1 text-[8px] md:text-[10px] bg-gray-50 flex flex-wrap gap-x-4 gap-y-0.5">
                                        <span className="font-bold">Bank / Instrument:</span>
                                        {ext.bankAllocations.map((b, i) => (
                                            <span key={i}>
                                                {[b.transaction_type, b.instrument_number ? `Inst ${b.instrument_number}` : '', b.instrument_date ? formatShortDate(b.instrument_date) : '', b.bank_name, b.payment_favouring ? `Favouring ${b.payment_favouring}` : '', b.ifsc_code ? `IFSC ${b.ifsc_code}` : ''].filter(Boolean).join(' • ')}
                                            </span>
                                        ))}
                                    </div>
                                )}
                                {ext.hasCostCentres && (
                                    <div className="border-b-2 border-black px-2 py-1 text-[8px] md:text-[10px] bg-gray-50 flex flex-wrap gap-x-4 gap-y-0.5">
                                        <span className="font-bold">Cost Centres:</span>
                                        {ext.costCentreAllocations.map((c, i) => (
                                            <span key={i}>
                                                {c.category ? `${c.category} / ` : ''}{c.cost_centre}{c.amount > 0 ? ` (Rs. ${formatNumber(c.amount)})` : ''}
                                            </span>
                                        ))}
                                    </div>
                                )}
                                </>)}

                                {/* Receipt / Payment: Tally-style Dr/Cr voucher */}
                                {isRcpPay && (
                                    <div className="flex-grow flex flex-col border-b-2 border-black">
                                        {/* Title strip */}
                                        <div className="flex justify-between items-center p-1.5 md:p-2 border-b border-black bg-gray-50">
                                            <span className="font-bold uppercase text-sm">{vchDocTitle}</span>
                                            <span className="text-[9px] md:text-xs">Vch No: <b>{invoice.invoice_number}</b> &nbsp; Dated: {formatDate(invoice.invoice_date)}</span>
                                        </div>
                                        {/* Particulars Dr/Cr table */}
                                        <table className="w-full text-[9px] md:text-xs border-collapse">
                                            <thead>
                                                <tr className="bg-gray-100 border-b border-black">
                                                    <th className="border-r border-black p-1.5 text-left">Particulars</th>
                                                    <th className="border-r border-black p-1.5 text-right w-24 md:w-32">Debit (Dr)</th>
                                                    <th className="p-1.5 text-right w-24 md:w-32">Credit (Cr)</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {rcpLedgers.length === 0 && (
                                                    <tr><td colSpan="3" className="p-2 text-center text-gray-500">No ledger entries</td></tr>
                                                )}
                                                {rcpLedgers.map((l, i) => {
                                                    const dr = isDrRow(l);
                                                    const amt = Math.abs(Number(l.amount) || 0);
                                                    return (
                                                        <tr key={i} className="border-b border-gray-300">
                                                            <td className="border-r border-black p-1.5">
                                                                <span className="font-semibold">{dr ? <><span className="mr-1">Dr</span>{l.ledger_name}</> : <>{l.ledger_name}<span className="ml-1">Cr</span></>}</span>
                                                            </td>
                                                            <td className="border-r border-black p-1.5 text-right">{dr ? formatNumber(amt) : ''}</td>
                                                            <td className="p-1.5 text-right">{!dr ? formatNumber(amt) : ''}</td>
                                                        </tr>
                                                    );
                                                })}
                                                <tr className="border-t-2 border-black font-bold bg-gray-50">
                                                    <td className="border-r border-black p-1.5 text-right">Total</td>
                                                    <td className="border-r border-black p-1.5 text-right">{formatNumber(rcpDrTotal)}</td>
                                                    <td className="p-1.5 text-right">{formatNumber(rcpCrTotal)}</td>
                                                </tr>
                                            </tbody>
                                        </table>
                                        {/* Statement line */}
                                        <div className="p-2 md:p-3 text-[9px] md:text-xs">
                                            {isReceiptVch ? (
                                                <p>Received with thanks from <b className="uppercase">{rcpParty}</b> a sum of <b>Rs. {formatNumber(invoice.net_amount)}</b>{invoice.payment_mode ? <> by {invoice.payment_mode}</> : null}.</p>
                                            ) : (
                                                <p>Paid to <b className="uppercase">{rcpParty}</b> a sum of <b>Rs. {formatNumber(invoice.net_amount)}</b>{invoice.payment_mode ? <> by {invoice.payment_mode}</> : null}.</p>
                                            )}
                                        </div>
                                        {/* Words + Narration */}
                                        <div className="mt-auto p-2 border-t border-gray-300 text-[9px] md:text-xs">
                                            <p>
                                                <span className="text-gray-500">Amount (in words): </span>
                                                <span className="font-bold italic">{numberToWords(invoice.net_amount)}</span>
                                            </p>
                                            {invoice.narration && <p className="mt-1"><span className="text-gray-500">Narration: </span><span className="italic">{invoice.narration}</span></p>}
                                            {ext.billAllocations.length > 0 && (
                                                <p className="mt-1"><span className="text-gray-500">Bills: </span><b>{ext.billAllocations.map(b => `${b.bill_name || b.bill_type}${b.amount > 0 ? ` (Rs. ${formatNumber(b.amount)})` : ''}`).join(' | ')}</b></p>
                                            )}
                                            {ext.hasBankAllocations && (
                                                <p className="mt-1"><span className="text-gray-500">Bank / Instrument: </span><b>{ext.bankAllocations.map(b => [b.transaction_type, b.instrument_number ? `Inst ${b.instrument_number}` : '', b.instrument_date ? formatShortDate(b.instrument_date) : '', b.bank_name, b.ifsc_code ? `IFSC ${b.ifsc_code}` : ''].filter(Boolean).join(' • ')).join(' | ')}</b></p>
                                            )}
                                            {ext.hasCostCentres && (
                                                <p className="mt-1"><span className="text-gray-500">Cost Centres: </span><b>{ext.costCentreAllocations.map(c => `${c.cost_centre}${c.amount > 0 ? ` (Rs. ${formatNumber(c.amount)})` : ''}`).join(' | ')}</b></p>
                                            )}
                                        </div>
                                    </div>
                                )}

                                {/* HSN/SAC Summary (If GST) */}
                                {columnVisibility.hasGST && (
                                    <div className="border-b-2 border-black p-1 md:p-2">
                                        <p className="text-[7px] md:text-[10px] font-bold underline mb-1">Tax Analysis:</p>
                                        <div className="overflow-x-auto">
                                        <table className="w-full text-[7px] md:text-[9px] border border-black text-center min-w-[300px]">
                                            <thead>
                                                <tr className="bg-gray-100 border-b border-black">
                                                    <th className="border-r border-black">HSN/SAC</th>
                                                    <th className="border-r border-black">Taxable Value</th>
                                                    {columnVisibility.isIGST ? (
                                                        <>
                                                            <th className="border-r border-black" colSpan="2">Integrated Tax</th>
                                                            <th>Total Tax</th>
                                                        </>
                                                    ) : (
                                                        <>
                                                            <th className="border-r border-black" colSpan="2">Central Tax</th>
                                                            <th className="border-r border-black" colSpan="2">State Tax</th>
                                                            <th>Total Tax</th>
                                                        </>
                                                    )}
                                                </tr>
                                                <tr className="bg-gray-50 border-b border-black">
                                                    <th className="border-r border-black"></th>
                                                    <th className="border-r border-black"></th>
                                                    {columnVisibility.isIGST ? (
                                                        <>
                                                            <th className="border-r border-black">Rate</th>
                                                            <th className="border-r border-black">Amount</th>
                                                            <th>Amount</th>
                                                        </>
                                                    ) : (
                                                        <>
                                                            <th className="border-r border-black">Rate</th>
                                                            <th className="border-r border-black">Amount</th>
                                                            <th className="border-r border-black">Rate</th>
                                                            <th className="border-r border-black">Amount</th>
                                                            <th>Amount</th>
                                                        </>
                                                    )}
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {hsnSummary.map((row, i) => (
                                                    <tr key={i} className="border-b border-gray-300 last:border-0">
                                                        <td className="border-r border-black p-1">{row.hsn}</td>
                                                        <td className="border-r border-black p-1 text-right">{formatNumber(row.taxable)}</td>
                                                        {columnVisibility.isIGST ? (
                                                            <>
                                                                <td className="border-r border-black p-1">{row.gst_rate}%</td>
                                                                <td className="border-r border-black p-1 text-right">{formatNumber(row.igst)}</td>
                                                                <td className="p-1 text-right">{formatNumber(row.igst)}</td>
                                                            </>
                                                        ) : (
                                                            <>
                                                                <td className="border-r border-black p-1">{row.gst_rate / 2}%</td>
                                                                <td className="border-r border-black p-1 text-right">{formatNumber(row.cgst)}</td>
                                                                <td className="border-r border-black p-1">{row.gst_rate / 2}%</td>
                                                                <td className="border-r border-black p-1 text-right">{formatNumber(row.sgst)}</td>
                                                                <td className="p-1 text-right">{formatNumber(row.cgst + row.sgst)}</td>
                                                            </>
                                                        )}
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                        </div>
                                    </div>
                                )}

                                {/* Footer Section - Tally: only show bank if filled */}
                                {/* Mobile: Compact footer */}
                                <div className="md:hidden min-h-[3rem]">
                                    <div className="grid grid-cols-2 gap-0 text-[7px]">
                                        {/* Left: Bank + Declaration */}
                                        <div className="p-1 border-r border-b border-black">
                                            {(companyInfo?.bank_name || companyInfo?.bank_account) && (
                                                <div className="mb-0.5">
                                                    <p className="font-bold underline">Bank Details:</p>
                                                    {companyInfo?.bank_name && <p>{companyInfo.bank_name}</p>}
                                                    {companyInfo?.bank_account && <p>A/C: {companyInfo.bank_account}</p>}
                                                    {companyInfo?.bank_ifsc && <p>IFSC: {companyInfo.bank_ifsc}</p>}
                                                </div>
                                            )}
                                            <p className="text-[6px] opacity-70">We declare that this invoice shows the actual price of the goods described.</p>
                                        </div>
                                        {/* Right: QR + Signatory */}
                                        <div className="p-1 flex flex-col items-center justify-between">
                                            {upiId && upiQrUrl && (
                                                <img
                                                    src={upiQrUrl}
                                                    alt="UPI QR"
                                                    className="w-8 h-8 mix-blend-multiply"
                                                />
                                            )}
                                            <p className="text-right w-full text-[6px] mt-0.5">for <span className="font-bold">{companyInfo?.name}</span></p>
                                        </div>
                                    </div>
                                </div>

                                {/* Desktop: Full footer */}
                                <div className="hidden md:grid md:grid-cols-5 flex-grow min-h-[8rem]">
                                    {/* Bank & Terms (40%) */}
                                    <div className="col-span-2 border-r-2 border-black p-2 text-[10px] flex flex-col justify-between h-full">
                                        {(companyInfo?.bank_name || companyInfo?.bank_account) ? (
                                            <div>
                                                <p className="font-bold underline mb-1">Company's Bank Details:</p>
                                                {companyInfo?.bank_name && <p>Bank Name: <span className="font-semibold">{companyInfo.bank_name}</span></p>}
                                                {companyInfo?.bank_account && <p>A/C No.: <span className="font-semibold">{companyInfo.bank_account}</span></p>}
                                                {companyInfo?.bank_ifsc && <p>Branch & IFS Code: <span className="font-semibold">{companyInfo.bank_ifsc}</span></p>}
                                            </div>
                                        ) : <div />}
                                        <div className="mt-2 text-[10px]">
                                            <p className="underline mb-0.5">Declaration:</p>
                                            <p>We declare that this invoice shows the actual price of the goods described and that all particulars are true and correct.</p>
                                        </div>
                                    </div>

                                    {/* QR Code (20%) */}
                                    <div className="col-span-1 border-r-2 border-black flex flex-col items-center justify-center p-2">
                                        {upiId && upiQrUrl && (
                                            <>
                                                <div className="bg-white p-0.5">
                                                    <img
                                                        src={upiQrUrl}
                                                        alt="UPI QR"
                                                        className="w-16 h-16 mix-blend-multiply"
                                                    />
                                                </div>
                                                <p className="text-[9px] font-bold mt-1 text-center uppercase tracking-tight">Scan to Pay</p>
                                            </>
                                        )}
                                    </div>

                                    {/* Signatory (40%) */}
                                    <div className="col-span-2 p-2 flex flex-col justify-between h-full text-center">
                                        <p className="text-right text-xs font-bold">for {companyInfo?.name}</p>
                                        <div className="h-16"></div>
                                        <div className="text-right">
                                            <p className="border-t border-black inline-block px-8 pt-1 text-xs font-bold">Authorized Signatory</p>
                                        </div>
                                    </div>
                                </div>
                            </div>

                            <div className="text-center text-[7px] md:text-[10px] text-gray-400 mt-1 md:mt-2">
                                SUBJECT TO JURISDICTION | This is a Computer Generated Invoice
                            </div>
                        </div>
                    </div>}
                </div>
            </div>
            <section className="invoice-preview-summary md:hidden" aria-label="Invoice details and actions">
                <div className="invoice-preview-summary-heading"><div><span className="invoice-preview-caption">{invoice.voucher_type || 'Invoice'} · {formatDate(invoice.invoice_date)}</span><h2>{invoice.party_ledger_name || 'Cash'}</h2>{invoice.party_phone && <p>{invoice.party_phone}</p>}</div><strong>{formatCurrency(invoice.net_amount)}</strong></div>
                <div className="invoice-preview-actions">
                    <button type="button" onClick={() => generatePDF('download')}><Download size={19} /><span>Download</span></button>
                    <button type="button" onClick={handleSharePDF}><Share2 size={19} /><span>Share PDF</span></button>
                    <button type="button" onClick={handleWhatsAppShare}><MessageCircle size={19} /><span>WhatsApp</span></button>
                    <button type="button" className="invoice-preview-done" onClick={() => navigate(backTarget)}>Done</button>
                </div>
            </section>
            {templateSettingsOpen && <div className="invoice-settings-overlay" onClick={() => setTemplateSettingsOpen(false)}>
                <section className="invoice-settings-panel" role="dialog" aria-modal="true" aria-labelledby="invoice-settings-title" onClick={event => event.stopPropagation()}>
                    <div className="invoice-settings-heading"><div><h2 id="invoice-settings-title">Invoice settings</h2><p>Apni company ke liye style chunein</p></div><button type="button" aria-label="Close settings" onClick={() => setTemplateSettingsOpen(false)}><X size={20} /></button></div>
                    <div className="invoice-template-grid">{INVOICE_STYLES.map(item => <button type="button" className={`invoice-template-option ${item.id === template ? 'selected' : ''}`} key={item.id} onClick={() => { setTemplate(item.id); try { localStorage.setItem(`syncora_invoice_style_${selectedCompany.id}`, item.id); } catch (error) { console.error('Could not save invoice style', error); } }}>
                        <span className={`invoice-template-mini invoice-template-mini-${item.id}`} style={{ '--template-color': item.color, '--template-secondary': item.secondary }}><i /><i /><i /></span><span><strong>{item.name}</strong><small>{item.subtitle || item.description}</small></span>{item.id === template && <Check size={16} />}
                    </button>)}</div>
                    <p className="invoice-settings-note">Style isi device par company ke liye save hota hai. Tally Default wahi rehta hai; MyBillBook, Vyapar, Busy aur Marg sabhi invoices aur Receipt/Payment vouchers par apply hote hain.</p>
                    <button type="button" className="invoice-settings-done" onClick={() => setTemplateSettingsOpen(false)}>Done</button>
                </section>
            </div>}
        </div>
    );
}

