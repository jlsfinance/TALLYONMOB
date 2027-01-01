import { useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { orderTotal, visitReport } from '../lib/fieldVisits.mjs';

type Line = {item:string; qty:string; price:string};
type Visit = {party:string; start:string; end?:string; arrival:string; departure?:string; notes:string; lines:Line[]};
const blank = () => ({item:'',qty:'1',price:''});
const money = new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'});
function locate():Promise<string> {
    return new Promise((resolve,reject)=>{
        const fail=()=>reject(Error('Location unavailable. Allow access or turn off location and retry.'));
        if(!navigator.geolocation) return fail();
        navigator.geolocation.getCurrentPosition(({coords:c})=>{
            resolve([c.latitude.toFixed(5),c.longitude.toFixed(5)].join(', ')+' ±'+Math.round(c.accuracy)+' m');
        },fail,{timeout:12000,maximumAge:0,enableHighAccuracy:true});
    });
}

export default function FieldVisitsPage(){
    const {user, selectedCompany, can}=useAuth() as any;
    if(!selectedCompany?.id || !user?.id || !can('Vouchers:Create')) return <p>Company voucher creation access required.</p>;
    const scope='visits-v1:'+user.id+':'+selectedCompany.id;
    return <Log key={scope} scope={scope} company={selectedCompany.name} exportAllowed={can('Reports:Export')}/>;
}

function Log({scope,company,exportAllowed}:{scope:string;company:string;exportAllowed:boolean}){
    const [visits,setVisits]=useState<Visit[]>(()=>{
        try { return JSON.parse(sessionStorage.getItem(scope)||'[]'); } catch { return []; }
    });
    const [gps,setGps]=useState(false);
    const [party,setParty]=useState('');
    const [line,setLine]=useState(blank);
    const [pending,setPending]=useState(false);
    const [message,setMessage]=useState('');
    const current=visits[0]?.end ? null : visits[0];
    function save(next:Visit[]){
        setVisits(next);
        try { sessionStorage.setItem(scope,JSON.stringify(next)); setMessage(''); }
        catch { setMessage('Browser storage unavailable. These entries will disappear on refresh.'); }
    }
    function update(fields:Partial<Visit>){
        if(current) save([{...current,...fields},...visits.slice(1)]);
    }
    async function record(){
        if(!current && !party.trim()) return setMessage('Enter a customer or shop name.');
        if(current && (line.item || line.price || line.qty!=='1')) return setMessage('Add the item or clear the item fields before checking out.');
        setPending(true);
        try {
            const point=gps ? await locate() : '';
            const time=new Date().toISOString();
            if(current) update({end:time,departure:point});
            else save([{party:party.trim(),start:time,arrival:point,notes:'',lines:[]},...visits]);
            setParty(''); setGps(false);
        } catch(e) { setMessage((e as Error).message); }
        finally { setPending(false); }
    }
    function add(){
        try { orderTotal([line]); }
        catch { return setMessage('Enter an item, positive quantity and non-negative rate.'); }
        update({lines:[...current!.lines,line]}); setLine(blank());
    }
    const closed=visits.filter(v=>v.end);
    function download(){
        const url=URL.createObjectURL(new Blob(['\uFEFF',visitReport(closed,company)],{type:'text/csv;charset=utf-8'}));
        const a=document.createElement('a');
        a.href=url; a.download='field-visits.csv'; a.click();
        setTimeout(()=>URL.revokeObjectURL(url),30000);
    }
    const input='w-full p-3 border border-[var(--border)] bg-[var(--surface)] rounded-xl';
    const btn='rounded-xl bg-blue-600 px-4 py-3 text-white font-semibold disabled:opacity-50';
    return <main className="max-w-2xl mx-auto p-4 pb-28 space-y-4 text-[var(--on-surface)]">
        <h1 className="text-2xl font-bold">Field visits · {company}</h1>
        <p className="text-sm">Visits and draft orders stay in this browser tab. Closing it can erase them. Nothing is sent to Tally or a manager.</p>
        <fieldset disabled={pending} className="rounded-2xl border border-[var(--border)] p-4 space-y-4">
            {!current ? <input className={input} placeholder="Customer or shop" aria-label="Customer or shop" maxLength={100} value={party} onChange={e=>setParty(e.target.value)}/> : <>
                <h2 className="font-bold">{current.party} · {new Date(current.start).toLocaleTimeString()}</h2>
                <p>{current.arrival}</p>
                <h3>Draft order</h3>
                {current.lines.map((l,i)=><div key={i} className="flex justify-between gap-2">
                    <span>{l.item} · {l.qty} × {money.format(+l.price)}</span>
                    <button onClick={()=>update({lines:current.lines.filter((_,j)=>j!==i)})}>Remove</button>
                </div>)}
                <strong>Subtotal {money.format(orderTotal(current.lines))}</strong>
                <div className="grid grid-cols-2 gap-2">
                    <input className={input+' col-span-2'} value={line.item} placeholder="Item and unit" aria-label="Item and unit" maxLength={100} onChange={e=>setLine({...line,item:e.target.value})}/>
                    <label>Quantity<input className={input} type="number" min="0" step="any" value={line.qty} onChange={e=>setLine({...line,qty:e.target.value})}/></label>
                    <label>Rate ₹<input className={input} type="number" min="0" step="0.01" value={line.price} onChange={e=>setLine({...line,price:e.target.value})}/></label>
                    <button className={btn} onClick={add}>Add item</button>
                    <button onClick={()=>setLine(blank())}>Clear fields</button>
                </div>
                <textarea className={input} aria-label="Visit notes" placeholder="Visit notes" value={current.notes} maxLength={500} onChange={e=>update({notes:e.target.value})}/>
            </>}
            <label className="block"><input type="checkbox" checked={gps} onChange={e=>setGps(e.target.checked)}/> Include my location once for this {current?'check-out':'check-in'}</label>
            <button className={btn} onClick={record}>{pending?'Locating…':current?'Check out':'Check in'}</button>
            <p role="status">{message}</p>
        </fieldset>
        <h2 className="font-bold">Completed visits ({closed.length})</h2>
        {closed.map(v=><details key={v.start} className="border-b py-2">
            <summary>{v.party} · {new Date(v.start).toLocaleString()} · {money.format(orderTotal(v.lines))}</summary>
            <p>Arrival {v.arrival}</p><p>Departure {new Date(v.end!).toLocaleString()} {v.departure}</p>
            <p>{v.notes}</p>{v.lines.map((l,i)=><p key={i}>{l.item} · {l.qty} × {money.format(+l.price)}</p>)}
        </details>)}
        {closed.length>0 && exportAllowed && <button className={btn} onClick={download}>Download CSV including saved locations</button>}
        {visits.length>0 && <button disabled={pending} className="block underline" onClick={()=>{if(confirm('Clear all visits and drafts for this company in this tab?')) {save([]);setLine(blank());setGps(false);}}}>Clear visit data</button>}
    </main>;
}
