import {useSaleMrp} from '@/lib/useSaleMrp';
import {ItemMrp, type MrpLine} from '@/components/vouchers/ItemMrp';
import {itemMrp} from '@/lib/itemMrp.mjs';
import {BillDiscount} from '@/components/vouchers/BillDiscount';
import {useCompanyRounding} from '@/lib/useCompanyRounding';
import {roundMoney,roundInvoice,salePrice,percentageAmount,billDiscountAmount,invoiceTaxCalculator} from '@/lib/voucherEditTotals.mjs';
import {useInvoiceFields} from '@/components/vouchers/InvoiceFields';
import { SalesInvoiceFields } from '../components/SalesInvoiceFields';
import CreatePartyPage from './CreatePartyPage';
import CreateStockItemPage from './CreateStockItemPage';
import {InvoiceAddresses} from '../components/InvoiceAddresses';
import {useSalesLedger} from "../components/SalesLedger";
import {ledgerApi} from "../lib/insforge";
import { TallyExtendedSections } from '../components/vouchers/TallyExtendedSections';
import { serializeExtendedFieldsForPayload } from '../lib/voucherExtendedFields.mjs';
import {contactError,queueSale,contactFor,dependencyIds,saleFields,mergeMasters,pendingMaster,pendingMasters} from '../lib/invoiceEntry.mjs';
import {masterNameKey} from '../lib/invoiceMasterFields.mjs';
import { useQueryClient } from '@tanstack/react-query';
import '../styles/MobileEntry.css';
import {entryGroups,loadEntryMasters} from '../lib/voucherMasters.mjs';
import { useState, useEffect, useRef, useMemo } from 'react';
import { effectiveGstRate } from '../lib/effectiveGst.mjs';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { useInvoiceSeries } from '@/components/InvoiceSeries';
import { invoiceNumberError } from '../lib/invoiceSeries.mjs';
import { supabase } from '@/lib/supabase';
import { checkCreditLimit } from '@/lib/creditLimit';
import { format } from 'date-fns';
import toast from 'react-hot-toast';
import QueuedVoucherShare, { type QueuedVoucher } from '../components/vouchers/QueuedVoucherShare';
import {
    Plus, Trash2, Save, Eye, X, Banknote, ArrowLeft,
    AlertCircle, Calculator, Package, UserPlus, User,
    Phone, ChevronRight, Search, ChevronLeft, Sparkles, Check, Calendar
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import Autocomplete from '@/components/shared/Autocomplete';

// Types
interface InvoiceItem extends MrpLine {
    productId: string;
    description: string;
    quantity: number;
    rate: number;
    baseAmount: number;
    hsn?: string;
    gstRate: number;
    cgstAmount: number;
    sgstAmount: number;
    igstAmount: number;
    totalAmount: number;
    discountType?: 'PERCENTAGE' | 'AMOUNT';
    discountValue?: number;
    discountAmount?: number;
    unit?: string;
}

interface Invoice {
    id: string;
    invoiceNumber: string;
    customerId: string;
    customerName: string;
    customerAddress?: string;
    customerGstin?: string;
    customerState?: string;
    date: string;
    dueDate?: string;
    items: InvoiceItem[];
    subtotal: number;
    totalCgst: number;
    totalSgst: number;
    totalIgst: number;
    total: number;
    discountType?: 'PERCENTAGE' | 'AMOUNT';
    discountValue?: number;
    discountAmount?: number;
    roundUpAmount?: number;
    paymentMode: 'CASH' | 'CREDIT';
    notes?: string;
    gstEnabled: boolean;
}

function formatCurrency(amount: number) {
    return new Intl.NumberFormat('en-IN', {
        style: 'currency', currency: 'INR', maximumFractionDigits: 0
    }).format(Math.abs(amount) || 0);
}

export default function CreateInvoicePage() {
    const {user,selectedCompany}=useAuth() as any;
    return <InvoiceEntry key={JSON.stringify([user?.id,selectedCompany?.id])}/>;
}

function InvoiceEntry() {
    const queryClient = useQueryClient();
    const { selectedCompany, can, user } = useAuth() as any;
    const canCreateVoucher = typeof can === 'function' ? can('Vouchers:Create') : true;
    const navigate = useNavigate();

    const [loading, setLoading] = useState(true);
    const [submitting, setSubmitting] = useState(false);
    const [queued, setQueued] = useState<QueuedVoucher | null>(null);
    const [ledgers, setLedgers] = useState<any[]>([]);
    const [groups,setGroups] = useState<any[]>([]);
    const salesLedgers = useMemo(()=>entryGroups(ledgers.filter(row=>!row.dependency),groups).sales,[ledgers,groups]);
    const sales = useSalesLedger(salesLedgers);
    const [stockItems, setStockItems] = useState<any[]>([]);

    // Form State (strictly existing fields only)
    const [selectedCustomerId, setSelectedCustomerId] = useState('');
    const [date, setDate] = useState(format(new Date(), 'yyyy-MM-dd'));
    const [dueDate, setDueDate] = useState(format(new Date(), 'yyyy-MM-dd'));
    const [inputLines, setItems] = useState<InvoiceItem[]>([]);
    const [paymentMode, setPaymentMode] = useState<'CASH' | 'CREDIT'>('CASH');
    const [documents, setDocuments] = useState<Record<string, string>>({});
    const [notes, setNotes] = useState('');
    const discountType = 'PERCENTAGE' as const;
    const [discountValue, setDiscountValue] = useState(0);
    const [includePreviousBalance, setIncludePreviousBalance] = useState(false);

    // UI States
    const [showItemModal, setShowItemModal] = useState(false);
    const [activeItemIndex, setActiveItemIndex] = useState<number | null>(null);
    const [showPreview, setShowPreview] = useState(false);
    const [showSmartCalculator, setShowSmartCalculator] = useState(false);
    const [smartCalcInput, setSmartCalcInput] = useState('');
    const [calcError, setCalcError] = useState('');
    const [creating,setCreating] = useState<{kind:'item'|'party';name:string}|null>(null);
    const [bill,setBill]=useState(()=>contactFor());
    const [ship,setShip]=useState(()=>contactFor());
    const [same,setSame]=useState(true);
    const {hidden:hide, controls, revealContacts} = useInvoiceFields(user?.id,selectedCompany?.id,'invoice',true,!same);
    const [place,setPlace]=useState('');
    const supply=(place.trim() || bill.state.trim()).toLowerCase();
    const interstate=!!(supply && selectedCompany?.state && supply!==selectedCompany.state.trim().toLowerCase());
    function chooseParty(customer:any) {
        setSelectedCustomerId(customer?.id || '');
        setBill(contactFor(customer));
        setShip(contactFor());
        setSame(true);
        setPlace('');
    }

    const modalRefs = useRef<Record<string, HTMLInputElement | null>>({});

    const selectedCustomer = ledgers.find(l => l.id === selectedCustomerId);
    const series = useInvoiceSeries(selectedCompany?.id,date,selectedCustomer?.name || selectedCustomerId);
    const mrpHistory=useSaleMrp(supabase,user?.id,selectedCompany?.id,date,series.kinds,inputLines,
        row=>row.productId && !String(row.productId).startsWith('pending:') ? row.description : '');
    const lineTax = invoiceTaxCalculator(interstate);
    const items = mrpHistory.lines.map(row=>{
        const price = salePrice({rate:row.rate,mrp_rate:row.mrp_rate,discount_type:row.discountType,discount_value:row.discountValue});
        const gross = roundMoney(Number(row.quantity)*Number(price.rate));
        const discountAmount = row.discountType==='AMOUNT'
            ? roundMoney(price.discount_value || 0) : percentageAmount(gross,price.discount_value || 0);
        const baseAmount = roundMoney(gross-discountAmount);
        const {cgst,sgst,igst,gst} = lineTax(baseAmount,row.gstRate || 0);
        return {...row,rate:price.rate,fromMrp:!!price.mrp_discount_value,invalidMrpDiscount:price.invalidMrpDiscount,discountAmount,baseAmount,cgstAmount:cgst,sgstAmount:sgst,
            igstAmount:igst,totalAmount:roundMoney(baseAmount+gst)};
    });
    const rounding = useCompanyRounding(supabase,selectedCompany?.id,series.selected?.kind,'Sales');
    const [manualAuto,setManualAuto] = useState<boolean>();
    const autoRound = manualAuto ?? !!rounding.rule;
    const roundMode = rounding.rule?.mode || 'nearest';
    const invoiceNumber = series.number.trim();
    const previousBalance = selectedCustomer?.closing_balance || 0;

    // Load Data
    useEffect(() => {
        if (selectedCompany) loadMasters();
    }, [selectedCompany?.id]);

    // Fetch party ledger masters from Tally (source of truth)
    async function fetchTallyPartyLedgers(companyName: string) {
        if (!companyName) return [];
        try {
            const { data: { session } } = await supabase.auth.getSession();
            const headers: Record<string, string> = { Accept: 'application/json' };
            if (session?.access_token) {
                headers.Authorization = `Bearer ${session.access_token}`;
            }
            const res = await fetch(`/api/tally/sync?companyName=${encodeURIComponent(String(companyName))}&type=ledgers`, { headers });
            const data = await res.json();
            if (!res.ok || !data || (data.ok === false) || !Array.isArray(data.ledgers)) return [];
            return data.ledgers.map(l => ({
                id: l.id || l.GUID || l.partyName || l.name,
                name: l.name || l.ledgerName || "Unknown",
                parent: l.parent || l.parent_group || "",
                ledger_type: l.ledger_type || "",
                opening_balance: l.opening_balance || 0,
                current_balance: l.current_balance || l.closing_balance || 0,
                phone: l.phone || l.LEDGERPHONE || "",
                email: l.email || l.LEDGEREMAIL || "",
                gstin: l.gstin || l.PARTYGSTIN || l.GSTIN || "",
                address:l.address || l.ADDRESS, state:l.state || l.STATENAME, pincode:l.pincode || l.PINCODE,
                country:l.country, tally_party_details:l.tally_party_details,
                raw: l.raw || {}
            }));
        } catch (e) {
            console.warn('Tally party ledger fetch failed:', e);
            return [];
        }
    }

    const loadMasters = async () => {
        setLoading(true);
        try {
            const companyName = selectedCompany?.name || selectedCompany?.company_name || '';
            const [live,items,cloud,queue,hierarchy]=await Promise.allSettled([
                fetchTallyPartyLedgers(companyName),
                loadEntryMasters(supabase,selectedCompany.id,'stock_items'),
                loadEntryMasters(supabase,selectedCompany.id,'ledgers'),
                pendingMasters(supabase,selectedCompany.id),
                ledgerApi.listGroupHierarchy(selectedCompany.id)
            ]);
            setGroups(hierarchy.status==='fulfilled' ? hierarchy.value.data || [] : []);
            if(hierarchy.status==='rejected' || hierarchy.value.error) toast.error('Could not load sales groups. Refresh and try again.');
            if(queue.status==='rejected') toast.error('Pending parties and items unavailable. Reload before creating another.');
            const waiting=queue.status==='fulfilled'?queue.value:[];
            if(items.status==='rejected') toast.error('Unable to load stock. Please retry.');
            setStockItems(mergeMasters(items.status==='fulfilled'?items.value:[],waiting,false));
            const parties=cloud.status==='fulfilled'?cloud.value:[];
            const fromTally = live.status==='fulfilled' ? live.value : [];
            const byName=new Map<string,any>(parties.map((l:any)=>[masterNameKey(l.name),l]));
            const merged=fromTally.map((l:any)=>({
                ...byName.get(masterNameKey(l.name)),
                ...Object.fromEntries(Object.entries(l).filter(([,v])=>v!=null && v!==''))
            }));
            const names=new Set(merged.map((l:any)=>masterNameKey(l.name)));
            setLedgers(mergeMasters([...merged,...parties.filter((l:any)=>!names.has(masterNameKey(l.name)))],waiting,true));
            if(!fromTally.length && cloud.status==='rejected') toast.error('Unable to load ledgers. Please retry.');
        } catch (error) {
            console.error('Error loading masters:', error);
            toast.error('Unable to load ledgers. Please retry.');
        } finally {
            setLoading(false);
        }
    };

    // Filter party ledgers: exclude non-party ledger groups
    const partyLedgers = useMemo(() => {
        if (!ledgers || ledgers.length === 0) return [];
        const nonPartyGroups = [
            'duties & taxes', 'sales accounts', 'purchase accounts',
            'direct expenses', 'indirect expenses', 'direct incomes',
            'indirect incomes', 'fixed assets', 'investments', 'stock-in-hand',
            'suspense account', 'provisions', 'loans (liability)'
        ];
        const filtered = ledgers.filter(l => {
            if (salesLedgers.includes(l)) return false;
            const parent = (l.parent || '').trim().toLowerCase();
            if (!parent) return true;
            return !nonPartyGroups.some(g => parent === g || parent.startsWith(g));
        });
        return filtered;
    }, [ledgers,salesLedgers]);

    const handleUpdateItem = (index: number, field: keyof InvoiceItem, value: any, created?:any) => {
        const newItems = [...inputLines];
        const item = { ...newItems[index] };

        if (field === 'productId') {
            const stock = created || stockItems.find(s => s.id === value);
            if (stock) {
                Object.assign(item,itemMrp(stock));
                item.productId = stock.id;
                item.description = stock.name;
                item.rate = stock.last_sale_rate || stock.rate || 0;
                item.gstRate = effectiveGstRate(stock, date);
                item.hsn = stock.hsn_code || '';
                item.unit = stock.base_unit || stock.unit || stock.uom || 'PC';
            } else if (!value) {
                Object.assign(item,itemMrp(null),{productId:'',description:'',rate:0,gstRate:0,hsn:'',unit:''});
            }
        } else {
            (item as any)[field] = value;
        }

        if (field==='mrp_rate') item.mrp_modified=true;
        newItems[index] = item;
        setItems(newItems);
    };

    useEffect(() => {
        setItems(rows => rows.map(row => {
            const stock = stockItems.find(s => s.id === row.productId);
            const updated = { ...row };
            if (stock?.gst_details?.effective_rates?.length) updated.gstRate = effectiveGstRate(stock, date);
            return updated;
        }));
    }, [date, stockItems]);

    const handleAddItem = () => {
        const newItem: InvoiceItem = {
            productId: '',
            description: '',
            quantity: 1,
            rate: 0,
            baseAmount: 0,
            gstRate: 0,
            cgstAmount: 0,
            sgstAmount: 0,
            igstAmount: 0,
            totalAmount: 0
        };
        setItems([...inputLines, newItem]);
        setActiveItemIndex(items.length);
        setShowItemModal(true);
    };

    const handleRemoveItem = (index: number) => {
        setItems(inputLines.filter((_, i) => i !== index));
    };

    const totals = () => {
        const subtotal = roundMoney(items.reduce((sum, i) => sum + i.baseAmount, 0));
        const cgst = roundMoney(items.reduce((sum, i) => sum + i.cgstAmount, 0));
        const sgst = roundMoney(items.reduce((sum, i) => sum + i.sgstAmount, 0));
        const igst = roundMoney(items.reduce((sum, i) => sum + i.igstAmount, 0));
        const billDiscount = billDiscountAmount(subtotal,cgst + sgst + igst,discountValue);
        const beforeRound = roundMoney(subtotal + cgst + sgst + igst - billDiscount);
        const roundOff = autoRound ? roundInvoice(beforeRound,roundMode) : 0;
        return { subtotal, cgst, sgst, igst, total:roundMoney(beforeRound+roundOff), billDiscount, roundOff };
    };

    const { subtotal, cgst, sgst, igst, total, billDiscount, roundOff } = totals();

    const handleSubmit = async () => {
        if (submitting || queued || mrpHistory.loading || rounding.loading) return;
        if (items.some(i=>i.mrp_modified && !(Number(i.mrp_rate)>0))) return toast.error('Enter a positive MRP.');
        if (discountValue > 100) return toast.error('Enter a bill discount between 0 and 100%.');
        if (billDiscount > roundMoney(subtotal + cgst + sgst + igst) || items.some(item=>item.baseAmount<0 || item.invalidMrpDiscount))
            return toast.error('Discount cannot exceed the item or invoice value.');
        if (!canCreateVoucher) {
            toast.error('You do not have permission to create invoices');
            return;
        }
        if (!date || series.loading || series.error) return toast.error('Check the date and refresh the invoice series.');
        const numberError = invoiceNumberError(series.selected,invoiceNumber);
        if (numberError || !series.selected) return toast.error(numberError);
        if (!selectedCustomerId) return alert('Please select a customer');
        if (items.length === 0) return alert('Please add at least one item');
        if (items.some(i => !i.productId)) return alert('Some items have no product selected');

        if (!sales.value) return toast.error('Select a sales ledger from synced accounts.');
        const invalidContact = contactError(bill,ship,same);
        if (invalidContact) { revealContacts(); return toast.error(invalidContact); }
        if (paymentMode === 'CREDIT') {
            const customer = ledgers.find(l => l.id === selectedCustomerId);
            const currentBal = Math.abs(Number(customer?.closing_balance || customer?.current_balance || 0));
            const creditCheck = checkCreditLimit(selectedCustomerId, currentBal, total);
            if (!creditCheck.ok) {
                if (!confirm(creditCheck.message + '\n\nContinue anyway?')) return;
            } else if (creditCheck.message) {
                toast(creditCheck.message, { icon: '⚠️' });
            }
        }

        setSubmitting(true);
        try {
            const customer = ledgers.find(l => l.id === selectedCustomerId || l.name === selectedCustomerId);
            const resolvedPartyName = customer?.name || (paymentMode === 'CASH' ? 'Cash' : '');
            if (!resolvedPartyName) return alert('Please select a customer or switch payment mode to Cash');

            const invoiceData: any = {
                id: crypto.randomUUID(),
                customerId: selectedCustomerId,
                customerName: resolvedPartyName,
                customerGstin: bill.gstin.trim(),
                customerState: bill.state.trim(),
                company_state:selectedCompany.state,
                ...serializeExtendedFieldsForPayload(documents, null, 'Sales'),
                ...saleFields({party:resolvedPartyName, ledger:sales.value, series:series.selected,
                    number:invoiceNumber, bill, ship, same, place}),
                master_dependencies:dependencyIds(customer,items,stockItems),
                date,
                dueDate,
                subtotal,
                taxable_amount: subtotal,
                totalCgst: cgst,
                totalSgst: sgst,
                totalIgst: igst,
                cgst_amount: cgst,
                sgst_amount: sgst,
                igst_amount: igst,
                total,
                total_amount: subtotal,
                grand_total: total,
                round_off: roundOff, roundUpAmount: roundOff, auto_round: autoRound,
                round_off_ledger: autoRound ? rounding.rule?.ledger : undefined,
                round_mode: autoRound ? roundMode : undefined,
                discountType,
                discountValue,
                discountAmount: billDiscount,
                discount_amount: billDiscount,
                discount_value: discountValue,
                discount_type: discountType,
                paymentMode,
                notes,
                gstEnabled: (cgst + sgst + igst) > 0,

                party_name: resolvedPartyName,
                voucher_date: date,
                invoice_date: date,
                narration: notes || `Invoice ${invoiceNumber}`,
                items: items.map(item => ({
                    stock_item_name: item.description,
                    mrp_rate:item.mrp_rate, mrp_modified:item.mrp_modified,
                    quantity: Number(item.quantity),
                    qty: Number(item.quantity),
                    rate: Number(item.rate),
                    base_amount: item.baseAmount,
                    taxable_amount: item.baseAmount,
                    discount_amount: item.discountAmount || 0,
                    discount_value: item.fromMrp ? 0 : item.discountValue || 0,
                    ...(item.fromMrp ? {mrp_discount_value:item.discountValue,mrp_discount_type:item.discountType || 'PERCENTAGE'} : {}),
                    discount_type: item.discountType,
                    amount: item.totalAmount,
                    hsn_code: item.hsn,
                    gst_rate: item.gstRate,
                    unit: item.unit || 'PC'
                }))
            };

            const issue = await queueSale(supabase,selectedCompany.id,invoiceData,series);
            if (issue) return toast.error('Invoice not saved. '+issue, {duration: 9000});
            void queryClient.invalidateQueries(['invoice-series', selectedCompany.id]);
            void queryClient.invalidateQueries(['voucher-queue', selectedCompany.id]);
            setQueued(invoiceData);
        } catch (error) {
            console.error('Error saving invoice:', error);
            alert('Failed to save invoice');
        } finally {
            setSubmitting(false);
        }
    };

    const handleSmartCalcInput = (char: string) => {
        setCalcError('');
        if (char === 'C') setSmartCalcInput('');
        else if (char === '+') {
            if (smartCalcInput) handleSmartAction('ADD');
        } else if (char === '*') {
            if (!smartCalcInput.includes('*')) setSmartCalcInput(prev => prev + char);
        } else if (char === '-') {
            if (smartCalcInput) handleSmartAction('REMOVE');
        } else {
            setSmartCalcInput(prev => prev + char);
        }
    };

    const handleSmartAction = (action: 'ADD' | 'REMOVE') => {
        const parts = smartCalcInput.split('*');
        const id = parts[0];
        const qty = parseFloat(parts[1]) || 1;

        const stock = stockItems.find(s => s.id === id || s.alias === id || s.part_number === id);
        if (!stock) {
            setCalcError('Item Not Found');
            return;
        }

        if (action === 'ADD') {
            const existingIndex = items.findIndex(i => i.productId === stock.id);
            if (existingIndex > -1) {
                handleUpdateItem(existingIndex, 'quantity', items[existingIndex].quantity + qty);
            } else {
                const newItem: InvoiceItem = {
                    ...itemMrp(stock),
                    productId: stock.id,
                    description: stock.name,
                    quantity: qty,
                    rate: stock.last_sale_rate || stock.rate || 0,
                    baseAmount: 0,
                    gstRate: effectiveGstRate(stock, date),
                    cgstAmount: 0,
                    sgstAmount: 0,
                    igstAmount: 0,
                    totalAmount: 0
                };
                setItems(prev => [...prev, newItem]);
            }
        }
        setSmartCalcInput('');
    };

    if (creating?.kind==='party') return <CreatePartyPage initialName={creating.name}
        existing={ledgers.map(l=>l.name)} onBack={()=>setCreating(null)} onQueued={row=>{
            const party=pendingMaster(row);
            setLedgers(prev=>[party,...prev]);
            chooseParty(party);
            setCreating(null);
        }}/>;
    if (creating?.kind==='item' && activeItemIndex!==null) return <CreateStockItemPage initialName={creating.name}
        existing={stockItems.map(s=>s.name)} onBack={()=>setCreating(null)} onQueued={row=>{
            const stock=pendingMaster(row);
            setStockItems(prev=>[stock,...prev]);
            handleUpdateItem(activeItemIndex,'productId',stock.id,stock);
            setCreating(null);
        }}/>;

    if (queued) return <QueuedVoucherShare voucher={queued} company={selectedCompany?.name || selectedCompany?.company_name}
        onDone={() => navigate('/sales', { replace: true })} />;

    if (loading) return (
        <div className="min-h-screen flex flex-col items-center justify-center bg-[#0B1118] text-slate-300">
            <div className="w-10 h-10 border-2 border-[#00E599] border-t-transparent rounded-full animate-spin mb-3" />
            <p className="text-xs font-bold text-slate-400">Loading Tally masters &amp; party ledgers...</p>
        </div>
    );

    return (
        <div className="mobile-entry-form min-h-screen bg-[#0B1118] text-slate-100 pb-44 font-sans">
            {/* ========================================================================= */}
            {/* 1. STICKY TOP HEADER — Clean, Un-truncated Modern Mobile Spec             */}
            {/* ========================================================================= */}
            <header className="sticky top-0 z-40 bg-[#0B1118]/95 backdrop-blur-md border-b border-[#1E2B38] px-3 sm:px-6 py-2.5 shadow-sm">
                <div className="max-w-5xl mx-auto flex items-center justify-between gap-2">
                    {/* Back Button */}
                    <button
                        onClick={() => navigate(-1)}
                        className="w-9 h-9 rounded-xl bg-[#142032] border border-[#22334C] flex items-center justify-center text-slate-300 hover:text-white active:scale-95 transition-all shrink-0 cursor-pointer shadow-xs"
                        aria-label="Back"
                    >
                        <ChevronLeft size={20} />
                    </button>

                    {/* Title & Metadata (Full Title, No Truncation, Clean Subtitle) */}
                    <div className="min-w-0 flex-1 px-1">
                        <div className="flex items-center gap-1.5">
                            <h1 className="text-sm sm:text-base font-black text-white tracking-tight leading-tight whitespace-nowrap">
                                Create Invoice
                            </h1>
                            <span className={`px-1.5 py-0.5 rounded text-[8px] sm:text-[9px] font-black uppercase tracking-wider shrink-0 ${
                                paymentMode === 'CASH'
                                    ? 'bg-[#00E599]/15 text-[#00E599] border border-[#00E599]/30'
                                    : 'bg-sky-500/15 text-sky-400 border border-sky-500/30'
                            }`}>
                                {paymentMode === 'CASH' ? 'Cash' : 'Credit'}
                            </span>
                        </div>
                        <div className="flex items-center gap-1.5 mt-0.5">
                            <span className="text-[10px] text-slate-500 font-bold uppercase">No:</span>
                            <span className="text-xs text-slate-300 font-mono">{invoiceNumber || '—'}</span>
                        </div>
                    </div>

                    {/* Action CTAs: Preview & Save */}
                    <div className="flex items-center gap-1.5 shrink-0">
                        <button
                            type="button"
                            onClick={() => setShowPreview(true)}
                            className="w-9 h-9 rounded-xl bg-[#142032] hover:bg-[#1C2A3A] border border-[#22334C] text-slate-300 hover:text-white flex items-center justify-center transition-all cursor-pointer shadow-xs"
                            title="Preview Invoice"
                        >
                            <Eye size={16} />
                        </button>
                        <button
                            type="button"
                            aria-label="Save Invoice"
                            onClick={handleSubmit}
                            disabled={submitting || mrpHistory.loading || rounding.loading || !date || series.loading || series.error}
                            className="flex items-center gap-1.5 px-3 sm:px-4 py-2 bg-[#00E599] hover:bg-[#00c985] text-[#0B1118] rounded-xl font-black text-xs uppercase tracking-wider shadow-md active:scale-95 transition-all cursor-pointer disabled:opacity-50"
                        >
                            <Save size={14} />
                            <span>{submitting ? '...' : 'Save'}</span>
                        </button>
                    </div>
                </div>
            </header>

            {/* Main Form Body */}
            <div className="max-w-5xl mx-auto p-3 sm:p-5 space-y-4">
                {controls}
                <SalesInvoiceFields ledger={sales} series={series} disabled={submitting} retry={loadMasters} />
                {/* ========================================================================= */}
                {/* 2. CUSTOMER / PARTY SECTION CARD                                          */}
                {/* ========================================================================= */}
                <div className="bg-[#121B24] border border-[#1E2B38] rounded-2xl p-4 sm:p-5 shadow-sm space-y-3">
                    <div className="flex items-center justify-between px-0.5">
                        <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest block">
                            Customer / Party Name *
                        </label>
                        {selectedCustomer?.closing_balance ? (
                            <div className="flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#00E599]/10 border border-[#00E599]/25 text-[#00E599] text-[10px] font-bold">
                                <span>Ledger Bal: {formatCurrency(selectedCustomer.closing_balance)}</span>
                            </div>
                        ) : null}
                    </div>

                    <Autocomplete
                        options={partyLedgers.map(l => ({
                            id: l.id,
                            label: l.name,
                            subLabel: l.dependency ? (l.pendingStatus==='failed'?'Sync failed · Check party':'Pending sync') : l.closing_balance > 0 ? `Bal: ₹${l.closing_balance}` : (l.parent ? `(${l.parent})` : undefined)
                        }))}
                        value={selectedCustomerId}
                        onChange={id=>chooseParty(ledgers.find(l=>l.id===id))}
                        onCreate={name=>setCreating({kind:'party',name})}
                        placeholder={loading ? "Loading customers..." : "Search Customer / Party..."}
                        type="customer"
                    />

                    <button type="button" className="text-sm font-bold text-[#00E599] py-2"
                        onClick={()=>setCreating({kind:'party',name:''})}>+ Create new party</button>
                    {selectedCustomer ? <InvoiceAddresses hide={hide} ledgers={partyLedgers} {...{bill,ship,same,place,setBill,setShip,setSame,setPlace}}/> :
                        <p className="text-sm text-slate-300">Select a customer to edit Bill To and Ship To.</p>}
                    {dependencyIds(selectedCustomer,items,stockItems).length>0 &&
                        <p className="text-sm text-amber-300">Pending sync · This invoice will wait for the new party and items. Check failed syncs before retrying.</p>}

                    {/* Previous Balance Add-on toggle if balance > 0 */}
                    {previousBalance > 0 && (
                        <div hidden={hide('include_previous')} className="pt-2 border-t border-[#1E2B38] flex items-center justify-between">
                            <span className="text-[11px] text-slate-400">Include previous balance in receipt tracking</span>
                            <button
                                type="button"
                                onClick={() => setIncludePreviousBalance(!includePreviousBalance)}
                                className={`flex items-center gap-1.5 px-3 py-1 rounded-xl border text-[10px] font-bold uppercase transition-all cursor-pointer ${
                                    includePreviousBalance
                                        ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                                        : 'bg-[#16202C] text-slate-400 border-[#22334C] hover:text-white'
                                }`}
                            >
                                <Banknote size={13} />
                                <span>₹{previousBalance.toLocaleString()} {includePreviousBalance ? '✓ Included' : '+ Add'}</span>
                            </button>
                        </div>
                    )}
                </div>

                {/* ========================================================================= */}
                {/* 3. INVOICE DATE & PAYMENT MODE GRID                                       */}
                {/* ========================================================================= */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {/* Invoice Date */}
                    <div className="bg-[#121B24] border border-[#1E2B38] rounded-2xl p-4 shadow-sm">
                        <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2 flex items-center gap-1.5">
                            <Calendar size={13} className="text-[#00E599]" />
                            <span>Invoice Date</span>
                        </label>
                        <input
                            type="date"
                            value={date}
                            onChange={e => {series.reset();setDate(e.target.value);}}
                            className="w-full bg-[#16202C] border border-[#22334C] rounded-xl py-2 px-3 text-xs sm:text-sm font-bold text-white outline-none focus:border-[#00E599] transition-colors"
                        />
                    </div>

                    {/* Payment Mode (High-contrast Cash / Credit Segmented Pill Toggle) */}
                    <div hidden={hide('payment_mode')} className="bg-[#121B24] border border-[#1E2B38] rounded-2xl p-4 shadow-sm flex flex-col justify-between">
                        <div className="flex items-center justify-between mb-2">
                            <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest block">
                                Payment Mode
                            </label>
                            <button
                                type="button"
                                onClick={() => setShowSmartCalculator(true)}
                                className="flex items-center gap-1 text-[10px] font-bold text-[#00E599] hover:underline cursor-pointer"
                            >
                                <Calculator size={13} />
                                <span>Smart Calc</span>
                            </button>
                        </div>
                        <div className="flex bg-[#0B1118] p-1 rounded-xl border border-[#1E2B38] h-10 items-center shadow-inner">
                            <button
                                type="button"
                                onClick={() => setPaymentMode('CASH')}
                                className={`flex-1 h-full rounded-lg text-xs font-black uppercase tracking-wider transition-all cursor-pointer flex items-center justify-center ${
                                    paymentMode === 'CASH'
                                        ? 'bg-[#00E599] text-[#0B1118] shadow-md'
                                        : 'text-slate-400 hover:text-white'
                                }`}
                            >
                                Cash
                            </button>
                            <button
                                type="button"
                                onClick={() => setPaymentMode('CREDIT')}
                                className={`flex-1 h-full rounded-lg text-xs font-black uppercase tracking-wider transition-all cursor-pointer flex items-center justify-center ${
                                    paymentMode === 'CREDIT'
                                        ? 'bg-sky-500 text-white shadow-md'
                                        : 'text-slate-400 hover:text-white'
                                }`}
                            >
                                Credit
                            </button>
                        </div>
                    </div>
                </div>

                {/* ========================================================================= */}
                {/* 4. ADDED ITEMS LIST                                                       */}
                {/* ========================================================================= */}
                <div className="space-y-3">
                    <div className="flex items-center justify-between px-1">
                        <div className="flex items-center gap-2">
                            <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">
                                Added Items
                            </span>
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-[#16202C] text-[#00E599] border border-[#22334C]">
                                {items.length}
                            </span>
                        </div>
                        {items.length > 0 && (
                            <span className="text-xs font-bold text-slate-300">
                                Subtotal: {formatCurrency(subtotal)}
                            </span>
                        )}
                    </div>

                    {/* Scannable Product Cards */}
                    <AnimatePresence mode="popLayout">
                        {items.map((item, idx) => (
                            <motion.div
                                key={idx}
                                initial={{ opacity: 0, y: 8 }}
                                animate={{ opacity: 1, y: 0 }}
                                exit={{ opacity: 0, scale: 0.95 }}
                                className="bg-[#121B24] hover:bg-[#16202C] p-3.5 sm:p-4 rounded-2xl border border-[#1E2B38] hover:border-[#2A3F55] shadow-sm flex items-center justify-between gap-3 group transition-all cursor-pointer"
                                onClick={() => { setActiveItemIndex(idx); setShowItemModal(true); }}
                            >
                                <div className="flex items-center gap-3 min-w-0">
                                    <div className="w-10 h-10 rounded-xl bg-[#16202C] border border-[#22334C] flex items-center justify-center text-[#00E599] shrink-0">
                                        <Package size={18} />
                                    </div>
                                    <div className="min-w-0">
                                        <p className="text-xs sm:text-sm font-black text-white leading-tight truncate">
                                            {item.description || 'Select Product...'}
                                        </p>
                                        <div className="flex items-center gap-2 mt-1 flex-wrap">
                                            <span className="text-[11px] font-bold text-slate-400">
                                                {!hide('hsn_code') && item.hsn && <span className="block">HSN {item.hsn}</span>}
                                                {!hide('mrp_rate') && !!item.mrp_rate && <span className="block">MRP {formatCurrency(item.mrp_rate)}</span>}
                                                Qty: {item.quantity} {item.unit || 'PCS'} × ₹{item.rate.toLocaleString('en-IN')}
                                            </span>
                                            {item.gstRate > 0 && (
                                                <span className="text-[9px] font-black px-1.5 py-0.2 rounded bg-sky-500/15 text-sky-400 border border-sky-500/30">
                                                    GST {item.gstRate}%
                                                </span>
                                            )}
                                        </div>
                                    </div>
                                </div>

                                <div className="text-right flex items-center gap-3 shrink-0">
                                    <div>
                                        <p className="text-xs sm:text-base font-black font-mono text-[#00E599]">
                                            {formatCurrency(item.totalAmount)}
                                        </p>
                                        <p className="text-[9px] font-medium text-slate-400">
                                            Tap to edit
                                        </p>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={(e) => { e.stopPropagation(); handleRemoveItem(idx); }}
                                        className="p-1.5 text-slate-400 hover:text-red-400 hover:bg-red-500/10 rounded-lg transition-colors cursor-pointer"
                                        title="Remove item"
                                    >
                                        <Trash2 size={16} />
                                    </button>
                                </div>
                            </motion.div>
                        ))}
                    </AnimatePresence>

                    {/* '+ Add New Item' Action Button */}
                    <button
                        type="button"
                        onClick={handleAddItem}
                        className="w-full py-4 rounded-2xl border-2 border-dashed border-[#00E599]/35 bg-[#00E599]/5 hover:bg-[#00E599]/10 text-[#00E599] font-black text-xs uppercase tracking-wider flex items-center justify-center gap-2 transition-all active:scale-98 cursor-pointer shadow-xs"
                    >
                        <Plus size={17} />
                        <span>+ Add New Item</span>
                    </button>
                </div>

                {/* ========================================================================= */}
                <TallyExtendedSections hide={hide} invoiceOnly voucherType="Sales" values={documents}
                    onChange={patch => setDocuments(prev => ({ ...prev, ...patch }))} />

                <label hidden={hide('auto_round')} className="flex items-center gap-2 p-3 text-sm rounded-xl bg-[#121B24]">
                    <input type="checkbox" checked={autoRound} onChange={e=>setManualAuto(e.target.checked)}/>
                    Auto round ({roundMode} rupee)
                    {autoRound && <strong className="ml-auto">{roundOff>0?'+':''}{roundOff.toFixed(2)}</strong>}
                </label>
                {mrpHistory.failed && <p role="status">Last sale unavailable. Check the stock item MRP before saving.</p>}
                {rounding.failed && <p role="status">Could not check previous invoices. Verify round off before saving.</p>}
                {/* 5. OPTIONAL REMARKS / NOTES                                               */}
                {/* ========================================================================= */}
                <div hidden={hide('narration')} className="bg-[#121B24] border border-[#1E2B38] rounded-2xl p-4 shadow-sm">
                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest block mb-1.5">
                        Remarks / Notes (Optional)
                    </label>
                    <input
                        type="text"
                        value={notes}
                        onChange={e => setNotes(e.target.value)}
                        placeholder="e.g. Purchase Order #PO-9921, delivery to warehouse..."
                        className="w-full bg-[#16202C] border border-[#22334C] rounded-xl py-2.5 px-3.5 text-xs text-white placeholder-slate-500 outline-none focus:border-[#00E599] transition-colors"
                    />
                </div>
            </div>

            {/* ========================================================================= */}
            {/* 6. BOTTOM STICKY SUMMARY BAR (Stitch Docked Bottom Sheet)                 */}
            {/* ========================================================================= */}
            <div className="entry-save fixed bottom-0 left-0 right-0 bg-[#0B1118]/95 backdrop-blur-xl border-t border-[#1E2B38] p-3.5 sm:p-4 z-30 shadow-2xl">
                <div className="max-w-5xl mx-auto flex items-center justify-between gap-1 sm:gap-3">
                    {/* Left: Net Payable Total & Discount */}
                    <div className="flex items-center gap-2 sm:gap-3">
                        <div className="px-2 sm:px-3.5 py-2 rounded-xl bg-[#00E599]/10 border border-[#00E599]/25 flex flex-col items-start justify-center">
                            <span className="text-[8px] font-black uppercase text-[#00E599] tracking-wider leading-none">
                                Net Payable
                            </span>
                            <span className="text-base sm:text-xl font-black font-mono text-white leading-tight mt-0.5">
                                ₹{total.toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2})}
                            </span>
                        </div>

                        <div hidden={hide('bill_discount')}>
                            <BillDiscount compact percent={discountValue} amount={billDiscount} onChange={setDiscountValue}/>
                        </div>
                    </div>

                    {/* Right: Save Invoice CTA */}
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={handleAddItem}
                            className="w-10 h-10 rounded-xl bg-[#16202C] border border-[#22334C] text-slate-300 flex items-center justify-center hover:bg-[#1E2D3D] active:scale-95 transition-all md:hidden cursor-pointer"
                            title="Add Item"
                        >
                            <Plus size={18} />
                        </button>
                        <button
                            type="button"
                            aria-label="Save Invoice"
                            onClick={handleSubmit}
                            disabled={submitting || mrpHistory.loading || rounding.loading || !date || series.loading || series.error}
                            className="bg-[#00E599] hover:bg-[#00c985] text-[#0B1118] px-3 sm:px-8 py-2.5 sm:py-3 rounded-xl font-black text-xs uppercase tracking-wider shadow-lg shadow-[#00E599]/20 active:scale-95 transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                            <Save size={16} />
                            <span className="hidden sm:inline">{submitting ? 'Saving...' : 'Save Invoice'}</span>
                        </button>
                    </div>
                </div>
            </div>

            {/* ========================================================================= */}
            {/* ITEM DETAIL MODAL (DRAWER)                                                */}
            {/* ========================================================================= */}
            <AnimatePresence>
                {showItemModal && activeItemIndex !== null && (
                    <div className="fixed inset-0 z-[100] flex flex-col justify-end">
                        <motion.div
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            exit={{ opacity: 0 }}
                            onClick={() => setShowItemModal(false)}
                            className="absolute inset-0 bg-black/80 backdrop-blur-sm"
                        />
                        <motion.div
                            initial={{ y: "100%" }}
                            animate={{ y: 0 }}
                            exit={{ y: "100%" }}
                            className="relative bg-[#0B1118] border-t border-[#1E2B38] w-full max-h-[85vh] sm:max-h-[90vh] rounded-t-3xl shadow-2xl flex flex-col overflow-hidden"
                        >
                            <div className="p-4 pb-2 border-b border-[#1E2B38] flex items-center justify-between shrink-0">
                                <div className="flex items-center gap-2">
                                    <Package size={16} className="text-[#00E599]" />
                                    <h3 className="text-sm font-black text-white">Item Details</h3>
                                </div>
                                <button
                                    onClick={() => setShowItemModal(false)}
                                    className="p-1.5 rounded-lg bg-[#16202C] border border-[#22334C] text-slate-400 hover:text-white"
                                >
                                    <X size={16} />
                                </button>
                            </div>

                            <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 space-y-4 max-w-2xl mx-auto w-full">
                                <div>
                                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider mb-1.5 block">
                                        Select Stock Item *
                                    </label>
                                    <Autocomplete
                                        options={stockItems.map(s => ({
                                            id: s.id,
                                            label: s.name,
                                            subLabel: s.dependency ? (s.pendingStatus==='failed'?'Sync failed · Check item':'Pending sync') : `Stock: ${s.current_stock || 0} ${s.unit || ''}`
                                        }))}
                                        value={items[activeItemIndex].productId}
                                        onChange={(val) => handleUpdateItem(activeItemIndex, 'productId', val)}
                                        onCreate={name=>setCreating({kind:'item',name})}
                                        placeholder="Search stock product..."
                                        type="product"
                                        autoFocus={!items[activeItemIndex].productId}
                                    />
                                    <button type="button" className="py-3 text-sm font-bold text-[#00E599]"
                                        onClick={()=>setCreating({kind:'item',name:''})}>+ Create new stock item</button>
                                </div>

                                <div className="grid grid-cols-2 gap-3">
                                    <div className="bg-[#121B24] border border-[#1E2B38] p-3.5 rounded-2xl">
                                        <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider mb-1 block">
                                            Quantity
                                        </label>
                                        <input
                                            type="number"
                                            value={items[activeItemIndex].quantity || ''}
                                            onChange={e => handleUpdateItem(activeItemIndex, 'quantity', e.target.value)}
                                            className="w-full bg-transparent text-2xl font-black text-[#00E599] outline-none"
                                            placeholder="1"
                                        />
                                    </div>
                                    <div className="bg-[#121B24] border border-[#1E2B38] p-3.5 rounded-2xl">
                                        <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider mb-1 block">
                                            Rate (₹)
                                        </label>
                                        <input
                                            type="number"
                                            readOnly={items[activeItemIndex].fromMrp}
                                            value={items[activeItemIndex].fromMrp ? items[activeItemIndex].rate.toFixed(2) : items[activeItemIndex].rate || ''}
                                            onChange={e => handleUpdateItem(activeItemIndex, 'rate', e.target.value)}
                                            className="w-full bg-transparent text-2xl font-black text-white outline-none"
                                            placeholder="0"
                                        />
                                    </div>
                                </div>

                                {items[activeItemIndex].fromMrp && <small className="text-slate-400">Rate includes the discount on MRP per unit.</small>}
                                {!hide('mrp_rate') && <ItemMrp line={items[activeItemIndex]}
                                    change={rate=>handleUpdateItem(activeItemIndex,'mrp_rate',rate)}/>}
                                <label hidden={hide('hsn_code')} className="text-xs font-bold text-slate-400">
                                    HSN / SAC
                                    <input type="text" inputMode="numeric" placeholder="HSN"
                                        value={items[activeItemIndex].hsn ?? ''}
                                        onChange={e=>handleUpdateItem(activeItemIndex,'hsn',e.target.value)}
                                        className="mt-1 w-full rounded-xl border border-slate-700 bg-[#121B24] p-3 text-base text-white"/>
                                </label>
                                <div hidden={hide('item_discount')} className="grid grid-cols-2 gap-3">
                                    <div className="bg-[#121B24] border border-[#1E2B38] p-3.5 rounded-2xl">
                                        <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider mb-1 block">
                                            Discount Type
                                        </label>
                                        <select
                                            value={items[activeItemIndex].discountType || 'PERCENTAGE'}
                                            onChange={e => handleUpdateItem(activeItemIndex, 'discountType', e.target.value)}
                                            className="w-full bg-[#16202C] border border-[#22334C] text-xs font-bold text-white p-1.5 rounded-lg outline-none"
                                        >
                                            <option value="PERCENTAGE">% Percentage</option>
                                            <option value="AMOUNT">₹ Amount</option>
                                        </select>
                                    </div>
                                    <div className="bg-[#121B24] border border-[#1E2B38] p-3.5 rounded-2xl">
                                        <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider mb-1 block">
                                            Discount Value
                                        </label>
                                        <input
                                            type="number"
                                            value={items[activeItemIndex].discountValue || ''}
                                            onChange={e => handleUpdateItem(activeItemIndex, 'discountValue', Math.abs(parseFloat(e.target.value) || 0))}
                                            className="w-full bg-transparent text-2xl font-black text-white outline-none"
                                            placeholder="0"
                                        />
                                    </div>
                                </div>

                                <div className="bg-gradient-to-r from-[#122B22] to-[#121B24] border border-[#00E599]/30 p-4 sm:p-5 rounded-2xl flex justify-between items-center shadow-md">
                                    <div>
                                        <p className="text-[10px] font-black uppercase text-[#00E599] tracking-wider mb-0.5">
                                            Row Total
                                        </p>
                                        <p className="text-2xl sm:text-3xl font-black text-white">
                                            ₹{items[activeItemIndex].totalAmount.toLocaleString()}
                                        </p>
                                    </div>
                                    <div hidden={hide('gst_rate')} className="text-right">
                                        <div className="bg-[#0B1118]/80 border border-[#1E2B38] px-2.5 py-1 rounded-xl">
                                            <p className="text-[9px] font-bold text-slate-400 uppercase">GST Rate (%)</p>
                                            <input
                                                type="number"
                                                value={items[activeItemIndex].gstRate || 0}
                                                onChange={e => handleUpdateItem(activeItemIndex, 'gstRate', parseFloat(e.target.value) || 0)}
                                                className="w-14 bg-transparent text-xs font-black text-[#00E599] outline-none text-right"
                                            />
                                        </div>
                                    </div>
                                </div>
                            </div>

                            <div className="p-3.5 sm:p-4 pb-6 sm:pb-4 bg-[#121B24] border-t border-[#1E2B38] flex gap-2.5 shrink-0 safe-area-pb">
                                <button
                                    type="button"
                                    onClick={handleAddItem}
                                    className="flex-1 py-3 bg-[#16202C] hover:bg-[#1E2D3D] text-slate-200 border border-[#22334C] rounded-xl font-bold text-xs uppercase tracking-wider active:scale-95 transition-all"
                                >
                                    + Add Next
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setShowItemModal(false)}
                                    className="flex-[2] py-3 bg-[#00E599] hover:bg-[#00c985] text-[#0B1118] rounded-xl font-black text-xs uppercase tracking-wider shadow-md active:scale-95 transition-all"
                                >
                                    Save &amp; Done
                                </button>
                            </div>
                        </motion.div>
                    </div>
                )}
            </AnimatePresence>

            {/* ========================================================================= */}
            {/* SMART BILLING CALCULATOR DRAWER                                           */}
            {/* ========================================================================= */}
            <AnimatePresence>
                {showSmartCalculator && (
                    <div className="fixed inset-0 z-[100] flex flex-col justify-end">
                        <motion.div
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            exit={{ opacity: 0 }}
                            onClick={() => setShowSmartCalculator(false)}
                            className="absolute inset-0 bg-black/80 backdrop-blur-md"
                        />
                        <motion.div
                            initial={{ y: "100%" }}
                            animate={{ y: 0 }}
                            exit={{ y: "100%" }}
                            className="relative bg-[#0B1118] border-t border-[#1E2B38] w-full rounded-t-3xl overflow-hidden"
                        >
                            <div className="p-4 border-b border-[#1E2B38] flex items-center justify-between">
                                <div className="flex items-center gap-2">
                                    <Calculator size={18} className="text-[#00E599]" />
                                    <h2 className="text-sm font-black text-white">Smart Billing Keypad</h2>
                                </div>
                                <button onClick={() => setShowSmartCalculator(false)} className="p-1.5 rounded-lg bg-[#16202C] border border-[#22334C] text-slate-400 hover:text-white">
                                    <X size={16} />
                                </button>
                            </div>

                            <div className="p-4 sm:p-6 space-y-4 max-w-sm mx-auto">
                                <div className="bg-[#121B24] border border-[#1E2B38] rounded-2xl p-4 text-right relative">
                                    <div className="absolute top-2 left-3 text-[10px] font-black text-[#00E599] uppercase">
                                        {calcError || 'Awaiting ID * QTY'}
                                    </div>
                                    <div className="text-3xl font-black font-mono tracking-widest text-white mt-3">
                                        {smartCalcInput || '0'}
                                    </div>
                                </div>

                                <div className="grid grid-cols-4 gap-2">
                                    {[7, 8, 9].map(n => (
                                        <button key={n} onClick={() => handleSmartCalcInput(n.toString())} className="h-14 rounded-xl bg-[#121B24] border border-[#1E2B38] text-xl font-black text-white hover:bg-[#1C2A3A]">
                                            {n}
                                        </button>
                                    ))}
                                    <button onClick={() => handleSmartCalcInput('C')} className="h-14 rounded-xl bg-red-500/15 border border-red-500/30 text-red-400 text-sm font-black">CLR</button>

                                    {[4, 5, 6].map(n => (
                                        <button key={n} onClick={() => handleSmartCalcInput(n.toString())} className="h-14 rounded-xl bg-[#121B24] border border-[#1E2B38] text-xl font-black text-white hover:bg-[#1C2A3A]">
                                            {n}
                                        </button>
                                    ))}
                                    <button onClick={() => handleSmartCalcInput('*')} className="h-14 rounded-xl bg-indigo-500/15 border border-indigo-500/30 text-indigo-400 flex flex-col items-center justify-center font-black">
                                        <span className="text-base">×</span>
                                        <span className="text-[7px] uppercase tracking-wider">QTY</span>
                                    </button>

                                    {[1, 2, 3].map(n => (
                                        <button key={n} onClick={() => handleSmartCalcInput(n.toString())} className="h-14 rounded-xl bg-[#121B24] border border-[#1E2B38] text-xl font-black text-white hover:bg-[#1C2A3A]">
                                            {n}
                                        </button>
                                    ))}
                                    <button onClick={() => handleSmartCalcInput('+')} className="row-span-2 h-full rounded-xl bg-[#00E599] text-[#0B1118] text-2xl font-black shadow-md">+</button>

                                    <button onClick={() => handleSmartCalcInput('0')} className="col-span-2 h-14 rounded-xl bg-[#121B24] border border-[#1E2B38] text-xl font-black text-white">0</button>
                                    <button onClick={() => handleSmartCalcInput('-')} className="h-14 rounded-xl bg-orange-500/15 border border-orange-500/30 text-orange-400 flex flex-col items-center justify-center font-black">
                                        <Trash2 size={16} />
                                        <span className="text-[7px] uppercase tracking-wider">DEL</span>
                                    </button>
                                </div>

                                <div className="flex gap-2.5 pt-2">
                                    <button
                                        onClick={() => setShowSmartCalculator(false)}
                                        className="flex-1 py-3 bg-[#16202C] border border-[#22334C] text-slate-300 rounded-xl font-bold text-xs uppercase"
                                    >
                                        Close
                                    </button>
                                    <button
                                        onClick={() => setShowSmartCalculator(false)}
                                        className="flex-[2] py-3 bg-[#00E599] text-[#0B1118] rounded-xl font-black text-xs uppercase shadow-md"
                                    >
                                        Confirm
                                    </button>
                                </div>
                            </div>
                        </motion.div>
                    </div>
                )}
            </AnimatePresence>

            {/* ========================================================================= */}
            {/* PREVIEW VERIFICATION OVERLAY                                              */}
            {/* ========================================================================= */}
            <AnimatePresence>
                {showPreview && (
                    <motion.div
                        initial={{ opacity: 0, y: "100%" }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: "100%" }}
                        className="fixed inset-0 z-[200] bg-[#0B1118] flex flex-col font-sans"
                    >
                        <div className="p-4 border-b border-[#1E2B38] flex items-center justify-between">
                            <h2 className="text-sm sm:text-base font-black text-white tracking-tight">Invoice Review &amp; Verification</h2>
                            <button onClick={() => setShowPreview(false)} className="p-1.5 bg-[#16202C] border border-[#22334C] rounded-xl text-slate-300">
                                <X size={18} />
                            </button>
                        </div>

                        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4 max-w-3xl mx-auto w-full">
                            {selectedCustomer && <div className="grid gap-4 sm:grid-cols-2 p-4 text-sm bg-[#121B24] rounded-xl">
                                {[bill,same?bill:ship].map((v,i)=><div key={i} className="whitespace-pre-line break-words">
                                    <strong>{i?'Ship To':'Bill To'}</strong>
                                    <p>{[v.name,v.address,[v.state,v.pincode,v.country].filter(Boolean).join(', '),v.gstin].filter(Boolean).join('\n')}</p>
                                </div>)}
                            </div>}
                            <div className="flex justify-between items-start bg-[#121B24] border border-[#1E2B38] p-4 rounded-2xl">
                                <div>
                                    <p className="text-xs text-[#00E599] mb-2">{series.selected?.kind} · {invoiceNumber || 'Select a series'}</p>
                                    <p className="text-[10px] font-black text-slate-400 uppercase tracking-wider">Customer / Party</p>
                                    <p className="text-lg font-black text-white">
                                        {ledgers.find(l => l.id === selectedCustomerId)?.name || (paymentMode === 'CASH' ? 'Cash Customer' : 'Select Customer')}
                                    </p>
                                </div>
                                <div className="text-right">
                                    <p className="text-[10px] font-black text-slate-400 uppercase tracking-wider">Date</p>
                                    <p className="text-sm font-bold text-white">{format(new Date(date), 'dd MMM yyyy')}</p>
                                </div>
                            </div>

                            <div className="bg-[#121B24] border border-[#1E2B38] rounded-2xl overflow-hidden">
                                <table className="w-full text-left">
                                    <thead className="bg-[#16202C] border-b border-[#1E2B38]">
                                        <tr>
                                            <th className="px-4 py-3 text-[10px] font-black text-slate-400 uppercase">Item</th>
                                            <th className="px-4 py-3 text-center text-[10px] font-black text-slate-400 uppercase">Qty</th>
                                            <th className="px-4 py-3 text-right text-[10px] font-black text-slate-400 uppercase">Amount</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-[#1E2B38] text-xs font-bold">
                                        {items.map((item, i) => (
                                            <tr key={i} className="hover:bg-[#16202C]/40">
                                                <td className="px-4 py-3 text-white">{item.description}</td>
                                                <td className="px-4 py-3 text-center text-slate-300">{item.quantity}</td>
                                                <td className="px-4 py-3 text-right text-[#00E599]">₹{item.totalAmount.toLocaleString()}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                    <tfoot className="bg-[#16202C]/60 border-t border-[#1E2B38]">
                                        {billDiscount>0 && <tr><td colSpan={2} className="text-right">Bill discount</td>
                                            <td className="px-4 text-right">-{billDiscount.toFixed(2)}</td></tr>}
                                        {roundOff!==0 && <tr><td colSpan={2} className="text-right">Round off</td>
                                            <td className="px-4 text-right">{roundOff>0?'+':''}{roundOff.toFixed(2)}</td></tr>}
                                        <tr>
                                            <td colSpan={2} className="px-4 py-3 text-xs font-black text-slate-300 uppercase text-right">Net Payable:</td>
                                            <td className="px-4 py-3 text-right text-base font-black text-[#00E599]">₹{total.toLocaleString()}</td>
                                        </tr>
                                    </tfoot>
                                </table>
                            </div>
                        </div>

                        <div className="p-4 bg-[#121B24] border-t border-[#1E2B38] flex gap-3">
                            <button onClick={() => setShowPreview(false)} className="flex-1 py-3 bg-[#16202C] border border-[#22334C] text-slate-300 rounded-xl font-bold text-xs uppercase">
                                Edit Bill
                            </button>
                            <button onClick={handleSubmit} className="flex-[2] py-3 bg-[#00E599] text-[#0B1118] rounded-xl font-black text-xs uppercase shadow-md">
                                Confirm &amp; Save
                            </button>
                        </div>
                    </motion.div>
                )}
            </AnimatePresence>
        </div>
    );
}
