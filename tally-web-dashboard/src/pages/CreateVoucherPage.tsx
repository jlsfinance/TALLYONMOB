import {ledgerNoteTotals,taxOnCharges} from '../lib/createNote.mjs';
import {useSaleMrp} from '@/lib/useSaleMrp';
import {ItemMrp, type MrpLine} from '@/components/vouchers/ItemMrp';
import {itemMrp} from '@/lib/itemMrp.mjs';
import {BillDiscount} from '@/components/vouchers/BillDiscount';
import {useCompanyRounding} from '@/lib/useCompanyRounding';
import {useInvoiceFields, extraItemFields} from '@/components/vouchers/InvoiceFields';
import { SalesInvoiceFields } from '../components/SalesInvoiceFields';
import '../styles/MobileEntry.css';
import {useSalesLedger} from '../components/SalesLedger';
import {useInvoiceSeries} from '../components/InvoiceSeries';
import {InvoiceAddresses} from '../components/InvoiceAddresses';
import {invoiceNumberError} from '../lib/invoiceSeries.mjs';
import {contactFor,contactError,saleFields,queueSale} from '../lib/invoiceEntry.mjs';
import { SearchPicker } from '@/components/shared/PageSearch';
import {format} from 'date-fns';
import { useState, useEffect, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../contexts/AuthContext';
import { supabase, ledgerApi, pendingTransactionApi } from '../lib/insforge';
import {
    Plus, Save, X, Users, Package, Loader2, ChevronLeft,
    ChevronDown, ChevronRight, Calendar, FileText, IndianRupee
} from 'lucide-react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import QueuedVoucherShare, { type QueuedVoucher } from '../components/vouchers/QueuedVoucherShare';
import { VOUCHER_TYPES, type VoucherType } from '../lib/voucherTypes';
import { effectiveGstRate } from '../lib/effectiveGst.mjs';
import { resolvePartyStateKey, resolvePartyStateName, stateNameFromGstin } from '../lib/invoiceMasterFields.mjs';
import { calculateVoucherEdit, salePrice, roundMoney, percentageAmount } from '../lib/voucherEditTotals.mjs';
import {
    emptyExtendedFields,
    serializeExtendedFieldsForPayload,
} from '../lib/voucherExtendedFields.mjs';
import { TallyExtendedSections } from '../components/vouchers/TallyExtendedSections';

import {entryGroups, loadEntryMasters, searchMasters} from '../lib/voucherMasters.mjs';

interface LedgerEntry {
    ledger_name: string;
    amount: number;
    type: 'Dr' | 'Cr';
}

interface StockEntry extends MrpLine {
    stock_item_name: string;
    item_name: string;
    hsn_code: string;
    quantity: number;
    actual_quantity?: number | null;
    billed_quantity?: number | null;
    rate: number;
    discount_type: 'PERCENTAGE' | 'AMOUNT';
    discount_value: number;
    discount_amount: number;
    discount_percent: number;
    discount: number;
    amount: number;
    unit: string;
    gst_rate: number;
    cess_rate?: number | null;
    cess_amount?: number;
    gst_manual?: boolean;
    item_description?: string;
    godown_name?: string;
    batch_name?: string;
    mfg_date?: string;
    expiry_date?: string;
    tracking_number?: string;
    order_number?: string;
    cost_centre?: string;
}

const INPUT_CLS =
    'w-full rounded-xl border border-[var(--border)] bg-[var(--surface-variant)] px-3 py-2.5 text-sm text-[var(--on-surface)] placeholder:text-[var(--text-muted)] focus:border-[var(--primary)] focus:outline-none';
const LABEL_CLS =
    'mb-1.5 block text-[10px] font-bold uppercase tracking-widest text-[var(--text-muted)]';

function applyStockRowTotals(row: StockEntry): StockEntry {
    const qty = Number(row.quantity) || 0;
    const rate = Number(row.rate) || 0;
    const gross = roundMoney(qty * rate);
    const val = Math.max(0, Number(row.discount_value) || 0);
    const discountAmount = row.discount_type === 'AMOUNT'
        ? roundMoney(val)
        : percentageAmount(gross,val);
    const discountPercent = row.discount_type === 'AMOUNT'
        ? (gross > 0 ? roundMoney((discountAmount / gross) * 100) : 0)
        : roundMoney(val);
    return {
        ...row,
        discount_amount: discountAmount,
        discount_percent: discountPercent,
        discount: discountPercent,
        amount: roundMoney(Math.max(0, gross - discountAmount)),
    };
}

function LedgerField({rows,index,value,onChange,loading,error,retry}:{
    rows:any[];index:number;value:string;onChange:(text:string)=>void;loading:boolean;error:boolean;retry:()=>void;
}) {
    const [open,setOpen] = useState(false);
    const [limit,setLimit] = useState(60);
    const matches = useMemo(()=>open ? searchMasters(rows,value) : [],[open,rows,value]);
    return <div className="min-w-0">
        <SearchPicker label={'Ledger '+(index+1)} placeholder="Ledger name" value={value}
            onValue={text=>{setLimit(60);onChange(text);}} open={open}
            onOpen={()=>{setLimit(60);setOpen(true);}} onClose={()=>setOpen(false)}>
            {error && <button type="button" className="entry-more" onClick={retry}>Ledger refresh failed. Retry</button>}
            {!matches.length && <p className="p-3 text-sm">{loading?'Loading ledgers...':'No matching ledger.'}</p>}
            {matches.slice(0,limit).map((ledger:any)=><button key={ledger.id} type="button"
                className="block w-full text-left p-3 text-sm border-b border-[var(--border)]"
                onClick={()=>{onChange(ledger.name);setOpen(false);}}>
                {ledger.name}<small className="block text-[var(--text-muted)]">{ledger.parent || ledger.parent_group}</small>
            </button>)}
            {matches.length>limit && <button className="entry-more" type="button" onClick={()=>setLimit(n=>n+60)}>Show more ledgers</button>}
        </SearchPicker>
    </div>;
}

export default function CreateVoucherPage() {
    const {user, selectedCompany} = useAuth() as any;
    return <EntryForm key={JSON.stringify([user?.id,selectedCompany?.id])} userId={user?.id}/>;
}

const EMPTY: any[] = [];
function EntryForm({userId}:{userId?:string}) {
    const { selectedCompany, can } = useAuth() as any;
    const canCreateVoucher = typeof can === 'function' ? can('Vouchers:Create') : true;
    const navigate = useNavigate();
    const queryClient = useQueryClient();
    const [searchParams] = useSearchParams();
    const entryParty = useLocation().state?.entryParty;
    const initialType = searchParams.get('type');

    const [step, setStep] = useState<'type' | 'form'>(
        VOUCHER_TYPES.some(t => t.type === initialType) ? 'form' : 'type'
    );
    const [voucherType, setVoucherType] = useState<VoucherType>(
        VOUCHER_TYPES.find(t => t.type === initialType)?.type ?? 'Sales'
    );
    const [voucherDate, setVoucherDate] = useState(()=>format(new Date(),'yyyy-MM-dd'));
    const [voucherNumber, setVoucherNumber] = useState('');
    const [referenceNumber, setReferenceNumber] = useState('');
    const [referenceDate, setReferenceDate] = useState('');
    const [partyName, setPartyName] = useState('');
    const [narration, setNarration] = useState('');
    const [amount, setAmount] = useState('');
    const [cashBankLedger, setCashBankLedger] = useState('');
    const [accountLedger, setAccountLedger] = useState('');
    const [taxMode, setTaxMode] = useState<'intra' | 'inter'>('intra');
    const [taxCharges,setTaxCharges] = useState(false);
    const [ledgerMode,setLedgerMode] = useState(false);
    const [noteAmount,setNoteAmount] = useState(0);
    const [noteRate,setNoteRate] = useState('');
    const [noteAccount,setNoteAccount] = useState('');
    const [freightLedger,setFreightLedger] = useState('');
    const [packingLedger,setPackingLedger] = useState('');
    const [freight, setFreight] = useState(0);
    const [packing, setPacking] = useState(0);
    const [billPercent, setBillPercent] = useState(0);
    const [billDiscount, setBillDiscount] = useState(0);
    const [roundOff, setRoundOff] = useState(0);
    const [manualAuto, setAutoRound] = useState<boolean>();
    const [extended, setExtended] = useState<Record<string, any>>(emptyExtendedFields);
    const [expandedItems, setExpandedItems] = useState<Record<number, boolean>>({});

    const [ledgerEntries, setLedgerEntries] = useState<LedgerEntry[]>([]);
    const [inputLines, setStockEntries] = useState<StockEntry[]>([]);
    const [saving, setSaving] = useState(false);
    const [queued, setQueued] = useState<QueuedVoucher | null>(null);
    const [showPartyDropdown, setShowPartyDropdown] = useState(false);
    const [showItemDropdown, setShowItemDropdown] = useState<number | null>(null);

    const hasStockEntries = ['Sales', 'Purchase', 'Debit Note', 'Credit Note'].includes(voucherType);
    const isPurchaseAccount = ['Purchase', 'Debit Note'].includes(voucherType);
    const isMoneyVoucher = ['Receipt', 'Payment'].includes(voucherType);
    const isLedgerVoucher = ['Contra', 'Journal'].includes(voucherType);

    const companyId = selectedCompany?.id;
    const [showAll,setShowAll] = useState(false);
    const [partyLimit,setPartyLimit] = useState(60);
    const [itemLimit,setItemLimit] = useState(60);
    const options = {enabled:!!companyId && canCreateVoucher, staleTime:0, refetchOnWindowFocus:false};
    const ledgers = useQuery(['entry-ledgers',userId,companyId],
        () => loadEntryMasters(supabase,companyId,'ledgers'),options);
    const groups = useQuery(['entry-groups',userId,companyId],async()=>{
        const result = await ledgerApi.listGroupHierarchy(companyId);
        if (result.error) throw result.error;
        return result.data;
    },options);
    const stock = useQuery(['entry-stock',userId,companyId],
        () => loadEntryMasters(supabase,companyId,'stock_items'),{...options,enabled:options.enabled && hasStockEntries});
    const allLedgers:any[] = ledgers.data || EMPTY;
    const allStockItems:any[] = stock.data || EMPTY;
    const ledgerError = ledgers.isError ? 'Ledger refresh failed.' : groups.isError ? 'Group details unavailable. Search all ledgers.' : '';
    const masterError = stock.isError ? 'Stock refresh failed.' : '';

    useEffect(() => {
        const requestedType = VOUCHER_TYPES.find(t => t.type === initialType)?.type;
        if (requestedType) {
            setVoucherType(requestedType);
            setStep('form');
        }
    }, [initialType]);

    const {parties:partyLedgers,cash:cashBankLedgers,sales:salesLedgers,purchase:purchaseLedgers} =
        useMemo(()=>entryGroups(allLedgers,groups.data || EMPTY),[allLedgers,groups.data]);

    const availableAccountLedgers = isPurchaseAccount ? purchaseLedgers : salesLedgers;

    const isNote = voucherType==='Credit Note' || voucherType==='Debit Note';
    const ledgerNote = isNote && ledgerMode;
    const postingAccount = ledgerNote ? noteAccount : accountLedger;
    const isSale = voucherType==='Sales';
    const sales = useSalesLedger(salesLedgers);
    const series = useInvoiceSeries(isSale && step==='form' && canCreateVoucher ? companyId : '',voucherDate,partyName.trim());
    const mrpHistory=useSaleMrp(supabase,userId,companyId,voucherDate,isSale ? series.kinds : [],inputLines,
        row=>isSale && row.stock_item_name && allStockItems.some(s=>s.name===row.stock_item_name) ? row.stock_item_name : '');
    const stockEntries = mrpHistory.lines.map(salePrice);

    const [same,setSame] = useState(true);
    const fields = useInvoiceFields(userId,selectedCompany?.id,'voucher',isSale,isSale && !same);
    const hide = (key:string) => hasStockEntries && fields.hidden(key);
    const [ship,setShip] = useState(()=>contactFor());
    const bill = {
        name:extended.party_mailing_name ?? partyName, address:extended.party_address || '',
        gstin:extended.party_gstin || '', state:extended.party_state || '',
        country:extended.party_country || 'India', pincode:String(extended.party_pincode || '')
    };
    const place = extended.place_of_supply || '';
    function updateTaxMode(state:string) {
        const origin = resolvePartyStateKey(selectedCompany);
        if(origin && state.trim()) setTaxMode(origin===state.trim().toLowerCase()?'intra':'inter');
    }
    function setPlace(value:string) {
        setExtended(prev=>({...prev,place_of_supply:value}));
        updateTaxMode(value || bill.state);
    }
    function setBill(value:ReturnType<typeof contactFor>) {
        const supply = !place || place===bill.state ? value.state : place;
        if(bill.state!==value.state) updateTaxMode(supply);
        setExtended(prev=>({...prev,party_mailing_name:value.name,party_address:value.address,
            party_gstin:value.gstin,party_state:value.state,party_country:value.country,
            party_pincode:value.pincode,place_of_supply:supply}));
    }
    function resetDelivery() {
        setSame(true);
        setShip(contactFor());
    }

    // Auto-select the account ledger if there is a clear default for the current voucher type.
    useEffect(() => {
        if (!hasStockEntries || isSale) return;
        if (availableAccountLedgers.length > 0 && !availableAccountLedgers.some(l => l.name === accountLedger)) {
            setAccountLedger(availableAccountLedgers[0].name);
        }
    }, [voucherType, availableAccountLedgers, hasStockEntries]);

    const filteredParties = useMemo(()=>showPartyDropdown
        ? searchMasters(showAll ? allLedgers : partyLedgers,partyName) : EMPTY,
        [showPartyDropdown,showAll,allLedgers,partyLedgers,partyName]);
    const itemText = showItemDropdown === null ? '' : stockEntries[showItemDropdown]?.item_name;
    const suggestions = useMemo(()=>showItemDropdown===null ? EMPTY : searchMasters(allStockItems,itemText),
        [showItemDropdown,allStockItems,itemText]);

    const clearPartyDetails = () => {
        resetDelivery();
        setExtended(prev=>({...prev,party_mailing_name:'',party_gstin:'',
        gst_registration_type:'',party_state:'',place_of_supply:'',party_pincode:'',party_country:'India',party_address:''}));
    };

    const applyPartyDefaults = (match:any) => {
        if (partyName!==match.name) clearPartyDetails();
        setPartyName(match.name);
        const fromKey = resolvePartyStateKey(selectedCompany);
        const toKey = resolvePartyStateKey(match);
        if (fromKey && toKey) setTaxMode(fromKey === toKey ? 'intra' : 'inter');
        const resolvedState = resolvePartyStateName(match);
        const details = (match.tally_party_details && typeof match.tally_party_details === 'object') ? match.tally_party_details : {};
        setExtended(prev => ({
            ...prev,
            party_mailing_name: (isSale && match.mailing_name) || details.mailing_name || match.name || prev.party_mailing_name,
            party_gstin: match.gstin || match.gst_number || details.gstin || prev.party_gstin,
            gst_registration_type: details.gst_registration_type || prev.gst_registration_type,
            party_state: resolvedState || prev.party_state,
            place_of_supply: resolvedState || prev.place_of_supply,
            party_pincode: (isSale && match.pincode) || details.pincode || prev.party_pincode,
            party_country: (isSale && match.country) || details.country || prev.party_country || 'India',
            party_address: match.address || details.address || prev.party_address,
        }));
    };

    // Apply the originating ledger once, when the user chooses a party-based voucher.
    const applyEntryParty = () => {
        if (!entryParty?.id || !companyId || !userId ||
            entryParty.companyId !== companyId || entryParty.userId !== userId) return;
        const match = ledgers.data
            ? allLedgers.find(ledger => ledger.id === entryParty.id)
            : queryClient.getQueryData<any>(['ledger-master', userId, companyId, entryParty.id])
                ?? queryClient.getQueryData<any[]>(['ledgers', companyId, 'directory', userId])
                    ?.find(ledger => ledger.id === entryParty.id);
        if (match?.name) applyPartyDefaults(match);
    };

    const switchVoucherType = (type: VoucherType, resetAll = false) => {
        const nextIsItem = ['Sales', 'Purchase', 'Debit Note', 'Credit Note'].includes(type);
        const nextIsLedger = ['Contra', 'Journal'].includes(type);
        if (!resetAll && type===voucherType) return;
        setTaxCharges(false);
        setLedgerMode(false);
        setNoteAccount('');
        setNoteRate('');
        setNoteAmount(0);
        setVoucherType(type);
        setStep('form');
        if (resetAll) {
            series.reset();
            sales.choose('');
            resetDelivery();
            setLedgerEntries(nextIsLedger ? [{ ledger_name: '', amount: 0, type: 'Dr' }, { ledger_name: '', amount: 0, type: 'Cr' }] : []);
            setStockEntries([]);
            setPartyName('');
            setShowAll(false);
            setNarration('');
            setAmount('');
            setReferenceNumber('');
            setReferenceDate('');
            setFreightLedger('');
            setPackingLedger('');
            setFreight(0);
            setPacking(0);
            setBillDiscount(0);
            setBillPercent(0);
            setRoundOff(0);
            setAutoRound(undefined);
            setExtended(emptyExtendedFields());
            if (!nextIsLedger) applyEntryParty();
        } else {
            if (nextIsLedger && ledgerEntries.length === 0) {
                setLedgerEntries([{ ledger_name: '', amount: 0, type: 'Dr' }, { ledger_name: '', amount: 0, type: 'Cr' }]);
            }
            if (!nextIsItem) setExpandedItems({});
        }
    };

    useEffect(() => {
        setStockEntries(rows => rows.map(row => {
            if (row.gst_manual) return row;
            const stock = allStockItems.find(s => s.name === row.item_name);
            return stock?.gst_details?.effective_rates?.length
                ? { ...row, gst_rate: effectiveGstRate(stock, voucherDate) } : row;
        }));
    }, [voucherDate, allStockItems]);

    const addStockEntry = () => {
        setStockEntries([...inputLines, {
            stock_item_name: '',
            item_name: '',
            hsn_code: '',
            quantity: 1,
            rate: 0,
            discount_type: 'PERCENTAGE',
            discount_value: 0,
            discount_amount: 0,
            discount_percent: 0,
            discount: 0,
            amount: 0,
            unit: '',
            gst_rate: 0,
            cess_rate: 0,
            gst_manual: false,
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

    const updateStockEntry = (index: number, field: keyof StockEntry, value: any) => {
        const updated = [...inputLines];
        let next: StockEntry = { ...updated[index], [field]: value };
        if (field === 'item_name') { next.stock_item_name = value; Object.assign(next,itemMrp(null)); }
        if (field === 'mrp_rate') next.mrp_modified=true;
        if (field === 'gst_rate') next.gst_manual = true;
        if (field === 'quantity' || field === 'rate' || field === 'discount_type' || field === 'discount_value') {
            next = applyStockRowTotals(next);
        }
        updated[index] = next;
        setStockEntries(updated);
    };

    const selectStockItem = (index: number, item: any) => {
        const updated = [...inputLines];
        const itemRate = Number(item.last_sale_rate || item.rate || 0);
        updated[index] = applyStockRowTotals({
            ...updated[index],
            ...itemMrp(item),
            stock_item_name: item.name,
            item_name: item.name,
            hsn_code: item.hsn_code || '',
            rate: itemRate,
            unit: item.base_unit || item.unit || item.uom || 'pcs',
            gst_rate: effectiveGstRate(item, voucherDate),
            cess_rate: Number(item.cess_rate ?? item.raw_data?.cess_rate ?? 0),
            gst_manual: false,
        });
        setStockEntries(updated);
    };

    const removeStockEntry = (index: number) => {
        setStockEntries(inputLines.filter((_, i) => i !== index));
    };

    const rounding = useCompanyRounding(supabase,companyId,
        step==='form' ? (isSale ? series.selected?.kind : voucherType) : '',voucherType);
    const roundMode = rounding.rule?.mode || 'nearest';
    const autoRound = manualAuto ?? !!rounding.rule;
    const calculation = useMemo(() => {
        if (!hasStockEntries || (!ledgerNote && stockEntries.length === 0)) return { totals: null, error: '' };
        try {
            const options = {taxMode,roundOff,billDiscount,billDiscountPercent:isSale ? billPercent : null,freight,packing,autoRound,roundMode};
            const totals = ledgerNote ? ledgerNoteTotals(noteAmount,noteRate,options) : calculateVoucherEdit(stockEntries,options);
            const includeCharges = !ledgerNote && !isSale && taxCharges && (freight || packing);
            return { totals: includeCharges ? taxOnCharges(totals,options) : totals, error:'' };
        } catch (err: any) {
            return { totals: null, error: err.message };
        }
    }, [taxCharges, ledgerNote, noteAmount, noteRate, stockEntries, hasStockEntries, taxMode, roundOff, billDiscount, isSale, billPercent, freight, packing, autoRound, roundMode]);

    const drTotal = roundMoney(ledgerEntries.reduce((s, e) => s + (e.type === 'Dr' ? Number(e.amount) || 0 : 0), 0));
    const crTotal = roundMoney(ledgerEntries.reduce((s, e) => s + (e.type === 'Cr' ? Number(e.amount) || 0 : 0), 0));

    const grandTotal = useMemo(() => {
        if (isMoneyVoucher) return Number(amount) || 0;
        if (isLedgerVoucher) return drTotal;
        return calculation.totals?.grand_total ?? 0;
    }, [isMoneyVoucher, isLedgerVoucher, amount, drTotal, calculation]);

    const partyRequired = !isLedgerVoucher;

    const handleSave = async () => {
        if (mrpHistory.loading || rounding.loading) return;
        if (saving || queued) return;
        if (!canCreateVoucher) {
            toast.error('You do not have permission to create vouchers');
            return;
        }
        if (partyRequired && !partyName.trim()) {
            toast.error('Please enter a party name');
            return;
        }
        if (hasStockEntries && !isSale) {
            const valid = (name:string) => name !== partyName.trim() && allLedgers.some(l=>!l.is_deleted && l.name===name);
            if (ledgerNote && !valid(noteAccount)) return toast.error('Select a synced particulars ledger.');
            if ((freight && freightLedger && !valid(freightLedger)) || (packing && packingLedger && !valid(packingLedger)))
                return toast.error('Select a synced charge ledger.');
        }
        if (hasStockEntries && !ledgerNote && stockEntries.length === 0) {
            toast.error('Please add at least one item');
            return;
        }
        if (hasStockEntries && !ledgerNote && stockEntries.some(e => !e.item_name.trim() || e.quantity <= 0 || e.rate < 0 || !Number.isFinite(e.gst_rate) || e.gst_rate < 0 || e.gst_rate > 100)) {
            if (stockEntries.some(e=>!Number.isFinite(e.gst_rate) || e.gst_rate<0 || e.gst_rate>100)) fields.revealAmounts();
            toast.error('Enter item name, quantity, rate and a valid GST percentage');
            return;
        }
        if (hasStockEntries && calculation.error) {
            fields.revealAmounts();
            toast.error(calculation.error);
            return;
        }
        if (isMoneyVoucher && (!Number.isFinite(Number(amount)) || Number(amount) <= 0 || !cashBankLedgers.some(l => l.name === cashBankLedger))) {
            toast.error('Enter an amount and select a cash or bank ledger');
            return;
        }
        if (isSale) {
            if (!voucherDate || series.error || series.loading) return toast.error('Check the date and refresh the invoice series.');
            const issue = invoiceNumberError(series.selected,series.number.trim()) || contactError(bill,ship,same);
            if (issue) { if (contactError(bill,ship,same)) fields.revealContacts(); return toast.error(issue); }
            if (!sales.value || groups.isFetching || ledgers.isFetching) return toast.error('Select a sales ledger from synced accounts.');
        }
        if (!isSale && !ledgerNote && hasStockEntries && availableAccountLedgers.length > 0 && !availableAccountLedgers.some(l => l.name === accountLedger)) {
            toast.error(`Select a ${isPurchaseAccount ? 'purchase' : 'sales'} ledger from synced accounts`);
            return;
        }
        if (!selectedCompany?.id) {
            toast.error('Select a company first');
            return;
        }
        if (isLedgerVoucher) {
            if (ledgerEntries.length < 2 || ledgerEntries.some(e => !e.ledger_name.trim() || e.amount <= 0) || Math.abs(drTotal - crTotal) > 0.009) {
                toast.error('Add debit and credit ledgers with matching amounts');
                return;
            }
        }

        setSaving(true);
        try {
            const selectedParty = allLedgers.find(l => l.name === partyName);
            const partyState = extended.party_state || resolvePartyStateName(selectedParty);
            const companyState = resolvePartyStateName(selectedCompany)
                || stateNameFromGstin(selectedCompany?.gstin || selectedCompany?.gst_number);

            const normalizedItems = hasStockEntries
                ? (calculation.totals?.lines || []).map((line: any) => {
                    const out = {
                        ...line,
                        stock_item_name: line.stock_item_name || line.item_name,
                        stock_item: line.stock_item_name || line.item_name,
                        item_name: line.stock_item_name || line.item_name,
                    };
                    delete out.invalidMrpDiscount;
                    delete out.mrp_from_sale;
                    delete out.previous_mrp;
                    delete out.mrp_error;
                    if (!(line.actual_quantity != null && Number(line.actual_quantity) !== Number(line.quantity))) delete out.actual_quantity;
                    if (!(line.billed_quantity != null && Number(line.billed_quantity) !== Number(line.quantity))) delete out.billed_quantity;
                    return out;
                })
                : [];

            const normalizedLedgerEntries = ledgerEntries
                .filter(e => e.ledger_name)
                .map(e => ({
                    ...e,
                    amount: roundMoney(e.amount),
                    is_debit: e.type === 'Dr',
                }));

            const extPayload = serializeExtendedFieldsForPayload({
                ...extended,
                place_of_supply: extended.place_of_supply || partyState || '',
                party_state: partyState || '',
            }, null, voucherType);

            const totals = calculation.totals;
            const identity = isSale && series.selected ? saleFields({
                party:partyName, ledger:sales.value, series:series.selected,
                number:series.number, bill, ship, same, place
            }) : {
                voucher_type: voucherType,
                voucher_type_name: voucherType,
                voucher_number: voucherNumber.trim() || `MOBILE-${Date.now()}`,
                ...(ledgerNote ? {note_gst_rate:Number(noteRate)} : {}),
                ...(hasStockEntries && postingAccount
                    ? (isPurchaseAccount ? {purchase_ledger:postingAccount} : {sales_ledger:postingAccount})
                    : {})
            };
            const voucherData = {
                voucher_date: voucherDate,
                ...(referenceNumber.trim() ? { reference_number: referenceNumber.trim() } : {}),
                ...(referenceDate ? { reference_date: referenceDate } : {}),
                party_name: isLedgerVoucher ? '' : partyName.trim(),
                narration,
                tax_mode: taxMode,
                company_state: companyState || undefined,
                total_amount: hasStockEntries ? (totals?.subtotal ?? 0) : grandTotal,
                taxable_amount: hasStockEntries ? (totals?.taxable_amount ?? 0) : grandTotal,
                ...(totals?.charge_gst_rate ? {charge_gst_rate:totals.charge_gst_rate,item_subtotal:totals.subtotal} : {}),
                gst_amount: totals?.gst_amount ?? 0,
                cgst_amount: totals?.cgst_amount ?? 0,
                sgst_amount: totals?.sgst_amount ?? 0,
                igst_amount: totals?.igst_amount ?? 0,
                cess_amount: totals?.cess_amount ?? 0,
                ...(hasStockEntries && !isSale && freight && freightLedger ? {freight_ledger:freightLedger} : {}),
                ...(hasStockEntries && !isSale && packing && packingLedger ? {packing_ledger:packingLedger} : {}),
                freight_amount: totals?.freight_amount ?? 0,
                packing_amount: totals?.packing_amount ?? 0,
                discount_amount: totals?.discount_amount ?? 0,
                ...(isSale ? {discount_type:'PERCENTAGE', discount_value:billPercent,
                    discountType:'PERCENTAGE', discountValue:billPercent, discountAmount:totals?.discount_amount ?? 0} : {}),
                round_off: totals?.round_off ?? 0,
                auto_round: autoRound,
                round_mode: autoRound ? roundMode : undefined,
                round_off_ledger: autoRound ? rounding.rule?.ledger : undefined,
                grand_total: grandTotal,
                amount: isMoneyVoucher ? Number(amount) : grandTotal,
                cash_bank_ledger: isMoneyVoucher ? cashBankLedger.trim() : undefined,
                stock_entries: normalizedItems,
                inventory_entries: normalizedItems,
                ledger_entries: normalizedLedgerEntries,
                ...extPayload,
                ...identity,
                source: 'mobile',
            };

            if (isSale) {
                const issue = await queueSale(supabase,selectedCompany.id,voucherData,series);
                if (issue) return toast.error('Invoice not saved. '+issue, {duration: 9000});
                void queryClient.invalidateQueries(['invoice-series',selectedCompany.id]);
            } else {
                const {error} = await pendingTransactionApi.create(selectedCompany.id,voucherType,voucherData);
                if (error) throw error;
            }

            void queryClient.invalidateQueries(['voucher-queue', selectedCompany.id]);
            await queryClient.invalidateQueries(['vouchers-all']);
            setQueued(voucherData);
        } catch (err: any) {
            toast.error(err.message || 'Failed to save voucher');
        } finally {
            setSaving(false);
        }
    };

    const formatCurrency = (val: number) =>
        new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(Number(val) || 0);

    if (queued) return <QueuedVoucherShare voucher={queued} company={selectedCompany?.name || selectedCompany?.company_name}
        onDone={() => navigate('/vouchers', { replace: true })} />;

    // Step 1: Voucher Type Selection
    if (step === 'type') {
        return (
            <div className="mobile-entry-form min-h-screen bg-[var(--background)] p-4 md:p-6 pb-24">
                <div className="max-w-4xl mx-auto">
                    <div className="mb-6 flex items-center gap-3">
                        <button
                            type="button"
                            onClick={() => navigate(-1)}
                            aria-label="Back"
                            className="p-2.5 rounded-2xl bg-[var(--surface-variant)] text-[var(--on-surface)] border border-[var(--border)] cursor-pointer"
                        >
                            <ChevronLeft size={20} />
                        </button>
                        <div>
                            <h1 className="text-2xl font-black text-[var(--on-surface)] flex items-center gap-2 tracking-tight">
                                <Plus className="w-6 h-6 text-[var(--primary)]" />
                                Create Voucher
                            </h1>
                            <p className="text-xs text-[var(--text-muted)] mt-0.5">Select voucher type to create and sync to Tally</p>
                        </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                        {VOUCHER_TYPES.map(({ type, icon: Icon, color, desc }) => (
                            <button
                                key={type}
                                type="button"
                                onClick={() => switchVoucherType(type, true)}
                                className={`p-4 rounded-2xl border ${color} text-left hover:scale-[1.02] transition-all active:scale-[0.98] cursor-pointer`}
                            >
                                <Icon className="w-6 h-6 mb-2" />
                                <h3 className="font-bold text-sm">{type}</h3>
                                <p className="text-xs opacity-75 mt-0.5">{desc}</p>
                            </button>
                        ))}
                    </div>
                </div>
            </div>
        );
    }

    // Step 2: Voucher Form
    return (
        <div className="mobile-entry-form min-h-screen bg-[var(--background)] pb-32 font-sans" data-voucher-type={voucherType}>
            <header className="sticky top-0 z-40 bg-[var(--background)]/90 backdrop-blur-xl border-b border-[var(--border)] px-3 sm:px-6 py-3">
                <div className="max-w-4xl mx-auto flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                        <button
                            type="button"
                            onClick={() => setStep('type')}
                            className="p-2.5 rounded-2xl bg-[var(--surface-variant)] text-[var(--on-surface)] border border-[var(--border)] cursor-pointer shrink-0"
                            aria-label="Back"
                        >
                            <ChevronLeft size={20} />
                        </button>
                        <div className="min-w-0">
                            <h1 className="text-base sm:text-lg font-black text-[var(--on-surface)] tracking-tight truncate">
                                New {voucherType}
                            </h1>
                            <p className="text-[10px] text-[var(--text-muted)] font-bold uppercase tracking-wider">
                                Syncs to Tally on next cycle
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={handleSave}
                        disabled={saving || mrpHistory.loading || rounding.loading || (partyRequired && !partyName.trim())}
                        className="flex items-center gap-1.5 px-4 py-2.5 bg-gradient-to-r from-[var(--primary)] to-[var(--secondary)] text-white rounded-xl font-bold text-xs uppercase tracking-wider shadow-md active:scale-95 transition-all cursor-pointer disabled:opacity-50 shrink-0"
                    >
                        {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                        <span>{saving ? 'Saving...' : 'Save'}</span>
                    </button>
                </div>
            </header>

            <div className="max-w-4xl mx-auto p-4 md:p-6 space-y-5">
                {hasStockEntries && fields.controls}
                {mrpHistory.failed && <p role="status">Last sale unavailable. Check the stock item MRP before saving.</p>}
                {rounding.failed && <p role="status">Could not check previous invoices. Verify round off before saving.</p>}
                {/* Inline Voucher Type Switcher */}
                <div className="entry-types bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-4">
                    <span className={LABEL_CLS}>Voucher Type</span>
                    <div className="flex gap-2 flex-wrap">
                        {VOUCHER_TYPES.map(({ type }) => (
                            <button
                                key={type}
                                type="button"
                                onClick={() => switchVoucherType(type, false)}
                                aria-pressed={voucherType === type}
                                className={`px-3.5 py-2 rounded-xl text-xs font-bold uppercase tracking-wider transition-all cursor-pointer ${
                                    voucherType === type
                                        ? 'bg-[var(--primary)] text-white shadow-sm'
                                        : 'bg-[var(--surface-variant)] text-[var(--on-surface)] border border-[var(--border)] hover:bg-[var(--surface-active)]'
                                }`}
                            >
                                {type}
                            </button>
                        ))}
                    </div>
                </div>

                {/* Money Voucher (Receipt / Payment) */}
                {isMoneyVoucher && (
                    <div className={`entry-money ${voucherType === 'Receipt' ? 'entry-receipt' : 'entry-payment'} bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-5 space-y-3`}>
                        <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-[var(--text-muted)]">
                            <IndianRupee size={12} /> {voucherType === 'Receipt' ? 'Money received' : 'Money paid'}
                        </div>
                        <div className="grid sm:grid-cols-2 gap-4">
                            <div>
                                <label className={LABEL_CLS}>Cash / Bank Ledger</label>
                                <select
                                    aria-label="Cash / Bank Ledger"
                                    value={cashBankLedger}
                                    onChange={e => setCashBankLedger(e.target.value)}
                                    className={INPUT_CLS}
                                >
                                    <option value="">Select cash or bank ledger</option>
                                    {cashBankLedgers.map(l => (
                                        <option key={l.id} value={l.name}>{l.name} ({l.parent})</option>
                                    ))}
                                </select>
                                <span className="mt-1 block text-xs text-[var(--text-muted)]">
                                    {ledgerError || (!cashBankLedgers.length ? 'No cash/bank ledger synced yet.' : 'Synced Tally cash & bank accounts')}
                                </span>
                            </div>
                            <div>
                                <label className={LABEL_CLS}>Amount (₹)</label>
                                <input
                                    type="number"
                                    min="0"
                                    step="0.01"
                                    inputMode="decimal"
                                    aria-label="Amount" enterKeyHint="next"
                                    value={amount}
                                    onChange={e => setAmount(e.target.value)}
                                    placeholder="0.00"
                                    className={`${INPUT_CLS} font-mono font-bold text-base`}
                                />
                            </div>
                        </div>
                    </div>
                )}

                {/* Basic Details */}
                <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-5 space-y-4">
                    <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-[var(--text-muted)]">
                        <FileText size={12} /> Basic Details
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        {!isLedgerVoucher && (
                            <div
                                className="relative sm:col-span-2"

                            >
                                <label className={LABEL_CLS}>Party / Ledger</label>
                                <SearchPicker open={showPartyDropdown} onOpen={() => {setShowPartyDropdown(true);setPartyLimit(60);}}
                                    onClose={() => setShowPartyDropdown(false)} label="Party Name" placeholder="Select or type party name"
                                    value={partyName} onValue={text => { if (text!==partyName && partyName) clearPartyDetails(); setPartyName(text); setPartyLimit(60); }}>
                                <div className="entry-scope">
                                    <button type="button" aria-pressed={!showAll} onClick={()=>{setShowAll(false);setPartyLimit(60);}}>Parties</button>
                                    <button type="button" aria-pressed={showAll} onClick={()=>{setShowAll(true);setPartyLimit(60);}}>All ledgers</button>
                                    <small aria-live="polite">{filteredParties.length} matches</small>
                                </div>
                                {ledgerError && <button type="button" className="entry-more" onClick={()=>{ledgers.refetch();groups.refetch();}}>{ledgerError} Retry</button>}
                                {!filteredParties.length && <p className="p-3 text-sm">{ledgers.isLoading || groups.isLoading ? 'Loading ledgers...' : showAll ? 'No matching ledger. Check the spelling or sync Tally.' : 'No matching party. Try All ledgers.'}</p>}
                                {showPartyDropdown && filteredParties.length > 0 && (
                                    <div className="absolute z-30 w-full mt-1 bg-[var(--surface)] border border-[var(--border)] rounded-xl shadow-xl">
                                        {filteredParties.slice(0,partyLimit).map((p:any) => {
                                            const balance = Number(p.current_balance ?? p.closing_balance ?? 0);
                                            return (
                                                <button
                                                    key={p.id}
                                                    type="button"
                                                    onClick={(e) => {
                                                        e.preventDefault();
                                                        applyPartyDefaults(p);
                                                        setShowPartyDropdown(false);
                                                    }}
                                                    className="w-full text-left px-4 py-2.5 hover:bg-[var(--surface-variant)] text-sm text-[var(--on-surface)] border-b border-[var(--border)]/40 last:border-0 flex justify-between items-center cursor-pointer"
                                                >
                                                    <span className="min-w-0 break-words font-semibold">{p.name}<small className="block font-normal text-[var(--text-muted)]">{[p.parent || p.parent_group,p.gstin].filter(Boolean).join(' / ')}</small></span>
                                                    <span className={`text-xs font-mono ${balance > 0 ? 'text-rose-500' : 'text-emerald-500'}`}>
                                                        {formatCurrency(Math.abs(balance))}
                                                    </span>
                                                </button>
                                            );
                                        })}
                                        {filteredParties.length>partyLimit && <button className="entry-more" type="button" onClick={()=>setPartyLimit(n=>n+60)}>Show more ledgers</button>}
                                    </div>
                                )}
                                </SearchPicker>
                            </div>
                        )}

                        <div>
                            <label className={LABEL_CLS}>Date</label>
                            <div className="relative">
                                {!isSale && <Calendar size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] pointer-events-none" />}
                                <input
                                    type="date"
                                    aria-label="Voucher Date"
                                    value={voucherDate}
                                    onChange={(e) => {series.reset();setVoucherDate(e.target.value);}}
                                    className={isSale ? INPUT_CLS : `${INPUT_CLS} pl-10`}
                                />
                            </div>
                        </div>

                        {isSale ? <div className="sm:col-span-2 min-w-0">
                            <SalesInvoiceFields ledger={sales} series={series} disabled={saving}
                                loadingLedgers={groups.isFetching || ledgers.isFetching}
                                retry={() => { void groups.refetch(); void ledgers.refetch(); }} />
                        </div> : <div hidden={hide('voucher_number')}>
                            <label className={LABEL_CLS}>Voucher No.</label>
                            <input
                                type="text"
                                aria-label="Voucher No."
                                value={voucherNumber}
                                onChange={(e) => setVoucherNumber(e.target.value)}
                                placeholder="Auto-generate"
                                className={INPUT_CLS}
                            />
                        </div>}

                        <div hidden={hide('reference_number')}>
                            <label className={LABEL_CLS}>Reference No.</label>
                            <input
                                type="text"
                                aria-label="Reference number"
                                value={referenceNumber}
                                onChange={(e) => setReferenceNumber(e.target.value)}
                                placeholder="Supplier / ref invoice no."
                                className={INPUT_CLS}
                            />
                        </div>

                        <div hidden={hide('reference_date')}>
                            <label className={LABEL_CLS}>Reference Date</label>
                            <input
                                type="date"
                                aria-label="Reference date"
                                value={referenceDate}
                                onChange={(e) => setReferenceDate(e.target.value)}
                                className={INPUT_CLS}
                            />
                        </div>

                        <div hidden={hide('effective_date')}>
                            <label className={LABEL_CLS}>Effective Date</label>
                            <input
                                type="date"
                                aria-label="Effective Date"
                                value={extended.effective_date || ''}
                                onChange={(e) => setExtended(prev => ({ ...prev, effective_date: e.target.value }))}
                                className={INPUT_CLS}
                            />
                        </div>

                        {!isSale && <div hidden={hide('voucher_number_series')}>
                            <label className={LABEL_CLS}>Number Series</label>
                            <input
                                type="text"
                                aria-label="Voucher Number Series"
                                value={extended.voucher_number_series || ''}
                                onChange={(e) => setExtended(prev => ({ ...prev, voucher_number_series: e.target.value }))}
                                placeholder="Default"
                                className={INPUT_CLS}
                            />
                        </div>}

                        {isSale ? <div className="sm:col-span-2 space-y-4 min-w-0">
                            <InvoiceAddresses hide={hide} ledgers={partyLedgers} {...{bill,ship,same,place,setBill,setShip,setSame,setPlace}}/>
                        </div> : hasStockEntries && !ledgerNote && (
                            <div className="sm:col-span-2">
                                <label className={LABEL_CLS}>{isPurchaseAccount ? 'Purchase Account Ledger' : 'Sales Account Ledger'}</label>
                                <select
                                    aria-label="Account Ledger"
                                    value={accountLedger}
                                    onChange={e => setAccountLedger(e.target.value)}
                                    className={INPUT_CLS}
                                >
                                    <option value="">Select {isPurchaseAccount ? 'purchase' : 'sales'} ledger</option>
                                    {availableAccountLedgers.map(l => (
                                        <option key={l.id} value={l.name}>{l.name}</option>
                                    ))}
                                </select>
                                {ledgerError && <p className="mt-1 text-xs text-rose-500">{ledgerError}</p>}
                            </div>
                        )}

                        <div className="sm:col-span-2 flex flex-wrap gap-5 pt-1">
                            <label hidden={hide('is_optional')} className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--on-surface)] cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={Boolean(extended.is_optional)}
                                    onChange={(e) => setExtended(prev => ({ ...prev, is_optional: e.target.checked }))}
                                />
                                Optional Voucher
                            </label>
                            <label hidden={hide('is_post_dated')} className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--on-surface)] cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={Boolean(extended.is_post_dated)}
                                    onChange={(e) => setExtended(prev => ({ ...prev, is_post_dated: e.target.checked }))}
                                />
                                Post-Dated Voucher
                            </label>
                        </div>

                        <div hidden={hide('narration')} className="sm:col-span-2">
                            <label className={LABEL_CLS}>Narration</label>
                            <textarea
                                aria-label="Narration"
                                value={narration}
                                onChange={(e) => setNarration(e.target.value)}
                                placeholder="Optional multi-line notes..."
                                rows={2}
                                className={`${INPUT_CLS} resize-y`}
                            />
                        </div>
                    </div>
                </div>

                {/* Ledger Entries (Contra / Journal) */}
                {isLedgerVoucher && (
                    <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-5 space-y-3">
                        <div className="flex items-center justify-between">
                            <h2 className="text-xs font-bold uppercase tracking-widest text-[var(--text-muted)]">Debit / Credit Entries</h2>
                            <div className="flex items-center gap-3">
                                {Math.abs(drTotal - crTotal) > 0.009 && ledgerEntries.length >= 2 && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            const lastIdx = ledgerEntries.length - 1;
                                            const diff = roundMoney(drTotal - crTotal);
                                            const row = ledgerEntries[lastIdx];
                                            const nextAmt = roundMoney((Number(row.amount) || 0) + (row.type === 'Cr' ? diff : -diff));
                                            if (nextAmt > 0) {
                                                setLedgerEntries(ledgerEntries.map((r, i) => i === lastIdx ? { ...r, amount: nextAmt } : r));
                                            }
                                        }}
                                        className="text-xs font-bold text-amber-500 hover:underline cursor-pointer"
                                    >
                                        Auto-balance
                                    </button>
                                )}
                                <button
                                    type="button"
                                    onClick={() => setLedgerEntries([...ledgerEntries, { ledger_name: '', amount: 0, type: ledgerEntries.length ? 'Cr' : 'Dr' }])}
                                    className="inline-flex items-center gap-1 text-xs font-bold text-[var(--primary)] hover:underline cursor-pointer"
                                >
                                    <Plus size={14} /> Add ledger
                                </button>
                            </div>
                        </div>

                        {ledgerEntries.map((entry, index) => (
                            <div key={index} className="grid grid-cols-1 sm:grid-cols-[1fr_5.5rem_8rem_auto] gap-2 items-center">
                                <LedgerField rows={allLedgers} index={index} value={entry.ledger_name}
                                    loading={ledgers.isLoading} error={ledgers.isError} retry={()=>ledgers.refetch()}
                                    onChange={name=>setLedgerEntries(prev=>prev.map((row,i)=>i===index ? {...row,ledger_name:name} : row))}/>
                                <select
                                    aria-label={`Side ${index + 1}`}
                                    value={entry.type}
                                    onChange={e => setLedgerEntries(ledgerEntries.map((row, i) => i === index ? { ...row, type: e.target.value as 'Dr' | 'Cr' } : row))}
                                    className={INPUT_CLS}
                                >
                                    <option value="Dr">Dr</option>
                                    <option value="Cr">Cr</option>
                                </select>
                                <input
                                    type="number"
                                    min="0"
                                    step="0.01"
                                    aria-label={`Amount ${index + 1}`}
                                    value={entry.amount || ''}
                                    onChange={e => setLedgerEntries(ledgerEntries.map((row, i) => i === index ? { ...row, amount: Number(e.target.value) } : row))}
                                    placeholder="0.00"
                                    className={`${INPUT_CLS} font-mono text-right`}
                                />
                                <button
                                    type="button"
                                    aria-label={`Remove ledger ${index + 1}`}
                                    onClick={() => setLedgerEntries(ledgerEntries.filter((_, i) => i !== index))}
                                    className="p-2 text-rose-500 hover:bg-rose-500/10 rounded-lg cursor-pointer justify-self-end"
                                >
                                    <X size={16} />
                                </button>
                            </div>
                        ))}
                        <p className={`text-xs font-bold ${Math.abs(drTotal - crTotal) <= 0.009 && drTotal > 0 ? 'text-emerald-500' : 'text-rose-500'}`}>
                            Dr {formatCurrency(drTotal)} · Cr {formatCurrency(crTotal)}
                        </p>
                    </div>
                )}

                {isNote && <div className="space-y-3">
                    <label className={LABEL_CLS}>Note type
                        <select className={INPUT_CLS} value={ledgerNote?'ledger':'items'} onChange={e=>setLedgerMode(e.target.value==='ledger')}>
                            <option value="items">With stock items</option>
                            <option value="ledger" disabled={stockEntries.length>0}>Ledger only (no stock movement)</option>
                        </select>
                    </label>
                    {stockEntries.length>0 && <p className="text-xs">Remove items before switching to a ledger-only note.</p>}
                    {ledgerNote && <div className="grid sm:grid-cols-3 gap-3">
                        <div><span className={LABEL_CLS}>Particulars ledger</span>
                            <LedgerField rows={allLedgers} value={noteAccount} index={0} onChange={setNoteAccount}
                                loading={ledgers.isFetching} error={!!ledgerError} retry={()=>ledgers.refetch()}/></div>
                        <label className={LABEL_CLS}>Amount before GST (₹)
                            <input type="number" min="0" step="0.01" value={noteAmount || ''} onChange={e=>setNoteAmount(Number(e.target.value))} className={INPUT_CLS}/></label>
                        <label className={LABEL_CLS}>GST %
                            <input type="number" min="0" max="100" step="0.01" value={noteRate} onChange={e=>setNoteRate(e.target.value)} className={INPUT_CLS}/></label>
                    </div>}
                </div>}
                {hasStockEntries && !ledgerNote && (
                    <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-5 space-y-4">
                        <div className="flex items-center justify-between">
                            <span className="text-[10px] font-bold uppercase tracking-widest text-[var(--text-muted)]">
                                <Package size={12} className="inline mr-1" /> Line Items ({stockEntries.length})
                            </span>
                            <button
                                type="button"
                                onClick={addStockEntry}
                                className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--primary)] hover:underline cursor-pointer"
                            >
                                <Plus size={14} /> Add Item
                            </button>
                        </div>

                        {masterError && <p role="alert" className="text-xs text-rose-500">{masterError}</p>}

                        <div className="space-y-3">
                            {stockEntries.map((entry, i) => {
                                const isMoreOpen = Boolean(expandedItems[i]);
                                return (
                                    <div key={i} className="bg-[var(--surface-variant)]/50 border border-[var(--border)] rounded-2xl p-4 space-y-3">
                                        <div className="flex items-center gap-2">
                                            <div className="relative flex-1 min-w-0">
                                                <SearchPicker open={showItemDropdown === i} onOpen={() => {setShowItemDropdown(i);setItemLimit(60);}}
                                                    onClose={() => setShowItemDropdown(null)} label={`Item ${i + 1}`}
                                                    placeholder="Search stock item..." value={entry.item_name}
                                                    onValue={text => {
                                                        setItemLimit(60);
                                                        updateStockEntry(i, 'item_name', text);
                                                        const match = allStockItems.find(s => s.name.toLowerCase() === text.toLowerCase());
                                                        if (match) selectStockItem(i, match);
                                                    }}>
                                                {masterError && <button type="button" className="entry-more" onClick={()=>stock.refetch()}>Stock refresh failed. Retry</button>}
                                                {!suggestions.length && <p className="p-3 text-sm">{stock.isLoading ? 'Loading items...' : 'No matching stock item.'}</p>}
                                                {showItemDropdown === i && suggestions.length > 0 && (
                                                    <div className="absolute z-30 w-full mt-1 bg-[var(--surface)] border border-[var(--border)] rounded-xl shadow-2xl">
                                                        {suggestions.slice(0,itemLimit).map((s:any) => (
                                                            <button
                                                                key={s.id}
                                                                type="button"
                                                                onClick={(e) => {
                                                                    e.preventDefault();
                                                                    selectStockItem(i, s);
                                                                    setShowItemDropdown(null);
                                                                }}
                                                                className="w-full text-left px-3 py-2 hover:bg-[var(--surface-variant)] text-xs text-[var(--on-surface)] border-b border-[var(--border)]/30 last:border-0 flex justify-between gap-2 cursor-pointer"
                                                            >
                                                                <span className="font-semibold truncate">{s.name}</span>
                                                                <span className="text-[var(--text-muted)] shrink-0">
                                                                    {s.hsn_code ? `HSN ${s.hsn_code}` : ''} {s.unit || ''}
                                                                </span>
                                                            </button>
                                                        ))}
                                                        {suggestions.length>itemLimit && <button className="entry-more" type="button" onClick={()=>setItemLimit(n=>n+60)}>Show more items</button>}
                                                    </div>
                                                )}
                                                </SearchPicker>
                                            </div>
                                            <button
                                                type="button"
                                                aria-label={`Remove item ${i + 1}`}
                                                onClick={() => removeStockEntry(i)}
                                                className="p-2 text-[var(--text-muted)] hover:text-rose-500 rounded-lg cursor-pointer"
                                            >
                                                <X size={16} />
                                            </button>
                                        </div>

                                        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5">
                                            {!hide('mrp_rate') && !!entry.stock_item_name && <ItemMrp line={entry} change={rate=>updateStockEntry(i,'mrp_rate',rate)}/>}
                                            <div hidden={hide('hsn_code')}>
                                                <label className="text-[9px] font-bold text-[var(--text-muted)] uppercase">HSN</label>
                                                <input
                                                    type="text"
                                                    value={entry.hsn_code}
                                                    onChange={e => updateStockEntry(i, 'hsn_code', e.target.value)}
                                                    placeholder="HSN"
                                                    className="mt-1 w-full bg-[var(--surface)] border border-[var(--border)] rounded-lg py-1.5 px-2 text-xs text-[var(--on-surface)]"
                                                />
                                            </div>
                                            <div hidden={hide('unit')}>
                                                <label className="text-[9px] font-bold text-[var(--text-muted)] uppercase">Unit</label>
                                                <input
                                                    type="text"
                                                    value={entry.unit}
                                                    onChange={e => updateStockEntry(i, 'unit', e.target.value)}
                                                    placeholder="pcs"
                                                    className="mt-1 w-full bg-[var(--surface)] border border-[var(--border)] rounded-lg py-1.5 px-2 text-xs text-[var(--on-surface)]"
                                                />
                                            </div>
                                            <div>
                                                <label className="text-[9px] font-bold text-[var(--text-muted)] uppercase">Qty</label>
                                                <input
                                                    type="number"
                                                    min="0"
                                                    step="0.01"
                                                    value={entry.quantity}
                                                    onChange={(e) => updateStockEntry(i, 'quantity', Number(e.target.value))}
                                                    className="mt-1 w-full bg-[var(--surface)] border border-[var(--border)] rounded-lg py-1.5 px-2 text-xs text-[var(--on-surface)] text-center"
                                                />
                                            </div>
                                            <div>
                                                <label className="text-[9px] font-bold text-[var(--text-muted)] uppercase">Rate</label>
                                                <input
                                                    type="number"
                                                    min="0"
                                                    step="0.01"
                                                    readOnly={!!entry.mrp_discount_value}
                                                    value={entry.mrp_discount_value ? entry.rate.toFixed(2) : entry.rate}
                                                    onChange={(e) => updateStockEntry(i, 'rate', Number(e.target.value))}
                                                    className="mt-1 w-full bg-[var(--surface)] border border-[var(--border)] rounded-lg py-1.5 px-2 text-xs text-[var(--on-surface)] text-right font-mono"
                                                />
                                            </div>
                                            <div hidden={hide('item_discount')} className="col-span-2 sm:col-span-1">
                                                <label className="text-[9px] font-bold text-[var(--text-muted)] uppercase">{entry.mrp_discount_value ? 'MRP discount' : 'Discount'}</label>
                                                <div className="mt-1 flex items-center gap-1">
                                                    <select
                                                        aria-label={`Discount type for item ${i + 1}`}
                                                        value={entry.discount_type}
                                                        onChange={(e) => updateStockEntry(i, 'discount_type', e.target.value as 'PERCENTAGE' | 'AMOUNT')}
                                                        className="bg-[var(--surface)] border border-[var(--border)] rounded-lg py-1.5 px-1 text-xs text-[var(--on-surface)]"
                                                    >
                                                        <option value="PERCENTAGE">%</option>
                                                        <option value="AMOUNT">₹</option>
                                                    </select>
                                                    <input
                                                        type="number"
                                                        min="0"
                                                        step="0.01"
                                                        value={entry.mrp_discount_value || entry.discount_value || ''}
                                                        placeholder="0"
                                                        aria-label={`Discount for item ${i + 1}`}
                                                        onChange={(e) => updateStockEntry(i, 'discount_value', Number(e.target.value) || 0)}
                                                        className="min-w-0 flex-1 bg-[var(--surface)] border border-[var(--border)] rounded-lg py-1.5 px-2 text-xs text-[var(--on-surface)]"
                                                    />
                                                </div>
                                            </div>
                                            <div hidden={hide('gst_rate')}>
                                                <label className="text-[9px] font-bold text-[var(--text-muted)] uppercase">GST %</label>
                                                <input
                                                    type="number"
                                                    min="0"
                                                    max="100"
                                                    step="0.01"
                                                    value={entry.gst_rate}
                                                    onChange={(e) => updateStockEntry(i, 'gst_rate', Number(e.target.value))}
                                                    aria-label={`GST percentage for item ${i + 1}`}
                                                    className="mt-1 w-full bg-[var(--surface)] border border-[var(--border)] rounded-lg py-1.5 px-2 text-xs text-[var(--on-surface)]"
                                                />
                                            </div>
                                            <div hidden={hide('cess_rate')}>
                                                <label className="text-[9px] font-bold text-[var(--text-muted)] uppercase">Cess %</label>
                                                <input
                                                    type="number"
                                                    min="0"
                                                    step="0.01"
                                                    value={entry.cess_rate || ''}
                                                    aria-label={`Cess percentage for item ${i + 1}`}
                                                    onChange={e => updateStockEntry(i, 'cess_rate', Number(e.target.value))}
                                                    className="mt-1 w-full bg-[var(--surface)] border border-[var(--border)] rounded-lg py-1.5 px-2 text-xs text-[var(--on-surface)]"
                                                />
                                            </div>
                                            <div>
                                                <label className="text-[9px] font-bold text-[var(--text-muted)] uppercase">Taxable</label>
                                                <div className="mt-1 w-full bg-[var(--surface)] border border-[var(--border)] rounded-lg py-1.5 px-2 text-xs font-bold text-[var(--on-surface)] text-right font-mono">
                                                    {formatCurrency(calculation.totals?.lines[i]?.taxable_amount ?? entry.amount)}
                                                </div>
                                            </div>
                                        </div>

                                        <button hidden={extraItemFields.every(hide)}
                                            type="button"
                                            onClick={() => setExpandedItems(prev => ({ ...prev, [i]: !prev[i] }))}
                                            className="inline-flex items-center gap-1 text-[11px] font-bold text-[var(--primary)] hover:underline cursor-pointer"
                                        >
                                            {isMoreOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                                            {isMoreOpen ? 'Hide item details' : 'More item columns'}
                                        </button>

                                        {isMoreOpen && !extraItemFields.every(hide) && (
                                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 pt-2 border-t border-[var(--border)]/50">
                                                <label hidden={hide('item_description')} className="text-[10px] font-bold text-[var(--text-muted)] uppercase sm:col-span-2 lg:col-span-3">Item Description
                                                    <textarea rows={2} value={entry.item_description || ''} onChange={e => updateStockEntry(i, 'item_description', e.target.value)} placeholder="Multi-line item description" className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2 text-xs text-[var(--on-surface)] resize-y" />
                                                </label>
                                                <label hidden={hide('godown_name')} className="text-[10px] font-bold text-[var(--text-muted)] uppercase">Godown
                                                    <input type="text" value={entry.godown_name || ''} onChange={e => updateStockEntry(i, 'godown_name', e.target.value)} placeholder="Main Location" className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2 text-xs text-[var(--on-surface)]" />
                                                </label>
                                                <label hidden={hide('batch_name')} className="text-[10px] font-bold text-[var(--text-muted)] uppercase">Batch / Lot
                                                    <input type="text" value={entry.batch_name || ''} onChange={e => updateStockEntry(i, 'batch_name', e.target.value)} placeholder="Primary Batch" className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2 text-xs text-[var(--on-surface)]" />
                                                </label>
                                                <label hidden={hide('cost_centre')} className="text-[10px] font-bold text-[var(--text-muted)] uppercase">Cost Centre
                                                    <input type="text" value={entry.cost_centre || ''} onChange={e => updateStockEntry(i, 'cost_centre', e.target.value)} className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2 text-xs text-[var(--on-surface)]" />
                                                </label>
                                                <label hidden={hide('mfg_date')} className="text-[10px] font-bold text-[var(--text-muted)] uppercase">Mfg Date
                                                    <input type="date" value={entry.mfg_date || ''} onChange={e => updateStockEntry(i, 'mfg_date', e.target.value)} className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2 text-xs text-[var(--on-surface)]" />
                                                </label>
                                                <label hidden={hide('expiry_date')} className="text-[10px] font-bold text-[var(--text-muted)] uppercase">Expiry Date
                                                    <input type="date" value={entry.expiry_date || ''} onChange={e => updateStockEntry(i, 'expiry_date', e.target.value)} className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2 text-xs text-[var(--on-surface)]" />
                                                </label>
                                                <label hidden={hide('tracking_number')} className="text-[10px] font-bold text-[var(--text-muted)] uppercase">Tracking No.
                                                    <input type="text" value={entry.tracking_number || ''} onChange={e => updateStockEntry(i, 'tracking_number', e.target.value)} className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2 text-xs text-[var(--on-surface)]" />
                                                </label>
                                                <label hidden={hide('order_number')} className="text-[10px] font-bold text-[var(--text-muted)] uppercase">Order No.
                                                    <input type="text" value={entry.order_number || ''} onChange={e => updateStockEntry(i, 'order_number', e.target.value)} className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2 text-xs text-[var(--on-surface)]" />
                                                </label>
                                                <label hidden={hide('actual_quantity')} className="text-[10px] font-bold text-[var(--text-muted)] uppercase">Actual Qty
                                                    <input type="number" min="0" step="0.01" value={entry.actual_quantity ?? ''} placeholder={String(entry.quantity)} onChange={e => updateStockEntry(i, 'actual_quantity', e.target.value === '' ? null : Number(e.target.value))} className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2 text-xs text-[var(--on-surface)]" />
                                                </label>
                                                <label hidden={hide('billed_quantity')} className="text-[10px] font-bold text-[var(--text-muted)] uppercase">Billed Qty
                                                    <input type="number" min="0" step="0.01" value={entry.billed_quantity ?? ''} placeholder={String(entry.quantity)} onChange={e => updateStockEntry(i, 'billed_quantity', e.target.value === '' ? null : Number(e.target.value))} className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2 text-xs text-[var(--on-surface)]" />
                                                </label>
                                            </div>
                                        )}
                                    </div>
                                );
                            })}
                        </div>

                        <button
                            type="button"
                            onClick={addStockEntry}
                            className="w-full py-3.5 rounded-2xl border-2 border-dashed border-[var(--primary)]/40 bg-[var(--primary)]/5 hover:bg-[var(--primary)]/10 text-[var(--primary)] font-bold text-xs uppercase tracking-wider flex items-center justify-center gap-2 transition-all cursor-pointer"
                        >
                            <Plus size={16} /> Add New Item
                        </button>
                    </div>
                )}

                {/* Extended Tally Sections */}
                <TallyExtendedSections hide={hide}
                    separateContacts={isSale}
                    voucherType={voucherType}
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

                {/* Tax Treatment, Adjustments & Grand Total */}
                <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-5 space-y-4">
                    {hasStockEntries && (
                        <div className="space-y-3 text-sm">
                            <div hidden={hide('tax_mode')}>
                                <label htmlFor="create-gst-treatment" className={LABEL_CLS}>GST Treatment</label>
                                <select
                                    id="create-gst-treatment"
                                    aria-label="GST treatment"
                                    value={taxMode}
                                    onChange={e => setTaxMode(e.target.value as 'intra' | 'inter')}
                                    className={INPUT_CLS}
                                >
                                    <option value="intra">Within state — CGST + SGST</option>
                                    <option value="inter">Interstate — IGST</option>
                                </select>
                            </div>
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                                <label hidden={hide('freight')} className={LABEL_CLS}>Freight (₹)
                                    <input type="number" step="0.01" aria-label="Freight (₹)" value={freight} onChange={e => setFreight(Number(e.target.value) || 0)} className={INPUT_CLS} />
                                </label>
                                <label hidden={hide('packing')} className={LABEL_CLS}>{isSale?'Packing':'Packing / other charge'} (₹)
                                    <input type="number" step="0.01" aria-label="Packing (₹)" value={packing} onChange={e => setPacking(Number(e.target.value) || 0)} className={INPUT_CLS} />
                                </label>
                                {isSale ? <div hidden={hide('bill_discount')}>
                                    <BillDiscount percent={billPercent} amount={calculation.totals?.discount_amount ?? 0} onChange={setBillPercent}/>
                                </div> : <label hidden={hide('bill_discount')} className={LABEL_CLS}>Bill Discount (₹)
                                    <input type="number" min="0" step="0.01" aria-label="Bill Discount (₹)" value={billDiscount} onChange={e => setBillDiscount(Math.abs(Number(e.target.value) || 0))} className={INPUT_CLS} />
                                </label>}
                                <label hidden={hide('round_off')} className={LABEL_CLS}>Round Off (₹)
                                    <input type="number" step="0.01" disabled={autoRound} aria-label="Round Off (₹)" value={autoRound ? calculation.totals?.round_off || 0 : roundOff} onChange={e => setRoundOff(Number(e.target.value) || 0)} className={INPUT_CLS} />
                                </label>
                            </div>
                            {!isSale && (!!freight || !!packing) && <div className="space-y-2">
                                {!ledgerNote && <label className="flex items-center gap-2">
                                    <input type="checkbox" checked={taxCharges} onChange={e=>setTaxCharges(e.target.checked)}/>
                                    Apply the item GST rate to both charges
                                </label>}
                                <p className="text-xs">{!ledgerNote && taxCharges ? 'Requires a connector that supports GST on charges.' : 'Charges are added after GST.'} Leave the ledger blank for automatic matching in Tally.</p>
                                {!!freight && <div><span className={LABEL_CLS}>Freight ledger</span>
                                    <LedgerField rows={allLedgers} index={1} value={freightLedger} onChange={setFreightLedger}
                                        loading={ledgers.isFetching} error={!!ledgerError} retry={()=>ledgers.refetch()}/></div>}
                                {!!packing && <div><span className={LABEL_CLS}>Packing or other charge ledger</span>
                                    <LedgerField rows={allLedgers} index={2} value={packingLedger} onChange={setPackingLedger}
                                        loading={ledgers.isFetching} error={!!ledgerError} retry={()=>ledgers.refetch()}/></div>}
                            </div>}
                            <label hidden={hide('auto_round')} className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--on-surface)] cursor-pointer">
                                <input type="checkbox" checked={autoRound} onChange={e => setAutoRound(e.target.checked)} />
                                Auto round ({roundMode} rupee)
                            </label>
                            {calculation.error && <p role="alert" className="text-xs text-rose-500">{calculation.error}</p>}
                            {calculation.totals && (
                                <dl className="grid grid-cols-2 gap-1.5 pt-2 border-t border-[var(--border)]/50 text-xs">
                                    {!!calculation.totals.charge_gst_rate && <><dt>Item subtotal</dt><dd className="text-right font-mono">{formatCurrency(calculation.totals.subtotal)}</dd></>}
                                    <dt className="text-[var(--text-muted)]">Taxable value{calculation.totals.charge_gst_rate ? ' incl. charges' : ''}</dt><dd className="text-right font-mono">{formatCurrency(calculation.totals.taxable_amount || 0)}</dd>
                                    {taxMode === 'intra' ? (
                                        <><dt className="text-[var(--text-muted)]">CGST</dt><dd className="text-right font-mono">{formatCurrency(calculation.totals.cgst_amount || 0)}</dd>
                                        <dt className="text-[var(--text-muted)]">SGST</dt><dd className="text-right font-mono">{formatCurrency(calculation.totals.sgst_amount || 0)}</dd></>
                                    ) : (
                                        <><dt className="text-[var(--text-muted)]">IGST</dt><dd className="text-right font-mono">{formatCurrency(calculation.totals.igst_amount || 0)}</dd></>
                                    )}
                                    {freight !== 0 && <><dt className="text-[var(--text-muted)]">{(!isSale && freightLedger) || 'Freight'}</dt><dd className="text-right font-mono">{formatCurrency(freight)}</dd></>}
                                    {packing !== 0 && <><dt className="text-[var(--text-muted)]">{(!isSale && packingLedger) || 'Packing'}</dt><dd className="text-right font-mono">{formatCurrency(packing)}</dd></>}
                                    {(calculation.totals.cess_amount || 0) > 0 && <><dt className="text-[var(--text-muted)]">Cess</dt><dd className="text-right font-mono">{formatCurrency(calculation.totals.cess_amount || 0)}</dd></>}
                                    {calculation.totals.discount_amount > 0 && <><dt className="text-[var(--text-muted)]">Bill discount</dt><dd className="text-right font-mono">-{formatCurrency(calculation.totals.discount_amount)}</dd></>}
                                    {(calculation.totals.round_off || 0) !== 0 && <><dt className="text-[var(--text-muted)]">Round off</dt><dd className="text-right font-mono">{(calculation.totals.round_off || 0) < 0 ? '-' : '+'}{formatCurrency(Math.abs(calculation.totals.round_off || 0))}</dd></>}
                                </dl>
                            )}
                        </div>
                    )}

                    <div className="flex items-center justify-between pt-2 border-t border-[var(--border)]/50">
                        <div>
                            <p className="text-[10px] font-bold text-[var(--text-muted)] uppercase tracking-widest">Grand Total</p>
                            <p className="text-xs text-[var(--text-muted)]">
                                {ledgerNote ? 'Ledger only' : hasStockEntries ? `${stockEntries.length} item(s)` : isLedgerVoucher ? `${ledgerEntries.length} ledger(s)` : voucherType}
                            </p>
                        </div>
                        <p className="text-3xl font-black text-[var(--on-surface)] tracking-tight font-mono">
                            {formatCurrency(grandTotal)}
                        </p>
                    </div>
                </div>
            </div>

            {/* Sticky Bottom Bar */}
            <div className="entry-save sticky bottom-0 z-40 mt-6 p-4 bg-gradient-to-t from-[var(--background)] via-[var(--background)] to-transparent">
                <div className="max-w-4xl mx-auto flex items-center gap-3">
                    <button
                        type="button"
                        onClick={() => navigate(-1)}
                        className="flex-1 h-12 bg-[var(--surface-variant)] text-[var(--on-surface)] rounded-2xl border border-[var(--border)] font-bold uppercase tracking-wider text-xs cursor-pointer"
                    >
                        Cancel
                    </button>
                    <button
                        type="button"
                        onClick={handleSave}
                        disabled={saving || mrpHistory.loading || rounding.loading || (partyRequired && !partyName.trim())}
                        className="flex-[2] h-12 bg-gradient-to-r from-[var(--primary)] to-[var(--secondary)] text-white rounded-2xl shadow-lg font-bold uppercase tracking-wider text-xs flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                    >
                        {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
                        <span>{saving ? 'Saving...' : `Create ${voucherType} (${formatCurrency(grandTotal)})`}</span>
                    </button>
                </div>
            </div>
        </div>
    );
}
