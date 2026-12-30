import {useId} from 'react';
import {availableLedgers,postedLedger} from '../../lib/additionalLedgers.mjs';

export function AdditionalLedgers({rows,change,masters,party,account,hidden,priced}:{
    rows:any[], change:(rows:any[])=>void, masters:any[], party:string, account:string, hidden:boolean, priced?:any[]
}) {
    const list=useId();
    const choices=availableLedgers(masters,party,account);
    const control='mt-1 w-full rounded-xl bg-[var(--background)] border border-[var(--border)] text-[var(--on-surface)] p-2.5 text-sm';
    return <div hidden={hidden} className="space-y-2">
        <datalist id={list}>{choices.map(l=><option key={l.id || l.name} value={l.name}>{l.parent_group || l.parent}</option>)}</datalist>
        {rows.map((r,i)=>{
            const update=(patch:any)=>change(rows.map((row,j)=>i===j?{...row,...patch}:row));
            return <fieldset key={i} className="grid grid-cols-2 sm:grid-cols-6 gap-2 rounded-2xl border border-[var(--border)] p-3 text-xs font-semibold">
                <label className="col-span-2">Additional ledger
                    <input list={list} className={control} placeholder="Search Tally ledgers" value={r.ledger_name}
                        onChange={e=>{
                            const name=e.target.value;
                            const match=choices.find(l=>l.name===name);
                            update({ledger_name:name,gst_rate:match?.gst_rate ?? 0});
                        }}/></label>
                <label>Effect<select className={control} value={r.deduct?'minus':'plus'} onChange={e=>update({deduct:e.target.value==='minus'})}>
                    <option value="plus">Add</option><option value="minus">Subtract</option></select></label>
                <label>Calculate as<select className={control} value={r.mode} onChange={e=>update({mode:e.target.value})}>
                    <option value="amount">₹ Amount</option><option value="percent">% of items</option></select></label>
                <label>{r.mode==='percent'?'Percentage':'Amount (₹)'}<input className={control} type="number" step="any" min="0" value={r.value} onChange={e=>update({value:e.target.value})}/></label>
                <label>GST %<input className={control} type="number" min="0" max="100" step="any" value={r.gst_rate} onChange={e=>update({gst_rate:e.target.value})}/></label>
                <span className="self-center">{r.mode==='percent'?'On item subtotal · ':''}₹{(priced?.[i]?.amount ?? 0).toFixed(2)}</span>
                <button type="button" className="justify-self-end text-red-500 sm:col-start-6" onClick={()=>change(rows.filter((_,j)=>i!==j))}>Remove ledger</button>
            </fieldset>;
        })}
        <button type="button" className="rounded-xl border border-dashed border-blue-400 px-4 py-3 text-sm font-bold text-blue-600" onClick={()=>change([...rows,{...postedLedger('',0),value:''}])}>+ Add additional ledger</button>
        {rows.length>0 && <p className="text-xs text-[var(--text-muted)]">Check Add / Subtract and GST for each ledger. A 0% rate adds no tax.</p>}
    </div>;
}

export function LedgerSummary({rows=[]}:{rows?:any[]}) {
    return <>{rows.map((r,i)=><div className="contents" key={i}><dt>{r.ledger_name || 'Additional ledger'}</dt>
        <dd className="text-right font-mono">₹{r.amount.toFixed(2)}</dd></div>)}</>;
}
