import {useState} from 'react';

type Ledger = {name:string};
export function useSalesLedger(ledgers:Ledger[]) {
    const [choice,choose] = useState('');
    const value = ledgers.some(row=>row.name===choice) ? choice :
        !choice && ledgers.length===1 ? ledgers[0].name : '';
    return {ledgers,value,choose};
}

export function SalesLedger({model,disabled,retry}:{model:ReturnType<typeof useSalesLedger>;disabled:boolean;retry:()=>void}) {
    return <div className="min-w-0 rounded-2xl bg-[#121B24] border border-[#1E2B38] p-4 text-xs text-slate-300">
        <label>Sales Ledger
            <select aria-label="Sales Ledger" className="block mt-1.5 w-full rounded-xl border border-[#314259] bg-[#0B1118] p-3 text-base text-white"
                value={model.value} disabled={disabled} onChange={e=>model.choose(e.target.value)}>
                <option value="">Select sales ledger</option>
                {model.ledgers.map(row=><option key={row.name} value={row.name}>{row.name}</option>)}
            </select>
        </label>
        {!model.ledgers.length && !disabled && <p className="mt-2">No sales ledger found. Sync Sales Accounts from Tally.{' '}
            <button className="text-[#00E599]" type="button" onClick={retry}>Retry</button></p>}
    </div>;
}
