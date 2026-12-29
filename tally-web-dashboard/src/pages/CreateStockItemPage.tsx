import '../styles/MobileEntry.css';
import { useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { ChevronLeft, Save, Package, Loader2, ChevronDown, ChevronRight } from 'lucide-react';
import toast from 'react-hot-toast';
import { useAuth } from '../contexts/AuthContext';
import { stockApi, pendingTransactionApi } from '../lib/insforge';

const INPUT_CLS =
    'w-full rounded-xl border border-[var(--border)] bg-[var(--surface-variant)] px-3 py-2.5 text-sm text-[var(--on-surface)] placeholder:text-[var(--text-muted)] focus:border-[var(--primary)] focus:outline-none';
const LABEL_CLS =
    'mb-1.5 block text-[10px] font-bold uppercase tracking-widest text-[var(--text-muted)]';

const DEFAULT_UNITS = ['pcs', 'Nos', 'Kg', 'Box', 'Ltr', 'Mtr', 'Set', 'Bag', 'Doz'];
const GST_PRESETS = [0, 5, 12, 18, 28];

export default function CreateStockItemPage({initialName='',onBack,onQueued,existing=[]}:{
    initialName?:string; onBack?:()=>void; onQueued?:(row:any)=>void; existing?:string[];
} = {}) {
    const { selectedCompany, can } = useAuth() as any;
    const canCreate = typeof can === 'function' ? (can('Stock:Create') || can('Vouchers:Create')) : true;
    const navigate = useNavigate();
    const queryClient = useQueryClient();

    const [name, setName] = useState(initialName);
    const [alias, setAlias] = useState('');
    const [partNo, setPartNo] = useState('');
    const [stockGroup, setStockGroup] = useState('Primary');
    const [stockCategory, setStockCategory] = useState('');
    const [unit, setUnit] = useState('pcs');
    const [additionalUnit, setAdditionalUnit] = useState('');
    const [conversion, setConversion] = useState('');
    const [description, setDescription] = useState('');
    const [narration, setNarration] = useState('');

    const [gstApplicable, setGstApplicable] = useState(true);
    const [taxability, setTaxability] = useState<'Taxable' | 'Exempt' | 'Nil Rated' | 'Non-GST'>('Taxable');
    const [gstRate, setGstRate] = useState<string>('18');
    const [cessRate, setCessRate] = useState<string>('');
    const [hsnCode, setHsnCode] = useState('');
    const [hsnDescription, setHsnDescription] = useState('');

    const [showAdvanced, setShowAdvanced] = useState(false);
    const [openingStock, setOpeningStock] = useState('');
    const [rate, setRate] = useState('');
    const [allowMrp,setAllowMrp] = useState(false);
    const [mrpRate, setMrpRate] = useState('');
    const [reorderLevel, setReorderLevel] = useState('');
    const [isBatchWise, setIsBatchWise] = useState(false);
    const [hasMfgDate, setHasMfgDate] = useState(false);
    const [isPerishable, setIsPerishable] = useState(false);

    const [existingItemNames, setExistingItemNames] = useState<Set<string>>(new Set());
    const [syncedUnits, setSyncedUnits] = useState<string[]>([]);
    const [syncedGroups, setSyncedGroups] = useState<string[]>([]);
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        if (!selectedCompany?.id) return;
        let cancelled = false;
        stockApi.list(selectedCompany.id).then(({ data }: any) => {
            if (cancelled || !Array.isArray(data)) return;
            const names = new Set<string>();
            const units = new Set<string>();
            const groups = new Set<string>();
            for (const s of data) {
                if (s?.name) names.add(String(s.name).trim().toLowerCase());
                const u = String(s?.unit || s?.base_unit || '').trim();
                if (u) units.add(u);
                const g = String(s?.stock_group || '').trim();
                if (g && g !== 'Primary') groups.add(g);
            }
            setExistingItemNames(names);
            setSyncedUnits(Array.from(units));
            setSyncedGroups(Array.from(groups));
        }).catch(() => {});
        return () => { cancelled = true; };
    }, [selectedCompany?.id]);

    const unitOptions = useMemo(() => {
        const merged = new Set([...syncedUnits, ...DEFAULT_UNITS]);
        return Array.from(merged);
    }, [syncedUnits]);

    const groupOptions = useMemo(() => {
        return ['Primary', ...syncedGroups];
    }, [syncedGroups]);

    const handleSave = async () => {
        if (!canCreate) {
            toast.error('You do not have permission to create stock items');
            return;
        }
        const trimmedName = name.trim();
        if (!trimmedName) {
            toast.error('Enter a stock item name');
            return;
        }
        if (!unit.trim()) {
            toast.error('Enter a base unit (e.g. pcs, Kg, Nos)');
            return;
        }
        if (existing.some(n=>n.trim().toLowerCase()===trimmedName.toLowerCase()) || existingItemNames.has(trimmedName.toLowerCase())) {
            toast.error(`Stock item "${trimmedName}" already exists in this company`);
            return;
        }
        if (!selectedCompany?.id) {
            toast.error('Select a company first');
            return;
        }

        const parsedGst = Number(gstRate) || 0;
        if (parsedGst < 0 || parsedGst > 100) {
            toast.error('GST % must be between 0 and 100');
            return;
        }

        setSaving(true);
        try {
            const payload: Record<string, any> = {
                name: trimmedName,
                stock_item_name: trimmedName,
                item_name: trimmedName,
                unit: unit.trim(),
                base_unit: unit.trim(),
                stock_group: stockGroup.trim() || 'Primary',
                gst_applicable: gstApplicable,
                taxability: gstApplicable ? (parsedGst > 0 ? taxability : (taxability === 'Taxable' ? 'Exempt' : taxability)) : 'Non-GST',
                gst_rate: gstApplicable ? parsedGst : 0,
                is_batch_wise: isBatchWise,
                has_mfg_date: hasMfgDate,
                is_perishable: isPerishable,
            };

            if (alias.trim()) payload.alias = alias.trim();
            if (partNo.trim()) payload.part_no = partNo.trim();
            if (stockCategory.trim()) payload.stock_category = stockCategory.trim();
            if (additionalUnit.trim() && Number(conversion) > 0) {
                payload.additional_unit = additionalUnit.trim();
                payload.alternate_unit_conversion = Number(conversion);
            }
            if (description.trim()) payload.description = description.trim();
            if (narration.trim()) payload.narration = narration.trim();
            if (gstApplicable && Number(cessRate) > 0) payload.cess_rate = Number(cessRate);
            if (hsnCode.trim()) payload.hsn_code = hsnCode.trim();
            if (hsnDescription.trim()) payload.hsn_description = hsnDescription.trim();
            if (Number(openingStock) > 0) payload.opening_stock = Number(openingStock);
            if (Number(rate) > 0) payload.rate = Number(rate);
            if (Number(mrpRate) > 0) {
                payload.mrp_rate = Number(mrpRate);
                payload.allow_mrp_modification = allowMrp;
            }
            if (Number(reorderLevel) > 0) payload.reorder_level = Number(reorderLevel);

            const { data:queuedRow, error } = await pendingTransactionApi.createStockItem(selectedCompany.id, payload);
            if (error) throw error;

            await queryClient.invalidateQueries(['stockItems']);
            toast.success('Stock item queued for Tally sync.');
            if (onQueued) onQueued(queuedRow);
            else navigate('/stock');
        } catch (err: any) {
            toast.error(err?.message || 'Failed to queue stock item creation');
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
                                <Package size={18} className="text-[var(--primary)]" />
                                Create Stock Item
                            </h1>
                            <p className="text-xs text-[var(--text-muted)]">
                                {selectedCompany?.name} • Syncs to TallyPrime Inventory
                            </p>
                        </div>
                    </div>
                </div>
            </div>

            <div className="max-w-4xl mx-auto p-4 md:p-6 space-y-5">
                {/* Basic Details */}
                <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-5 space-y-4">
                    <h2 className="text-xs font-black uppercase tracking-widest text-[var(--text-muted)]">
                        Basic Item Details
                    </h2>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div className="md:col-span-2">
                            <label htmlFor="item-name" className={LABEL_CLS}>Stock Item Name *</label>
                            <input
                                id="item-name"
                                type="text"
                                value={name}
                                onChange={e => setName(e.target.value)}
                                placeholder="e.g. Steel Pipe 2 Inch"
                                className={INPUT_CLS}
                                autoFocus
                            />
                        </div>
                        <div>
                            <label htmlFor="item-unit" className={LABEL_CLS}>Base Unit *</label>
                            <input
                                id="item-unit"
                                list="syncora-unit-options"
                                type="text"
                                value={unit}
                                onChange={e => setUnit(e.target.value)}
                                placeholder="e.g. pcs, Kg, Box"
                                className={INPUT_CLS}
                            />
                            <datalist id="syncora-unit-options">
                                {unitOptions.map(u => <option key={u} value={u} />)}
                            </datalist>
                        </div>
                        <div>
                            <label htmlFor="item-group" className={LABEL_CLS}>Under Stock Group</label>
                            <input
                                id="item-group"
                                list="syncora-stock-group-options"
                                type="text"
                                value={stockGroup}
                                onChange={e => setStockGroup(e.target.value)}
                                placeholder="Primary"
                                className={INPUT_CLS}
                            />
                            <datalist id="syncora-stock-group-options">
                                {groupOptions.map(g => <option key={g} value={g} />)}
                            </datalist>
                        </div>
                        <div>
                            <label htmlFor="item-alias" className={LABEL_CLS}>Alias (Optional)</label>
                            <input
                                id="item-alias"
                                type="text"
                                value={alias}
                                onChange={e => setAlias(e.target.value)}
                                placeholder="Short code"
                                className={INPUT_CLS}
                            />
                        </div>
                        <div>
                            <label htmlFor="item-partno" className={LABEL_CLS}>Part Number</label>
                            <input
                                id="item-partno"
                                type="text"
                                value={partNo}
                                onChange={e => setPartNo(e.target.value)}
                                placeholder="SKU / Part No."
                                className={INPUT_CLS}
                            />
                        </div>
                        <div>
                            <label htmlFor="item-category" className={LABEL_CLS}>Stock Category</label>
                            <input
                                id="item-category"
                                type="text"
                                value={stockCategory}
                                onChange={e => setStockCategory(e.target.value)}
                                placeholder="Optional category"
                                className={INPUT_CLS}
                            />
                        </div>
                        <div>
                            <label htmlFor="item-desc" className={LABEL_CLS}>Description</label>
                            <input
                                id="item-desc"
                                type="text"
                                value={description}
                                onChange={e => setDescription(e.target.value)}
                                placeholder="Specification"
                                className={INPUT_CLS}
                            />
                        </div>
                    </div>
                </div>

                {/* GST & HSN Details */}
                <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-5 space-y-4">
                    <div className="flex items-center justify-between flex-wrap gap-2">
                        <h2 className="text-xs font-black uppercase tracking-widest text-[var(--text-muted)]">
                            GST &amp; HSN Details
                        </h2>
                        <label className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--on-surface)] cursor-pointer">
                            <input
                                type="checkbox"
                                checked={gstApplicable}
                                onChange={e => setGstApplicable(e.target.checked)}
                            />
                            GST Applicable
                        </label>
                    </div>
                    {gstApplicable && (
                        <div className="space-y-4">
                            <div className="flex flex-wrap gap-1.5">
                                {GST_PRESETS.map(p => (
                                    <button
                                        key={p}
                                        type="button"
                                        onClick={() => {
                                            setGstRate(String(p));
                                            setTaxability(p > 0 ? 'Taxable' : 'Exempt');
                                        }}
                                        className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                                            Number(gstRate) === p
                                                ? 'bg-[var(--primary)] text-white border-[var(--primary)]'
                                                : 'bg-[var(--surface-variant)] text-[var(--on-surface)] border-[var(--border)]'
                                        }`}
                                    >
                                        {p}% GST
                                    </button>
                                ))}
                            </div>
                            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                                <div>
                                    <label htmlFor="item-taxability" className={LABEL_CLS}>Taxability</label>
                                    <select
                                        id="item-taxability"
                                        value={taxability}
                                        onChange={e => setTaxability(e.target.value as any)}
                                        className={INPUT_CLS}
                                    >
                                        <option value="Taxable">Taxable</option>
                                        <option value="Exempt">Exempt</option>
                                        <option value="Nil Rated">Nil Rated</option>
                                        <option value="Non-GST">Non-GST</option>
                                    </select>
                                </div>
                                <div>
                                    <label htmlFor="item-gst-rate" className={LABEL_CLS}>GST Rate (%)</label>
                                    <input
                                        id="item-gst-rate"
                                        type="number"
                                        min="0"
                                        max="100"
                                        step="0.01"
                                        value={gstRate}
                                        onChange={e => setGstRate(e.target.value)}
                                        className={INPUT_CLS}
                                    />
                                </div>
                                <div>
                                    <label htmlFor="item-cess-rate" className={LABEL_CLS}>Cess (%)</label>
                                    <input
                                        id="item-cess-rate"
                                        type="number"
                                        min="0"
                                        max="100"
                                        step="0.01"
                                        value={cessRate}
                                        onChange={e => setCessRate(e.target.value)}
                                        placeholder="0"
                                        className={INPUT_CLS}
                                    />
                                </div>
                                <div>
                                    <label htmlFor="item-hsn" className={LABEL_CLS}>HSN / SAC Code</label>
                                    <input
                                        id="item-hsn"
                                        type="text"
                                        value={hsnCode}
                                        onChange={e => setHsnCode(e.target.value)}
                                        placeholder="e.g. 7306"
                                        className={`${INPUT_CLS} font-mono`}
                                    />
                                </div>
                            </div>
                            <div>
                                <label htmlFor="item-hsn-desc" className={LABEL_CLS}>HSN Description (Optional)</label>
                                <input
                                    id="item-hsn-desc"
                                    type="text"
                                    value={hsnDescription}
                                    onChange={e => setHsnDescription(e.target.value)}
                                    placeholder="e.g. Iron or steel pipes"
                                    className={INPUT_CLS}
                                />
                            </div>
                        </div>
                    )}
                </div>

                {/* Opening Stock, Pricing & Batch Controls */}
                <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl overflow-hidden">
                    <button
                        type="button"
                        onClick={() => setShowAdvanced(v => !v)}
                        className="w-full px-5 py-4 flex items-center justify-between text-left hover:bg-[var(--surface-variant)]/50 transition-colors cursor-pointer"
                    >
                        <span className="text-xs font-black uppercase tracking-widest text-[var(--on-surface)]">
                            MRP, Opening Stock, Alternate Unit &amp; Batch Controls (Optional)
                        </span>
                        {showAdvanced ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                    </button>
                    {showAdvanced && (
                        <div className="px-5 pb-5 pt-2 border-t border-[var(--border)]/60 space-y-4">
                            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                                <div>
                                    <label htmlFor="item-opening-qty" className={LABEL_CLS}>Opening Qty ({unit || 'pcs'})</label>
                                    <input
                                        id="item-opening-qty"
                                        type="number"
                                        min="0"
                                        step="0.01"
                                        value={openingStock}
                                        onChange={e => setOpeningStock(e.target.value)}
                                        placeholder="0"
                                        className={INPUT_CLS}
                                    />
                                </div>
                                <div>
                                    <label htmlFor="item-rate" className={LABEL_CLS}>Opening / Std Rate (₹)</label>
                                    <input
                                        id="item-rate"
                                        type="number"
                                        min="0"
                                        step="0.01"
                                        value={rate}
                                        onChange={e => setRate(e.target.value)}
                                        placeholder="0.00"
                                        className={INPUT_CLS}
                                    />
                                </div>
                                <div>
                                    <label htmlFor="item-mrp" className={LABEL_CLS}>MRP (₹)</label>
                                    <input
                                        id="item-mrp"
                                        type="number"
                                        min="0"
                                        step="0.01"
                                        value={mrpRate}
                                        onChange={e => setMrpRate(e.target.value)}
                                        placeholder="0.00"
                                        className={INPUT_CLS}
                                    />
                                    {Number(mrpRate)>0 && <label className="mt-2 flex gap-2 items-center text-xs">
                                        <input type="checkbox" checked={allowMrp} onChange={e=>setAllowMrp(e.target.checked)}/>
                                        Allow MRP modification in voucher
                                    </label>}
                                </div>
                                <div>
                                    <label htmlFor="item-reorder" className={LABEL_CLS}>Reorder Level</label>
                                    <input
                                        id="item-reorder"
                                        type="number"
                                        min="0"
                                        step="1"
                                        value={reorderLevel}
                                        onChange={e => setReorderLevel(e.target.value)}
                                        placeholder="0"
                                        className={INPUT_CLS}
                                    />
                                </div>
                            </div>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                <div>
                                    <label htmlFor="item-alt-unit" className={LABEL_CLS}>Alternate Unit</label>
                                    <input
                                        id="item-alt-unit"
                                        type="text"
                                        value={additionalUnit}
                                        onChange={e => setAdditionalUnit(e.target.value)}
                                        placeholder="e.g. Box"
                                        className={INPUT_CLS}
                                    />
                                </div>
                                <div>
                                    <label htmlFor="item-conversion" className={LABEL_CLS}>1 Alt Unit = How Many {unit || 'pcs'}?</label>
                                    <input
                                        id="item-conversion"
                                        type="number"
                                        min="0"
                                        step="0.01"
                                        value={conversion}
                                        onChange={e => setConversion(e.target.value)}
                                        placeholder="e.g. 12"
                                        className={INPUT_CLS}
                                    />
                                </div>
                            </div>
                            <div className="flex flex-wrap gap-5 pt-1">
                                <label className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--on-surface)] cursor-pointer">
                                    <input type="checkbox" checked={isBatchWise} onChange={e => setIsBatchWise(e.target.checked)} />
                                    Maintain in Batches
                                </label>
                                <label className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--on-surface)] cursor-pointer">
                                    <input type="checkbox" checked={hasMfgDate} onChange={e => setHasMfgDate(e.target.checked)} />
                                    Track Mfg Date
                                </label>
                                <label className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--on-surface)] cursor-pointer">
                                    <input type="checkbox" checked={isPerishable} onChange={e => setIsPerishable(e.target.checked)} />
                                    Use Expiry Dates
                                </label>
                            </div>
                            <div>
                                <label htmlFor="item-narration" className={LABEL_CLS}>Notes / Narration</label>
                                <textarea
                                    id="item-narration"
                                    rows={2}
                                    value={narration}
                                    onChange={e => setNarration(e.target.value)}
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
                        disabled={saving || !name.trim() || !unit.trim()}
                        className="flex-[2] h-12 bg-gradient-to-r from-[var(--primary)] to-[var(--secondary)] text-white rounded-2xl shadow-lg font-bold uppercase tracking-wider text-xs flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                    >
                        {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
                        <span>{saving ? 'Saving...' : onQueued ? 'Save & use in invoice' : 'Create Item in Tally'}</span>
                    </button>
                </div>
            </div>
        </div>
    );
}
