import {mrpModes,mrpMode,setMrpMode} from '../lib/pdfMrp.mjs';
import {CompanyPaymentSettings} from '@/components/shared/CompanyPaymentSettings';
import {InvoiceMarkEditor} from '../components/InvoiceMarkEditor';
import {Fragment,useEffect,useRef,useState} from 'react';
import {Check,ChevronDown,LockKeyhole,RotateCcw,X} from 'lucide-react';
import {INVOICE_STYLES} from '../lib/invoiceThemes.mjs';
import {invoiceSections,voucherSections} from '../lib/invoicePreferences.mjs';


export function PdfSettings({canManage,accounting,initial,onClose,onSave,allowPayment,mark,companyName}) {
    const [markDraft,setMarkDraft]=useState(null);
    const [readingPhoto,setReadingPhoto]=useState(false);
    const [saving,setSaving]=useState(false);
    async function save() {
        setSaving(true);
        setError('');
        if(markDraft?.signed && !markDraft.png && !markDraft.strokes.length) {
            setSaving(false);
            setError('Draw or upload a signature, or turn off Signature.');
            return;
        }
        try { await onSave(draft,markDraft); }
        catch { setError('Could not save company settings. Check your connection and retry.'); }
        finally { setSaving(false); }
    }
    const [draft,setDraft]=useState(initial);
    const [error,setError]=useState('');
    const [tab,setTab]=useState('fields');
    const sheet=useRef(null);
    useEffect(()=>{sheet.current.showModal();},[]);
    const toggle=key=>setDraft(d=>({...d,hidden:d.hidden.includes(key)?d.hidden.filter(k=>k!==key):[...d.hidden,key]}));
    return <dialog className="pdf-settings" ref={sheet} aria-labelledby="pdf-title" onCancel={onClose}
        onClick={e=>{if(e.target===e.currentTarget)onClose();}}>
        <div>
            <header><div><h2 id="pdf-title">Invoice settings</h2><p>{accounting?'Accounting vouchers':'Invoices'} · PDF and preview</p></div>
                <button aria-label="Close settings" onClick={onClose}><X size={19}/></button></header>
            <nav>{['fields','style'].map(key=><button key={key} aria-pressed={key===tab} onClick={()=>setTab(key)}>{key==='fields'?'PDF fields':'Design'}</button>)}</nav>
            <section>
                {tab==='fields'?<>
                    <div className="pdf-locked"><LockKeyhole size={15}/>Date, document number and party name always appear.</div>
                    {allowPayment && <CompanyPaymentSettings invoiceField={{visible:!draft.hidden.includes('upi'),toggle:()=>toggle('upi')}} />}
                    {(accounting?voucherSections:invoiceSections).map(([label,fields],index)=>{
                        const keys=Object.keys(fields).filter(key=>key!=='upi');
                        return <details key={label} open={index===0}>
                            <summary>{label}<small>{keys.filter(k=>!draft.hidden.includes(k)).length} / {keys.length}</small><ChevronDown size={16}/></summary>
                            {keys.map(key=><Fragment key={key}><label>{fields[key]}<input type="checkbox" role="switch" checked={!draft.hidden.includes(key)} onChange={()=>toggle(key)}/></label>
                                 {key==='rate' && !accounting && <>
                                    <label>MRP
                                        <select style={{maxWidth:'75%',background:'inherit',color:'inherit',fontSize:13}}
                                            value={mrpMode(draft.hidden)} onChange={e=>{
                                                const mode=e.target.value;
                                                setDraft(d=>({...d,hidden:setMrpMode(d.hidden,mode)}));
                                            }}>
                                            <option value="">Off</option>
                                            {Object.entries(mrpModes).map(([id,text])=><option key={id} value={id}>{text}</option>)}
                                        </select>
                                    </label>
                                    {mrpMode(draft.hidden)==='actualMrp' ? <p>Uses line MRP or the current stock MRP, which may differ on older bills. Missing prices stay blank.</p>
                                        : mrpMode(draft.hidden) && draft.hidden.includes('rate') && <p>Enable Rate to show it as MRP.</p>}
                                </>}
                                {key==='sign' && !accounting && mark?.manager && canManage && !draft.hidden.includes('sign') &&
                                    (draft.hidden.includes('company') ? <p>Show Company name to enable the seal and signature.</p> :
                                    <InvoiceMarkEditor name={companyName} value={markDraft || mark.profile} onChange={setMarkDraft} busy={readingPhoto || saving} onBusy={setReadingPhoto}/>)}
                            </Fragment>)}
                        </details>;
                    })}
                    <button className="pdf-reset" onClick={()=>setDraft({...draft,hidden:draft.hidden.filter(k=>Object.hasOwn(mrpModes,k))})}><RotateCcw size={14}/> Show all fields</button>
                </>:<div className="invoice-template-grid">{INVOICE_STYLES.filter(item=>!accounting || item.id!=='prism-grid').map(item=><button key={item.id} className={'invoice-template-option '+(draft.style===item.id?'selected':'')}
                    onClick={()=>setDraft({...draft,style:item.id})}>
                    <span className={'invoice-template-mini invoice-template-mini-'+item.id} style={{'--template-color':item.color}}><i/><i/><i/></span>
                    <span><strong>{item.name}</strong><small>{item.subtitle}</small></span>{draft.style===item.id&&<Check size={15}/>}</button>)}</div>}
                <p>Only available data is shown. Check tax details before sharing.</p>
            </section>
            <footer>{error && <p role="alert">{error}</p>}<button disabled={readingPhoto || saving || !canManage} onClick={save}>
                {saving ? 'Saving…' : 'Save for company'}</button>
                <small>{canManage ? 'Applies to all parties on web and mobile' : 'Billing Manage permission required to save'}</small></footer>
        </div>
    </dialog>;
}

export function PdfPages({create,version,upiId,invoice,company}) {
    const root=useRef(null);
    const [error,setError]=useState(false);
    useEffect(()=>{
        let stopped=false,task;
        const container=root.current;
        container?.replaceChildren();
        setError(false);
        (async()=>{
            const [pdfjs,worker,doc]=await Promise.all([import('pdfjs-dist/legacy/build/pdf.mjs'),import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'),create()]);
            if(stopped)return;
            pdfjs.GlobalWorkerOptions.workerSrc=worker.default;
            task=pdfjs.getDocument({data:new Uint8Array(doc.output('arraybuffer')),useSystemFonts:true});
            const pdf=await task.promise;
            for(let i=1;i<=pdf.numPages&&!stopped;i++){
                const page=await pdf.getPage(i);
                const canvas=document.createElement('canvas');
                const viewport=page.getViewport({scale:1.6});
                canvas.width=viewport.width;canvas.height=viewport.height;
                canvas.setAttribute('aria-label','PDF page '+i);
                await page.render({canvasContext:canvas.getContext('2d'),viewport}).promise;
                if(!stopped)container.appendChild(canvas);
                page.cleanup();
            }
        })().catch(()=>{if(!stopped)setError(true);});
        return ()=>{stopped=true;task?.destroy();};
    },[version,upiId,invoice,company]);
    return <>{error && <p role="alert">PDF preview unavailable. Reopen settings to review the fields.</p>}<div hidden={error} className="personal-pdf" ref={root}/></>;
}
