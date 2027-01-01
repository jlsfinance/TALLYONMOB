import {loadFamilies} from '../lib/voucherFamilies.mjs';
import { PageSearch } from '@/components/shared/PageSearch';
import { useState, useEffect, useMemo } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../lib/insforge';
import {
    Truck, FileText, Search, Filter, QrCode, Download,
    CheckCircle, AlertTriangle, Clock, ChevronRight, Loader2,
    MapPin, IndianRupee, Calendar, Hash, Eye, Copy, Check, Plus, ShieldCheck
} from 'lucide-react';
import toast from 'react-hot-toast';
import { extractVoucherExtendedDetails, formatShortDate } from '../lib/tallyDetails.mjs';

interface EWayBill {
    id: string;
    voucher_id: string;
    voucher_number: string;
    party_name: string;
    voucher_date: string;
    grand_total: number;
    ewb_number?: string;
    ewb_date?: string;
    ewb_status: 'pending' | 'generated' | 'cancelled' | 'expired';
    hsn_code?: string;
    transport_mode?: string;
    vehicle_number?: string;
    transporter_name?: string;
    transporter_id?: string;
    distance_km?: number;
    irn?: string;
    irn_ack_no?: string;
    irn_ack_date?: string;

}

const TRANSPORT_MODES = ['Road', 'Rail', 'Air', 'Ship'];
const GST_SUPPLY_TYPES = ['Outward - B2B', 'Outward - B2C', 'Inward'];

function emptyDraft() {
    return {
        transportMode: 'Road', vehicleNumber: '', distanceKm: '', transporterName: '',
        supplyType: '', fromPincode: '', toPincode: '',
    };
}

export default function EWayBillPage() {
    const { selectedCompany, can } = useAuth() as any;
    return selectedCompany?.id ? <CompanyBills key={selectedCompany.id} selectedCompany={selectedCompany} canExport={can('GST:Export')}/> : <p>Select a company first.</p>;
}

function CompanyBills({selectedCompany,canExport}: {selectedCompany:{id:string},canExport:boolean}) {
    const [invoices, setInvoices] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);
    const [searchQuery, setSearchQuery] = useState('');
    const [activeTab, setActiveTab] = useState<'prepare' | 'history'>('prepare');
    const [selectedInvoice, setSelectedInvoice] = useState<any>(null);
    const [showForm, setShowForm] = useState(false);
    const [loadError, setLoadError] = useState(false);
    const [syncedBills, setSyncedBills] = useState<EWayBill[]>([]);

    // E-Way Bill form state
    const [formData, setFormData] = useState(emptyDraft);
    function prepare(invoice:any) {
        setFormData(emptyDraft());
        setSelectedInvoice(invoice);
        setShowForm(true);
    }

    useEffect(() => {
        if (selectedCompany?.id) loadInvoices();
    }, [selectedCompany]);

    const loadInvoices = async () => {
        setLoading(true);
        setLoadError(false);
        try {
            const families = await loadFamilies(supabase, selectedCompany.id);
            const { data, error } = await supabase
                .from('vouchers')
                .select('*')
                .eq('company_id', selectedCompany.id)
                .in('voucher_type', families.names('Sales', 'Purchase', 'Credit Note', 'Debit Note')).not('is_cancelled','is',true).not('is_optional','is',true)
                .or('is_deleted.is.null,is_deleted.eq.false')
                .order('voucher_date', { ascending: false })
                .limit(200);

            if(error) throw error;
            const allRows = data || [];
            const tallyBills: EWayBill[] = [];
            allRows.forEach((v: any) => {
                const ext = extractVoucherExtendedDetails(v);
                if (ext.hasEwayBill || ext.hasEInvoice) {
                    tallyBills.push({
                        id: `tally-${v.id}`,
                        voucher_id: v.id,
                        voucher_number: v.voucher_number || '',
                        party_name: v.party_name || '',
                        voucher_date: v.voucher_date || '',
                        grand_total: Math.abs(Number(v.grand_total) || Number(v.total_amount) || 0),
                        ewb_number: ext.ewayBill.billNumber || '',
                        ewb_date: ext.ewayBill.billDate || '',
                        ewb_status: ext.eInvoice.cancelled ? 'cancelled' : 'generated',
                        transport_mode: ext.ewayBill.transportMode || '',
                        vehicle_number: ext.ewayBill.vehicleNumber || ext.dispatch.vehicleNumber || '',
                        transporter_name: ext.ewayBill.transporterName || '',
                        transporter_id: ext.ewayBill.transporterId || '',
                        distance_km: Number(ext.ewayBill.distanceKm) || 0,
                        irn: ext.eInvoice.irn || '',
                        irn_ack_no: ext.eInvoice.ackNo || '',
                        irn_ack_date: ext.eInvoice.ackDate || '',

                    });
                }
            });

            setInvoices(allRows.filter(v => !extractVoucherExtendedDetails(v).ewayBill.billNumber));
            setSyncedBills(tallyBills);
        } catch {
            setLoadError(true);
            toast.error('Failed to load invoices');
        } finally {
            setLoading(false);
        }
    };

    const filteredInvoices = useMemo(() => {
        if (!searchQuery) return invoices;
        return invoices.filter(inv =>
            inv.party_name?.toLowerCase().includes(searchQuery.toLowerCase()) ||
            inv.voucher_number?.toLowerCase().includes(searchQuery.toLowerCase())
        );
    }, [invoices, searchQuery]);

    const copyDraft = async () => {
        if (!selectedInvoice || !canExport) return;
        const lines = [
            'DRAFT ONLY — not filed with GST',
            'Voucher ' + selectedInvoice.voucher_number + ' · ' + selectedInvoice.voucher_date,
            selectedInvoice.party_name,
            'Invoice amount INR ' + Math.abs(Number(selectedInvoice.grand_total) || Number(selectedInvoice.total_amount) || 0),
            ...Object.entries(formData).filter(([,v])=>v.trim()).map(([k,v])=>k+' = '+v)
        ];
        try {
            await navigator.clipboard.writeText(lines.join('\n'));
            toast.success('Draft copied. Complete filing on the official portal.');
        } catch {
            toast.error('Clipboard unavailable. Enter the details directly on the portal.');
        }
    };

    const formatCurrency = (n: number) =>
        new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 0 }).format(Math.abs(n));

    return (
        <div className="min-h-screen bg-[var(--background)] p-4 md:p-6 pb-24">
            {/* Header */}
            <div className="mb-6">
                <h1 className="text-2xl font-bold text-[var(--on-surface)] flex items-center gap-2">
                    <Truck className="w-6 h-6 text-blue-400" />
                    E-Way Bill & E-Invoice
                </h1>
                <p className="text-sm text-[var(--text-muted)] mt-1">
                    Review the latest 200 synced vouchers. Drafts stay on this screen. Only the authorised portal issues numbers after filing.
                </p>
            </div>

            <div className="flex flex-wrap gap-4 mb-5 text-blue-500 underline">
                <a href="https://ewaybillgst.gov.in/" target="_blank" rel="noopener noreferrer">Open e-way bill portal ↗</a>
                <a href="https://einvoice.gst.gov.in/" target="_blank" rel="noopener noreferrer">Open e-invoice portal ↗</a>
            </div>
            {loadError && <button className="mb-4" onClick={loadInvoices}>Could not load Tally records. Retry</button>}
            {/* Stats */}
            <div className="grid grid-cols-3 gap-3 mb-6">
                <div className="bg-[var(--surface)] rounded-xl p-4 border border-[var(--border)]">
                    <p className="text-xs text-[var(--text-muted)]">No EWB number</p>
                    <p className="text-xl font-bold text-blue-400">{invoices.length}</p>
                </div>
                <div className="bg-[var(--surface)] rounded-xl p-4 border border-[var(--border)]">
                    <p className="text-xs text-[var(--text-muted)]">Bills & IRNs</p>
                    <p className="text-xl font-bold text-green-400">{syncedBills.length}</p>
                </div>
                <div className="bg-[var(--surface)] rounded-xl p-4 border border-[var(--border)]">
                    <p className="text-xs text-[var(--text-muted)]">With IRN</p>
                    <p className="text-xl font-bold text-amber-400">{syncedBills.filter(b=>b.irn).length}</p>
                </div>
            </div>

            {/* Tabs */}
            <div className="flex gap-2 mb-4">
                {(['prepare', 'history'] as const).map(tab => (
                    <button key={tab} onClick={() => {setActiveTab(tab); setShowForm(false)}}
                        className={`px-4 py-2 rounded-lg text-sm font-medium transition-all ${activeTab === tab
                                ? 'bg-blue-500/20 text-blue-400 border border-blue-500/30'
                                : 'bg-[var(--surface)] text-[var(--text-muted)] border border-[var(--border)]'
                            }`}
                    >
                        {tab === 'prepare' ? 'Prepare details' : 'Synced documents'}
                    </button>
                ))}
            </div>

            {activeTab === 'prepare' && !showForm && (
                <>
                    <div className="relative mb-4"><PageSearch placeholder="Search invoices..." value={searchQuery} onValue={setSearchQuery} /></div>

                    {loading ? (
                        <div className="flex justify-center py-20"><Loader2 className="w-8 h-8 text-blue-400 animate-spin" /></div>
                    ) : filteredInvoices.length === 0 ? (
                        <div className="text-center py-20">
                            <CheckCircle className="w-16 h-16 text-green-400 mx-auto mb-4" />
                            <h3 className="text-lg font-semibold text-[var(--on-surface)]">No matching vouchers</h3>
                            <p className="text-sm text-[var(--text-muted)]">Check your filters and sync status.</p>
                        </div>
                    ) : (
                        <div className="space-y-2">
                            {filteredInvoices.map(inv => (
                                <div key={inv.id} className="bg-[var(--surface)] rounded-xl border border-[var(--border)] p-4 hover:border-blue-500/30 transition-all">
                                    <div className="flex items-center justify-between">
                                        <div>
                                            <h3 className="font-medium text-[var(--on-surface)]">{inv.party_name}</h3>
                                            <div className="flex items-center gap-3 mt-1">
                                                <span className="text-xs text-[var(--text-muted)]">#{inv.voucher_number}</span>
                                                <span className="text-xs text-[var(--text-muted)]">{new Date(inv.voucher_date).toLocaleDateString('en-IN')}</span>
                                                <span className="text-xs px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-400">{inv.voucher_type}</span>
                                            </div>
                                        </div>
                                        <div className="text-right">
                                            <p className="font-bold text-[var(--on-surface)]">{formatCurrency(Number(inv.grand_total) || Number(inv.total_amount) || 0)}</p>
                                            <button onClick={() => prepare(inv)}
                                                className="text-xs text-blue-400 mt-1 flex items-center gap-1 hover:text-blue-300">
                                                <Plus className="w-3 h-3" /> Prepare
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </>
            )}

            {/* E-Way Bill Form */}
            {showForm && selectedInvoice && (
                <div className="bg-[var(--surface)] rounded-xl border border-[var(--border)] p-4">
                    <div className="flex items-center justify-between mb-4">
                        <h3 className="font-semibold text-[var(--on-surface)]">E-Way Bill Details</h3>
                        <button onClick={() => setShowForm(false)} className="text-sm text-[var(--text-muted)]">Cancel</button>
                    </div>

                    <div className="bg-blue-500/10 rounded-lg p-3 mb-4 border border-blue-500/20">
                        <p className="text-sm text-blue-400 font-medium">{selectedInvoice.party_name}</p>
                        <p className="text-xs text-[var(--text-muted)]">#{selectedInvoice.voucher_number} • {formatCurrency(Number(selectedInvoice.grand_total) || 0)}</p>
                    </div>

                    <div className="space-y-3">
                        <div className="grid grid-cols-2 gap-3">
                            <div>
                                <label className="text-xs text-[var(--text-muted)] mb-1 block">Transport Mode</label>
                                <select value={formData.transportMode} onChange={e => setFormData({ ...formData, transportMode: e.target.value })}
                                    className="w-full px-3 py-2.5 bg-[var(--background)] border border-[var(--border)] rounded-lg text-sm text-[var(--on-surface)]">
                                    {TRANSPORT_MODES.map(m => <option key={m} value={m}>{m}</option>)}
                                </select>
                            </div>
                            <div>
                                <label className="text-xs text-[var(--text-muted)] mb-1 block">Vehicle Number</label>
                                <input type="text" value={formData.vehicleNumber} onChange={e => setFormData({ ...formData, vehicleNumber: e.target.value.toUpperCase() })}
                                    placeholder="MH12AB1234"
                                    className="w-full px-3 py-2.5 bg-[var(--background)] border border-[var(--border)] rounded-lg text-sm text-[var(--on-surface)]" />
                            </div>
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                            <div>
                                <label className="text-xs text-[var(--text-muted)] mb-1 block">Distance (KM)</label>
                                <input type="number" value={formData.distanceKm} onChange={e => setFormData({ ...formData, distanceKm: e.target.value })}
                                    placeholder="100"
                                    className="w-full px-3 py-2.5 bg-[var(--background)] border border-[var(--border)] rounded-lg text-sm text-[var(--on-surface)]" />
                            </div>
                            <div>
                                <label className="text-xs text-[var(--text-muted)] mb-1 block">Supply Type</label>
                                <select value={formData.supplyType} onChange={e => setFormData({ ...formData, supplyType: e.target.value })}
                                    className="w-full px-3 py-2.5 bg-[var(--background)] border border-[var(--border)] rounded-lg text-sm text-[var(--on-surface)]">
                                    <option value="">Select supply type</option>
                                    {GST_SUPPLY_TYPES.map(s => <option key={s} value={s}>{s}</option>)}
                                </select>
                            </div>
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                            <div>
                                <label className="text-xs text-[var(--text-muted)] mb-1 block">From Pincode</label>
                                <input type="text" value={formData.fromPincode} onChange={e => setFormData({ ...formData, fromPincode: e.target.value })}
                                    placeholder="400001" maxLength={6}
                                    className="w-full px-3 py-2.5 bg-[var(--background)] border border-[var(--border)] rounded-lg text-sm text-[var(--on-surface)]" />
                            </div>
                            <div>
                                <label className="text-xs text-[var(--text-muted)] mb-1 block">To Pincode</label>
                                <input type="text" value={formData.toPincode} onChange={e => setFormData({ ...formData, toPincode: e.target.value })}
                                    placeholder="110001" maxLength={6}
                                    className="w-full px-3 py-2.5 bg-[var(--background)] border border-[var(--border)] rounded-lg text-sm text-[var(--on-surface)]" />
                            </div>
                        </div>

                        <div>
                            <label className="text-xs text-[var(--text-muted)] mb-1 block">Transporter Name (Optional)</label>
                            <input type="text" value={formData.transporterName} onChange={e => setFormData({ ...formData, transporterName: e.target.value })}
                                placeholder="ABC Transport Co."
                                className="w-full px-3 py-2.5 bg-[var(--background)] border border-[var(--border)] rounded-lg text-sm text-[var(--on-surface)]" />
                        </div>

                        {canExport && <button type="button" onClick={copyDraft} className="w-full py-3 bg-blue-600 text-white rounded-xl">Copy draft details</button>}
                        <p className="text-sm">Verify supply type and transport details before filing. Sync Tally after saving the issued number there.</p>
                    </div>
                </div>
            )}

            {/* Synced documents */}
            {activeTab === 'history' && (
                <div className="space-y-2">
                    {syncedBills.length === 0 ? (
                        <div className="text-center py-20">
                            <FileText className="w-16 h-16 text-[var(--text-muted)] mx-auto mb-4" />
                            <h3 className="text-lg font-semibold text-[var(--on-surface)]">No synced documents</h3>
                            <p className="text-sm text-[var(--text-muted)]">Sync your company after filing.</p>
                        </div>
                    ) : syncedBills.map(bill => (
                        <div key={bill.id} className="bg-[var(--surface)] rounded-xl border border-[var(--border)] p-4 space-y-2">
                            <div className="flex items-center justify-between">
                                <div>
                                    <h3 className="font-medium text-[var(--on-surface)]">{bill.party_name}</h3>
                                    <p className="text-xs text-[var(--text-muted)] mt-0.5">
                                        Invoice #{bill.voucher_number}{bill.voucher_date ? ` • ${formatShortDate(bill.voucher_date)}` : ''}
                                    </p>
                                </div>
                                <span className={`text-xs px-2.5 py-1 rounded-full font-medium ${bill.ewb_status === 'cancelled' ? 'bg-rose-500/20 text-rose-400' : 'bg-green-500/20 text-green-400'}`}>
                                    {bill.ewb_status === 'cancelled' ? 'IRN cancelled in Tally' : 'Synced from Tally'}
                                </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[var(--text-muted)]">
                                {bill.ewb_number && <span className="flex items-center gap-1 font-mono text-[var(--on-surface)]"><Hash className="w-3 h-3" /> EWB: {bill.ewb_number}</span>}
                                {bill.ewb_date && <span>Date: {formatShortDate(bill.ewb_date)}</span>}
                                {bill.vehicle_number && <span className="flex items-center gap-1"><Truck className="w-3 h-3" /> {bill.vehicle_number}</span>}
                                {bill.distance_km ? <span>{bill.distance_km} km</span> : null}
                                {bill.transport_mode && <span>{bill.transport_mode}</span>}
                                {bill.transporter_name && <span>{bill.transporter_name}</span>}
                                <span className="flex items-center gap-1"><IndianRupee className="w-3 h-3" /> {formatCurrency(bill.grand_total)}</span>
                            </div>
                            {bill.irn && (
                                <div className="pt-2 border-t border-[var(--border)]/60 text-xs space-y-1">
                                    <p className="flex items-center gap-1.5 text-emerald-400 font-semibold">
                                        <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                                        <span className="font-mono break-all">IRN: {bill.irn}</span>
                                    </p>
                                    {(bill.irn_ack_no || bill.irn_ack_date) && (
                                        <p className="text-[11px] text-[var(--text-muted)]">
                                            {[bill.irn_ack_no ? `Ack No: ${bill.irn_ack_no}` : '', bill.irn_ack_date ? `Ack Date: ${formatShortDate(bill.irn_ack_date)}` : ''].filter(Boolean).join(' • ')}
                                        </p>
                                    )}
                                </div>
                            )}
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}

