import {useEffect,useRef,useState} from 'react';
import {drawStrokes,paintMark,maxPoints,sealOptions,sealStyles,sealShapes,sealColors} from '../lib/invoiceMarks.mjs';

import {prepareSignature} from '../lib/signaturePng.mjs';

export function InvoiceMarkEditor({name,value,onChange,busy,onBusy}) {
    const fileInput=useRef(null);
    async function upload(event) {
        const file=event.target.files?.[0];
        event.target.value='';
        if(!file || busy) return;
        onBusy(true);
        setNotice('');
        try {
            const png=await prepareSignature(file);
            onChange({...value,signed:true,strokes:[],png,signature_size:135,signature_ink:135});
            setNotice('Check the preview. Save for company to use this PNG on all devices.');
        } catch(error) {
            setNotice(error.message || 'Try a clearer signature photo.');
        } finally {onBusy(false);}
    }
    const preview=useRef(null),pad=useRef(null),pen=useRef(null);
    const [notice,setNotice]=useState('');
    const update=patch=>onChange({...value,...patch});
    const seal=sealOptions(value);
    const setSeal=(key,next)=>update({seal_options:{...seal,[key]:next},
        ...(key==='color'?{ink:next==='red'?'red':'blue'}:{})});
    const redraw=strokes=>{
        if(!pad.current)return;
        const ctx=pad.current.getContext('2d');
        ctx.clearRect(0,0,1024,256);
        drawStrokes(ctx,strokes,0,0,1024,256,false);
    };
    useEffect(()=>{
        if(preview.current) paintMark(preview.current,name,value);
        redraw(value.strokes);
    },[value,name]);
    function point(e) {
        const r=pad.current.getBoundingClientRect();
        return Math.round(Math.min(511,Math.max(0,(e.clientX-r.left)*512/r.width)))+
            Math.round(Math.min(127,Math.max(0,(e.clientY-r.top)*128/r.height)))*512;
    }
    function start(e) {
        if(busy || pen.current || e.button!==0)return;
        setNotice('');
        e.currentTarget.setPointerCapture(e.pointerId);
        pen.current={id:e.pointerId,path:[point(e)],left:maxPoints-value.strokes.flat().length};
    }
    function move(e) {
        const p=pen.current;
        if(p?.id!==e.pointerId || p.full)return;
        const n=point(e),last=p.path.at(-1);
        if(Math.hypot(n%512-last%512,(n>>9)-(last>>9))<1.8)return;
        if(p.path.length>=p.left) {
            p.full=true;setNotice('Stroke too long. Undo or clear and sign again.');
            redraw(value.strokes);return;
        }
        p.path.push(n);
        redraw([...value.strokes,p.path]);
    }
    function finish(e) {
        const p=pen.current;
        if(p?.id!==e.pointerId)return;
        pen.current=null;
        if(!p.full && e.type==='pointerup' && p.path.length>1)
            update({strokes:[...value.strokes,p.path]});
        else redraw(value.strokes);
    }
    return <fieldset disabled={busy} className="mark-editor">
        <label>Automatic company seal<input type="checkbox" role="switch" checked={value.seal}
            onChange={e=>update({seal:e.target.checked})}/></label>
        {value.seal && <div className="seal-choices">
            {Object.entries({style:sealStyles,shape:sealShapes,color:sealColors}).map(([key,options])=>
                <div key={key} className="mark-buttons" role="group" aria-label={'Seal '+key}>
                    {Object.entries(options).map(([id,label])=><button type="button" key={id}
                        aria-pressed={seal[key]===id} onClick={()=>setSeal(key,id)}>
                        {key==='color'?<><i style={{background:label}}/>{id[0].toUpperCase()+id.slice(1)}</>:label}
                    </button>)}
                </div>)}
            {['size','opacity'].map(key=><label key={key}>
                {key==='size'?'Seal size':'Seal darkness'}
                <input type="range" min={key==='size'?60:30} max="100" step="5" value={seal[key]}
                    onChange={e=>setSeal(key,e.target.valueAsNumber)}/>
                <output>{seal[key]}%</output>
            </label>)}
        </div>}
        <p id="signature-photo-tip" className="mark-photo-tip" role="note">
            Use <mark>plain white paper</mark> and a <mark>blue or black pen</mark>. Take a <mark>clear photo</mark> without shadows.
        </p>
        <input hidden ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp"
            aria-label="Signature photo" onChange={upload}/>
        <div className="mark-buttons">
            <button type="button" disabled={busy} aria-describedby="signature-photo-tip" onClick={()=>fileInput.current.click()}>
                {busy?'Reading photo...':(value.png?'Replace signature photo':'Upload signature photo')}
            </button>
        </div>
        <small>JPG, PNG or WebP. Up to 12 MB. Only the cropped transparent PNG is uploaded.</small>
        <label>Use signature<input type="checkbox" role="switch" checked={value.signed}
            onChange={e=>update({signed:e.target.checked})}/></label>
        {value.png && <div className="mark-buttons">
            <button type="button" onClick={()=>{setNotice('');update({png:null,signed:true,strokes:[]});}}>Draw instead</button>
            <button type="button" onClick={()=>{setNotice('');update({png:null,signed:false,strokes:[]});}}>Remove PNG</button>
        </div>}
        {value.signed && !value.png && <>
            <small>Draw with your finger or mouse, or upload a photo to replace the signature.</small>
            <canvas className="mark-pad" ref={pad} width="1024" height="256" aria-label="Draw signature here"
                onPointerDown={start} onPointerMove={move} onPointerUp={finish}
                onPointerCancel={finish} onLostPointerCapture={finish}/>
            <div className="mark-buttons">
                <button type="button" disabled={!value.strokes.length} onClick={()=>{setNotice('');update({strokes:value.strokes.slice(0,-1)});}}>Undo</button>
                <button type="button" disabled={!value.strokes.length} onClick={()=>{setNotice('');update({strokes:[]});}}>Clear</button>
            </div>
        </>}
        {value.signed && <div className="mark-size">
            <div><label htmlFor="signature-size">Signature size</label>
                <output htmlFor="signature-size">{value.signature_size ?? 100}%</output>
                <button type="button" onClick={()=>update({signature_size:100})}>Reset</button>
            </div>
            <input id="signature-size" type="range" min="50" max="150" step="5"
                value={value.signature_size ?? 100} aria-valuetext={(value.signature_size ?? 100)+'%'}
                onChange={e=>update({signature_size:e.target.valueAsNumber})}/>
            <div><small>Smaller</small><small>Larger</small></div>
        </div>}
        {value.signed && <div className="mark-size mark-ink">
            <div><label htmlFor="signature-ink">Ink intensity</label>
                <output htmlFor="signature-ink">{value.signature_ink ?? 100}%</output>
                <button type="button" onClick={()=>update({signature_ink:100})}>Reset</button>
            </div>
            <input id="signature-ink" type="range" min="25" max="175" step="5"
                value={value.signature_ink ?? 100} aria-valuetext={(value.signature_ink ?? 100)+'%'}
                onChange={e=>update({signature_ink:e.target.valueAsNumber})}/>
            <div><small>Light</small><small>Dark</small></div>
        </div>}
        {notice && <p role="status">{notice}</p>}
        {(value.seal || value.signed) && <div className="mark-proof">
            <strong>for {name}</strong>
            <canvas width="1200" height="300" ref={preview}/>
            <span>Authorised Signatory</span>
        </div>}
        <small>Applies to this company’s sales PDFs, including queued bills and reprints. Only grant Invoice Signature access to trusted users.</small>
    </fieldset>;
}
