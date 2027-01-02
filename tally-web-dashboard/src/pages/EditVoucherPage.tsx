import {BillDiscount} from '@/components/vouchers/BillDiscount';
import {AdditionalLedgers,LedgerSummary} from '../components/vouchers/AdditionalLedgers';
import {ledgerIssue} from '../lib/additionalLedgers.mjs';
import {ItemMrp, type MrpLine} from '@/components/vouchers/ItemMrp';
import {itemMrp,lineMrp,orderedStockLines} from '@/lib/itemMrp.mjs';
import {useCompanyRounding} from '@/lib/useCompanyRounding';
import {useInvoiceFields, extraItemFields} from '@/components/vouchers/InvoiceFields';
import DeletePendingInvoice from '@/components/vouchers/DeletePendingInvoice';
import {useInvoiceSeries} from '@/components/InvoiceSeries';
import {SalesInvoiceFields} from '@/components/SalesInvoiceFields';
import {changedSeriesFields,invoiceNumberError} from '@/lib/invoiceSeries.mjs';
import {voucherFamilies} from '@/lib/voucherFamilies.mjs';
import {readAllPages} from '@/lib/readAllPages.mjs';
import {entryGroups} from '@/lib/voucherMasters.mjs';
import {ledgerApi} from '@/lib/insforge';
import { SearchPicker } from '@/components/shared/PageSearch';
import { useState, useEffect, useMemo } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { supabase, pendingTransactionApi } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import {
    ArrowLeft, Save, Download, Share2, Plus, X, Clock,
    User, FileText, IndianRupee, Package, RefreshCw,
    AlertCircle, ChevronDown, ChevronRight
} from 'lucide-react';
import { format } from 'date-fns';
import { motion, AnimatePresence } from 'framer-motion';
import toast from 'react-hot-toast';
import { effectiveGstRate } from '@/lib/effectiveGst.mjs';
import { resolvePartyStateKey, resolvePartyStateName, stateNameFromGstin } from '@/lib/invoiceMasterFields.mjs';
import {canCorrectSale,saleIssue} from '@/lib/saleChecks.mjs';
import { seriesSaleName, hydratePendingVoucher, hydrateSyncedVoucher } from '@/lib/voucherEditHydration.mjs';
import { isPendingWebSale } from '@/lib/pendingSale.mjs';
import QueuedVoucherShare, { type QueuedVoucher } from '@/components/vouchers/QueuedVoucherShare';
import { calculateVoucherEdit, roundMoney, editPrice, editPriceInput } from '@/lib/voucherEditTotals.mjs';
import { makeEditAudit, revisePendingVoucher } from '@/lib/voucherEditAudit.mjs';
import {
    emptyExtendedFields,
    serializeExtendedFieldsForPayload,
} from '@/lib/voucherExtendedFields.mjs';
import { TallyExtendedSections } from '@/components/vouchers/TallyExtendedSections';

const formatCurrency = (amount: number) => new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 2
}).format(Math.abs(Number(amount)) || 0);

const INPUT_CLS =
    'w-full bg-[var(--surface-variant)] border border-[var(--border)] rounded-xl py-2.5 px-3 text-sm text-[var(--on-surface)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--primary)]';
const LABEL_CLS =
    'text-[10px] font-bold text-[var(--text-muted)] uppercase tracking-widest mb-1.5 block';

interface LineItem extends MrpLine {
    priceEdited?: boolean;
    stock_item_name: string;
    hsn_code: string;
    unit: string;
    quantity: number;
    actual_quantity?: number | null;
    billed_quantity?: number | null;
    rate: number;
    discount_type: 'PERCENTAGE' | 'AMOUNT';
    discount_value: number;
    discount: number;
    amount: number;
    gst_rate: number | '';
    cess_rate?: number | null;
    cess_amount?: number;
    item_description?: string;
    godown_name?: string;
    batch_name?: string;
    mfg_date?: string;
    expiry_date?: string;
    tracking_number?: string;
    order_number?: string;
    cost_centre?: string;
}

export default function EditVoucherPage() {
    const { id } = useParams();
    const navigate = useNavigate();
    const queryClient = useQueryClient();
    const { selectedCompany, user, can } = useAuth() as any;
    const canEditVoucher = typeof can === 'function' ? can('Vouchers:Edit') : true;

    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [sharing, setSharing] = useState<'share' | 'download' | null>(null);
    const [voucher, setVoucher] = useState<any>(null);
    const [isPending, setIsPending] = useState(false);
    const [originalSnapshot, setOriginalSnapshot] = useState<any>(null);
    const [baselineExtended, setBaselineExtended] = useState<Record<string, any>>(emptyExtendedFields);
    const [extended, setExtended] = useState<Record<string, any>>(emptyExtendedFields);
    const [expandedItems, setExpandedItems] = useState<Record<number, boolean>>({});

    const [taxMode, setTaxMode] = useState('intra');
    const [additional,setAdditional]=useState<any[]>([]);
    const [billPercent,setBillPercent]=useState<number|null>(null);

    const [roundOff, setRoundOff] = useState(0);
    const [billDiscount, setBillDiscount] = useState(0);
    const [manualAuto, setAutoRound] = useState<boolean>();
    const [unallocatedCess, setUnallocatedCess] = useState(0);

    // Editable fields
    const [partyName, setPartyName] = useState('');
    const [voucherDate, setVoucherDate] = useState('');
    const [voucherNumber, setVoucherNumber] = useState('');
    const [typeMasters, setTypeMasters] = useState<any[]>([]);
    const [ledgerGroups, setLedgerGroups] = useState<any[]>([]);
    const [voucherType, setVoucherType] = useState('Sales');
    const [narration, setNarration] = useState('');
    const [referenceNumber, setReferenceNumber] = useState('');
    const [referenceDate, setReferenceDate] = useState('');
    const [accountLedger, setAccountLedger] = useState('');
    const [preservedLedgers, setPreservedLedgers] = useState<{
        freightLedger?: string;
        packingLedger?: string;
        discountLedger?: string;
        roundOffLedger?: string;
        salesLedger?: string;
        purchaseLedger?: string;
        cgstLedger?: string;
        sgstLedger?: string;
        igstLedger?: string;
        cessLedger?: string;
    }>({});
    const [items, setItems] = useState<LineItem[]>([]);
    const [amount, setAmount] = useState(0);
    const [cashBankLedger, setCashBankLedger] = useState('');
    const [accountingEntries, setAccountingEntries] = useState<any[]>([]);

    const [allLedgers, setAllLedgers] = useState<any[]>([]);

    const [stockSuggestions, setStockSuggestions] = useState<any[]>([]);
    useEffect(()=>{
        if (!isPending || !stockSuggestions.length || loading) return;
        const masters=new Map(stockSuggestions.map(s=>[s.name?.trim().toLowerCase(),s]));
        setItems(lines=>lines.map(line=>{
            const stock=masters.get(line.stock_item_name.trim().toLowerCase());
            return stock ? {...line,...lineMrp(line,stock)} : line;
        }));
    },[stockSuggestions,isPending,loading]);
    const [showPartySuggestions, setShowPartySuggestions] = useState(false);
    const [activeStockIdx, setActiveStockIdx] = useState<number | null>(null);

    const family = useMemo(() => voucherFamilies(typeMasters).family(voucherType), [typeMasters,voucherType]);
    const isItemVoucher = ['Sales', 'Purchase', 'Credit Note', 'Debit Note'].includes(family);
    const isPurchaseAccount = ['Purchase', 'Debit Note'].includes(family);
    const needsLedgerEntries = ['Journal', 'Contra'].includes(family);
    const numbering = typeMasters.find(t => t.name?.trim().toLowerCase() === voucherType.trim().toLowerCase())?.numbering_method || '';
    const groups = useMemo(() => entryGroups(allLedgers,ledgerGroups), [allLedgers,ledgerGroups]);
    const {parties: partyMasters, cash: cashBankLedgers} = groups;
    const ledgerSuggestions = useMemo(() => partyMasters.map(row => row.name),[partyMasters]);
    const availableAccountLedgers = isPurchaseAccount ? groups.purchase : groups.sales;

    const applyPartySelection = (nextName: string) => {
        setPartyName(nextName);
        const trimmed = nextName.trim().toLowerCase();
        const party = partyMasters.find(p => String(p.name || '').trim().toLowerCase() === trimmed)
            || allLedgers.find(p => String(p.name || '').trim().toLowerCase() === trimmed);
        if (!party) return;
        const from = resolvePartyStateKey(selectedCompany);
        const to = resolvePartyStateKey(party);
        if (from && to) setTaxMode(from === to ? 'intra' : 'inter');
        const resolvedState = resolvePartyStateName(party);
        const details = (party.tally_party_details && typeof party.tally_party_details === 'object') ? party.tally_party_details : {};
        setExtended(prev => ({
            ...prev,
            party_mailing_name: details.mailing_name || party.name || prev.party_mailing_name,
            party_state: resolvedState || prev.party_state,
            place_of_supply: resolvedState || prev.place_of_supply,
            party_gstin: party.gstin || party.gst_number || details.gstin || prev.party_gstin,
            gst_registration_type: details.gst_registration_type || prev.gst_registration_type,
            party_pincode: details.pincode || prev.party_pincode,
            party_country: details.country || prev.party_country || 'India',
            party_address: party.address || details.address || prev.party_address,
        }));
    };

    useEffect(() => {
        if (id && selectedCompany) {
            loadVoucher();
            loadSuggestions();
        }
    }, [id, selectedCompany]);

    const loadSuggestions = async () => {
        const companyId = selectedCompany.id;
        const ledgerRows: any[] = [];
        for (let offset = 0; ; offset += 1000) {
            const { data, error } = await supabase
                .from('ledgers')
                .select('*')
                .eq('company_id', companyId)
                .order('name')
                .order('id')
                .range(offset, offset + 999);
            if (error) break;
            ledgerRows.push(...(data || []));
            if (!data || data.length < 1000) break;
        }
        setAllLedgers(ledgerRows);

        const hierarchy = await ledgerApi.listGroupHierarchy(companyId).catch(() => ({data:[]}));
        const groupRows = hierarchy.data || [];
        setLedgerGroups(groupRows);
        const { data: stocks } = await supabase
            .from('stock_items')
            .select('*')
            .eq('company_id', companyId)
            .order('name')
            .limit(500);
        setStockSuggestions(stocks || []);
    };

    const loadVoucher = async () => {
        setLoading(true);
        try {
            const decodedId = decodeURIComponent(id!);
            const {data: types} = await readAllPages(() => supabase.from('voucher_types')
                .select('name,parent,numbering_method').eq('company_id',selectedCompany.id).order('id'));
            setTypeMasters(types || []);
            const families = voucherFamilies(types || []);
            setExpandedItems({});

            const { data: vData, error: vError } = await supabase
                .from('vouchers')
                .select('*')
                .eq('id', decodedId)
                .eq('company_id', selectedCompany.id)
                .single();

            if (vData && !vError) {
                const originalType = vData.voucher_type || 'Sales';
                const originalFamily = families.family(originalType);
                setVoucherNumber(vData.voucher_number || '');
                setVoucher(vData);
                setIsPending(false);
                setPartyName(vData.party_name || '');
                setVoucherDate(vData.voucher_date || format(new Date(), 'yyyy-MM-dd'));
                setVoucherType(vData.voucher_type || 'Sales');
                setNarration(vData.narration || '');
                setAmount(Number(vData.total_amount || vData.grand_total || vData.amount) || 0);

                const [{ data: ledgerEntries }, { data: stockEntries }, { data: masters, error: mastersError }] = await Promise.all([
                    supabase
                        .from('voucher_ledger_entries')
                        .select('ledger_name,amount,is_debit')
                        .eq('is_deleted', false)
                        .eq('voucher_id', vData.id),
                    supabase
                        .from('voucher_stock_entries')
                        .select('*')
                        .eq('is_deleted', false)
                        .eq('voucher_id', vData.id),
                    supabase
                        .from('stock_items')
                        .select('*')
                        .eq('company_id', selectedCompany.id),
                ]);
                if (mastersError) throw mastersError;

                const hydrated = hydrateSyncedVoucher({...vData, voucher_family:originalFamily}, ledgerEntries || [], orderedStockLines(stockEntries || []), masters || [], effectiveGstRate);
                const ext: typeof hydrated.extended & Partial<Record<"party_state" | "place_of_supply" | "party_gstin" | "party_address", string>> = { ...(hydrated.extended || emptyExtendedFields()) };

                if (vData.party_name && (!ext.place_of_supply || !ext.party_gstin || !ext.party_address)) {
                    const { data: partyRows } = await supabase
                        .from('ledgers')
                        .select('*')
                        .eq('company_id', selectedCompany.id)
                        .ilike('name', String(vData.party_name).trim())
                        .limit(1);
                    const partyRow = partyRows?.[0];
                    if (partyRow) {
                        const stateFromParty = resolvePartyStateName(partyRow);
                        if (!ext.party_state && stateFromParty) ext.party_state = stateFromParty;
                        if (!ext.place_of_supply && stateFromParty) ext.place_of_supply = stateFromParty;
                        if (!ext.party_gstin) ext.party_gstin = partyRow.gstin || partyRow.gst_number || '';
                        if (!ext.party_address) ext.party_address = partyRow.address || '';
                    }
                }

                setReferenceNumber(hydrated.referenceNumber || '');
                setReferenceDate(hydrated.referenceDate || '');
                setCashBankLedger(hydrated.cashBankLedger);
                setAccountingEntries(hydrated.accountingEntries);
                setTaxMode(hydrated.taxMode);
                setAdditional(hydrated.additionalLedgers);
                setBillPercent(null);

                setRoundOff(hydrated.roundOff);
                setBillDiscount(hydrated.billDiscount);
                setAutoRound(hydrated.autoRound || (hydrated.roundOff !== 0 ? false : undefined));
                setUnallocatedCess(hydrated.unallocatedCess);
                setExtended(ext);
                setBaselineExtended(ext);
                setAccountLedger(
                    (['Purchase', 'Debit Note'].includes(originalFamily) ? hydrated.purchaseLedger : hydrated.salesLedger) || ''
                );
                setPreservedLedgers({
                    freightLedger: hydrated.freightLedger,
                    packingLedger: hydrated.packingLedger,
                    discountLedger: hydrated.discountLedger,
                    roundOffLedger: hydrated.roundOffLedger,
                    salesLedger: hydrated.salesLedger,
                    purchaseLedger: hydrated.purchaseLedger,
                    cgstLedger: hydrated.cgstLedger,
                    sgstLedger: hydrated.sgstLedger,
                    igstLedger: hydrated.igstLedger,
                    cessLedger: hydrated.cessLedger,
                });
                setOriginalSnapshot({
                    ...vData,
                    voucher_family: originalFamily,
                    sales_ledger: hydrated.salesLedger,
                    purchase_ledger: hydrated.purchaseLedger,
                    ...ext,
                    reference_number: hydrated.referenceNumber || '',
                    reference_date: hydrated.referenceDate || '',
                    taxable_amount: hydrated.taxableAmount,
                    cgst_amount: hydrated.cgstAmount,
                    sgst_amount: hydrated.sgstAmount,
                    igst_amount: hydrated.igstAmount,
                    cess_amount: hydrated.cessAmount,
                    freight_amount: hydrated.freight,
                    packing_amount: hydrated.packing,
                    round_off: hydrated.roundOff,
                    discount_amount: hydrated.billDiscount,
                    cash_bank_ledger: hydrated.cashBankLedger,
                    inventory_entries: hydrated.items,
                    ledger_entries: hydrated.accountingEntries,
                });
                setItems(hydrated.items.map(editPriceInput) as LineItem[]);
            } else {
                const { data: pData, error: pError } = await supabase
                    .from('pending_transactions')
                    .select('*')
                    .eq('id', decodedId)
                    .eq('company_id', selectedCompany.id)
                    .single();

                if (pData && !pError) {
                    const hydrated = hydratePendingVoucher(pData);
                    const ext = { ...(hydrated.extended || emptyExtendedFields()) };
                    setVoucher(pData);
                    setVoucherNumber(pData.voucher_data?.voucher_number || pData.voucher_data?.invoiceNumber || pData.voucher_data?.voucherNumber || '');
                    setIsPending(true);
                    setPartyName(hydrated.partyName);
                    setVoucherDate(hydrated.voucherDate || format(new Date(), 'yyyy-MM-dd'));
                    setVoucherType(hydrated.voucherType);
                    setNarration(hydrated.narration);
                    setReferenceNumber(hydrated.referenceNumber || '');
                    setReferenceDate(hydrated.referenceDate || '');
                    setAmount(hydrated.amount);
                    setCashBankLedger(hydrated.cashBankLedger);
                    setAccountingEntries(hydrated.accountingEntries);
                    setTaxMode(hydrated.taxMode);
                    setAdditional(hydrated.additionalLedgers);
                    setBillPercent(hydrated.billPercent);

                    setRoundOff(hydrated.roundOff);
                    setBillDiscount(hydrated.billDiscount);
                    setAutoRound(pData.voucher_data?.auto_round ?? (hydrated.roundOff !== 0 ? false : undefined));
                    setUnallocatedCess(hydrated.unallocatedCess);
                    setExtended(ext);
                    setBaselineExtended(ext);
                    setAccountLedger(
                        (['Purchase', 'Debit Note'].includes(families.family(hydrated.voucherType)) ? hydrated.purchaseLedger : hydrated.salesLedger) || ''
                    );
                    setPreservedLedgers({
                        freightLedger: hydrated.freightLedger,
                        packingLedger: hydrated.packingLedger,
                        discountLedger: hydrated.discountLedger,
                        roundOffLedger: hydrated.roundOffLedger,
                        salesLedger: hydrated.salesLedger,
                        purchaseLedger: hydrated.purchaseLedger,
                        cgstLedger: hydrated.cgstLedger,
                        sgstLedger: hydrated.sgstLedger,
                        igstLedger: hydrated.igstLedger,
                        cessLedger: hydrated.cessLedger,
                    });
                    setItems(hydrated.items.map(editPriceInput) as LineItem[]);
                } else {
                    toast.error('Voucher not found');
                    navigate(-1);
                    return;
                }
            }
        } catch (error) {
            console.error('Load error:', error);
            toast.error('Failed to load voucher');
        }
        setLoading(false);
    };

    const updateItem = (idx: number, field: keyof LineItem, value: any) => {
        const newItems = [...items];
        let next: LineItem = { ...newItems[idx], [field]: value };
        if (field === 'stock_item_name' && value!==items[idx].stock_item_name) {
            const match=stockSuggestions.find(s=>s.name?.toLowerCase()===String(value).toLowerCase());
            if (match) return selectStockItem(idx,match);
            Object.assign(next,itemMrp(null),{hsn_code:'',unit:'',gst_rate:0});
        }
        if (field === 'mrp_rate') next.mrp_modified=true;
        if (field === 'discount') {
            next.discount_type = 'PERCENTAGE';
            next.discount_value = Number(value) || 0;
        }
        if (['mrp_rate','discount_type','discount_value','discount','stock_item_name'].includes(field)) {
            next.priceEdited = true;
        }
        newItems[idx] = next;
        setItems(newItems);
    };

    const addItem = () => {
        setItems([...items, {
            stock_item_name: '',
            hsn_code: '',
            unit: '',
            quantity: 1,
            rate: 0,
            discount_type: 'PERCENTAGE',
            discount_value: 0,
            discount: 0,
            amount: 0,
            gst_rate: 0,
            cess_rate: 0,
            item_description: '',
            godown_name: '',
            batch_name: '',
            mfg_date: '',
            expiry_date: '',
            tracking_number: '',
            order_number: '',
            cost_centre: '',
        }]);
    };

    const removeItem = (idx: number) => {
        setItems(items.filter((_, i) => i !== idx));
    };

    const selectStockItem = (idx: number, stock: any) => {
        const newItems = [...items];
        const nextRate = Number(stock.last_sale_rate || stock.rate) || newItems[idx].rate;
        newItems[idx] = {
            ...newItems[idx],
            ...itemMrp(stock),
            stock_item_name: stock.name,
            hsn_code: stock.hsn_code || '',
            unit: stock.unit || stock.base_unit || '',
            gst_rate: effectiveGstRate(stock, voucherDate),
            cess_rate: stock.cess_rate ?? stock.raw_data?.cess_rate ?? null,
            cess_amount: 0,
            rate: nextRate,
            priceEdited: true,
        };
        setItems(newItems);
        setActiveStockIdx(null);
    };

    const getFilteredStocks = (query: string) => {
        if (!query || query.length < 1) return stockSuggestions.slice(0, 10);
        return stockSuggestions
            .filter(s => s.name.toLowerCase().includes(query.toLowerCase()))
            .slice(0, 10);
    };

    const rounding = useCompanyRounding(supabase,selectedCompany?.id,
        voucher ? (isPending ? seriesSaleName(voucher) || voucherType : voucherType) : '',family);
    const roundMode = (isPending && voucher?.voucher_data?.round_mode) || rounding.rule?.mode || 'nearest';
    const autoRound = manualAuto ?? !!rounding.rule;
    const pricedItems = useMemo(() => items.map(editPrice), [items]);
    const calculation = useMemo(() => {
        try { return { totals: calculateVoucherEdit(pricedItems, { taxMode, roundOff, billDiscount, additionalLedgers:additional, billDiscountPercent:family==="Sales"?billPercent:null, unallocatedCess, autoRound, roundMode }), error: '' }; }
        catch (error: any) { return { totals: null, error: error.message }; }
    }, [pricedItems, taxMode, roundOff, billDiscount, additional, billPercent, family, unallocatedCess, autoRound, roundMode]);
    const totalAmount = calculation.totals?.grand_total || 0;

    const filteredParties = useMemo(() => {
        if (!partyName || partyName.length < 2) return [];
        return ledgerSuggestions
            .filter(l => l.toLowerCase().includes(partyName.toLowerCase()))
            .slice(0, 8);
    }, [partyName, ledgerSuggestions]);

    const seriesName = isPending ? seriesSaleName(voucher) : '';
    const series = useInvoiceSeries(seriesName ? selectedCompany?.id : '',voucherDate,partyName,
        seriesName ? {...voucher.voucher_data,voucher_type_name:seriesName,voucher_number:voucherNumber} : undefined);
    const seriesLedgers = groups.sales;
    const pendingCreate = isPending && voucher?.status === 'pending' && !voucher?.voucher_data?.is_modification
        && !voucher?.voucher_data?.original_voucher_id && voucher?.transaction_type !== 'VOUCHER_EDIT';
    const canEditNumber = !seriesName && !voucher?.voucher_data?.tally_auto_number &&
        (pendingCreate ? !/^auto/i.test(numbering) : /^manual$/i.test(numbering));
    const fields = useInvoiceFields(user?.id,selectedCompany?.id,'edit',!!seriesName,false,!pendingCreate && canEditNumber);
    const hide = (key:string) => isItemVoucher && fields.hidden(key);
    const savedIssue = seriesName ? saleIssue(voucher.voucher_data) : '';
    const correction = canCorrectSale(voucher);
    useEffect(() => {
        if (!loading && seriesName && window.location.hash === '#line-items') {
            document.getElementById('line-items')?.scrollIntoView({block:'start'});
        }
    }, [loading, seriesName]);
    const canChangeVoucherType = pendingCreate && !seriesName;
    const accountingDebit = roundMoney(accountingEntries.filter(e => e.is_debit).reduce((sum, e) => sum + Number(e.amount || 0), 0));
    const accountingCredit = roundMoney(accountingEntries.filter(e => !e.is_debit).reduce((sum, e) => sum + Number(e.amount || 0), 0));

    const handleSave = async () => {
        if (rounding.loading) return;
        if (!canEditVoucher) {
            toast.error('You do not have permission to edit vouchers');
            return;
        }
        if (isItemVoucher && canEditNumber && !isPending && !voucherNumber.trim())
            return toast.error('Enter a voucher number.');
        if (seriesName && series.changed) {
            if (series.loading || series.error) return toast.error('Refresh the Sales voucher types before saving.');
            const problem = invoiceNumberError(series.selected,series.number.trim());
            if (problem) return toast.error(problem);
        }
        if (seriesName && !accountLedger) return toast.error('Select a Sales ledger.');
        if (!needsLedgerEntries && !partyName.trim()) {
            toast.error('Party name is required');
            return;
        }
        if (isItemVoucher && items.length === 0) {
            toast.error('At least one item is required');
            return;
        }
        if (isItemVoucher) {
            const issue=ledgerIssue(calculation.totals?.additional_ledgers ?? additional,allLedgers,partyName,accountLedger);
            if (issue) {fields.revealAmounts();return toast.error(issue);}
        }
        if (isItemVoucher && calculation.error) { fields.revealAmounts(); toast.error(calculation.error); return; }
        if (needsLedgerEntries && (accountingEntries.length < 2 || accountingEntries.some(e => !e.ledger_name?.trim() || Number(e.amount) <= 0) || Math.abs(accountingDebit - accountingCredit) > 0.009)) {
            toast.error('Enter balanced debit and credit ledger entries.'); return;
        }
        if (!isItemVoucher && !needsLedgerEntries && amount <= 0) {
            toast.error('Amount is required');
            return;
        }

        const normalizedAccounting = accountingEntries.map(e => ({
            ledger_name: String(e.ledger_name || '').trim(),
            is_debit: Boolean(e.is_debit),
            type: e.is_debit ? 'Dr' : 'Cr',
            amount: roundMoney(e.amount),
        }));
        const companyState = resolvePartyStateName(selectedCompany)
            || stateNameFromGstin(selectedCompany?.gstin || selectedCompany?.gst_number)
            || undefined;

        const extPayload = serializeExtendedFieldsForPayload(extended, baselineExtended, family);

        const resolvedSalesLedger = isPurchaseAccount ? undefined : (accountLedger || preservedLedgers.salesLedger || undefined);
        const resolvedPurchaseLedger = isPurchaseAccount ? (accountLedger || preservedLedgers.purchaseLedger || undefined) : undefined;

        const amountFields = isItemVoucher
            ? {
                ...calculation.totals,
                lines: undefined,
                ...(isPending ? {
                    total: calculation.totals?.grand_total,
                    amount: calculation.totals?.grand_total,
                    roundUpAmount: calculation.totals?.round_off,
                    discountAmount: calculation.totals?.discount_amount,
                    discountValue: calculation.totals?.discount_amount,
                    discount_value: calculation.totals?.discount_amount,
                    discount_type: 'AMOUNT', discountType:'AMOUNT',
                } : {}),
                auto_round: autoRound,
                round_mode: autoRound ? roundMode : undefined,
                company_state: companyState,
                additional_ledgers:calculation.totals?.additional_ledgers || [],
                freight_ledger:undefined, packing_ledger:undefined, charge_gst_rate:undefined,
                ...(family==='Sales' && billPercent!==null ? {discount_type:'PERCENTAGE',discountType:'PERCENTAGE',
                    discount_value:billPercent,discountValue:billPercent} : {}),

                discount_ledger: preservedLedgers.discountLedger || undefined,
                round_off_ledger: preservedLedgers.roundOffLedger || (autoRound ? rounding.rule?.ledger : undefined),
                sales_ledger: resolvedSalesLedger,
                purchase_ledger: resolvedPurchaseLedger,
                cgst_ledger: preservedLedgers.cgstLedger || undefined,
                sgst_ledger: preservedLedgers.sgstLedger || undefined,
                igst_ledger: preservedLedgers.igstLedger || undefined,
                cess_ledger: preservedLedgers.cessLedger || undefined,
            }
            : needsLedgerEntries
            ? { amount: accountingDebit, total_amount: accountingDebit, grand_total: accountingDebit, ledger_entries: normalizedAccounting }
            : { amount, total_amount: amount, grand_total: amount, cash_bank_ledger: cashBankLedger || undefined, ledger_entries: [] };

        const lineItems = isItemVoucher
            ? (calculation.totals?.lines || []).map((i: any) => {
                const row: Record<string, any> = {
                    ...i,
                    stock_item: i.stock_item_name,
                    stock_item_name: i.stock_item_name,
                    item_name: i.stock_item_name,
                    quantity: i.quantity,
                    rate: i.rate,
                    amount: i.amount,
                    taxable_amount: i.taxable_amount,
                    gross_amount: i.gross_amount,
                    hsn_code: i.hsn_code,
                    unit: i.unit,
                    discount_type: i.discount_type,
                    discount_value: i.discount_value,
                    discount_percent: i.discount_percent,
                    discount_amount: i.discount_amount,
                    discount: i.discount,
                };
                delete row.invalidMrpDiscount;
                if (!(i.actual_quantity != null && Number(i.actual_quantity) !== Number(i.quantity))) delete row.actual_quantity;
                if (!(i.billed_quantity != null && Number(i.billed_quantity) !== Number(i.quantity))) delete row.billed_quantity;
                return row;
            })
            : [];

        setSaving(true);
        try {
            if (isPending) {
                if (voucher.status !== 'pending' && !correction) throw new Error('Only an unsynced pending request can be changed. Open the synced voucher to edit it.');
                const voucherData = revisePendingVoucher(voucher.voucher_data || {}, {
                    voucher_type_name: seriesName || voucherType,
                    voucher_family: family,
                    ...(!seriesName && isItemVoucher ? {voucher_type:voucherType} : {}),
                    ...(isItemVoucher && canEditNumber ? {
                        voucher_number: voucherNumber.trim(), invoiceNumber: voucherNumber.trim(),
                        manual_voucher_number: !!voucherNumber.trim() && !/^MOBILE-\d+$/.test(voucherNumber.trim()),
                    } : {}),
                    party_name: needsLedgerEntries ? '' : partyName,
                    voucher_date: voucherDate,
                    reference_number: referenceNumber.trim(),
                    reference_date: referenceDate,
                    narration,
                    ...amountFields,
                    ...extPayload,
                    inventory_entries: lineItems,
                    ...(seriesName ? { items: lineItems, ...changedSeriesFields(series) } : {}),
                    ...(isItemVoucher ? { stock_entries: lineItems } : {})
                }, user?.email);

                if (seriesName) {
                    const issue = saleIssue(voucherData);
                    if (issue) throw new Error(issue);
                    if ((savedIssue || correction || series.changed || voucher.transaction_type !== 'Sales') && !window.confirm(
                        [savedIssue, correction ? 'The last push stopped before import. Saving will retry this invoice.' : '',
                         'Save '+series.kind+' #'+series.number+' as a Sales invoice for ₹'+totalAmount.toFixed(2)+' and queue it for Tally?']
                        .filter(Boolean).join('\n'))) {
                        setSaving(false);
                        return;
                    }
                }
                const { error } = await supabase
                    .from('pending_transactions')
                    .update({
                        ...(correction ? {status:'pending', error_message:null} : {}),
                        transaction_type: voucherData.is_modification ? 'VOUCHER_EDIT' : voucherType,
                        voucher_data: voucherData,
                        updated_at: new Date().toISOString()
                    })
                    .eq('id', voucher.id).eq('company_id', selectedCompany.id).eq('status', voucher.status).select('id').single();

                if (error?.code==='23505' || error?.code==='22023') {
                    series.reload();
                    throw new Error('Invoice number or series unavailable. Review the refreshed number.');
                }
                if (error) throw error;
                if(seriesName) void queryClient.invalidateQueries(['invoice-series',selectedCompany.id]);
                void queryClient.invalidateQueries(['voucher-queue', selectedCompany.id]);
                await queryClient.invalidateQueries(['vouchers-all']);
                toast.success('Pending entry updated!');
            } else {
                const modificationData = {
                    voucher_type_name: voucherType,
                    voucher_family: family,
                    party_name: needsLedgerEntries ? '' : partyName,
                    voucher_date: voucherDate,
                    narration,
                    ...amountFields,
                    ...extPayload,
                    original_voucher_id: voucher.id,
                    voucher_number: isItemVoucher && canEditNumber ? voucherNumber.trim() : voucher.voucher_number,
                    tally_guid: voucher.guid,
                    tally_master_id: voucher.master_id,
                    original_alter_id: voucher.alter_id,
                    original_voucher_date: voucher.voucher_date,
                    is_modification: true,
                    inventory_entries: lineItems
                };

                if (!voucher.guid) throw new Error('Original Tally identity is missing. Sync the voucher before editing.');
                const { data: queued, error: queueError } = await supabase.from('pending_transactions')
                    .select('id,status,voucher_data').eq('company_id', selectedCompany.id)
                    .eq('transaction_type', 'VOUCHER_EDIT').eq('voucher_data->>original_voucher_id', voucher.id)
                    .in('status', ['pending', 'processing']).order('created_at', { ascending: false }).limit(1);
                if (queueError) throw queueError;
                const previous = queued?.[0];
                if (previous?.status === 'processing') throw new Error('This edit is currently syncing. Wait for it to finish before editing again.');
                const priorSnapshot = originalSnapshot || voucher;
                const reference = { reference_number: referenceNumber.trim(), reference_date: referenceDate };
                const referenceChanges = {
                    ...(reference.reference_number !== String(priorSnapshot.reference_number || '').trim() ? { reference_number: reference.reference_number } : {}),
                    ...(reference.reference_date !== String(priorSnapshot.reference_date || '').slice(0, 10) ? { reference_date: reference.reference_date } : {}),
                };
                const auditProposed = { ...modificationData, ...extended, ...reference };
                const auditedData = {
                    ...modificationData,
                    ...referenceChanges,
                    // Supplemental fields can be omitted by Tally on a subsequent unrelated edit.
                    syncora_display: {
                        reference_date: reference.reference_date,
                        buyers_order_number: extended.buyers_order_number,
                        delivery_note_date: extended.delivery_note_date,
                        lut_expiry_date: extended.lut_expiry_date,
                        gst_nature_of_return: extended.gst_nature_of_return,
                        terms_of_delivery: extended.terms_of_delivery,
                    },
                    edit_audit: makeEditAudit(priorSnapshot, auditProposed, user?.email, previous?.voucher_data?.edit_audit)
                };
                if (!auditedData.edit_audit.changes.length) throw new Error('No changes to save.');
                const request = previous
                    ? supabase.from('pending_transactions').update({ voucher_data: auditedData, updated_at: new Date().toISOString() }).eq('id', previous.id).eq('status', 'pending').select('id').single()
                    : supabase.from('pending_transactions').insert([{
                        company_id: selectedCompany.id,
                        transaction_type: 'VOUCHER_EDIT',
                        voucher_data: auditedData,
                        status: 'pending',
                        created_by: user?.id
                    }]);
                const { error } = await request;
                if (error) throw error;

                void queryClient.invalidateQueries(['voucher-queue', selectedCompany.id]);
                await queryClient.invalidateQueries(['vouchers-all']);
                toast.success('Edit queued. Connector will alter this voucher in Tally on next sync.');
            }

            navigate(-1);
        } catch (error: any) {
            console.error('Save error:', error);
            toast.error('Save failed: ' + (error.message || 'Unknown error'));
        }
        setSaving(false);
    };

    if (loading) {
        return (
            <div className="min-h-screen flex flex-col items-center justify-center space-y-4 bg-[var(--background)]">
                <RefreshCw className="w-8 h-8 text-[var(--primary)] animate-spin" />
                <p className="text-[10px] font-black uppercase tracking-[3px] text-[var(--text-muted)]">Loading Voucher...</p>
            </div>
        );
    }

    if (!voucher) {
        return (
            <div className="p-10 text-center space-y-4 bg-[var(--background)]">
                <AlertCircle size={48} className="mx-auto text-[var(--text-muted)]" />
                <p className="font-black text-xl uppercase tracking-tighter text-[var(--on-surface)]">Voucher Not Found</p>
                <button
                    type="button"
                    onClick={() => navigate(-1)}
                    className="px-6 py-3 bg-[var(--primary)] text-white rounded-xl font-bold text-sm"
                >
                    Go Back
                </button>
            </div>
        );
    }

    const displayGrandTotal = isItemVoucher ? totalAmount : needsLedgerEntries ? accountingDebit : amount;
    const saved = isPending ? voucher.voucher_data : originalSnapshot;
    const shareStatus = !isPending ? 'Saved in Tally' : ({
        pending: 'Pending queue · Awaiting Tally sync',
        processing: 'Tally sync in progress',
        failed: 'Tally sync failed',
        synced: 'Synced to Tally',
    } as Record<string, string>)[voucher.status] || 'Saved on web';
    const canShare = saved && voucher.company_id === selectedCompany?.id;
    const shareButton = (<>
        <button type="button" aria-label="Share saved voucher" title="Share saved voucher"
            disabled={!canShare || saving} onClick={() => setSharing('share')}
            className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface-variant)] px-2 sm:px-4 text-sm font-bold text-[var(--on-surface)] disabled:opacity-40">
            <Share2 size={17} /><span className="hidden sm:inline">Share</span>
        </button>
        {isPendingWebSale(saved, shareStatus) && <button type="button" title="Download PDF" aria-label="Download PDF"
            disabled={!canShare || saving} onClick={() => setSharing('download')}
            className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-xl border border-[var(--border)] disabled:opacity-40">
            <Download size={17} />
        </button>}
    </>);

    return (
        <div className="voucher-editor mobile-entry-form min-h-screen bg-[var(--background)] pb-32">
            {sharing && canShare && <QueuedVoucherShare autoDownload={sharing === 'download'} savedOnly status={shareStatus}
                company={selectedCompany.name || selectedCompany.company_name}
                voucher={savedShareData(saved, voucher.transaction_type)}
                onDone={() => setSharing(null)} />}
            {/* Header */}
            <header className="sticky top-0 z-50 bg-[var(--background)]/85 backdrop-blur-xl border-b border-[var(--border)] px-4 py-3.5">
                <div className="max-w-4xl mx-auto flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                        <button
                            type="button"
                            onClick={() => navigate(-1)}
                            aria-label="Back"
                            className="p-2.5 rounded-2xl bg-[var(--surface-variant)] text-[var(--on-surface)] border border-[var(--border)] cursor-pointer shrink-0"
                        >
                            <ArrowLeft size={20} />
                        </button>
                        <div className="min-w-0">
                            <h1 className="text-lg sm:text-xl font-black text-[var(--on-surface)] tracking-tight truncate">Edit Voucher</h1>
                            <div className="flex items-center gap-1.5 mt-0.5 text-[10px] font-bold uppercase tracking-widest text-[var(--text-muted)]">
                                {isPending ? (
                                    <span className="inline-flex items-center gap-1 text-amber-500">
                                        <Clock size={11} /> Pending Entry
                                    </span>
                                ) : (
                                    <span>#{voucher.voucher_number || 'N/A'}</span>
                                )}
                            </div>
                        </div>
                    </div>
                    <div className="flex items-center gap-2">
                    {shareButton}
                    <button
                        type="button"
                        onClick={handleSave}
                        disabled={saving || rounding.loading || !canEditVoucher}
                        className="px-4 sm:px-5 py-2.5 bg-gradient-to-r from-[var(--primary)] to-[var(--secondary)] text-white rounded-xl font-bold text-xs sm:text-sm flex items-center gap-2 hover:opacity-90 transition-all disabled:opacity-40 cursor-pointer shrink-0"
                    >
                        {saving ? <RefreshCw size={15} className="animate-spin" /> : <Save size={15} />}
                        {saving ? 'Saving...' : 'Save'}
                    </button>
                    </div>
                </div>
            </header>

            <div className="max-w-4xl mx-auto p-4 md:p-8 space-y-6">
                {isItemVoucher && fields.controls}
                {rounding.failed && <p role="status">Could not check previous invoices. Verify round off before saving.</p>}
                {isPending && <DeletePendingInvoice row={voucher} disabled={saving}
                    onDeleted={() => navigate('/vouchers', {replace:true})} />}
                {!isPending && (
                    <div className="bg-amber-500/10 border border-amber-500/30 rounded-2xl p-4 flex gap-3 items-start">
                        <div className="p-2 bg-amber-500/20 rounded-lg text-amber-500 shrink-0">
                            <AlertCircle size={18} />
                        </div>
                        <div>
                            <p className="text-sm font-bold text-amber-500">Live Sync Modification</p>
                            <p className="text-xs text-amber-500/80 mt-0.5 leading-relaxed">
                                Changes are queued and synced back to Tally (preserving original voucher identity and audit trail).
                            </p>
                        </div>
                    </div>
                )}

                {seriesName && <a href="#line-items" className="block rounded-xl border border-emerald-500 p-4 text-sm font-bold">
                    Edit items ({items.length}) · {series.kind} · ₹{totalAmount.toFixed(2)} ↓
                </a>}
                {seriesName ? <section className="min-w-0 space-y-3">
                    <p className={LABEL_CLS}>Voucher type · Sales</p>
                    <SalesInvoiceFields series={series} disabled={saving || rounding.loading || !canEditVoucher || (voucher.status!=='pending' && !correction)}
                        ledger={{value:accountLedger,choose:setAccountLedger,
                            ledgers:accountLedger && !seriesLedgers.some(row=>row.name===accountLedger)
                                ? [{name:accountLedger},...seriesLedgers] : seriesLedgers}}
                        retry={loadSuggestions}/>
                </section> : (
                <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-5">
                    <label className={LABEL_CLS}>Voucher Type</label>
                    <div className="flex gap-2 flex-wrap">
                        {!canChangeVoucherType ? <p className="font-semibold">{voucherType} <span className="text-xs font-normal text-[var(--text-muted)]">· Original Tally type</span></p> :
                        Array.from(new Set([voucherType, 'Sales', 'Purchase', 'Receipt', 'Payment', 'Contra', 'Journal', 'Credit Note', 'Debit Note'])).map(type => (
                            <button
                                key={type}
                                type="button"
                                disabled={!canChangeVoucherType}
                                aria-pressed={voucherType === type}
                                onClick={() => { if (type !== voucherType) { setAccountLedger(''); setVoucherType(type); } }}
                                className={`px-3.5 py-2 rounded-xl text-xs font-bold uppercase tracking-wider transition-all ${voucherType === type
                                    ? 'bg-[var(--primary)] text-white shadow-sm'
                                    : 'bg-[var(--surface-variant)] text-[var(--on-surface)] border border-[var(--border)] opacity-70'
                                    } ${canChangeVoucherType ? 'cursor-pointer' : 'cursor-default'}`}
                            >
                                {type}
                            </button>
                        ))}
                    </div>
                </div>

                )}

                {/* Basic Info */}
                <div className="voucher-basic min-w-0 bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-4 sm:p-5">
                    <span className="mb-4 flex items-center gap-1.5 border-b border-[var(--border)] pb-3 text-sm font-semibold text-[var(--on-surface)]">
                        <FileText size={16} className="inline mr-1" /> Basic Details
                    </span>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {!needsLedgerEntries && (
                            <div className="relative md:col-span-2">
                                <label className={LABEL_CLS}>Party / Ledger</label>
                                <div className="relative">
                                    <User size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
                                    <input
                                        type="text"
                                        aria-label="Party / Ledger"
                                        value={partyName}
                                        onChange={e => { applyPartySelection(e.target.value); setShowPartySuggestions(true); }}
                                        onFocus={() => setShowPartySuggestions(true)}
                                        onBlur={() => setTimeout(() => setShowPartySuggestions(false), 200)}
                                        className={`${INPUT_CLS} pl-10`}
                                        placeholder="Party name"
                                    />
                                    <AnimatePresence>
                                        {showPartySuggestions && filteredParties.length > 0 && (
                                            <motion.div
                                                initial={{ opacity: 0, y: -5 }}
                                                animate={{ opacity: 1, y: 0 }}
                                                exit={{ opacity: 0, y: -5 }}
                                                className="absolute top-full left-0 right-0 mt-1 bg-[var(--surface)] border border-[var(--border)] rounded-xl shadow-xl z-50 max-h-48 overflow-y-auto"
                                            >
                                                {filteredParties.map((s, idx) => (
                                                    <button
                                                        key={idx}
                                                        type="button"
                                                        onMouseDown={() => { applyPartySelection(s); setShowPartySuggestions(false); }}
                                                        className="w-full text-left px-4 py-2.5 text-xs text-[var(--on-surface)] hover:bg-[var(--surface-variant)] transition-colors border-b border-[var(--border)]/20 last:border-0 cursor-pointer"
                                                    >
                                                        {s}
                                                    </button>
                                                ))}
                                            </motion.div>
                                        )}
                                    </AnimatePresence>
                                </div>
                            </div>
                        )}

                        <div>
                            <label className={LABEL_CLS}>Date</label>
                            <input type="date" aria-label="Date" value={voucherDate}
                                onChange={e => setVoucherDate(e.target.value)} className={INPUT_CLS} />
                        </div>

                        <div hidden={hide('effective_date')}>
                            <label className={LABEL_CLS}>Effective Date</label>
                            <input
                                type="date"
                                aria-label="Effective Date"
                                value={extended.effective_date || ''}
                                onChange={e => setExtended(prev => ({ ...prev, effective_date: e.target.value }))}
                                className={INPUT_CLS}
                            />
                        </div>

                        <div hidden={hide('reference_number')}>
                            <label className={LABEL_CLS}>Reference Number</label>
                            <input
                                type="text"
                                aria-label="Reference number"
                                value={referenceNumber}
                                onChange={e => setReferenceNumber(e.target.value)}
                                placeholder="Ref / supplier invoice no."
                                className={INPUT_CLS}
                            />
                        </div>

                        <div hidden={hide('reference_date')}>
                            <label className={LABEL_CLS}>Reference Date</label>
                            <input
                                type="date"
                                aria-label="Reference date"
                                value={referenceDate}
                                onChange={e => setReferenceDate(e.target.value)}
                                className={INPUT_CLS}
                            />
                        </div>

                        {isItemVoucher && !seriesName && <>
                            <label hidden={hide('voucher_number')} className={LABEL_CLS}>Voucher No.
                                <input aria-label="Voucher No." value={voucherNumber} readOnly={!canEditNumber}
                                    onChange={e => setVoucherNumber(e.target.value)} className={INPUT_CLS}/>
                                {!canEditNumber && <span className="normal-case tracking-normal">Number controlled by Tally</span>}
                            </label>
                            <label hidden={hide('voucher_number_series')} className={LABEL_CLS}>Number Series
                                <input aria-label="Voucher Number Series" value={extended.voucher_number_series || ''}
                                    onChange={e => setExtended(prev => ({...prev,voucher_number_series:e.target.value}))} className={INPUT_CLS}/>
                            </label>
                        </>}
                        {isItemVoucher && !seriesName && (
                            <div className="md:col-span-2">
                                <label className={LABEL_CLS}>{isPurchaseAccount ? 'Purchase Account Ledger' : 'Sales Account Ledger'}</label>
                                <select
                                    aria-label="Account Ledger"
                                    value={accountLedger}
                                    onChange={e => setAccountLedger(e.target.value)}
                                    className={INPUT_CLS}
                                >
                                    <option value="">Keep existing account</option>
                                    {accountLedger && !availableAccountLedgers.some(l => l.name === accountLedger) &&
                                        <option value={accountLedger}>{accountLedger}</option>}
                                    {availableAccountLedgers.map(l => (
                                        <option key={l.id} value={l.name}>{l.name}</option>
                                    ))}
                                </select>
                            </div>
                        )}

                        <div className="md:col-span-2 grid grid-cols-1 min-[370px]:grid-cols-2 gap-2">
                            <label hidden={hide('is_optional')} className="inline-flex min-h-10 items-center gap-2 text-xs font-semibold text-[var(--on-surface)] cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={Boolean(extended.is_optional)}
                                    onChange={e => setExtended(prev => ({ ...prev, is_optional: e.target.checked }))}
                                />
                                Optional Voucher
                            </label>
                            <label hidden={hide('is_post_dated')} className="inline-flex min-h-10 items-center gap-2 text-xs font-semibold text-[var(--on-surface)] cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={Boolean(extended.is_post_dated)}
                                    onChange={e => setExtended(prev => ({ ...prev, is_post_dated: e.target.checked }))}
                                />
                                Post-Dated Voucher
                            </label>
                        </div>

                        <div hidden={hide('narration')} className="md:col-span-2">
                            <label className={LABEL_CLS}>Narration</label>
                            <textarea
                                aria-label="Narration"
                                value={narration}
                                onChange={e => setNarration(e.target.value)}
                                rows={3}
                                placeholder="Optional multi-line notes..."
                                className={`${INPUT_CLS} resize-y`}
                            />
                        </div>
                    </div>
                </div>

                {/* Line Items */}
                {isItemVoucher && (
                    <div id="line-items" className="scroll-mt-24 bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-5 space-y-4">
                        {seriesName && (savedIssue || correction || voucher.transaction_type !== 'Sales') &&
                            <div role="alert" className="rounded-xl border border-amber-500 p-3 text-sm">
                                {savedIssue && <p>Saved bill: {savedIssue}</p>}
                                {voucher.transaction_type !== 'Sales' && <p>Tally needs Sales for this invoice. Saving will use {series.kind} and correct the push type.</p>}
                                <p>Review items and GST before saving. Current total ₹{totalAmount.toFixed(2)}.</p>
                            </div>}
                        <div className="flex items-center justify-between">
                            <span className={LABEL_CLS}>
                                <Package size={12} className="inline mr-1" /> Line Items ({items.length})
                            </span>
                            <button
                                type="button"
                                onClick={addItem}
                                className="flex items-center gap-1.5 text-xs text-[var(--primary)] font-bold hover:underline cursor-pointer"
                            >
                                <Plus size={14} /> Add Item
                            </button>
                        </div>

                        <div className="space-y-3">
                            {items.map((item, idx) => {
                                const price = pricedItems[idx];
                                const isMoreOpen = expandedItems[idx] ?? true;
                                return (
                                    <motion.div
                                        key={idx}
                                        layout
                                        initial={{ opacity: 0, y: 10 }}
                                        animate={{ opacity: 1, y: 0 }}
                                        className="bg-[var(--surface-variant)]/50 border border-[var(--border)] rounded-xl p-4 space-y-3"
                                    >
                                        <div className="flex items-start justify-between gap-2">
                                            <div className="flex-1 relative">
                                                <SearchPicker open={activeStockIdx === idx} onOpen={() => setActiveStockIdx(idx)}
                                                    onClose={() => setActiveStockIdx(null)} placeholder="Search stock item..."
                                                    value={item.stock_item_name} onValue={text => updateItem(idx, 'stock_item_name', text)}>
                                                <AnimatePresence>
                                                    {activeStockIdx === idx && getFilteredStocks(item.stock_item_name).length > 0 && (
                                                        <motion.div
                                                            initial={{ opacity: 0, y: -5 }}
                                                            animate={{ opacity: 1, y: 0 }}
                                                            exit={{ opacity: 0, y: -5 }}
                                                            className="absolute top-full left-0 right-0 mt-1 bg-[var(--surface)] border border-[var(--border)] rounded-xl shadow-2xl z-50 max-h-52 overflow-y-auto"
                                                        >
                                                            {getFilteredStocks(item.stock_item_name).map((stock, si) => (
                                                                <button
                                                                    key={si}
                                                                    type="button"
                                                                    onClick={() => selectStockItem(idx, stock)}
                                                                    className="w-full text-left px-4 py-2.5 hover:bg-[var(--surface-variant)] transition-colors border-b border-[var(--border)]/20 last:border-0 cursor-pointer"
                                                                >
                                                                    <span className="text-xs font-bold text-[var(--on-surface)] block">{stock.name}</span>
                                                                    <span className="text-[10px] text-[var(--text-muted)]">
                                                                        {[
                                                                            stock.hsn_code ? `HSN: ${stock.hsn_code}` : '',
                                                                            stock.unit || '',
                                                                            stock.rate ? `₹${Number(stock.rate).toLocaleString('en-IN')}` : ''
                                                                        ].filter(Boolean).join(' • ')}
                                                                    </span>
                                                                </button>
                                                            ))}
                                                        </motion.div>
                                                    )}
                                                </AnimatePresence>
                                                </SearchPicker>
                                            </div>
                                            <button
                                                type="button"
                                                aria-label={`Remove item ${idx + 1}`}
                                                onClick={() => removeItem(idx)}
                                                className="p-2 text-[var(--text-muted)] hover:text-rose-500 transition-colors cursor-pointer"
                                            >
                                                <X size={16} />
                                            </button>
                                        </div>

                                        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5">
                                            {!hide('mrp_rate') && <ItemMrp line={item} change={rate=>updateItem(idx,'mrp_rate',rate)}/>}
                                            <div hidden={hide('hsn_code')}>
                                                <label className="text-[9px] font-bold text-[var(--text-muted)] uppercase">HSN</label>
                                                <input
                                                    className="mt-1 w-full bg-[var(--surface)] border border-[var(--border)] rounded-lg py-1.5 px-2 text-xs text-[var(--on-surface)]"
                                                    placeholder="HSN"
                                                    value={item.hsn_code}
                                                    readOnly tabIndex={-1} title="Set by the stock item" style={{backgroundColor:"var(--surface-variant)",cursor:"default"}}
                                                />
                                            </div>
                                            <div hidden={hide('unit')}>
                                                <label className="text-[9px] font-bold text-[var(--text-muted)] uppercase">Unit</label>
                                                <input
                                                    className="mt-1 w-full bg-[var(--surface)] border border-[var(--border)] rounded-lg py-1.5 px-2 text-xs text-[var(--on-surface)]"
                                                    placeholder="pcs"
                                                    value={item.unit}
                                                    readOnly tabIndex={-1} title="Set by the stock item" style={{backgroundColor:"var(--surface-variant)",cursor:"default"}}
                                                />
                                            </div>
                                            <div>
                                                <label className="text-[9px] font-bold text-[var(--text-muted)] uppercase">Qty</label>
                                                <input
                                                    type="number"
                                                    min="0"
                                                    step="0.01"
                                                    className="mt-1 w-full bg-[var(--surface)] border border-[var(--border)] rounded-lg py-1.5 px-2 text-xs text-[var(--on-surface)] text-center"
                                                    value={item.quantity}
                                                    onChange={e => updateItem(idx, 'quantity', parseFloat(e.target.value) || 0)}
                                                />
                                            </div>
                                            <div>
                                                <label className="text-[9px] font-bold text-[var(--text-muted)] uppercase">Rate</label>
                                                <input
                                                    type="number"
                                                    min="0"
                                                    step="0.01"
                                                    className="mt-1 w-full bg-[var(--surface)] border border-[var(--border)] rounded-lg py-1.5 px-2 text-xs text-[var(--on-surface)] text-right font-mono"
                                                    aria-label={`Rate for item ${idx + 1}`}
                                                    readOnly={!!price.mrp_discount_value}
                                                    value={price.mrp_discount_value ? price.rate.toFixed(2) : item.rate}
                                                    onChange={e => updateItem(idx, 'rate', parseFloat(e.target.value) || 0)}
                                                />
                                            </div>
                                            <div hidden={hide('item_discount')} className="col-span-2 sm:col-span-1">
                                                <label className="text-[9px] font-bold text-[var(--text-muted)] uppercase">{price.mrp_discount_value ? 'MRP discount' : 'Discount'}</label>
                                                <div className="mt-1 flex items-center gap-1">
                                                    <select
                                                        aria-label={`Discount type for item ${idx + 1}`}
                                                        value={item.discount_type}
                                                        onChange={e => updateItem(idx, 'discount_type', e.target.value as 'PERCENTAGE' | 'AMOUNT')}
                                                        className="bg-[var(--surface)] border border-[var(--border)] rounded-lg py-1.5 px-1 text-xs text-[var(--on-surface)]"
                                                    >
                                                        <option value="PERCENTAGE">%</option>
                                                        <option value="AMOUNT">₹</option>
                                                    </select>
                                                    <input
                                                        type="number"
                                                        min="0"
                                                        step="0.01"
                                                        aria-label={`Discount for item ${idx + 1}`}
                                                        className="min-w-0 flex-1 bg-[var(--surface)] border border-[var(--border)] rounded-lg py-1.5 px-2 text-xs text-[var(--on-surface)] text-center"
                                                        value={item.discount_value}
                                                        onChange={e => updateItem(idx, 'discount_value', parseFloat(e.target.value) || 0)}
                                                    />
                                                </div>
                                            </div>
                                            <div hidden={hide('gst_rate')}>
                                                <label className="text-[9px] font-bold text-[var(--text-muted)] uppercase">GST %</label>
                                                <input type="number" min="0" max="100" step="0.01" value={item.gst_rate}
                                                    aria-label={`GST rate for item ${idx + 1}`}
                                                    readOnly tabIndex={-1} title="Set by the stock item" style={{backgroundColor:"var(--surface-variant)",cursor:"default"}}
                                                    className="mt-1 w-full bg-[var(--surface)] border border-[var(--border)] rounded-lg py-1.5 px-2 text-xs text-[var(--on-surface)]" />
                                            </div>
                                            <div hidden={hide('cess_rate')}>
                                                <label className="text-[9px] font-bold text-[var(--text-muted)] uppercase">
                                                    {item.cess_rate == null && Number(item.cess_amount) > 0 ? 'Cess (₹)' : 'Cess %'}
                                                </label>
                                                <input type="number" min="0" step="0.01" aria-label={`Cess for item ${idx + 1}`}
                                                    value={item.cess_rate ?? (item.cess_amount || '')}
                                                    onChange={e => item.cess_rate == null && Number(item.cess_amount) > 0
                                                        ? updateItem(idx, 'cess_amount', Number(e.target.value))
                                                        : updateItem(idx, 'cess_rate', e.target.value === '' ? null : Number(e.target.value))}
                                                    className="mt-1 w-full bg-[var(--surface)] border border-[var(--border)] rounded-lg py-1.5 px-2 text-xs text-[var(--on-surface)]" />
                                            </div>
                                            <div>
                                                <label className="text-[9px] font-bold text-[var(--text-muted)] uppercase">Taxable</label>
                                                <div className="mt-1 w-full bg-[var(--surface)] border border-[var(--border)] rounded-lg py-1.5 px-2 text-xs font-bold text-[var(--on-surface)] text-right font-mono">
                                                    {calculation.totals ? formatCurrency(calculation.totals.lines[idx].amount) : '—'}
                                                </div>
                                            </div>
                                        </div>

                                        <button hidden={extraItemFields.every(hide)}
                                            type="button"
                                            onClick={() => setExpandedItems(prev => ({ ...prev, [idx]: !isMoreOpen }))}
                                            className="inline-flex items-center gap-1 text-[11px] font-bold text-[var(--primary)] hover:underline cursor-pointer"
                                        >
                                            {isMoreOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                                            {isMoreOpen ? 'Hide item details' : 'More item columns'}
                                        </button>

                                        {isMoreOpen && !extraItemFields.every(hide) && (
                                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 pt-2 border-t border-[var(--border)]/50">
                                                <label hidden={hide('item_description')} className="text-[10px] font-bold text-[var(--text-muted)] uppercase sm:col-span-2 lg:col-span-3">Item Description
                                                    <textarea rows={2} value={item.item_description || ''} onChange={e => updateItem(idx, 'item_description', e.target.value)} className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2 text-xs text-[var(--on-surface)] resize-y" />
                                                </label>
                                                <label hidden={hide('godown_name')} className="text-[10px] font-bold text-[var(--text-muted)] uppercase">Godown
                                                    <input type="text" value={item.godown_name || ''} onChange={e => updateItem(idx, 'godown_name', e.target.value)} className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2 text-xs text-[var(--on-surface)]" />
                                                </label>
                                                <label hidden={hide('batch_name')} className="text-[10px] font-bold text-[var(--text-muted)] uppercase">Batch / Lot
                                                    <input type="text" value={item.batch_name || ''} onChange={e => updateItem(idx, 'batch_name', e.target.value)} className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2 text-xs text-[var(--on-surface)]" />
                                                </label>
                                                <label hidden={hide('cost_centre')} className="text-[10px] font-bold text-[var(--text-muted)] uppercase">Cost Centre
                                                    <input type="text" value={item.cost_centre || ''} onChange={e => updateItem(idx, 'cost_centre', e.target.value)} className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2 text-xs text-[var(--on-surface)]" />
                                                </label>
                                                <label hidden={hide('mfg_date')} className="text-[10px] font-bold text-[var(--text-muted)] uppercase">Mfg Date
                                                    <input type="date" value={item.mfg_date || ''} onChange={e => updateItem(idx, 'mfg_date', e.target.value)} className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2 text-xs text-[var(--on-surface)]" />
                                                </label>
                                                <label hidden={hide('expiry_date')} className="text-[10px] font-bold text-[var(--text-muted)] uppercase">Expiry Date
                                                    <input type="date" value={item.expiry_date || ''} onChange={e => updateItem(idx, 'expiry_date', e.target.value)} className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2 text-xs text-[var(--on-surface)]" />
                                                </label>
                                                <label hidden={hide('tracking_number')} className="text-[10px] font-bold text-[var(--text-muted)] uppercase">Tracking No.
                                                    <input type="text" value={item.tracking_number || ''} onChange={e => updateItem(idx, 'tracking_number', e.target.value)} className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2 text-xs text-[var(--on-surface)]" />
                                                </label>
                                                <label hidden={hide('order_number')} className="text-[10px] font-bold text-[var(--text-muted)] uppercase">Order No.
                                                    <input type="text" value={item.order_number || ''} onChange={e => updateItem(idx, 'order_number', e.target.value)} className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2 text-xs text-[var(--on-surface)]" />
                                                </label>
                                                <label hidden={hide('actual_quantity')} className="text-[10px] font-bold text-[var(--text-muted)] uppercase">Actual Qty
                                                    <input type="number" min="0" step="0.01" value={item.actual_quantity ?? ''} placeholder={String(item.quantity)} onChange={e => updateItem(idx, 'actual_quantity', e.target.value === '' ? null : Number(e.target.value))} className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2 text-xs text-[var(--on-surface)]" />
                                                </label>
                                                <label hidden={hide('billed_quantity')} className="text-[10px] font-bold text-[var(--text-muted)] uppercase">Billed Qty
                                                    <input type="number" min="0" step="0.01" value={item.billed_quantity ?? ''} placeholder={String(item.quantity)} onChange={e => updateItem(idx, 'billed_quantity', e.target.value === '' ? null : Number(e.target.value))} className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2 text-xs text-[var(--on-surface)]" />
                                                </label>
                                            </div>
                                        )}
                                    </motion.div>
                                );
                            })}
                        </div>
                    </div>
                )}

                {/* Accounting Entries (Contra / Journal) */}
                {needsLedgerEntries && (
                    <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-5 space-y-3">
                        <div className="flex items-center justify-between">
                            <h2 className="text-xs font-bold uppercase tracking-widest text-[var(--text-muted)]">Debit / Credit Entries</h2>
                            <div className="flex items-center gap-3">
                                {Math.abs(accountingDebit - accountingCredit) > 0.009 && accountingEntries.length >= 2 && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            const lastIdx = accountingEntries.length - 1;
                                            const diff = roundMoney(accountingDebit - accountingCredit);
                                            const row = accountingEntries[lastIdx];
                                            const nextAmt = roundMoney((Number(row.amount) || 0) + (!row.is_debit ? diff : -diff));
                                            if (nextAmt > 0) {
                                                setAccountingEntries(rows => rows.map((r, i) => i === lastIdx ? { ...r, amount: nextAmt } : r));
                                            }
                                        }}
                                        className="text-xs font-bold text-amber-500 hover:underline cursor-pointer"
                                    >
                                        Auto-balance
                                    </button>
                                )}
                                <button
                                    type="button"
                                    onClick={() => setAccountingEntries(rows => [...rows, { ledger_name: '', is_debit: rows.length === 0, amount: 0 }])}
                                    className="inline-flex items-center gap-1 text-xs font-bold text-[var(--primary)] hover:underline cursor-pointer"
                                >
                                    <Plus size={14} /> Add ledger entry
                                </button>
                            </div>
                        </div>

                        {accountingEntries.map((entry, index) => (
                            <div key={index} className="grid grid-cols-1 sm:grid-cols-[1fr_5.5rem_8rem_auto] gap-2 items-center">
                                <input
                                    list="edit-voucher-ledger-options"
                                    aria-label={`Ledger ${index + 1}`}
                                    value={entry.ledger_name}
                                    onChange={e => setAccountingEntries(rows => rows.map((row, i) => i === index ? { ...row, ledger_name: e.target.value } : row))}
                                    className={INPUT_CLS}
                                />
                                <select
                                    aria-label={`Side ${index + 1}`}
                                    value={entry.is_debit ? 'Dr' : 'Cr'}
                                    onChange={e => setAccountingEntries(rows => rows.map((row, i) => i === index ? { ...row, is_debit: e.target.value === 'Dr' } : row))}
                                    className={INPUT_CLS}
                                >
                                    <option>Dr</option>
                                    <option>Cr</option>
                                </select>
                                <input
                                    aria-label={`Amount ${index + 1}`}
                                    type="number"
                                    min="0"
                                    step="0.01"
                                    value={entry.amount}
                                    onChange={e => setAccountingEntries(rows => rows.map((row, i) => i === index ? { ...row, amount: Number(e.target.value) } : row))}
                                    className={`${INPUT_CLS} font-mono text-right`}
                                />
                                <button
                                    type="button"
                                    aria-label={`Remove entry ${index + 1}`}
                                    onClick={() => setAccountingEntries(rows => rows.filter((_, i) => i !== index))}
                                    className="p-2 text-rose-500 hover:bg-rose-500/10 rounded-lg cursor-pointer justify-self-end"
                                >
                                    <X size={16} />
                                </button>
                            </div>
                        ))}
                        <datalist id="edit-voucher-ledger-options">
                            {allLedgers.map(l => <option key={l.id} value={l.name} />)}
                        </datalist>
                        <p className={`text-xs font-bold ${Math.abs(accountingDebit - accountingCredit) <= 0.009 && accountingDebit > 0 ? 'text-emerald-500' : 'text-rose-500'}`}>
                            Dr {formatCurrency(accountingDebit)} · Cr {formatCurrency(accountingCredit)}
                        </p>
                    </div>
                )}

                {/* Money Voucher Amount & Account */}
                {!isItemVoucher && !needsLedgerEntries && (
                    <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-5">
                        <span className={LABEL_CLS}>
                            <IndianRupee size={12} className="inline mr-1" /> Amount &amp; Account
                        </span>
                        <div className="grid md:grid-cols-2 gap-4">
                            <div>
                                <label className={LABEL_CLS}>Amount (₹)</label>
                                <input
                                    type="number"
                                    value={amount}
                                    onChange={e => setAmount(parseFloat(e.target.value) || 0)}
                                    className={`${INPUT_CLS} font-mono font-bold`}
                                    placeholder="Amount"
                                />
                            </div>
                            <div>
                                <label className={LABEL_CLS}>Cash / Bank Account</label>
                                <select
                                    aria-label="Cash / Bank Account"
                                    value={cashBankLedger}
                                    onChange={e => setCashBankLedger(e.target.value)}
                                    className={INPUT_CLS}
                                >
                                    <option value="">Select cash or bank ledger</option>
                                    {cashBankLedger && !cashBankLedgers.some(l => String(l.name).toLowerCase() === cashBankLedger.toLowerCase()) && (
                                        <option value={cashBankLedger}>{cashBankLedger}</option>
                                    )}
                                    {cashBankLedgers.map(l => (
                                        <option key={l.id} value={l.name}>{l.name} ({l.parent})</option>
                                    ))}
                                </select>
                            </div>
                        </div>
                    </div>
                )}

                {/* Extended Tally Sections */}
                <TallyExtendedSections hide={hide}
                    voucherType={family}
                    invoiceEdit={isItemVoucher}
                    values={extended}
                    onChange={patch => setExtended(prev => ({ ...prev, ...patch }))}
                    partyDefaults={{
                        name: partyName,
                        address: extended.party_address,
                        gstin: extended.party_gstin,
                        state: extended.party_state || extended.place_of_supply,
                        pincode: extended.party_pincode,
                        country: extended.party_country,
                    }}
                    ledgerOptions={allLedgers.map(l => l.name)}
                />

                {/* Total Summary */}
                <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-5">
                    {isItemVoucher && (
                        <div className="space-y-3 mb-4 text-sm">
                            <label hidden={hide('tax_mode')} className="block text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">GST treatment
                                <select value={taxMode} onChange={e => setTaxMode(e.target.value)} className={`${INPUT_CLS} mt-1`}>
                                    <option value="intra">Within state — CGST + SGST</option>
                                    <option value="inter">Interstate — IGST</option>
                                </select>
                            </label>
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                                {family==='Sales' ? <div hidden={hide('bill_discount')}>
                                    <BillDiscount percent={billPercent ?? Number(((calculation.totals?.discount_amount || 0)*100 /
                                        ((calculation.totals?.taxable_amount || 0)+(calculation.totals?.gst_amount || 0)+(calculation.totals?.cess_amount || 0) || 1)).toFixed(6))}
                                        amount={calculation.totals?.discount_amount ?? 0} onChange={setBillPercent}/>
                                </div> : <label hidden={hide('bill_discount')} className={LABEL_CLS}>Bill discount (₹)
                                    <input type="number" min="0" step="0.01" value={billDiscount} onChange={e => setBillDiscount(Math.abs(Number(e.target.value) || 0))} className={INPUT_CLS} />
                                </label>}

                                <label hidden={hide('round_off')} className={LABEL_CLS}>Round off (₹)
                                    <input type="number" step="0.01" disabled={autoRound} value={autoRound ? calculation.totals?.round_off || 0 : roundOff} onChange={e => setRoundOff(Number(e.target.value) || 0)} className={INPUT_CLS} />
                                </label>
                            </div>
                            <AdditionalLedgers rows={additional} change={setAdditional} masters={allLedgers} party={partyName}
                                account={accountLedger} hidden={hide('additional_ledgers')} priced={calculation.totals?.additional_ledgers}/>
                            <label hidden={hide('auto_round')} className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--on-surface)] cursor-pointer">
                                <input type="checkbox" checked={autoRound} onChange={e => setAutoRound(e.target.checked)} />
                                Auto round ({roundMode} rupee)
                            </label>
                            {calculation.error ? (
                                <p role="alert" className="text-xs text-rose-500">{calculation.error}</p>
                            ) : (
                                <dl className="grid grid-cols-2 gap-1.5 pt-2 border-t border-[var(--border)]/50 text-xs">
                                    <dt className="text-[var(--text-muted)]">Taxable value</dt><dd className="text-right font-mono">{formatCurrency(calculation.totals?.taxable_amount || 0)}</dd>
                                    {taxMode === 'intra' ? (
                                        <><dt className="text-[var(--text-muted)]">CGST</dt><dd className="text-right font-mono">{formatCurrency(calculation.totals?.cgst_amount || 0)}</dd>
                                        <dt className="text-[var(--text-muted)]">SGST</dt><dd className="text-right font-mono">{formatCurrency(calculation.totals?.sgst_amount || 0)}</dd></>
                                    ) : (
                                        <><dt className="text-[var(--text-muted)]">IGST</dt><dd className="text-right font-mono">{formatCurrency(calculation.totals?.igst_amount || 0)}</dd></>
                                    )}
                                    <LedgerSummary rows={calculation.totals.additional_ledgers}/>

                                    {(calculation.totals?.cess_amount || 0) > 0 && <><dt className="text-[var(--text-muted)]">Cess</dt><dd className="text-right font-mono">{formatCurrency(calculation.totals?.cess_amount || 0)}</dd></>}
                                    {calculation.totals.discount_amount > 0 && <><dt className="text-[var(--text-muted)]">Bill discount</dt><dd className="text-right font-mono">-{formatCurrency(calculation.totals.discount_amount)}</dd></>}
                                    {(calculation.totals?.round_off || 0) !== 0 && <><dt className="text-[var(--text-muted)]">Round off</dt><dd className="text-right font-mono">{(calculation.totals?.round_off || 0) < 0 ? '-' : '+'}{formatCurrency(Math.abs(calculation.totals?.round_off || 0))}</dd></>}
                                </dl>
                            )}
                        </div>
                    )}
                    <div className="flex items-center justify-between pt-2 border-t border-[var(--border)]/50">
                        <div>
                            <p className="text-[10px] font-bold text-[var(--text-muted)] uppercase tracking-widest">Grand Total</p>
                            <p className="text-xs text-[var(--text-muted)]">
                                {isItemVoucher ? `${items.length} item(s)` : needsLedgerEntries ? `${accountingEntries.length} ledger(s)` : voucherType}
                            </p>
                        </div>
                        <div className="text-right">
                            <p className="text-3xl font-black text-[var(--on-surface)] tracking-tight font-mono">
                                {formatCurrency(displayGrandTotal)}
                            </p>
                        </div>
                    </div>
                </div>
            </div>

            {/* Bottom Save Bar */}
            <div className="entry-save sticky bottom-0 z-40 mt-6 px-2 py-4 sm:px-4 bg-gradient-to-t from-[var(--background)] via-[var(--background)] to-transparent">
                <div className="max-w-4xl mx-auto flex items-center gap-1.5 sm:gap-3">
                    <button
                        type="button"
                        onClick={() => navigate(-1)}
                        className="flex-1 h-12 bg-[var(--surface-variant)] text-[var(--on-surface)] rounded-2xl border border-[var(--border)] font-bold uppercase tracking-wider text-xs flex items-center justify-center gap-2 hover:bg-[var(--surface-active)] transition-all cursor-pointer"
                    >
                        Cancel
                    </button>
                    {shareButton}
                    <button
                        type="button"
                        onClick={handleSave}
                        disabled={saving || rounding.loading || !canEditVoucher}
                        className="flex-[2] h-12 bg-gradient-to-r from-[var(--primary)] to-[var(--secondary)] text-white rounded-2xl shadow-lg font-bold uppercase tracking-wider text-xs flex items-center justify-center gap-2 hover:opacity-90 transition-all cursor-pointer disabled:opacity-50"
                    >
                        {saving ? <RefreshCw size={16} className="animate-spin" /> : <Save size={16} />}
                        {saving ? 'Saving...' : 'Save Changes'}
                    </button>
                </div>
            </div>
        </div>
    );
}

function savedShareData(saved: any, type: string): QueuedVoucher {
    const data = hydratePendingVoucher({ voucher_data: saved, transaction_type: type });
    const ledgerOnly = ['Contra', 'Journal'].includes(data.voucherType);
    return {
        ...saved,
        voucher_type: seriesSaleName({voucher_data:saved, transaction_type:type}) || data.voucherType,
        voucher_number: String(saved.voucher_number || saved.invoiceNumber || ''),
        voucher_date: data.voucherDate,
        party_name: ledgerOnly ? '' : data.partyName,
        grand_total: Number(saved.grand_total ?? saved.total ?? data.amount),
        items: saved.items?.length ? saved.items : data.items,
        ledger_entries: ledgerOnly ? data.accountingEntries.map(entry => ({
            ledger_name: entry.ledger_name, amount: entry.amount, type: entry.is_debit ? 'Dr' : 'Cr',
        })) : saved.ledger_entries || [],
    };
}
