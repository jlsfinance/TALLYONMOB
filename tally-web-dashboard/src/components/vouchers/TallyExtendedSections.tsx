import { useState, useEffect } from 'react';
import {
    Building2, Truck, ClipboardList, FileCheck2, ShieldCheck,
    Landmark, Receipt, Layers, ChevronDown, ChevronRight, Plus, X, Copy
} from 'lucide-react';
import { SALE_EWAY_DEFAULTS, SECTION_FIELD_GROUPS, countFilledInGroup } from '@/lib/voucherExtendedFields.mjs';

interface Props {
    hide?: (key:string) => boolean;
    voucherType: string;
    values: Record<string, any>;
    onChange: (patch: Record<string, any>) => void;
    invoiceOnly?: boolean;
    invoiceEdit?: boolean;
    separateContacts?: boolean;
    partyDefaults?: {
        name?: string;
        address?: string;
        gstin?: string;
        state?: string;
        pincode?: string;
        country?: string;
    };
    ledgerOptions?: string[];
}

const INPUT_CLS =
    'mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--surface-variant)] px-3 py-2 text-xs sm:text-sm text-[var(--on-surface)] placeholder:text-[var(--text-muted)] focus:border-[var(--primary)] focus:outline-none';
const LABEL_CLS = 'block text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]';

const BILL_TYPES = ['New Ref', 'Agst Ref', 'Advance', 'On Account'];
const BANK_TX_TYPES = ['Inter Bank Transfer', 'e-Fund Transfer', 'Cheque', 'Cheque/DD', 'ATM', 'Card', 'Others'];
const GST_REG_TYPES = ['Regular', 'Composition', 'Unregistered/Consumer', 'Overseas', 'SEZ', 'Deemed Export'];

const TRANSPORT_MODES = ['1 - Road', '2 - Rail', '3 - Air', '4 - Ship'];
const VEHICLE_TYPES = ['R - Regular', 'O - Over Dimensional Cargo'];

function EwaySelect({ name, label, value, options, onChange }: {
    name: string; label: string; value?: string; options: string[];
    onChange: (key: string, value: string) => void;
}) {
    return (
        <select name={name} aria-label={label} className={INPUT_CLS} value={value || ''}
            onChange={e => onChange(name, e.target.value)}>
            <option value="">Select {label.replace('EWB ', '')}</option>
            {value && !options.includes(value) && <option value={value}>{value}</option>}
            {options.map(option => <option key={option} value={option}>{option}</option>)}
        </select>
    );
}

export function TallyExtendedSections({ hide = () => false, invoiceOnly, invoiceEdit = false, voucherType, values, onChange, separateContacts, partyDefaults, ledgerOptions = [] }: Props) {
    const registration = <label hidden={hide('gst_registration_type')} className={LABEL_CLS}>GST Registration Type
                        <select aria-label="GST Registration Type" value={values.gst_registration_type || ''} onChange={e => onChange({gst_registration_type:e.target.value})} className={INPUT_CLS}>
                            <option value="">Default (Regular)</option>
                            {GST_REG_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
                        </select>
                    </label>;
    const isItemVoucher = ['Sales', 'Purchase', 'Credit Note', 'Debit Note'].includes(voucherType);
    const isMoneyVoucher = ['Receipt', 'Payment'].includes(voucherType);
    const isContra = voucherType === 'Contra';
    const isJournal = voucherType === 'Journal';

    const setField = (key: string, val: any) => onChange({ [key]: val });

    const counts = {
        party: countFilledInGroup(values, SECTION_FIELD_GROUPS.party),
        consignee: countFilledInGroup(values, SECTION_FIELD_GROUPS.consignee),
        dispatch: countFilledInGroup(values, SECTION_FIELD_GROUPS.dispatch),
        order: countFilledInGroup(values, SECTION_FIELD_GROUPS.order),
        einvoice: countFilledInGroup(values, SECTION_FIELD_GROUPS.einvoice),
        eway: countFilledInGroup(values, SECTION_FIELD_GROUPS.eway),
        statutory: countFilledInGroup(values, SECTION_FIELD_GROUPS.statutory),
        bills: Array.isArray(values.bill_allocations) ? values.bill_allocations.length : 0,
        banks: Array.isArray(values.bank_allocations) ? values.bank_allocations.length : 0,
        costCentres: Array.isArray(values.cost_centre_allocations) ? values.cost_centre_allocations.length : 0,
    };

    const [openSections, setOpenSections] = useState<Record<string, boolean>>(() => invoiceEdit ? Object.fromEntries(Object.keys(counts).map(k => [k,true])) : {});
    const [allExpanded, setAllExpanded] = useState(invoiceEdit);

    // Auto-open sections that already contain populated data (e.g. when hydrating an existing Tally voucher).
    useEffect(() => {
        setOpenSections((prev) => ({
            ...prev,
            party: prev.party ?? counts.party > 0,
            consignee: prev.consignee ?? counts.consignee > 0,
            dispatch: prev.dispatch ?? counts.dispatch > 0,
            order: prev.order ?? counts.order > 0,
            einvoice: prev.einvoice ?? counts.einvoice > 0,
            eway: prev.eway ?? counts.eway > 0,
            statutory: prev.statutory ?? counts.statutory > 0,
            bills: prev.bills ?? counts.bills > 0,
            banks: prev.banks ?? counts.banks > 0,
            costCentres: prev.costCentres ?? counts.costCentres > 0,
        }));
    }, [
        counts.party > 0, counts.consignee > 0, counts.dispatch > 0,
        counts.order > 0, counts.einvoice > 0, counts.eway > 0, counts.statutory > 0,
        counts.bills > 0, counts.banks > 0, counts.costCentres > 0,
    ]);

    const toggle = (key: string) => setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));

    const handleToggleAll = () => {
        const next = !allExpanded;
        setAllExpanded(next);
        setOpenSections({
            party: next || counts.party > 0,
            consignee: next || counts.consignee > 0,
            dispatch: next || counts.dispatch > 0,
            order: next || counts.order > 0,
            einvoice: next || counts.einvoice > 0,
            eway: next || counts.eway > 0,
            statutory: next || counts.statutory > 0,
            bills: next || counts.bills > 0,
            banks: next || counts.banks > 0,
            costCentres: next || counts.costCentres > 0,
        });
    };

    const billRows: any[] = Array.isArray(values.bill_allocations) ? values.bill_allocations : [];
    const bankRows: any[] = Array.isArray(values.bank_allocations) ? values.bank_allocations : [];
    const ccRows: any[] = Array.isArray(values.cost_centre_allocations) ? values.cost_centre_allocations : [];

    const sectionFields:Record<string,string[]> = {
        ...SECTION_FIELD_GROUPS, bills:['bill_allocations'], costCentres:['cost_centre_allocations'],
    };
    const renderSection = (key: string, title: string, Icon: any, count: number, body: React.ReactNode, headerExtra?: React.ReactNode) => {
        const keys = sectionFields[key];
        if (keys?.every(hide)) return null;
        const isOpen = Boolean(openSections[key]);
        return (
            <div key={key} className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] overflow-hidden">
                <div className="flex items-center justify-between gap-2 px-4 py-3">
                    <button
                        type="button"
                        aria-expanded={isOpen}
                        onClick={() => toggle(key)}
                        className="flex flex-1 items-center gap-2.5 text-left min-w-0 cursor-pointer"
                    >
                        {isOpen ? <ChevronDown size={16} className="text-[var(--primary)] shrink-0" /> : <ChevronRight size={16} className="text-[var(--text-muted)] shrink-0" />}
                        <Icon size={15} className="text-[var(--primary)] shrink-0" />
                        <span className="text-xs sm:text-sm font-bold text-[var(--on-surface)] truncate">{title}</span>
                        <span className={`ml-auto px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                            count > 0
                                ? 'bg-[var(--primary)]/15 text-[var(--primary)]'
                                : 'bg-[var(--surface-variant)] text-[var(--text-muted)]'
                        }`}>
                            {count > 0 ? `${count} filled` : 'Optional'}
                        </span>
                    </button>
                    {headerExtra}
                </div>
                {isOpen && (
                    <div className="border-t border-[var(--border)] p-4 space-y-3">
                        {body}
                    </div>
                )}
            </div>
        );
    };

    const invoiceSections = (
        <>
            {isItemVoucher && renderSection(
                'eway',
                'E-Way Bill & Transport Details',
                FileCheck2,
                counts.eway,
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    <label hidden={hide('eway_bill_number')} className={LABEL_CLS}>e-Way Bill No.
                        <input name="eway_bill_number" type="text" aria-label="E-Way Bill Number" value={values.eway_bill_number || ''} onChange={e => setField('eway_bill_number', e.target.value)} className={INPUT_CLS} />
                    </label>
                    <label hidden={hide('eway_bill_date')} className={LABEL_CLS}>e-Way Bill Date
                        <input name="eway_bill_date" type="date" aria-label="E-Way Bill Date" value={values.eway_bill_date || ''} onChange={e => setField('eway_bill_date', e.target.value)} className={INPUT_CLS} />
                    </label>
                    <label hidden={hide('eway_doc_type')} className={LABEL_CLS}>Document Type
                        {voucherType === 'Sales' && !invoiceEdit ? (
                            <input name="eway_doc_type" aria-label="EWB Document Type" readOnly
                                value={values.eway_doc_type || SALE_EWAY_DEFAULTS.eway_doc_type} className={INPUT_CLS} />
                        ) : (
                            <input name="eway_doc_type" type="text" aria-label="EWB Document Type" value={values.eway_doc_type || ''} onChange={e => setField('eway_doc_type', e.target.value)} placeholder="Tax Invoice" className={INPUT_CLS} />
                        )}
                    </label>
                    <label hidden={hide('eway_sub_type')} className={LABEL_CLS}>Sub Type
                        {voucherType === 'Sales' && !invoiceEdit ? (
                            <input name="eway_sub_type" aria-label="EWB Sub Type" readOnly
                                value={values.eway_sub_type || SALE_EWAY_DEFAULTS.eway_sub_type} className={INPUT_CLS} />
                        ) : (
                            <input name="eway_sub_type" type="text" aria-label="EWB Sub Type" value={values.eway_sub_type || ''} onChange={e => setField('eway_sub_type', e.target.value)} placeholder="Supply" className={INPUT_CLS} />
                        )}
                    </label>
                    <label hidden={hide('eway_distance_km')} className={LABEL_CLS}>Distance (km)
                        <input name="eway_distance_km" type="text" aria-label="EWB Distance" value={values.eway_distance_km || ''} onChange={e => setField('eway_distance_km', e.target.value)} className={INPUT_CLS} />
                    </label>
                    <label hidden={hide('eway_transport_mode')} className={LABEL_CLS}>Transport Mode
                        <EwaySelect name="eway_transport_mode" label="EWB Transport Mode" value={values.eway_transport_mode}
                            options={TRANSPORT_MODES} onChange={setField} />
                    </label>
                    <label hidden={hide('eway_transporter_name')} className={LABEL_CLS}>Transporter Name
                        <input name="eway_transporter_name" type="text" aria-label="EWB Transporter Name" value={values.eway_transporter_name || ''} onChange={e => setField('eway_transporter_name', e.target.value)} className={INPUT_CLS} />
                    </label>
                    <label hidden={hide('eway_transporter_id')} className={LABEL_CLS}>Transporter ID / GSTIN
                        <input name="eway_transporter_id" type="text" aria-label="EWB Transporter ID" value={values.eway_transporter_id || ''} onChange={e => setField('eway_transporter_id', e.target.value.toUpperCase())} className={`${INPUT_CLS} uppercase`} />
                    </label>
                    <label hidden={hide('eway_doc_no')} className={LABEL_CLS}>Transporter Doc No.
                        <input name="eway_doc_no" type="text" aria-label="EWB Doc No." value={values.eway_doc_no || ''} onChange={e => setField('eway_doc_no', e.target.value)} className={INPUT_CLS} />
                    </label>
                    <label hidden={hide('eway_doc_date')} className={LABEL_CLS}>Transport Document Date
                        <input name="eway_doc_date" type="date" aria-label="EWB Document Date" value={values.eway_doc_date || ''} onChange={e => setField('eway_doc_date', e.target.value)} className={INPUT_CLS} />
                    </label>
                    <label hidden={hide('eway_vehicle_number')} className={LABEL_CLS}>Vehicle Number
                        <input name="eway_vehicle_number" type="text" aria-label="EWB Vehicle Number" value={values.eway_vehicle_number || ''} onChange={e => setField('eway_vehicle_number', e.target.value.toUpperCase())} className={`${INPUT_CLS} uppercase`} />
                    </label>
                    <label hidden={hide('eway_vehicle_type')} className={LABEL_CLS}>Vehicle Type
                        <EwaySelect name="eway_vehicle_type" label="EWB Vehicle Type" value={values.eway_vehicle_type}
                            options={VEHICLE_TYPES} onChange={setField} />
                    </label>
                    <label hidden={hide('eway_consignor_place')} className={LABEL_CLS}>Consignor Place
                        <input name="eway_consignor_place" type="text" aria-label="EWB Consignor Place" value={values.eway_consignor_place || ''} onChange={e => setField('eway_consignor_place', e.target.value)} className={INPUT_CLS} />
                    </label>
                    <label hidden={hide('eway_consignor_pincode')} className={LABEL_CLS}>Consignor Pincode
                        <input name="eway_consignor_pincode" type="text" aria-label="EWB Consignor Pincode" value={values.eway_consignor_pincode || ''} onChange={e => setField('eway_consignor_pincode', e.target.value)} className={INPUT_CLS} />
                    </label>
                    <label hidden={hide('eway_consignee_place')} className={LABEL_CLS}>Consignee Place
                        <input name="eway_consignee_place" type="text" aria-label="EWB Consignee Place" value={values.eway_consignee_place || ''} onChange={e => setField('eway_consignee_place', e.target.value)} className={INPUT_CLS} />
                    </label>
                    <label hidden={hide('eway_consignee_pincode')} className={LABEL_CLS}>Consignee Pincode
                        <input name="eway_consignee_pincode" type="text" aria-label="EWB Consignee Pincode" value={values.eway_consignee_pincode || ''} onChange={e => setField('eway_consignee_pincode', e.target.value)} className={INPUT_CLS} />
                    </label>
                </div>
            )}

            {isItemVoucher && renderSection(
                'einvoice',
                'e-Invoice Details',
                FileCheck2,
                counts.einvoice,
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <label hidden={hide('irn')} className={LABEL_CLS}>e-Invoice IRN
                        <input name="irn" type="text" aria-label="e-Invoice IRN" value={values.irn || ''} onChange={e => setField('irn', e.target.value)} className={`${INPUT_CLS} font-mono`} />
                    </label>
                    <label hidden={hide('irn_ack_no')} className={LABEL_CLS}>IRN Ack No.
                        <input name="irn_ack_no" type="text" aria-label="IRN Ack No." value={values.irn_ack_no || ''} onChange={e => setField('irn_ack_no', e.target.value)} className={INPUT_CLS} />
                    </label>
                    <label hidden={hide('irn_ack_date')} className={LABEL_CLS}>IRN Ack Date
                        <input name="irn_ack_date" type="date" aria-label="IRN Ack Date" value={values.irn_ack_date || ''} onChange={e => setField('irn_ack_date', e.target.value)} className={INPUT_CLS} />
                    </label>
                </div>
            )}
        </>
    );

    if (invoiceOnly && [...sectionFields.eway,...sectionFields.einvoice].every(hide)) return null;
    if (isItemVoucher && !invoiceOnly && Object.entries(sectionFields).every(([key,fields]) =>
        separateContacts && (key==='party'||key==='consignee')
            ? key==='consignee' || hide('gst_registration_type') : fields.every(hide))) return null;
    if (invoiceOnly) return <section className="space-y-3" aria-label="Invoice documents">{invoiceSections}</section>;

    return (
        <section className="space-y-3" aria-label="Tally Extended Columns">
            <div className="flex items-center justify-between gap-2 px-1">
                <div>
                    <h2 className="text-xs font-black uppercase tracking-widest text-[var(--text-muted)]">Tally Extended Columns</h2>
                    <p className="text-[11px] text-[var(--text-muted)]">Party, Consignee, Dispatch, Order, E-Way Bill, GST Statutory &amp; Allocations</p>
                </div>
                <button
                    type="button"
                    onClick={handleToggleAll}
                    className="px-3 py-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-variant)] text-[11px] font-bold text-[var(--primary)] transition-colors cursor-pointer shrink-0"
                >
                    {allExpanded ? 'Collapse empty' : 'Expand all columns'}
                </button>
            </div>

            {separateContacts && registration}
            {isItemVoucher && !separateContacts && renderSection(
                'party',
                'Party & Billing Details (Bill To)',
                Building2,
                counts.party,
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    <label hidden={hide('party_mailing_name')} className={LABEL_CLS}>Mailing Name
                        <input type="text" aria-label="Party Mailing Name" value={values.party_mailing_name || ''} onChange={e => setField('party_mailing_name', e.target.value)} placeholder="Legal / mailing name" className={INPUT_CLS} />
                    </label>
                    <label hidden={hide('party_gstin')} className={LABEL_CLS}>Party GSTIN
                        <input type="text" aria-label="Party GSTIN" value={values.party_gstin || ''} onChange={e => setField('party_gstin', e.target.value.toUpperCase())} placeholder="15-digit GSTIN" className={`${INPUT_CLS} uppercase`} />
                    </label>
                    {registration}
                    <label hidden={hide('party_state')} className={LABEL_CLS}>Party State
                        <input type="text" aria-label="Party State" value={values.party_state || ''} onChange={e => setField('party_state', e.target.value)} placeholder="e.g. Rajasthan" className={INPUT_CLS} />
                    </label>
                    <label hidden={hide('place_of_supply')} className={LABEL_CLS}>Place of Supply
                        <input type="text" aria-label="Place of Supply" value={values.place_of_supply || ''} onChange={e => onChange({ place_of_supply: e.target.value, party_state: values.party_state || e.target.value })} placeholder="State name" className={INPUT_CLS} />
                    </label>
                    <label hidden={hide('party_pincode')} className={LABEL_CLS}>Pincode
                        <input type="text" aria-label="Party Pincode" value={values.party_pincode || ''} onChange={e => setField('party_pincode', e.target.value)} placeholder="e.g. 302022" className={INPUT_CLS} />
                    </label>
                    <label hidden={hide('party_country')} className={LABEL_CLS}>Country
                        <input type="text" aria-label="Party Country" value={values.party_country || ''} onChange={e => setField('party_country', e.target.value)} placeholder="India" className={INPUT_CLS} />
                    </label>
                    <label hidden={hide('party_address')} className={`${LABEL_CLS} sm:col-span-2`}>Billing Address
                        <textarea aria-label="Billing Address" rows={2} value={values.party_address || ''} onChange={e => setField('party_address', e.target.value)} placeholder="Multi-line billing address" className={`${INPUT_CLS} resize-y`} />
                    </label>
                </div>
            )}

            {isItemVoucher && !separateContacts && renderSection(
                'consignee',
                'Consignee Details (Ship To)',
                Building2,
                counts.consignee,
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    <label hidden={hide('consignee_name')} className={LABEL_CLS}>Consignee Name
                        <input type="text" aria-label="Consignee Name" value={values.consignee_name || ''} onChange={e => setField('consignee_name', e.target.value)} placeholder="Recipient / warehouse" className={INPUT_CLS} />
                    </label>
                    <label hidden={hide('consignee_gstin')} className={LABEL_CLS}>Consignee GSTIN
                        <input type="text" aria-label="Consignee GSTIN" value={values.consignee_gstin || ''} onChange={e => setField('consignee_gstin', e.target.value.toUpperCase())} placeholder="15-digit GSTIN" className={`${INPUT_CLS} uppercase`} />
                    </label>
                    <label hidden={hide('consignee_state')} className={LABEL_CLS}>Consignee State
                        <input type="text" aria-label="Consignee State" value={values.consignee_state || ''} onChange={e => setField('consignee_state', e.target.value)} placeholder="State name" className={INPUT_CLS} />
                    </label>
                    <label hidden={hide('consignee_pincode')} className={LABEL_CLS}>Consignee Pincode
                        <input type="text" aria-label="Consignee Pincode" value={values.consignee_pincode || ''} onChange={e => setField('consignee_pincode', e.target.value)} placeholder="Pincode" className={INPUT_CLS} />
                    </label>
                    <label hidden={hide('consignee_country')} className={LABEL_CLS}>Consignee Country
                        <input type="text" aria-label="Consignee Country" value={values.consignee_country || ''} onChange={e => setField('consignee_country', e.target.value)} placeholder="India" className={INPUT_CLS} />
                    </label>
                    <label hidden={hide('consignee_address')} className={`${LABEL_CLS} sm:col-span-2 lg:col-span-3`}>Shipping Address
                        <textarea aria-label="Consignee Address" rows={2} value={values.consignee_address || ''} onChange={e => setField('consignee_address', e.target.value)} placeholder="Ship-to address" className={`${INPUT_CLS} resize-y`} />
                    </label>
                </div>,
                <button
                    type="button"
                    onClick={() => onChange({
                        consignee_name: values.party_mailing_name || partyDefaults?.name || '',
                        consignee_gstin: values.party_gstin || partyDefaults?.gstin || '',
                        consignee_state: values.party_state || values.place_of_supply || partyDefaults?.state || '',
                        consignee_pincode: values.party_pincode || partyDefaults?.pincode || '',
                        consignee_country: values.party_country || partyDefaults?.country || 'India',
                        consignee_address: values.party_address || partyDefaults?.address || '',
                    })}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--border)] bg-[var(--surface-variant)] text-[10px] font-bold text-[var(--primary)] hover:bg-[var(--surface-active)] shrink-0 cursor-pointer"
                >
                    <Copy size={11} /> Same as Billing
                </button>
            )}

            {isItemVoucher && renderSection(
                'dispatch',
                'Dispatch & Transport Details',
                Truck,
                counts.dispatch,
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    <label hidden={hide('delivery_note')} className={LABEL_CLS}>Delivery Note No.
                        <input type="text" aria-label="Delivery Note No." value={values.delivery_note || ''} onChange={e => setField('delivery_note', e.target.value)} className={INPUT_CLS} />
                    </label>
                    <label hidden={hide('delivery_note_date')} className={LABEL_CLS}>Delivery Note Date
                        <input type="date" aria-label="Delivery Note Date" value={values.delivery_note_date || ''} onChange={e => setField('delivery_note_date', e.target.value)} className={INPUT_CLS} />
                    </label>
                    <label hidden={hide('dispatch_doc_no')} className={LABEL_CLS}>Dispatch Doc No.
                        <input type="text" aria-label="Dispatch Doc No." value={values.dispatch_doc_no || ''} onChange={e => setField('dispatch_doc_no', e.target.value)} className={INPUT_CLS} />
                    </label>
                    <label hidden={hide('dispatch_through')} className={LABEL_CLS}>Dispatched Through
                        <input type="text" aria-label="Dispatched Through" value={values.dispatch_through || ''} onChange={e => setField('dispatch_through', e.target.value)} className={INPUT_CLS} />
                    </label>
                    <label hidden={hide('destination')} className={LABEL_CLS}>Destination
                        <input type="text" aria-label="Destination" value={values.destination || ''} onChange={e => setField('destination', e.target.value)} className={INPUT_CLS} />
                    </label>
                    <label hidden={hide('carrier_name')} className={LABEL_CLS}>Carrier Name / Agent
                        <input type="text" aria-label="Carrier Name" value={values.carrier_name || ''} onChange={e => setField('carrier_name', e.target.value)} className={INPUT_CLS} />
                    </label>
                    <label hidden={hide('lr_number')} className={LABEL_CLS}>Bill of Lading / LR-RR No.
                        <input type="text" aria-label="LR Number" value={values.lr_number || ''} onChange={e => setField('lr_number', e.target.value)} className={INPUT_CLS} />
                    </label>
                    <label hidden={hide('lr_date')} className={LABEL_CLS}>LR / Bill of Lading Date
                        <input type="date" aria-label="LR Date" value={values.lr_date || ''} onChange={e => setField('lr_date', e.target.value)} className={INPUT_CLS} />
                    </label>
                    <label hidden={hide('vehicle_number')} className={LABEL_CLS}>Motor Vehicle No.
                        <input type="text" aria-label="Vehicle Number" value={values.vehicle_number || ''} onChange={e => setField('vehicle_number', e.target.value.toUpperCase())} className={`${INPUT_CLS} uppercase`} />
                    </label>
                    <label hidden={hide('dispatch_from_name')} className={LABEL_CLS}>Dispatch From Name
                        <input type="text" aria-label="Dispatch From Name" value={values.dispatch_from_name || ''} onChange={e => setField('dispatch_from_name', e.target.value)} className={INPUT_CLS} />
                    </label>
                    <label hidden={hide('dispatch_from_place')} className={LABEL_CLS}>Dispatch From Place
                        <input type="text" aria-label="Dispatch From Place" value={values.dispatch_from_place || ''} onChange={e => setField('dispatch_from_place', e.target.value)} className={INPUT_CLS} />
                    </label>
                    <label hidden={hide('dispatch_from_state')} className={LABEL_CLS}>Dispatch From State
                        <input type="text" aria-label="Dispatch From State" value={values.dispatch_from_state || ''} onChange={e => setField('dispatch_from_state', e.target.value)} className={INPUT_CLS} />
                    </label>
                    <label hidden={hide('dispatch_from_pincode')} className={LABEL_CLS}>Dispatch From Pincode
                        <input type="text" aria-label="Dispatch From Pincode" value={values.dispatch_from_pincode || ''} onChange={e => setField('dispatch_from_pincode', e.target.value)} className={INPUT_CLS} />
                    </label>
                    <label hidden={hide('bill_to_place')} className={LABEL_CLS}>Bill To Place
                        <input type="text" aria-label="Bill To Place" value={values.bill_to_place || ''} onChange={e => setField('bill_to_place', e.target.value)} className={INPUT_CLS} />
                    </label>
                    <label hidden={hide('ship_to_place')} className={LABEL_CLS}>Ship To Place
                        <input type="text" aria-label="Ship To Place" value={values.ship_to_place || ''} onChange={e => setField('ship_to_place', e.target.value)} className={INPUT_CLS} />
                    </label>
                </div>
            )}

            {isItemVoucher && renderSection(
                'order',
                'Order & Terms of Delivery',
                ClipboardList,
                counts.order,
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    <label hidden={hide('buyers_order_number')} className={LABEL_CLS}>Buyer&apos;s Order No.
                        <input type="text" aria-label="Buyer Order Number" value={values.buyers_order_number || ''} onChange={e => setField('buyers_order_number', e.target.value)} className={INPUT_CLS} />
                    </label>
                    <label hidden={hide('buyers_order_date')} className={LABEL_CLS}>Order Date
                        <input type="date" aria-label="Buyer Order Date" value={values.buyers_order_date || ''} onChange={e => setField('buyers_order_date', e.target.value)} className={INPUT_CLS} />
                    </label>
                    <label hidden={hide('payment_terms')} className={LABEL_CLS}>Mode / Terms of Payment
                        <input type="text" aria-label="Payment Terms" value={values.payment_terms || ''} onChange={e => setField('payment_terms', e.target.value)} placeholder="e.g. 30 Days" className={INPUT_CLS} />
                    </label>
                    <label hidden={hide('other_references')} className={LABEL_CLS}>Other References
                        <input type="text" aria-label="Other References" value={values.other_references || ''} onChange={e => setField('other_references', e.target.value)} className={INPUT_CLS} />
                    </label>
                    <label hidden={hide('terms_of_delivery')} className={`${LABEL_CLS} sm:col-span-2`}>Terms of Delivery
                        <input type="text" aria-label="Terms of Delivery" value={values.terms_of_delivery || ''} onChange={e => setField('terms_of_delivery', e.target.value)} placeholder="Separate multiple terms with ;" className={INPUT_CLS} />
                    </label>
                </div>
            )}

            {invoiceSections}

            {isItemVoucher && renderSection(
                'statutory',
                'GST Statutory, Origin & Export',
                ShieldCheck,
                counts.statutory,
                <div className="space-y-3">
                    <div className="flex flex-wrap gap-4">
                        <label hidden={hide('is_reverse_charge')} className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--on-surface)] cursor-pointer">
                            <input type="checkbox" checked={Boolean(values.is_reverse_charge)} onChange={e => setField('is_reverse_charge', e.target.checked)} />
                            Reverse Charge Applicable (RCM)
                        </label>
                        <label hidden={hide('is_ecommerce_supply')} className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--on-surface)] cursor-pointer">
                            <input type="checkbox" checked={Boolean(values.is_ecommerce_supply)} onChange={e => setField('is_ecommerce_supply', e.target.checked)} />
                            E-Commerce Supply
                        </label>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                        <label hidden={hide('original_invoice_number')} className={LABEL_CLS}>Original Invoice No.
                            <input type="text" aria-label="Original Invoice Number" value={values.original_invoice_number || ''} onChange={e => setField('original_invoice_number', e.target.value)} className={INPUT_CLS} />
                        </label>
                        <label hidden={hide('original_invoice_date')} className={LABEL_CLS}>Original Invoice Date
                            <input type="date" aria-label="Original Invoice Date" value={values.original_invoice_date || ''} onChange={e => setField('original_invoice_date', e.target.value)} className={INPUT_CLS} />
                        </label>
                        <label hidden={hide('gst_nature_of_return')} className={LABEL_CLS}>Reason / Nature of Return
                            <input type="text" aria-label="GST Nature of Return" value={values.gst_nature_of_return || ''} onChange={e => setField('gst_nature_of_return', e.target.value)} placeholder="e.g. 01-Sales Return" className={INPUT_CLS} />
                        </label>
                        <label hidden={hide('gst_supply_type')} className={LABEL_CLS}>GST Supply Type
                            <input type="text" aria-label="GST Supply Type" value={values.gst_supply_type || ''} onChange={e => setField('gst_supply_type', e.target.value)} className={INPUT_CLS} />
                        </label>
                        <label hidden={hide('ecommerce_gstin')} className={LABEL_CLS}>E-Commerce GSTIN
                            <input type="text" aria-label="E-Commerce GSTIN" value={values.ecommerce_gstin || ''} onChange={e => setField('ecommerce_gstin', e.target.value.toUpperCase())} className={`${INPUT_CLS} uppercase`} />
                        </label>
                        <label hidden={hide('shipping_bill_no')} className={LABEL_CLS}>Shipping Bill No.
                            <input type="text" aria-label="Shipping Bill No." value={values.shipping_bill_no || ''} onChange={e => setField('shipping_bill_no', e.target.value)} className={INPUT_CLS} />
                        </label>
                        <label hidden={hide('shipping_bill_date')} className={LABEL_CLS}>Shipping Bill Date
                            <input type="date" aria-label="Shipping Bill Date" value={values.shipping_bill_date || ''} onChange={e => setField('shipping_bill_date', e.target.value)} className={INPUT_CLS} />
                        </label>
                        <label hidden={hide('port_code')} className={LABEL_CLS}>Port Code
                            <input type="text" aria-label="Port Code" value={values.port_code || ''} onChange={e => setField('port_code', e.target.value)} className={INPUT_CLS} />
                        </label>
                        <label hidden={hide('lut_number')} className={LABEL_CLS}>LUT Number
                            <input type="text" aria-label="LUT Number" value={values.lut_number || ''} onChange={e => setField('lut_number', e.target.value)} className={INPUT_CLS} />
                        </label>
                        <label hidden={hide('lut_date')} className={LABEL_CLS}>LUT Issue Date
                            <input type="date" aria-label="LUT Date" value={values.lut_date || ''} onChange={e => setField('lut_date', e.target.value)} className={INPUT_CLS} />
                        </label>
                        <label hidden={hide('lut_expiry_date')} className={LABEL_CLS}>LUT Expiry Date
                            <input type="date" aria-label="LUT Expiry Date" value={values.lut_expiry_date || ''} onChange={e => setField('lut_expiry_date', e.target.value)} className={INPUT_CLS} />
                        </label>
                        <label hidden={hide('bond_number')} className={LABEL_CLS}>Bond Number
                            <input type="text" aria-label="Bond Number" value={values.bond_number || ''} onChange={e => setField('bond_number', e.target.value)} className={INPUT_CLS} />
                        </label>
                        <label hidden={hide('bill_of_entry_no')} className={LABEL_CLS}>Bill of Entry No.
                            <input type="text" aria-label="Bill of Entry No." value={values.bill_of_entry_no || ''} onChange={e => setField('bill_of_entry_no', e.target.value)} className={INPUT_CLS} />
                        </label>
                        <label hidden={hide('bill_of_entry_date')} className={LABEL_CLS}>Bill of Entry Date
                            <input type="date" aria-label="Bill of Entry Date" value={values.bill_of_entry_date || ''} onChange={e => setField('bill_of_entry_date', e.target.value)} className={INPUT_CLS} />
                        </label>
                    </div>
                </div>
            )}

            {(isMoneyVoucher || isContra) && renderSection(
                'banks',
                'Bank / Instrument Allocations',
                Landmark,
                counts.banks,
                <div className="space-y-3">
                    {bankRows.map((row, idx) => (
                        <div key={idx} className="rounded-xl border border-[var(--border)] bg-[var(--surface-variant)]/40 p-3 space-y-2">
                            <div className="flex items-center justify-between">
                                <span className="text-xs font-bold text-[var(--on-surface)]">Instrument #{idx + 1}</span>
                                <button type="button" aria-label={`Remove bank allocation ${idx + 1}`} onClick={() => setField('bank_allocations', bankRows.filter((_, i) => i !== idx))} className="text-red-500 hover:text-red-400 p-1 cursor-pointer">
                                    <X size={14} />
                                </button>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                                <label className={LABEL_CLS}>Transaction Type
                                    <select value={row.transaction_type || 'Inter Bank Transfer'} onChange={e => setField('bank_allocations', bankRows.map((r, i) => i === idx ? { ...r, transaction_type: e.target.value } : r))} className={INPUT_CLS}>
                                        {BANK_TX_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
                                    </select>
                                </label>
                                <label className={LABEL_CLS}>Instrument / UTR No.
                                    <input type="text" value={row.instrument_number || ''} onChange={e => setField('bank_allocations', bankRows.map((r, i) => i === idx ? { ...r, instrument_number: e.target.value } : r))} className={INPUT_CLS} />
                                </label>
                                <label className={LABEL_CLS}>Instrument Date
                                    <input type="date" value={row.instrument_date || ''} onChange={e => setField('bank_allocations', bankRows.map((r, i) => i === idx ? { ...r, instrument_date: e.target.value } : r))} className={INPUT_CLS} />
                                </label>
                                <label className={LABEL_CLS}>Bank Name
                                    <input type="text" value={row.bank_name || ''} onChange={e => setField('bank_allocations', bankRows.map((r, i) => i === idx ? { ...r, bank_name: e.target.value } : r))} className={INPUT_CLS} />
                                </label>
                                <label className={LABEL_CLS}>Favouring / Party
                                    <input type="text" value={row.payment_favouring || ''} onChange={e => setField('bank_allocations', bankRows.map((r, i) => i === idx ? { ...r, payment_favouring: e.target.value } : r))} className={INPUT_CLS} />
                                </label>
                                <label className={LABEL_CLS}>Transfer Mode
                                    <input type="text" value={row.transfer_mode || ''} onChange={e => setField('bank_allocations', bankRows.map((r, i) => i === idx ? { ...r, transfer_mode: e.target.value } : r))} placeholder="NEFT / IMPS / RTGS / UPI" className={INPUT_CLS} />
                                </label>
                                <label className={LABEL_CLS}>IFSC Code
                                    <input type="text" value={row.ifsc_code || ''} onChange={e => setField('bank_allocations', bankRows.map((r, i) => i === idx ? { ...r, ifsc_code: e.target.value.toUpperCase() } : r))} className={`${INPUT_CLS} uppercase`} />
                                </label>
                                <label className={LABEL_CLS}>Account Number
                                    <input type="text" value={row.account_number || ''} onChange={e => setField('bank_allocations', bankRows.map((r, i) => i === idx ? { ...r, account_number: e.target.value } : r))} className={INPUT_CLS} />
                                </label>
                                <label className={LABEL_CLS}>Amount (₹)
                                    <input type="number" min="0" step="0.01" value={row.amount || ''} onChange={e => setField('bank_allocations', bankRows.map((r, i) => i === idx ? { ...r, amount: Number(e.target.value) || 0 } : r))} className={INPUT_CLS} />
                                </label>
                            </div>
                        </div>
                    ))}
                    <button
                        type="button"
                        onClick={() => setField('bank_allocations', [...bankRows, { ledger_name: '', transaction_type: 'Inter Bank Transfer', instrument_number: '', instrument_date: '', bank_name: '', payment_favouring: '', transfer_mode: 'NEFT', ifsc_code: '', account_number: '', amount: 0 }])}
                        className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--primary)] hover:underline cursor-pointer"
                    >
                        <Plus size={14} /> Add Bank / Instrument Row
                    </button>
                </div>
            )}

            {!isContra && renderSection(
                'bills',
                'Bill-by-Bill References',
                Receipt,
                counts.bills,
                <div className="space-y-2.5">
                    {billRows.map((row, idx) => (
                        <div key={idx} className="grid grid-cols-1 sm:grid-cols-[1.4fr_1fr_1fr_1fr_auto] gap-2 items-end rounded-xl border border-[var(--border)] bg-[var(--surface-variant)]/40 p-2.5">
                            <label className={LABEL_CLS}>Bill Name / Ref
                                <input type="text" value={row.bill_name || ''} onChange={e => setField('bill_allocations', billRows.map((r, i) => i === idx ? { ...r, bill_name: e.target.value } : r))} placeholder="e.g. INV-001" className={INPUT_CLS} />
                            </label>
                            <label className={LABEL_CLS}>Ref Type
                                <select value={row.bill_type || 'New Ref'} onChange={e => setField('bill_allocations', billRows.map((r, i) => i === idx ? { ...r, bill_type: e.target.value } : r))} className={INPUT_CLS}>
                                    {BILL_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
                                </select>
                            </label>
                            <label className={LABEL_CLS}>Credit Period
                                <input type="text" value={row.credit_period || ''} onChange={e => setField('bill_allocations', billRows.map((r, i) => i === idx ? { ...r, credit_period: e.target.value } : r))} placeholder="30 Days" className={INPUT_CLS} />
                            </label>
                            <label className={LABEL_CLS}>Amount (₹)
                                <input type="number" min="0" step="0.01" value={row.amount || ''} onChange={e => setField('bill_allocations', billRows.map((r, i) => i === idx ? { ...r, amount: Number(e.target.value) || 0 } : r))} className={INPUT_CLS} />
                            </label>
                            <button type="button" aria-label={`Remove bill ref ${idx + 1}`} onClick={() => setField('bill_allocations', billRows.filter((_, i) => i !== idx))} className="p-2 text-red-500 hover:text-red-400 cursor-pointer">
                                <X size={15} />
                            </button>
                        </div>
                    ))}
                    <button
                        type="button"
                        onClick={() => setField('bill_allocations', [...billRows, { ledger_name: isJournal ? (ledgerOptions[0] || '') : '', bill_name: '', bill_type: isMoneyVoucher ? 'Agst Ref' : 'New Ref', credit_period: '', amount: 0 }])}
                        className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--primary)] hover:underline cursor-pointer"
                    >
                        <Plus size={14} /> Add Bill Reference
                    </button>
                </div>
            )}

            {renderSection(
                'costCentres',
                'Cost Centre Allocations',
                Layers,
                counts.costCentres,
                <div className="space-y-2.5">
                    {ccRows.map((row, idx) => (
                        <div key={idx} className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_1fr_1fr_auto] gap-2 items-end rounded-xl border border-[var(--border)] bg-[var(--surface-variant)]/40 p-2.5">
                            <label className={LABEL_CLS}>Ledger
                                <input list="cc-ledger-options" type="text" value={row.ledger_name || ''} onChange={e => setField('cost_centre_allocations', ccRows.map((r, i) => i === idx ? { ...r, ledger_name: e.target.value } : r))} placeholder="Ledger name" className={INPUT_CLS} />
                            </label>
                            <label className={LABEL_CLS}>Category
                                <input type="text" value={row.category || 'Primary Cost Category'} onChange={e => setField('cost_centre_allocations', ccRows.map((r, i) => i === idx ? { ...r, category: e.target.value } : r))} className={INPUT_CLS} />
                            </label>
                            <label className={LABEL_CLS}>Cost Centre
                                <input type="text" value={row.cost_centre || ''} onChange={e => setField('cost_centre_allocations', ccRows.map((r, i) => i === idx ? { ...r, cost_centre: e.target.value } : r))} placeholder="Department / Branch" className={INPUT_CLS} />
                            </label>
                            <label className={LABEL_CLS}>Amount (₹)
                                <input type="number" min="0" step="0.01" value={row.amount || ''} onChange={e => setField('cost_centre_allocations', ccRows.map((r, i) => i === idx ? { ...r, amount: Number(e.target.value) || 0 } : r))} className={INPUT_CLS} />
                            </label>
                            <button type="button" aria-label={`Remove cost centre ${idx + 1}`} onClick={() => setField('cost_centre_allocations', ccRows.filter((_, i) => i !== idx))} className="p-2 text-red-500 hover:text-red-400 cursor-pointer">
                                <X size={15} />
                            </button>
                        </div>
                    ))}
                    {ledgerOptions.length > 0 && (
                        <datalist id="cc-ledger-options">
                            {ledgerOptions.map((name, i) => <option key={i} value={name} />)}
                        </datalist>
                    )}
                    <button
                        type="button"
                        onClick={() => setField('cost_centre_allocations', [...ccRows, { ledger_name: ledgerOptions[0] || '', category: 'Primary Cost Category', cost_centre: '', amount: 0 }])}
                        className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--primary)] hover:underline cursor-pointer"
                    >
                        <Plus size={14} /> Add Cost Centre
                    </button>
                </div>
            )}
        </section>
    );
}
