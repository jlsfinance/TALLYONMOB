import { useEffect, useState } from 'react';
import { format, startOfMonth, endOfMonth, subMonths } from 'date-fns';
import { RefreshCw } from 'lucide-react';
import './StatementPeriod.css';

type Range = {from: string; to: string};
export function StatementPeriod({range, year, onChange, refresh, asOf = false}: {
    range: Range; year: Range; onChange: (dates:Range)=>void; refresh: ()=>void; asOf?: boolean;
}) {
    const [draft,setDraft] = useState(range);
    useEffect(()=>setDraft(range),[range.from,range.to]);
    const date = (value:Date) => format(value,'yyyy-MM-dd');
    const now = new Date();
    const last = subMonths(now,1);
    const invalid = !draft.to || (!asOf && (!draft.from || draft.from > draft.to));
    const apply = (next:Range) => {setDraft(next);onChange(next);};
    return <section className="statement-period" aria-label="Report period">
        <div>
            {!asOf && <label>From<input type="date" value={draft.from} onChange={e=>setDraft({...draft,from:e.target.value})}/></label>}
            <label>{asOf?'As on':'To'}<input type="date" value={draft.to} onChange={e=>setDraft({...draft,to:e.target.value})}/></label>
            <button className="period-apply" disabled={invalid} onClick={()=>apply(draft)}>Apply</button>
            <button aria-label="Refresh statement" onClick={refresh}><RefreshCw size={16}/></button>
        </div>
        {invalid && <small role="alert">Choose valid dates in order.</small>}
        <div>
            <button onClick={()=>apply(year)}>Full FY</button>
            <button onClick={()=>apply({from:date(startOfMonth(now)),to:date(now)})}>{asOf?'Today':'This month'}</button>
            <button onClick={()=>apply({from:date(startOfMonth(last)),to:date(endOfMonth(last))})}>{asOf?'Last month end':'Last month'}</button>
        </div>
        <small>{asOf ? 'As on ' + range.to : range.from + ' – ' + range.to} · INR</small>
    </section>;
}
