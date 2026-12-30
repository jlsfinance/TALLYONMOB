import {useQuery,useQueryClient} from '@tanstack/react-query';
import {supabase} from '@/lib/supabase';
import {useEffect, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {Check, Search, SlidersHorizontal, X} from 'lucide-react';
import {SECTION_FIELD_GROUPS as sections} from '@/lib/voucherExtendedFields.mjs';
import './InvoiceFields.css';

export const extraItemFields = ['item_description','godown_name','batch_name','cost_centre','mfg_date',
    'expiry_date','tracking_number','order_number','actual_quantity','billed_quantity'];

const names: Record<string,string> = {
    narration:'Narration / notes', reference_number:'Reference number', voucher_number_series:'Number series',
    is_optional:'Optional voucher', is_post_dated:'Post-dated voucher', mrp_rate:'MRP', hsn_code:'HSN', gst_rate:'Item GST %',
    cess_rate:'Cess', item_discount:'Item discount', godown_name:'Godown', batch_name:'Batch / Lot',
    mfg_date:'Manufacturing date', actual_quantity:'Actual qty', billed_quantity:'Billed qty',
    additional_ledgers:'Additional ledgers', tax_mode:'GST treatment', round_off:'Round off', auto_round:'Automatic rounding',
    same_address:'Ship to same address', party_address:'Billing address', consignee_address:'Shipping address',
    party_mailing_name:'Billing name', party_gstin:'Party GSTIN', gst_registration_type:'GST registration type',
    bill_allocations:'Bill-by-bill references', cost_centre_allocations:'Cost centre allocations',
    include_previous:'Previous balance', irn:'IRN', irn_ack_no:'IRN acknowledgement no.', irn_ack_date:'IRN acknowledgement date',
    is_reverse_charge:'Reverse charge', is_ecommerce_supply:'E-commerce supply',
};
function label(key:string) {
    return names[key] || key.replace(/^eway_/,'').replace(/_/g,' ').replace(/\b(gstin|gst|lr|lut|rr)\b/g,s=>s.toUpperCase())
        .replace(/^./,s=>s.toUpperCase());
}

type Mode = 'invoice' | 'voucher' | 'edit';
type Group = [string,string[]];
function fieldGroups(mode:Mode, series:boolean, separate:boolean, requiredNumber:boolean):Group[] {
    const quick = mode==='invoice';
    const groups:Group[] = [
        ['Basic details',quick ? ['payment_mode','include_previous','narration'] : [
            ...(!series && !requiredNumber ? ['voucher_number'] : []), ...(!series ? ['voucher_number_series'] : []),
            'reference_number','reference_date','effective_date','is_optional','is_post_dated','narration']],
        ['Items',quick ? ['mrp_rate','hsn_code','item_discount','gst_rate'] : ['mrp_rate','hsn_code','unit','item_discount','gst_rate','cess_rate',...extraItemFields]],
        ['Totals',quick ? ['bill_discount','auto_round'] : ['tax_mode','additional_ledgers','bill_discount','round_off','auto_round']],
        ['Billing',sections.party.filter(k=>!quick || k!=='gst_registration_type')],
        ['Delivery', [...(!separate && (quick || (mode==='voucher' && series)) ? ['same_address'] : []),
            ...sections.consignee.filter(k=>!separate || !['consignee_name','consignee_address','consignee_state'].includes(k))]],
        ['E-way bill & transport',sections.eway],['E-invoice',sections.einvoice]
    ];
    if (!quick) groups.push(['Dispatch',sections.dispatch],['Orders',sections.order],
        ['GST & export',sections.statutory],['Allocations',['bill_allocations','cost_centre_allocations']]);
    return groups;
}

function read(key:string):string[] {
    try {
        const values = JSON.parse(localStorage.getItem(key) || '[]');
        return Array.isArray(values) ? values.filter(v=>typeof v==='string') : [];
    } catch { return []; }
}

export function useInvoiceFields(user:string,company:string,mode:Mode,series:boolean, separate=false, requiredNumber=false) {
    const key = JSON.stringify(['syncora.invoiceFields.v1',user,company]);
    const client = useQueryClient();
    const queryKey = ['invoice-fields',user,company];
    const ready = !!user && !!company;
    const settings = useQuery<string[]>(queryKey,async()=>{
        const {data,error}=await supabase.from('invoice_field_preferences').select('hidden')
            .eq('user_id',user).eq('company_id',company).maybeSingle();
        if(error) throw error;
        const values = data?.hidden ?? read(key);
        if(data) try {localStorage.setItem(key,JSON.stringify(values));} catch {}
        return values;
    },{enabled:ready,retry:1,refetchOnWindowFocus:false,staleTime:0});
    const [draft,setDraft]=useState<{key:string,off:string[]}|null>(null);
    const [revealed,setRevealed]=useState<{key:string,fields:string[]}|null>(null);
    const [saving,setSaving]=useState(false);
    const [error,setError]=useState('');
    useEffect(()=>{setDraft(null);setRevealed(null);setError('');},[key]);
    const off=new Set(settings.data ?? read(key));
    const editing=draft?.key===key ? draft : null;
    const groups = fieldGroups(mode,series,separate,requiredNumber);
    const keys = groups.flatMap(([,items])=>items);
    const available = new Set(keys);
    const hidden = (field:string) => available.has(field) && off.has(field)
        && !(revealed?.key===key && revealed.fields.includes(field));
    const count = keys.filter(hidden).length;
    function reveal(fields:string[]) {
        setRevealed(prev=>({key,fields:[...new Set([...(prev?.key===key ? prev.fields : []),...fields])]}));
    }
    function change(items:string[],show:boolean) {
        const next = new Set(editing?.off);
        for (const item of items) show ? next.delete(item) : next.add(item);
        if (show && available.has('same_address') && items.some(k=>sections.consignee.includes(k))) next.delete('same_address');
        setDraft({key,off:[...next]});
    }
    async function save() {
        if(!editing || saving || !ready) return;
        setSaving(true);
        setError('');
        try {
            await client.cancelQueries({queryKey});
            const {error}=await supabase.from('invoice_field_preferences').upsert(
                {user_id:user,company_id:company,hidden:editing.off},{onConflict:'user_id,company_id'});
            if(error) throw error;
            client.setQueryData(queryKey,editing.off);
            try {localStorage.setItem(key,JSON.stringify(editing.off));} catch {}
            setRevealed(null);
            setDraft(null);
        } catch {
            setError('Could not save fields. Check your connection and retry.');
        } finally {setSaving(false);}
    }
    const controls = <div className="invoice-field-bar">
        <button type="button" aria-haspopup="dialog" disabled={!ready || settings.isFetching || saving}
            onClick={()=>{if(settings.isError){void settings.refetch();return;}setError('');setDraft({key,off:[...off]});}}>
            <SlidersHorizontal size={16}/> {settings.isError ? "Retry loading fields" : "Fields"} {count>0 && <span>{count} hidden</span>}
        </button>
        {count>0 && <button type="button" onClick={()=>reveal(keys)}>Show all temporarily</button>}
        {revealed?.key===key && off.size>0 && <button type="button" onClick={()=>setRevealed(null)}>Restore saved fields</button>}
        {editing && createPortal(<Picker groups={groups} hidden={k=>editing.off.includes(k)} change={change}
            saving={saving} error={error} save={save} close={()=>{if(!saving)setDraft(null);}}/>,document.body)}
    </div>;
    return {hidden, controls,
        revealContacts:()=>reveal([...sections.party,...sections.consignee,'same_address']),
        revealAmounts:()=>reveal(['gst_rate','cess_rate','item_discount','bill_discount','additional_ledgers','round_off'])
    };
}

function Picker({groups,hidden,change,close,saving,error,save}:{
    groups:Group[]; hidden:(key:string)=>boolean; change:(items:string[],show:boolean)=>void;
    close:()=>void; saving:boolean; error:string; save:()=>void;
}) {
    const ref=useRef<HTMLDialogElement>(null);
    const [query,setQuery]=useState('');
    useEffect(()=>{
        const dialog=ref.current!;
        dialog.showModal();
        const previous = document.body.style.overflow;
        document.body.style.overflow='hidden';
        return ()=>{dialog.close();document.body.style.overflow=previous;};
    },[]);
    const keys=groups.flatMap(([,items])=>items);
    const term=query.trim().toLowerCase();
    const results=groups.map(([title,items]):Group=>[title,items.filter(key=>
        (title+' '+label(key)+' '+key.replace(/_/g,' ')).toLowerCase().includes(term))]).filter(([,items])=>items.length);
    return <dialog ref={ref} className="invoice-field-picker" aria-label="Invoice fields"
        onCancel={e=>{e.preventDefault();close();}} onClick={e=>{if(e.target===e.currentTarget)close();}}>
        <div className="if-body" aria-busy={saving}>
            <header><strong>Invoice fields</strong><button type="button" onClick={close} aria-label="Close fields"><X size={20}/></button></header>
            <p>Required fields stay visible. Hidden values are kept and still count towards totals.</p>
            <div className="if-search"><Search size={17}/><input type="search" value={query} placeholder="Search fields" aria-label="Search fields" onChange={e=>setQuery(e.target.value)}/></div>
            <div className="if-presets">
                <button type="button" disabled={saving} onClick={()=>change(keys,false)}>Required only</button>
                <button type="button" disabled={saving} onClick={()=>change(keys,true)}>Show all</button>
            </div>
            <div className="if-list" key={term}>
                {!results.length && <p>No matching fields</p>}
                {results.map(([title,items])=>{
                    const all=items.every(k=>!hidden(k));
                    return <section key={title}>
                        <h3>{title}<button type="button" disabled={saving} onClick={()=>change(items,!all)}>{all?'Hide':'Show'} {term?'matches':'group'}</button></h3>
                        {items.map(k=><label key={k}>{label(k)}<input type="checkbox" role="switch" checked={!hidden(k)}
                            disabled={saving} onChange={e=>change([k],e.target.checked)}/></label>)}
                    </section>;
                })}
            </div>
            <footer><small role="status">{error || "Save for this company on all your devices."}</small>
                <button type="button" disabled={saving} onClick={save}><Check size={16}/> {saving ? "Saving..." : "Done"}</button></footer>
        </div>
    </dialog>;
}
