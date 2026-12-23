import { useState, useEffect, useMemo } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../contexts/AuthContext';
import { supabase, masterApi, pendingTransactionApi } from '../lib/insforge';
import {
    Plus, Save, X, Users, Package, Loader2, ChevronLeft,
    ChevronDown, ChevronRight, Calendar, FileText, IndianRupee
} from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import QueuedVoucherShare, { type QueuedVoucher } from '../components/vouchers/QueuedVoucherShare';
import { VOUCHER_TYPES, type VoucherType } from '../lib/voucherTypes';
import { effectiveGstRate } from '../lib/effectiveGst.mjs';
import { resolvePartyStateKey, resolvePartyStateName, stateNameFromGstin } from '../lib/invoiceMasterFields.mjs';
import { calculateVoucherEdit, roundMoney } from '../lib/voucherEditTotals.mjs';
import {
    emptyExtendedFields,
    serializeExtendedFieldsForPayload,
} from '../lib/voucherExtendedFields.mjs';
import { TallyExtendedSections } from '../components/vouchers/TallyExtendedSections';

interface LedgerEntry {
    ledger_name: string;
    amount: number;
    type: 'Dr' | 'Cr';
}

interface StockEntry {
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
        : roundMoney((gross * val) / 100);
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

export default function CreateVoucherPage() {
    const { selectedCompany, can } = useAuth() as any;
    const canCreateVoucher = typeof can === 'function' ? can('Vouchers:Create') : true;
    const navigate = useNavigate();
    const queryClient = useQueryClient();
    const [searchParams] = useSearchParams();
    const initialType = searchParams.get('type');

    const [step, setStep] = useState<'type' | 'form'>(
        VOUCHER_TYPES.some(t => t.type === initialType) ? 'form' : 'type'
    );
    const [voucherType, setVoucherType] = useState<VoucherType>(
        VOUCHER_TYPES.find(t => t.type === initialType)?.type ?? 'Sales'
    );
    const [voucherDate, setVoucherDate] = useState(new Date().toISOString().split('T')[0]);
    const [voucherNumber, setVoucherNumber] = useState('');
    const [referenceNumber, setReferenceNumber] = useState('');
    const [referenceDate, setReferenceDate] = useState('');
    const [partyName, setPartyName] = useState('');
    const [narration, setNarration] = useState('');
    const [amount, setAmount] = useState('');
    const [cashBankLedger, setCashBankLedger] = useState('');
    const [accountLedger, setAccountLedger] = useState('');
    const [taxMode, setTaxMode] = useState<'intra' | 'inter'>('intra');
    const [freight, setFreight] = useState(0);
    const [packing, setPacking] = useState(0);
    const [billDiscount, setBillDiscount] = useState(0);
    const [roundOff, setRoundOff] = useState(0);
    const [autoRound, setAutoRound] = useState(false);
    const [extended, setExtended] = useState<Record<string, any>>(emptyExtendedFields);
    const [expandedItems, setExpandedItems] = useState<Record<number, boolean>>({});

    const [ledgerError, setLedgerError] = useState('');
    const [masterError, setMasterError] = useState('');
    const [ledgerEntries, setLedgerEntries] = useState<LedgerEntry[]>([]);
    const [stockEntries, setStockEntries] = useState<StockEntry[]>([]);
    const [saving, setSaving] = useState(false);
    const [queued, setQueued] = useState<QueuedVoucher | null>(null);
    const [allLedgers, setAllLedgers] = useState<any[]>([]);
    const [allStockItems, setAllStockItems] = useState<any[]>([]);
    const [partySearch, setPartySearch] = useState('');
    const [showPartyDropdown, setShowPartyDropdown] = useState(false);
    const [showItemDropdown, setShowItemDropdown] = useState<number | null>(null);

    const hasStockEntries = ['Sales', 'Purchase', 'Debit Note', 'Credit Note'].includes(voucherType);
    const isPurchaseAccount = ['Purchase', 'Debit Note'].includes(voucherType);
    const isMoneyVoucher = ['Receipt', 'Payment'].includes(voucherType);
    const isLedgerVoucher = ['Contra', 'Journal'].includes(voucherType);

    useEffect(() => {
        if (selectedCompany?.id) {
            loadMasterData();
        }
    }, [selectedCompany]);

    useEffect(() => {
        const requestedType = VOUCHER_TYPES.find(t => t.type === initialType)?.type;
        if (requestedType) {
            setVoucherType(requestedType);
            setStep('form');
        }
    }, [initialType]);

    const loadMasterData = async () => {
        const companyId = selectedCompany.id;
        const loadLedgers = async () => {
            const rows: any[] = [];
            for (let offset = 0; ; offset += 1000) {
                const { data, error } = await supabase.from('ledgers').select('*')
                    .eq('company_id', companyId).order('name').order('id').range(offset, offset + 999);
                if (error) return { data: [], error };
                rows.push(...(data || []));
                if (!data || data.length < 1000) return { data: rows, error: null };
            }
        };
        const [ledgers, stock] = await Promise.all([
            loadLedgers(),
            masterApi.getStockItems(companyId)
        ]);
        setCashBankLedger('');
        setAccountLedger('');
        setLedgerError(ledgers.error ? 'Ledgers load nahi hue. Connection check karke page dobara kholen.' : '');
        setMasterError(stock.error ? 'Items load nahi hue. Connection check karke page dobara kholen.' : '');
        setAllLedgers(ledgers.data || []);
        setAllStockItems(stock.data || []);
    };

    const partyLedgers = useMemo(() => {
        const isPartyGroup = (value: unknown) => /^(sundry\s+debtors?|sundry\s+creditors?|debtors?|creditors?)\b/i.test(String(value || '').trim());
        return allLedgers.filter(l => isPartyGroup(l.parent) || isPartyGroup(l.ledger_type));
    }, [allLedgers]);

    const cashBankLedgers = useMemo(() => allLedgers.filter(l =>
        ['cash-in-hand', 'bank accounts', 'bank od accounts', 'bank occ a/c'].includes(String(l.parent || '').trim().toLowerCase())
    ), [allLedgers]);

    const salesLedgers = useMemo(() => allLedgers.filter(l =>
        String(l.parent || '').trim().toLowerCase() === 'sales accounts'
    ), [allLedgers]);

    const purchaseLedgers = useMemo(() => allLedgers.filter(l =>
        String(l.parent || '').trim().toLowerCase() === 'purchase accounts'
    ), [allLedgers]);

    const availableAccountLedgers = isPurchaseAccount ? purchaseLedgers : salesLedgers;

    // Auto-select the account ledger if there is a clear default for the current voucher type.
    useEffect(() => {
        if (!hasStockEntries) return;
        if (availableAccountLedgers.length > 0 && !availableAccountLedgers.some(l => l.name === accountLedger)) {
            setAccountLedger(availableAccountLedgers[0].name);
        }
    }, [voucherType, availableAccountLedgers, hasStockEntries]);

    const filteredParties = useMemo(() => {
        if (!partySearch) return partyLedgers;
        return partyLedgers.filter(p => p.name.toLowerCase().includes(partySearch.toLowerCase()));
    }, [partyLedgers, partySearch]);

    const itemSuggestions = (index: number) => {
        const query = (stockEntries[index]?.item_name || '').trim().toLowerCase();
        return allStockItems.filter(item => String(item.name || '').toLowerCase().includes(query)).slice(0, 30);
    };

    const applyPartyDefaults = (name: string) => {
        setPartyName(name);
        setPartySearch(name);
        const match = allLedgers.find(l => String(l.name || '').trim().toLowerCase() === name.trim().toLowerCase());
        if (!match) return;
        const fromKey = resolvePartyStateKey(selectedCompany);
        const toKey = resolvePartyStateKey(match);
        if (fromKey && toKey) setTaxMode(fromKey === toKey ? 'intra' : 'inter');
        const resolvedState = resolvePartyStateName(match);
        const details = (match.tally_party_details && typeof match.tally_party_details === 'object') ? match.tally_party_details : {};
        setExtended(prev => ({
            ...prev,
            party_mailing_name: details.mailing_name || match.name || prev.party_mailing_name,
            party_gstin: match.gstin || match.gst_number || details.gstin || prev.party_gstin,
            gst_registration_type: details.gst_registration_type || prev.gst_registration_type,
            party_state: resolvedState || prev.party_state,
            place_of_supply: resolvedState || prev.place_of_supply,
            party_pincode: details.pincode || prev.party_pincode,
            party_country: details.country || prev.party_country || 'India',
            party_address: match.address || details.address || prev.party_address,
        }));
    };

    const switchVoucherType = (type: VoucherType, resetAll = false) => {
        const nextIsItem = ['Sales', 'Purchase', 'Debit Note', 'Credit Note'].includes(type);
        const nextIsLedger = ['Contra', 'Journal'].includes(type);
        setVoucherType(type);
        setStep('form');
        if (resetAll) {
            setLedgerEntries(nextIsLedger ? [{ ledger_name: '', amount: 0, type: 'Dr' }, { ledger_name: '', amount: 0, type: 'Cr' }] : []);
            setStockEntries([]);
            setPartyName('');
            setPartySearch('');
            setNarration('');
            setAmount('');
            setReferenceNumber('');
            setReferenceDate('');
            setFreight(0);
            setPacking(0);
            setBillDiscount(0);
            setRoundOff(0);
            setAutoRound(false);
            setExtended(emptyExtendedFields());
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
        setStockEntries([...stockEntries, {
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
        const updated = [...stockEntries];
        let next: StockEntry = { ...updated[index], [field]: value };
        if (field === 'item_name') next.stock_item_name = value;
        if (field === 'gst_rate') next.gst_manual = true;
        if (field === 'quantity' || field === 'rate' || field === 'discount_type' || field === 'discount_value') {
            next = applyStockRowTotals(next);
        }
        updated[index] = next;
        setStockEntries(updated);
    };

    const selectStockItem = (index: number, item: any) => {
        const updated = [...stockEntries];
        const itemRate = Number(item.last_sale_rate || item.rate || 0);
        updated[index] = applyStockRowTotals({
            ...updated[index],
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
        setStockEntries(stockEntries.filter((_, i) => i !== index));
    };

    const calculation = useMemo(() => {
        if (!hasStockEntries || stockEntries.length === 0) return { totals: null, error: '' };
        try {
            return {
                totals: calculateVoucherEdit(stockEntries, { taxMode, roundOff, billDiscount, freight, packing, autoRound }),
                error: '',
            };
        } catch (err: any) {
            return { totals: null, error: err.message };
        }
    }, [stockEntries, hasStockEntries, taxMode, roundOff, billDiscount, freight, packing, autoRound]);

    const drTotal = roundMoney(ledgerEntries.reduce((s, e) => s + (e.type === 'Dr' ? Number(e.amount) || 0 : 0), 0));
    const crTotal = roundMoney(ledgerEntries.reduce((s, e) => s + (e.type === 'Cr' ? Number(e.amount) || 0 : 0), 0));

    const grandTotal = useMemo(() => {
        if (isMoneyVoucher) return Number(amount) || 0;
        if (isLedgerVoucher) return drTotal;
        return calculation.totals?.grand_total ?? 0;
    }, [isMoneyVoucher, isLedgerVoucher, amount, drTotal, calculation]);

    const partyRequired = !isLedgerVoucher;

    const handleSave = async () => {
        if (saving || queued) return;
        if (!canCreateVoucher) {
            toast.error('You do not have permission to create vouchers');
            return;
        }
        if (partyRequired && !partyName.trim()) {
            toast.error('Please enter a party name');
            return;
        }
        if (hasStockEntries && stockEntries.length === 0) {
            toast.error('Please add at least one item');
            return;
        }
        if (hasStockEntries && stockEntries.some(e => !e.item_name.trim() || e.quantity <= 0 || e.rate < 0 || !Number.isFinite(e.gst_rate) || e.gst_rate < 0 || e.gst_rate > 100)) {
            toast.error('Enter item name, quantity, rate and a valid GST percentage');
            return;
        }
        if (hasStockEntries && calculation.error) {
            toast.error(calculation.error);
            return;
        }
        if (isMoneyVoucher && (!Number.isFinite(Number(amount)) || Number(amount) <= 0 || !cashBankLedgers.some(l => l.name === cashBankLedger))) {
            toast.error('Enter an amount and select a cash or bank ledger');
            return;
        }
        if (hasStockEntries && availableAccountLedgers.length > 0 && !availableAccountLedgers.some(l => l.name === accountLedger)) {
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
            });

            const totals = calculation.totals;
            const voucherData = {
                voucher_type: voucherType,
                voucher_type_name: voucherType,
                voucher_date: voucherDate,
                voucher_number: voucherNumber.trim() || `MOBILE-${Date.now()}`,
                ...(referenceNumber.trim() ? { reference_number: referenceNumber.trim() } : {}),
                ...(referenceDate ? { reference_date: referenceDate } : {}),
                party_name: isLedgerVoucher ? '' : partyName.trim(),
                narration,
                tax_mode: taxMode,
                company_state: companyState || undefined,
                total_amount: hasStockEntries ? (totals?.taxable_amount ?? 0) : grandTotal,
                taxable_amount: hasStockEntries ? (totals?.taxable_amount ?? 0) : grandTotal,
                gst_amount: totals?.gst_amount ?? 0,
                cgst_amount: totals?.cgst_amount ?? 0,
                sgst_amount: totals?.sgst_amount ?? 0,
                igst_amount: totals?.igst_amount ?? 0,
                cess_amount: totals?.cess_amount ?? 0,
                freight_amount: totals?.freight_amount ?? 0,
                packing_amount: totals?.packing_amount ?? 0,
                discount_amount: totals?.discount_amount ?? 0,
                round_off: totals?.round_off ?? 0,
                auto_round: autoRound,
                grand_total: grandTotal,
                amount: isMoneyVoucher ? Number(amount) : grandTotal,
                cash_bank_ledger: isMoneyVoucher ? cashBankLedger.trim() : undefined,
                ...(hasStockEntries && accountLedger
                    ? (isPurchaseAccount ? { purchase_ledger: accountLedger } : { sales_ledger: accountLedger })
                    : {}),
                stock_entries: normalizedItems,
                inventory_entries: normalizedItems,
                ledger_entries: normalizedLedgerEntries,
                ...extPayload,
                source: 'mobile',
            };

            const { error } = await pendingTransactionApi.create(
                selectedCompany.id,
                voucherType,
                voucherData
            );
            if (error) throw error;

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
            <div className="min-h-screen bg-[var(--background)] p-4 md:p-6 pb-24">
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
        <div className="min-h-screen bg-[var(--background)] pb-32 font-sans">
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
                        disabled={saving || (partyRequired && !partyName.trim())}
                        className="flex items-center gap-1.5 px-4 py-2.5 bg-gradient-to-r from-[var(--primary)] to-[var(--secondary)] text-white rounded-xl font-bold text-xs uppercase tracking-wider shadow-md active:scale-95 transition-all cursor-pointer disabled:opacity-50 shrink-0"
                    >
                        {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                        <span>{saving ? 'Saving...' : 'Save'}</span>
                    </button>
                </div>
            </header>

            <div className="max-w-4xl mx-auto p-4 md:p-6 space-y-5">
                {/* Inline Voucher Type Switcher */}
                <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-4">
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

                {/* Basic Details */}
                <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-5 space-y-4">
                    <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-[var(--text-muted)]">
                        <FileText size={12} /> Basic Details
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        {!isLedgerVoucher && (
                            <div
                                className="relative sm:col-span-2"
                                onBlur={event => {
                                    if (!event.currentTarget.contains(event.relatedTarget)) setShowPartyDropdown(false);
                                }}
                            >
                                <label className={LABEL_CLS}>Party / Ledger</label>
                                <div className="relative">
                                    <Users className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--text-muted)]" />
                                    <input
                                        type="text"
                                        aria-label="Party Name"
                                        value={partyName}
                                        onChange={(e) => {
                                            setPartyName(e.target.value);
                                            setPartySearch(e.target.value);
                                            setShowPartyDropdown(true);
                                        }}
                                        onFocus={() => setShowPartyDropdown(true)}
                                        onKeyDown={event => { if (event.key === 'Escape') setShowPartyDropdown(false); }}
                                        placeholder="Select or type party name"
                                        className={`${INPUT_CLS} pl-10`}
                                    />
                                </div>
                                {showPartyDropdown && filteredParties.length > 0 && (
                                    <div className="absolute z-30 w-full mt-1 bg-[var(--surface)] border border-[var(--border)] rounded-xl shadow-xl max-h-52 overflow-y-auto">
                                        {filteredParties.map(p => {
                                            const balance = Number(p.current_balance ?? p.closing_balance ?? 0);
                                            return (
                                                <button
                                                    key={p.id}
                                                    type="button"
                                                    onMouseDown={(e) => {
                                                        e.preventDefault();
                                                        applyPartyDefaults(p.name);
                                                        setShowPartyDropdown(false);
                                                    }}
                                                    className="w-full text-left px-4 py-2.5 hover:bg-[var(--surface-variant)] text-sm text-[var(--on-surface)] border-b border-[var(--border)]/40 last:border-0 flex justify-between items-center cursor-pointer"
                                                >
                                                    <span className="truncate font-semibold">{p.name}</span>
                                                    <span className={`text-xs font-mono ${balance > 0 ? 'text-rose-500' : 'text-emerald-500'}`}>
                                                        {formatCurrency(Math.abs(balance))}
                                                    </span>
                                                </button>
                                            );
                                        })}
                                    </div>
                                )}
                            </div>
                        )}

                        <div>
                            <label className={LABEL_CLS}>Date</label>
                            <div className="relative">
                                <Calendar size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] pointer-events-none" />
                                <input
                                    type="date"
                                    aria-label="Voucher Date"
                                    value={voucherDate}
                                    onChange={(e) => setVoucherDate(e.target.value)}
                                    className={`${INPUT_CLS} pl-10`}
                                />
                            </div>
                        </div>

                        <div>
                            <label className={LABEL_CLS}>Voucher No.</label>
                            <input
                                type="text"
                                aria-label="Voucher No."
                                value={voucherNumber}
                                onChange={(e) => setVoucherNumber(e.target.value)}
                                placeholder="Auto-generate"
                                className={INPUT_CLS}
                            />
                        </div>

                        <div>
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

                        <div>
                            <label className={LABEL_CLS}>Reference Date</label>
                            <input
                                type="date"
                                aria-label="Reference date"
                                value={referenceDate}
                                onChange={(e) => setReferenceDate(e.target.value)}
                                className={INPUT_CLS}
                            />
                        </div>

                        <div>
                            <label className={LABEL_CLS}>Effective Date</label>
                            <input
                                type="date"
                                aria-label="Effective Date"
                                value={extended.effective_date || ''}
                                onChange={(e) => setExtended(prev => ({ ...prev, effective_date: e.target.value }))}
                                className={INPUT_CLS}
                            />
                        </div>

                        <div>
                            <label className={LABEL_CLS}>Number Series</label>
                            <input
                                type="text"
                                aria-label="Voucher Number Series"
                                value={extended.voucher_number_series || ''}
                                onChange={(e) => setExtended(prev => ({ ...prev, voucher_number_series: e.target.value }))}
                                placeholder="Default"
                                className={INPUT_CLS}
                            />
                        </div>

                        {hasStockEntries && (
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
                            <label className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--on-surface)] cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={Boolean(extended.is_optional)}
                                    onChange={(e) => setExtended(prev => ({ ...prev, is_optional: e.target.checked }))}
                                />
                                Optional Voucher
                            </label>
                            <label className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--on-surface)] cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={Boolean(extended.is_post_dated)}
                                    onChange={(e) => setExtended(prev => ({ ...prev, is_post_dated: e.target.checked }))}
                                />
                                Post-Dated Voucher
                            </label>
                        </div>

                        <div className="sm:col-span-2">
                            <label className={LABEL_CLS}>Narration</label>
                            <textarea
                                aria-label="Narration"
                                value={narration}
                                onChange={(e) => setNarration(e.target.value)}
                                placeholder="Optional multi-line notes..."
                                rows={3}
                                className={`${INPUT_CLS} resize-y`}
                            />
                        </div>
                    </div>
                </div>

                {/* Money Voucher (Receipt / Payment) */}
                {isMoneyVoucher && (
                    <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-5 space-y-3">
                        <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-[var(--text-muted)]">
                            <IndianRupee size={12} /> Amount &amp; Cash / Bank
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
                                    aria-label="Amount"
                                    value={amount}
                                    onChange={e => setAmount(e.target.value)}
                                    placeholder="0.00"
                                    className={`${INPUT_CLS} font-mono font-bold text-base`}
                                />
                            </div>
                        </div>
                    </div>
                )}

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
                                <input
                                    list="voucher-ledger-options"
                                    aria-label={`Ledger ${index + 1}`}
                                    value={entry.ledger_name}
                                    onChange={e => setLedgerEntries(ledgerEntries.map((row, i) => i === index ? { ...row, ledger_name: e.target.value } : row))}
                                    placeholder="Ledger name"
                                    className={INPUT_CLS}
                                />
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
                        <datalist id="voucher-ledger-options">
                            {allLedgers.map(l => <option key={l.id} value={l.name} />)}
                        </datalist>
                        <p className={`text-xs font-bold ${Math.abs(drTotal - crTotal) <= 0.009 && drTotal > 0 ? 'text-emerald-500' : 'text-rose-500'}`}>
                            Dr {formatCurrency(drTotal)} · Cr {formatCurrency(crTotal)}
                        </p>
                    </div>
                )}

                {/* Line Items (Sales / Purchase / Credit Note / Debit Note) */}
                {hasStockEntries && (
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
                                                <input
                                                    type="text"
                                                    aria-label={`Item ${i + 1}`}
                                                    value={entry.item_name}
                                                    onChange={(e) => {
                                                        updateStockEntry(i, 'item_name', e.target.value);
                                                        setShowItemDropdown(i);
                                                        const match = allStockItems.find(s => s.name.toLowerCase() === e.target.value.toLowerCase());
                                                        if (match) selectStockItem(i, match);
                                                    }}
                                                    onFocus={() => setShowItemDropdown(i)}
                                                    onBlur={() => setTimeout(() => setShowItemDropdown(null), 150)}
                                                    placeholder="Search stock item..."
                                                    className="w-full bg-[var(--surface)] border border-[var(--border)] rounded-xl py-2 px-3 text-sm font-bold text-[var(--on-surface)] focus:border-[var(--primary)] focus:outline-none"
                                                />
                                                {showItemDropdown === i && itemSuggestions(i).length > 0 && (
                                                    <div className="absolute z-30 w-full mt-1 bg-[var(--surface)] border border-[var(--border)] rounded-xl shadow-2xl max-h-48 overflow-y-auto">
                                                        {itemSuggestions(i).map(s => (
                                                            <button
                                                                key={s.id}
                                                                type="button"
                                                                onMouseDown={(e) => {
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
                                                    </div>
                                                )}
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
                                            <div>
                                                <label className="text-[9px] font-bold text-[var(--text-muted)] uppercase">HSN</label>
                                                <input
                                                    type="text"
                                                    value={entry.hsn_code}
                                                    onChange={e => updateStockEntry(i, 'hsn_code', e.target.value)}
                                                    placeholder="HSN"
                                                    className="mt-1 w-full bg-[var(--surface)] border border-[var(--border)] rounded-lg py-1.5 px-2 text-xs text-[var(--on-surface)]"
                                                />
                                            </div>
                                            <div>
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
                                                    value={entry.rate}
                                                    onChange={(e) => updateStockEntry(i, 'rate', Number(e.target.value))}
                                                    className="mt-1 w-full bg-[var(--surface)] border border-[var(--border)] rounded-lg py-1.5 px-2 text-xs text-[var(--on-surface)] text-right font-mono"
                                                />
                                            </div>
                                            <div className="col-span-2 sm:col-span-1">
                                                <label className="text-[9px] font-bold text-[var(--text-muted)] uppercase">Discount</label>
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
                                                        value={entry.discount_value || ''}
                                                        placeholder="0"
                                                        aria-label={`Discount for item ${i + 1}`}
                                                        onChange={(e) => updateStockEntry(i, 'discount_value', Number(e.target.value) || 0)}
                                                        className="min-w-0 flex-1 bg-[var(--surface)] border border-[var(--border)] rounded-lg py-1.5 px-2 text-xs text-[var(--on-surface)]"
                                                    />
                                                </div>
                                            </div>
                                            <div>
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
                                            <div>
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
                                                    {formatCurrency(entry.amount)}
                                                </div>
                                            </div>
                                        </div>

                                        <button
                                            type="button"
                                            onClick={() => setExpandedItems(prev => ({ ...prev, [i]: !prev[i] }))}
                                            className="inline-flex items-center gap-1 text-[11px] font-bold text-[var(--primary)] hover:underline cursor-pointer"
                                        >
                                            {isMoreOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                                            More item columns (Description, Godown, Batch, Mfg/Exp, Tracking, Order, Cost Centre)
                                        </button>

                                        {isMoreOpen && (
                                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 pt-2 border-t border-[var(--border)]/50">
                                                <label className="text-[10px] font-bold text-[var(--text-muted)] uppercase sm:col-span-2 lg:col-span-3">Item Description
                                                    <textarea rows={2} value={entry.item_description || ''} onChange={e => updateStockEntry(i, 'item_description', e.target.value)} placeholder="Multi-line item description" className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2 text-xs text-[var(--on-surface)] resize-y" />
                                                </label>
                                                <label className="text-[10px] font-bold text-[var(--text-muted)] uppercase">Godown
                                                    <input type="text" value={entry.godown_name || ''} onChange={e => updateStockEntry(i, 'godown_name', e.target.value)} placeholder="Main Location" className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2 text-xs text-[var(--on-surface)]" />
                                                </label>
                                                <label className="text-[10px] font-bold text-[var(--text-muted)] uppercase">Batch / Lot
                                                    <input type="text" value={entry.batch_name || ''} onChange={e => updateStockEntry(i, 'batch_name', e.target.value)} placeholder="Primary Batch" className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2 text-xs text-[var(--on-surface)]" />
                                                </label>
                                                <label className="text-[10px] font-bold text-[var(--text-muted)] uppercase">Cost Centre
                                                    <input type="text" value={entry.cost_centre || ''} onChange={e => updateStockEntry(i, 'cost_centre', e.target.value)} className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2 text-xs text-[var(--on-surface)]" />
                                                </label>
                                                <label className="text-[10px] font-bold text-[var(--text-muted)] uppercase">Mfg Date
                                                    <input type="date" value={entry.mfg_date || ''} onChange={e => updateStockEntry(i, 'mfg_date', e.target.value)} className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2 text-xs text-[var(--on-surface)]" />
                                                </label>
                                                <label className="text-[10px] font-bold text-[var(--text-muted)] uppercase">Expiry Date
                                                    <input type="date" value={entry.expiry_date || ''} onChange={e => updateStockEntry(i, 'expiry_date', e.target.value)} className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2 text-xs text-[var(--on-surface)]" />
                                                </label>
                                                <label className="text-[10px] font-bold text-[var(--text-muted)] uppercase">Tracking No.
                                                    <input type="text" value={entry.tracking_number || ''} onChange={e => updateStockEntry(i, 'tracking_number', e.target.value)} className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2 text-xs text-[var(--on-surface)]" />
                                                </label>
                                                <label className="text-[10px] font-bold text-[var(--text-muted)] uppercase">Order No.
                                                    <input type="text" value={entry.order_number || ''} onChange={e => updateStockEntry(i, 'order_number', e.target.value)} className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2 text-xs text-[var(--on-surface)]" />
                                                </label>
                                                <label className="text-[10px] font-bold text-[var(--text-muted)] uppercase">Actual Qty
                                                    <input type="number" min="0" step="0.01" value={entry.actual_quantity ?? ''} placeholder={String(entry.quantity)} onChange={e => updateStockEntry(i, 'actual_quantity', e.target.value === '' ? null : Number(e.target.value))} className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2 text-xs text-[var(--on-surface)]" />
                                                </label>
                                                <label className="text-[10px] font-bold text-[var(--text-muted)] uppercase">Billed Qty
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
                <TallyExtendedSections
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
                            <div>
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
                                <label className={LABEL_CLS}>Freight (₹)
                                    <input type="number" step="0.01" aria-label="Freight (₹)" value={freight} onChange={e => setFreight(Number(e.target.value) || 0)} className={INPUT_CLS} />
                                </label>
                                <label className={LABEL_CLS}>Packing (₹)
                                    <input type="number" step="0.01" aria-label="Packing (₹)" value={packing} onChange={e => setPacking(Number(e.target.value) || 0)} className={INPUT_CLS} />
                                </label>
                                <label className={LABEL_CLS}>Bill Discount (₹)
                                    <input type="number" min="0" step="0.01" aria-label="Bill Discount (₹)" value={billDiscount} onChange={e => setBillDiscount(Number(e.target.value) || 0)} className={INPUT_CLS} />
                                </label>
                                <label className={LABEL_CLS}>Round Off (₹)
                                    <input type="number" step="0.01" disabled={autoRound} aria-label="Round Off (₹)" value={autoRound ? calculation.totals?.round_off || 0 : roundOff} onChange={e => setRoundOff(Number(e.target.value) || 0)} className={INPUT_CLS} />
                                </label>
                            </div>
                            <label className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--on-surface)] cursor-pointer">
                                <input type="checkbox" checked={autoRound} onChange={e => setAutoRound(e.target.checked)} />
                                Automatically round total to nearest rupee
                            </label>
                            {calculation.error && <p role="alert" className="text-xs text-rose-500">{calculation.error}</p>}
                            {calculation.totals && (
                                <dl className="grid grid-cols-2 gap-1.5 pt-2 border-t border-[var(--border)]/50 text-xs">
                                    <dt className="text-[var(--text-muted)]">Taxable value</dt><dd className="text-right font-mono">{formatCurrency(calculation.totals.taxable_amount || 0)}</dd>
                                    {taxMode === 'intra' ? (
                                        <><dt className="text-[var(--text-muted)]">CGST</dt><dd className="text-right font-mono">{formatCurrency(calculation.totals.cgst_amount || 0)}</dd>
                                        <dt className="text-[var(--text-muted)]">SGST</dt><dd className="text-right font-mono">{formatCurrency(calculation.totals.sgst_amount || 0)}</dd></>
                                    ) : (
                                        <><dt className="text-[var(--text-muted)]">IGST</dt><dd className="text-right font-mono">{formatCurrency(calculation.totals.igst_amount || 0)}</dd></>
                                    )}
                                    {freight !== 0 && <><dt className="text-[var(--text-muted)]">Freight</dt><dd className="text-right font-mono">{formatCurrency(freight)}</dd></>}
                                    {packing !== 0 && <><dt className="text-[var(--text-muted)]">Packing</dt><dd className="text-right font-mono">{formatCurrency(packing)}</dd></>}
                                    {(calculation.totals.cess_amount || 0) > 0 && <><dt className="text-[var(--text-muted)]">Cess</dt><dd className="text-right font-mono">{formatCurrency(calculation.totals.cess_amount || 0)}</dd></>}
                                    {billDiscount > 0 && <><dt className="text-[var(--text-muted)]">Bill discount</dt><dd className="text-right font-mono">-{formatCurrency(billDiscount)}</dd></>}
                                    {(calculation.totals.round_off || 0) !== 0 && <><dt className="text-[var(--text-muted)]">Round off</dt><dd className="text-right font-mono">{(calculation.totals.round_off || 0) < 0 ? '-' : '+'}{formatCurrency(Math.abs(calculation.totals.round_off || 0))}</dd></>}
                                </dl>
                            )}
                        </div>
                    )}

                    <div className="flex items-center justify-between pt-2 border-t border-[var(--border)]/50">
                        <div>
                            <p className="text-[10px] font-bold text-[var(--text-muted)] uppercase tracking-widest">Grand Total</p>
                            <p className="text-xs text-[var(--text-muted)]">
                                {hasStockEntries ? `${stockEntries.length} item(s)` : isLedgerVoucher ? `${ledgerEntries.length} ledger(s)` : voucherType}
                            </p>
                        </div>
                        <p className="text-3xl font-black text-[var(--on-surface)] tracking-tight font-mono">
                            {formatCurrency(grandTotal)}
                        </p>
                    </div>
                </div>
            </div>

            {/* Sticky Bottom Bar */}
            <div className="sticky bottom-0 z-40 mt-6 p-4 bg-gradient-to-t from-[var(--background)] via-[var(--background)] to-transparent">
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
                        disabled={saving || (partyRequired && !partyName.trim())}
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
