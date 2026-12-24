import '../styles/MobileEntry.css';
import { useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { ChevronLeft, Save, UserPlus, Loader2, ChevronDown, ChevronRight } from 'lucide-react';
import toast from 'react-hot-toast';
import { useAuth } from '../contexts/AuthContext';
import { ledgerApi, pendingTransactionApi } from '../lib/insforge';
import { stateNameFromGstin } from '../lib/invoiceMasterFields.mjs';

const INPUT_CLS =
    'w-full rounded-xl border border-[var(--border)] bg-[var(--surface-variant)] px-3 py-2.5 text-sm text-[var(--on-surface)] placeholder:text-[var(--text-muted)] focus:border-[var(--primary)] focus:outline-none';
const LABEL_CLS =
    'mb-1.5 block text-[10px] font-bold uppercase tracking-widest text-[var(--text-muted)]';

const DEFAULT_LEDGER_GROUPS = [
    'Sundry Debtors',
    'Sundry Creditors',
    'Bank Accounts',
    'Cash-in-Hand',
    'Sales Accounts',
    'Purchase Accounts',
    'Direct Expenses',
    'Indirect Expenses',
    'Direct Incomes',
    'Indirect Incomes',
    'Duties & Taxes',
    'Current Assets',
    'Current Liabilities',
    'Capital Account',
    'Loans (Liability)',
    'Unsecured Loans',
];

const GST_REG_TYPES = [
    'Regular',
    'Composition',
    'Unregistered/Consumer',
    'Overseas',
    'Special Economic Zone',
];

export default function CreatePartyPage({initialName='',onBack,onQueued,existing=[]}:{
    initialName?:string; onBack?:()=>void; onQueued?:(row:any)=>void; existing?:string[];
} = {}) {
    const { selectedCompany, can } = useAuth() as any;
    const canCreate = typeof can === 'function' ? (can('Ledgers:Create') || can('Vouchers:Create')) : true;
    const navigate = useNavigate();
    const queryClient = useQueryClient();

    const [name, setName] = useState(initialName);
    const [alias, setAlias] = useState('');
    const [parentGroup, setParentGroup] = useState('Sundry Debtors');
    const [mailingName, setMailingName] = useState('');
    const [gstin, setGstin] = useState('');
    const [gstRegType, setGstRegType] = useState('Regular');
    const [pan, setPan] = useState('');
    const [address, setAddress] = useState('');
    const [state, setState] = useState('');
    const [pincode, setPincode] = useState('');
    const [country, setCountry] = useState('India');
    const [contactPerson, setContactPerson] = useState('');
    const [phone, setPhone] = useState('');
    const [landlinePhone, setLandlinePhone] = useState('');
    const [email, setEmail] = useState('');
    const [emailCc, setEmailCc] = useState('');
    const [website, setWebsite] = useState('');

    const [showAdvanced, setShowAdvanced] = useState(false);
    const [isBillwiseOn, setIsBillwiseOn] = useState(true);
    const [creditPeriodDays, setCreditPeriodDays] = useState('');
    const [creditLimit, setCreditLimit] = useState('');
    const [openingBalance, setOpeningBalance] = useState('');
    const [openingBalanceType, setOpeningBalanceType] = useState<'Dr' | 'Cr'>('Dr');
    const [bankName, setBankName] = useState('');
    const [bankAccountNumber, setBankAccountNumber] = useState('');
    const [bankIfsc, setBankIfsc] = useState('');
    const [bankBranch, setBankBranch] = useState('');
    const [bankFavouring, setBankFavouring] = useState('');
    const [notes, setNotes] = useState('');

    const [syncedGroups, setSyncedGroups] = useState<string[]>([]);
    const [existingLedgerNames, setExistingLedgerNames] = useState<Set<string>>(new Set());
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        if (!selectedCompany?.id) return;
        let cancelled = false;
        ledgerApi.list(selectedCompany.id, null).then(({ data }: any) => {
            if (cancelled || !Array.isArray(data)) return;
            const names = new Set<string>();
            const groups = new Set<string>();
            for (const l of data) {
                if (l?.name) names.add(String(l.name).trim().toLowerCase());
                const pg = String(l?.parent || l?.parent_group || l?.ledger_type || '').trim();
                if (pg && pg !== 'Primary') groups.add(pg);
            }
            setExistingLedgerNames(names);
            setSyncedGroups(Array.from(groups));
        }).catch(() => {});
        return () => { cancelled = true; };
    }, [selectedCompany?.id]);

    const groupOptions = useMemo(() => {
        const merged = new Set([...DEFAULT_LEDGER_GROUPS, ...syncedGroups]);
        return Array.from(merged);
    }, [syncedGroups]);

    const handleGstinChange = (raw: string) => {
        const clean = raw.toUpperCase().replace(/\s+/g, '');
        setGstin(clean);
        if (clean.length >= 2) {
            const derivedState = stateNameFromGstin(clean);
            if (derivedState && !state) setState(derivedState);
        }
        if (clean.length === 15 && !pan) {
            setPan(clean.slice(2, 12));
        }
        if (clean.length > 0 && gstRegType === 'Unregistered/Consumer') {
            setGstRegType('Regular');
        }
    };

    const handleGroupChange = (val: string) => {
        setParentGroup(val);
        const lower = val.toLowerCase();
        setIsBillwiseOn(lower.includes('debtor') || lower.includes('creditor'));
        if (lower.includes('creditor') || lower.includes('liabilit') || lower.includes('income') || lower.includes('sales')) {
            setOpeningBalanceType('Cr');
        } else {
            setOpeningBalanceType('Dr');
        }
    };

    const handleSave = async () => {
        if (!canCreate) {
            toast.error('You do not have permission to create parties');
            return;
        }
        const trimmedName = name.trim();
        if (!trimmedName) {
            toast.error('Enter a party / ledger name');
            return;
        }
        if (existing.some(n=>n.trim().toLowerCase()===trimmedName.toLowerCase()) || existingLedgerNames.has(trimmedName.toLowerCase())) {
            toast.error(`Party "${trimmedName}" already exists in this company`);
            return;
        }
        if (!selectedCompany?.id) {
            toast.error('Select a company first');
            return;
        }

        const cleanGstin = gstin.trim().toUpperCase();
        if (cleanGstin && cleanGstin.length !== 15) {
            toast.error('GSTIN must be 15 characters when provided');
            return;
        }

        setSaving(true);
        try {
            const opBalNum = openingBalance.trim() ? Math.abs(Number(openingBalance) || 0) : 0;
            const payload: Record<string, any> = {
                name: trimmedName,
                party_name: trimmedName,
                ledger_name: trimmedName,
                parent_group: parentGroup.trim() || 'Sundry Debtors',
                mailing_name: mailingName.trim() || trimmedName,
                country: country.trim() || 'India',
                gst_registration_type: cleanGstin ? gstRegType : (gstRegType === 'Regular' ? 'Unregistered/Consumer' : gstRegType),
                is_billwise_on: isBillwiseOn,
            };

            if (alias.trim()) payload.alias = alias.trim();
            if (cleanGstin) payload.gstin = cleanGstin;
            if (pan.trim()) payload.pan = pan.trim().toUpperCase();
            if (address.trim()) payload.address = address.trim();
            if (state.trim()) payload.state = state.trim();
            if (pincode.trim()) payload.pincode = pincode.trim();
            if (contactPerson.trim()) payload.contact_person = contactPerson.trim();
            if (phone.trim()) payload.phone = phone.trim();
            if (landlinePhone.trim()) payload.landline_phone = landlinePhone.trim();
            if (email.trim()) payload.email = email.trim();
            if (emailCc.trim()) payload.email_cc = emailCc.trim();
            if (website.trim()) payload.website = website.trim();
            if (creditPeriodDays.trim() && Number(creditPeriodDays) > 0) payload.credit_period_days = Number(creditPeriodDays);
            if (creditLimit.trim() && Number(creditLimit) > 0) payload.credit_limit = Number(creditLimit);
            if (opBalNum > 0) {
                payload.opening_balance = opBalNum;
                payload.opening_balance_type = openingBalanceType;
            }
            if (bankName.trim()) payload.bank_name = bankName.trim();
            if (bankAccountNumber.trim()) payload.bank_account_number = bankAccountNumber.trim();
            if (bankIfsc.trim()) payload.bank_ifsc = bankIfsc.trim().toUpperCase();
            if (bankBranch.trim()) payload.bank_branch = bankBranch.trim();
            if (bankFavouring.trim()) payload.bank_favouring = bankFavouring.trim();
            if (notes.trim()) payload.notes = notes.trim();

            const { data:queuedRow, error } = await pendingTransactionApi.createParty(selectedCompany.id, payload);
            if (error) throw error;

            await queryClient.invalidateQueries(['ledgers']);
            toast.success('Party queued for Tally sync.');
            if (onQueued) onQueued(queuedRow);
            else navigate('/ledgers');
        } catch (err: any) {
            toast.error(err?.message || 'Failed to queue party creation');
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="mobile-entry-form min-h-screen bg-[var(--background)] pb-12">
            {/* Header */}
            <div className="sticky top-0 z-30 bg-[var(--surface)]/95 backdrop-blur-md border-b border-[var(--border)] px-4 py-3.5">
                <div className="max-w-4xl mx-auto flex items-center justify-between">
                    <div className="flex items-center gap-3">
                        <button
                            type="button"
                            disabled={saving} onClick={onBack || (() => navigate(-1))}
                            aria-label="Back"
                            className="p-2 rounded-xl bg-[var(--surface-variant)] text-[var(--on-surface)] border border-[var(--border)] cursor-pointer"
                        >
                            <ChevronLeft size={18} />
                        </button>
                        <div>
                            <h1 className="text-lg font-black text-[var(--on-surface)] flex items-center gap-2 tracking-tight">
                                <UserPlus size={18} className="text-[var(--primary)]" />
                                Create Party / Ledger
                            </h1>
                            <p className="text-xs text-[var(--text-muted)]">
                                {selectedCompany?.name} • Syncs to TallyPrime Masters
                            </p>
                        </div>
                    </div>
                </div>
            </div>

            <div className="max-w-4xl mx-auto p-4 md:p-6 space-y-5">
                {/* Basic Info */}
                <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-5 space-y-4">
                    <h2 className="text-xs font-black uppercase tracking-widest text-[var(--text-muted)]">
                        Basic Ledger Details
                    </h2>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div className="md:col-span-2">
                            <label htmlFor="party-name" className={LABEL_CLS}>Party / Ledger Name *</label>
                            <input
                                id="party-name"
                                type="text"
                                value={name}
                                onChange={e => setName(e.target.value)}
                                placeholder="e.g. Sharma Hardware Traders"
                                className={INPUT_CLS}
                                autoFocus
                            />
                        </div>
                        <div>
                            <label htmlFor="party-group" className={LABEL_CLS}>Under Group</label>
                            <select
                                id="party-group"
                                value={parentGroup}
                                onChange={e => handleGroupChange(e.target.value)}
                                className={INPUT_CLS}
                            >
                                {groupOptions.map(g => (
                                    <option key={g} value={g}>{g}</option>
                                ))}
                            </select>
                        </div>
                        <div>
                            <label htmlFor="party-alias" className={LABEL_CLS}>Alias (Optional)</label>
                            <input
                                id="party-alias"
                                type="text"
                                value={alias}
                                onChange={e => setAlias(e.target.value)}
                                placeholder="Short code or alias"
                                className={INPUT_CLS}
                            />
                        </div>
                        <div className="md:col-span-2">
                            <label htmlFor="party-mailing" className={LABEL_CLS}>Mailing Name</label>
                            <input
                                id="party-mailing"
                                type="text"
                                value={mailingName}
                                onChange={e => setMailingName(e.target.value)}
                                placeholder={name.trim() || 'Same as Party Name'}
                                className={INPUT_CLS}
                            />
                        </div>
                    </div>
                </div>

                {/* Statutory & Address */}
                <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-5 space-y-4">
                    <h2 className="text-xs font-black uppercase tracking-widest text-[var(--text-muted)]">
                        GST &amp; Address
                    </h2>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                        <div>
                            <label htmlFor="party-gst-type" className={LABEL_CLS}>Registration Type</label>
                            <select
                                id="party-gst-type"
                                value={gstRegType}
                                onChange={e => setGstRegType(e.target.value)}
                                className={INPUT_CLS}
                            >
                                {GST_REG_TYPES.map(r => (
                                    <option key={r} value={r}>{r}</option>
                                ))}
                            </select>
                        </div>
                        <div>
                            <label htmlFor="party-gstin" className={LABEL_CLS}>GSTIN / UIN</label>
                            <input
                                id="party-gstin"
                                type="text"
                                maxLength={15}
                                value={gstin}
                                onChange={e => handleGstinChange(e.target.value)}
                                placeholder="e.g. 08AABCS1234F1Z5"
                                className={`${INPUT_CLS} uppercase font-mono`}
                            />
                        </div>
                        <div>
                            <label htmlFor="party-pan" className={LABEL_CLS}>PAN / Income Tax No.</label>
                            <input
                                id="party-pan"
                                type="text"
                                maxLength={10}
                                value={pan}
                                onChange={e => setPan(e.target.value.toUpperCase())}
                                placeholder="10-digit PAN"
                                className={`${INPUT_CLS} uppercase font-mono`}
                            />
                        </div>
                        <div className="md:col-span-3">
                            <label htmlFor="party-address" className={LABEL_CLS}>Address (One line per row)</label>
                            <textarea
                                id="party-address"
                                rows={2}
                                value={address}
                                onChange={e => setAddress(e.target.value)}
                                placeholder={"Plot / Street Address\nCity / Industrial Area"}
                                className={INPUT_CLS}
                            />
                        </div>
                        <div>
                            <label htmlFor="party-state" className={LABEL_CLS}>State</label>
                            <input
                                id="party-state"
                                type="text"
                                value={state}
                                onChange={e => setState(e.target.value)}
                                placeholder="e.g. Rajasthan"
                                className={INPUT_CLS}
                            />
                        </div>
                        <div>
                            <label htmlFor="party-pincode" className={LABEL_CLS}>Pincode</label>
                            <input
                                id="party-pincode"
                                type="text"
                                value={pincode}
                                onChange={e => setPincode(e.target.value)}
                                placeholder="e.g. 302001"
                                className={INPUT_CLS}
                            />
                        </div>
                        <div>
                            <label htmlFor="party-country" className={LABEL_CLS}>Country</label>
                            <input
                                id="party-country"
                                type="text"
                                value={country}
                                onChange={e => setCountry(e.target.value)}
                                placeholder="India"
                                className={INPUT_CLS}
                            />
                        </div>
                    </div>
                </div>

                {/* Contact Details */}
                <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-5 space-y-4">
                    <h2 className="text-xs font-black uppercase tracking-widest text-[var(--text-muted)]">
                        Contact Details
                    </h2>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                        <div>
                            <label htmlFor="party-contact" className={LABEL_CLS}>Contact Person</label>
                            <input
                                id="party-contact"
                                type="text"
                                value={contactPerson}
                                onChange={e => setContactPerson(e.target.value)}
                                placeholder="Name"
                                className={INPUT_CLS}
                            />
                        </div>
                        <div>
                            <label htmlFor="party-phone" className={LABEL_CLS}>Mobile Phone</label>
                            <input
                                id="party-phone"
                                type="tel"
                                value={phone}
                                onChange={e => setPhone(e.target.value)}
                                placeholder="e.g. 9829012345"
                                className={INPUT_CLS}
                            />
                        </div>
                        <div>
                            <label htmlFor="party-landline" className={LABEL_CLS}>Landline</label>
                            <input
                                id="party-landline"
                                type="text"
                                value={landlinePhone}
                                onChange={e => setLandlinePhone(e.target.value)}
                                placeholder="0141-2771234"
                                className={INPUT_CLS}
                            />
                        </div>
                        <div>
                            <label htmlFor="party-email" className={LABEL_CLS}>Email</label>
                            <input
                                id="party-email"
                                type="email"
                                value={email}
                                onChange={e => setEmail(e.target.value)}
                                placeholder="accounts@party.com"
                                className={INPUT_CLS}
                            />
                        </div>
                        <div>
                            <label htmlFor="party-email-cc" className={LABEL_CLS}>Email CC</label>
                            <input
                                id="party-email-cc"
                                type="email"
                                value={emailCc}
                                onChange={e => setEmailCc(e.target.value)}
                                placeholder="billing@party.com"
                                className={INPUT_CLS}
                            />
                        </div>
                        <div>
                            <label htmlFor="party-website" className={LABEL_CLS}>Website</label>
                            <input
                                id="party-website"
                                type="url"
                                value={website}
                                onChange={e => setWebsite(e.target.value)}
                                placeholder="https://example.com"
                                className={INPUT_CLS}
                            />
                        </div>
                    </div>
                </div>

                {/* Credit, Opening Balance & Banking */}
                <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl overflow-hidden">
                    <button
                        type="button"
                        onClick={() => setShowAdvanced(v => !v)}
                        className="w-full px-5 py-4 flex items-center justify-between text-left hover:bg-[var(--surface-variant)]/50 transition-colors cursor-pointer"
                    >
                        <span className="text-xs font-black uppercase tracking-widest text-[var(--on-surface)]">
                            Credit, Opening Balance &amp; Bank Details (Optional)
                        </span>
                        {showAdvanced ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                    </button>
                    {showAdvanced && (
                        <div className="px-5 pb-5 pt-2 border-t border-[var(--border)]/60 space-y-4">
                            <label className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--on-surface)] cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={isBillwiseOn}
                                    onChange={e => setIsBillwiseOn(e.target.checked)}
                                />
                                Maintain balances bill-by-bill
                            </label>
                            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                                <div>
                                    <label htmlFor="party-credit-days" className={LABEL_CLS}>Credit Period (Days)</label>
                                    <input
                                        id="party-credit-days"
                                        type="number"
                                        min="0"
                                        value={creditPeriodDays}
                                        onChange={e => setCreditPeriodDays(e.target.value)}
                                        placeholder="30"
                                        className={INPUT_CLS}
                                    />
                                </div>
                                <div>
                                    <label htmlFor="party-credit-limit" className={LABEL_CLS}>Credit Limit (₹)</label>
                                    <input
                                        id="party-credit-limit"
                                        type="number"
                                        min="0"
                                        step="0.01"
                                        value={creditLimit}
                                        onChange={e => setCreditLimit(e.target.value)}
                                        placeholder="0"
                                        className={INPUT_CLS}
                                    />
                                </div>
                                <div>
                                    <label htmlFor="party-opening-bal" className={LABEL_CLS}>Opening Balance (₹)</label>
                                    <input
                                        id="party-opening-bal"
                                        type="number"
                                        min="0"
                                        step="0.01"
                                        value={openingBalance}
                                        onChange={e => setOpeningBalance(e.target.value)}
                                        placeholder="0.00"
                                        className={INPUT_CLS}
                                    />
                                </div>
                                <div>
                                    <label htmlFor="party-opening-type" className={LABEL_CLS}>Dr / Cr</label>
                                    <select
                                        id="party-opening-type"
                                        value={openingBalanceType}
                                        onChange={e => setOpeningBalanceType(e.target.value as 'Dr' | 'Cr')}
                                        className={INPUT_CLS}
                                    >
                                        <option value="Dr">Dr (Receivable / Asset)</option>
                                        <option value="Cr">Cr (Payable / Liability)</option>
                                    </select>
                                </div>
                            </div>
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                                <div>
                                    <label htmlFor="party-bank-name" className={LABEL_CLS}>Bank Name</label>
                                    <input
                                        id="party-bank-name"
                                        type="text"
                                        value={bankName}
                                        onChange={e => setBankName(e.target.value)}
                                        placeholder="e.g. HDFC Bank"
                                        className={INPUT_CLS}
                                    />
                                </div>
                                <div>
                                    <label htmlFor="party-bank-ac" className={LABEL_CLS}>Account Number</label>
                                    <input
                                        id="party-bank-ac"
                                        type="text"
                                        value={bankAccountNumber}
                                        onChange={e => setBankAccountNumber(e.target.value)}
                                        placeholder="Account number"
                                        className={INPUT_CLS}
                                    />
                                </div>
                                <div>
                                    <label htmlFor="party-bank-ifsc" className={LABEL_CLS}>IFSC Code</label>
                                    <input
                                        id="party-bank-ifsc"
                                        type="text"
                                        value={bankIfsc}
                                        onChange={e => setBankIfsc(e.target.value.toUpperCase())}
                                        placeholder="e.g. HDFC0000123"
                                        className={`${INPUT_CLS} uppercase font-mono`}
                                    />
                                </div>
                                <div>
                                    <label htmlFor="party-bank-branch" className={LABEL_CLS}>Bank Branch</label>
                                    <input
                                        id="party-bank-branch"
                                        type="text"
                                        value={bankBranch}
                                        onChange={e => setBankBranch(e.target.value)}
                                        placeholder="Branch"
                                        className={INPUT_CLS}
                                    />
                                </div>
                                <div className="md:col-span-2">
                                    <label htmlFor="party-bank-fav" className={LABEL_CLS}>Account Favouring</label>
                                    <input
                                        id="party-bank-fav"
                                        type="text"
                                        value={bankFavouring}
                                        onChange={e => setBankFavouring(e.target.value)}
                                        placeholder="Beneficiary name"
                                        className={INPUT_CLS}
                                    />
                                </div>
                            </div>
                            <div>
                                <label htmlFor="party-notes" className={LABEL_CLS}>Notes</label>
                                <textarea
                                    id="party-notes"
                                    rows={2}
                                    value={notes}
                                    onChange={e => setNotes(e.target.value)}
                                    placeholder="Additional notes..."
                                    className={INPUT_CLS}
                                />
                            </div>
                        </div>
                    )}
                </div>
            </div>

            {/* Sticky Bottom Bar */}
            <div className="entry-save sticky bottom-0 z-40 mt-6 p-4 bg-gradient-to-t from-[var(--background)] via-[var(--background)] to-transparent">
                <div className="max-w-4xl mx-auto flex items-center gap-3">
                    <button
                        type="button"
                        disabled={saving} onClick={onBack || (() => navigate(-1))}
                        className="flex-1 h-12 bg-[var(--surface-variant)] text-[var(--on-surface)] rounded-2xl border border-[var(--border)] font-bold uppercase tracking-wider text-xs cursor-pointer"
                    >
                        Cancel
                    </button>
                    <button
                        type="button"
                        onClick={handleSave}
                        disabled={saving || !name.trim()}
                        className="flex-[2] h-12 bg-gradient-to-r from-[var(--primary)] to-[var(--secondary)] text-white rounded-2xl shadow-lg font-bold uppercase tracking-wider text-xs flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                    >
                        {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
                        <span>{saving ? 'Saving...' : onQueued ? 'Save & use in invoice' : 'Create Party in Tally'}</span>
                    </button>
                </div>
            </div>
        </div>
    );
}
