import {createPortal} from 'react-dom';
import {useEffect,useRef,useState} from 'react';
import {ChevronRight, Landmark, QrCode, X} from 'lucide-react';
import {toast} from 'react-hot-toast';
import {useCompanyPayments} from '@/hooks/useCompanyPayments';
import {paymentUri} from '@/lib/companyPayments.mjs';
import {preferenceKey} from '@/lib/invoicePreferences.mjs';
import {useQrDataUrl} from '@/lib/qrCodeDataUrl';

const fields = [
    ['business_name','Payee name','Business name'],
    ['upi_id','UPI ID','yourname@bank'],
    ['bank_name','Bank name','Bank'],
    ['account_number','Account number','Account number'],
    ['ifsc_code','IFSC','11 characters'],
    ['bank_branch','Branch','Branch name']
] as const;

type InvoiceField = {visible:boolean; toggle:()=>void};
export function CompanyPaymentSettings({invoiceField}:{invoiceField?:InvoiceField}={}) {
    const state=useCompanyPayments();
    const [editing,setEditing]=useState<string>();
    const scope=JSON.stringify([state.user?.id,state.company?.id]);
    useEffect(()=>setEditing(undefined),[scope]);
    const description=state.loading ? 'Loading payment details…' : !state.canRead ? 'Billing access required'
        : state.error ? 'Could not load • Retry' : state.details.upi_id || 'Set up UPI, bank details and QR';
    const open=()=>state.error ? void state.retry() : setEditing(scope);
    const available=state.ready && !!state.details.upi_id && state.profile.qr_enabled;
    const hint=!state.ready ? description : !state.details.upi_id
        ? state.canManage ? 'Add a UPI ID for this company.' : 'Ask a billing manager to set up UPI.'
        : !state.profile.qr_enabled ? 'QR is turned off for this company.' : state.details.upi_id;
    return <>
        {invoiceField ? <div className="invoice-upi-field">
            <label><QrCode size={20} aria-hidden="true"/>
                <span>Show UPI QR<small>{hint}</small></span>
                <input type="checkbox" role="switch" aria-label="Show UPI QR" disabled={!available}
                    checked={available && invoiceField.visible} onChange={invoiceField.toggle}/>
            </label>
            {state.error ? <button type="button" onClick={open}>Retry</button> :
                state.ready && state.canManage && <button type="button" onClick={open}>
                    {!state.details.upi_id ? 'Set up UPI' : !state.profile.qr_enabled ? 'Manage company QR' : 'Edit payment settings'}
                </button>}
        </div> : <button type="button" className="payment-settings-launch" disabled={!state.ready && !state.error}
            onClick={open}>
            <Landmark size={19}/><span>Company Payment Settings<small>{description}</small></span><ChevronRight size={17}/>
        </button>}
        {editing===scope && state.ready && createPortal(<PaymentEditor state={state} close={()=>setEditing(undefined)}/>,document.body)}
    </>;
}

function PaymentEditor({state,close}:{state:ReturnType<typeof useCompanyPayments>,close:()=>void}) {
    const [previous]=useState(state.previous);
    const [draft,setDraft]=useState(()=>{
        if (previous || !state.canManage || state.profile.upi_id) return state.profile;
        try {
            const key=preferenceKey(state.user.id,state.company.id,false);
            const old=JSON.parse(localStorage.getItem(key!) || 'null');
            return {...state.profile,upi_id:old?.upiId ?? localStorage.getItem('upi_'+state.company.id) ?? ''};
        } catch {return state.profile;}
    });
    const [error,setError]=useState('');
    const [busy,setBusy]=useState(false);
    const dialog=useRef<HTMLDialogElement>(null);
    const qr=useQrDataUrl(draft.qr_enabled ? paymentUri(draft,'','') : '',320);
    useEffect(()=>{
        const el=dialog.current!;
        el.showModal();
        const dismiss=(e:Event)=>{e.preventDefault();if(!el.querySelector('button[type="submit"]:disabled'))close();};
        document.addEventListener('syncora:close-search',dismiss);
        return ()=>{document.removeEventListener('syncora:close-search',dismiss); el.close();};
    },[]);
    return <dialog ref={dialog} className="workspace-sheet payment-editor" aria-labelledby="payment-heading"
        onCancel={e=>{e.preventDefault();if(!busy)close();}}
        onClick={e=>{e.stopPropagation();if(e.target===e.currentTarget&&!busy)close();}}>
        <form onSubmit={async e=>{
            e.preventDefault();e.stopPropagation();
            if (busy || !state.canManage) return;
            setError('');setBusy(true);
            try {await state.save(draft,previous);toast.success('Company payment settings saved');close();}
            catch (err:any) {setError(err?.message || 'Unable to save payment settings.');setBusy(false);}
        }}>
            <header><div><strong id="payment-heading">Company Payment Settings</strong><small>{state.company.name}</small></div>
            <button type="button" disabled={busy} onClick={close} aria-label="Close payment settings"><X size={19}/></button></header>
            <div className="payment-editor-body">
                <p>{!state.canManage ? 'View only. Billing Manage permission is required to edit.' :
                    previous ? 'Changes apply to this company across devices. Existing payment links keep their original payee.' :
                    'Review these details before saving them for everyone in this company.'}</p>
                <fieldset disabled={busy || !state.canManage}>
                    {fields.map(([key,title,placeholder])=><label key={key}>{title}
                        <input autoComplete="off" spellCheck={false} value={draft[key]} placeholder={placeholder}
                            onChange={e=>setDraft({...draft,[key]:e.target.value})}/>
                    </label>)}
                    <label className="payment-toggle"><input type="checkbox" checked={draft.qr_enabled}
                        onChange={e=>setDraft({...draft,qr_enabled:e.target.checked})}/>Show payment QR on sales invoices and payment screens</label>
                </fieldset>
                {qr && <div className="payment-example"><img width={96} height={96} src={qr} alt="Company UPI preview"/>
                    <small>Check the payee in your UPI app before sharing. Each sales invoice adds its own amount.</small></div>}
            </div>
            {state.canManage && <footer>{error && <p role="alert">{error}</p>}
                <button disabled={busy} type="submit">{busy?'Saving…':'Save for company'}</button></footer>}
        </form>
    </dialog>;
}
