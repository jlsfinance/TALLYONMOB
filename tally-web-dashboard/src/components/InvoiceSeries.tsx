import {useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import {supabase} from '@/lib/supabase';
import {readAllPages} from '../lib/readAllPages.mjs';
import {invoiceSeriesKey, recommendSeries,seriesSuffix,savedSeriesOption} from '../lib/invoiceSeries.mjs';

type Option = {
    kind: string; series: string; prefix: string; next_number: string | null;
    party_last: string | null; numbering: string | null;
};

export function useInvoiceSeries(company:string, date:string, party:string,saved?:any) {
    const [kindChoice,setKindChoice] = useState('');
    const [choice,setChoice] = useState('');
    const [manual,setManual] = useState<{key:string; value:string} | null>(null);
    const query = useQuery<Option[]>(['invoice-series',company,date,party],async()=>{
        const {data,error} = await readAllPages(()=>supabase.rpc('invoice_series_options',{
            p_company:company, p_date:date, p_party:party || null
        }),500);
        if(error) throw error;
        return data.length ? data : [{kind:'Sales',series:'Default',prefix:'',next_number:null,party_last:null,numbering:null}];
    },{enabled:!!company && !!date,retry:1,refetchOnWindowFocus:true,staleTime:0});
    const loaded = query.data || [];
    const original = saved ? savedSeriesOption(loaded,saved) : null;
    const originalKey = original ? invoiceSeriesKey(original) : '';
    const options = original && !loaded.some(row=>invoiceSeriesKey(row)===originalKey)
        ? [original,...loaded] : loaded;
    const kinds = Array.from(new Set(options.map(row=>row.kind)));
    const kind = kindChoice || original?.kind || recommendSeries(options)?.kind || (kinds.length===1 ? kinds[0] : '');
    const seriesRows = options.filter(row=>row.kind===kind);
    const selected = choice ? seriesRows.find(row=>invoiceSeriesKey(row)===choice) : original?.kind===kind ? original : recommendSeries(seriesRows);
    const key = selected ? invoiceSeriesKey(selected) : '';
    const number = manual && manual.key===key ? manual.value : original && key===originalKey
        ? saved.voucher_number : selected?.next_number || '';
    const changed = !!original && (key!==originalKey || number!==saved.voucher_number);
    const choose = (key:string) => {setChoice(key); setManual(null);};
    const chooseKind = (value:string) => { setKindChoice(value); choose(''); };
    return {changed,reserved:!!original && !changed,kinds,kind,chooseKind,seriesRows,selected,key,number,choose,loading:query.isFetching,error:query.isError,
        reset:()=>chooseKind(''), reload:()=>{setManual(null);void query.refetch();},
        edit:(value:string)=>{setKindChoice(kind);setChoice(key);setManual({key,value});}};
}

export function InvoiceSeries({model,disabled}:{model:ReturnType<typeof useInvoiceSeries>;disabled:boolean}) {
    const {kinds,kind,chooseKind,seriesRows,selected,key,number,choose,loading,error,reload,edit}=model;
    const field='mt-1.5 w-full min-w-0 rounded-xl border border-[#314259] bg-[#0B1118] px-3 py-3 text-sm font-semibold text-white focus:border-[#00E599]';
    const automatic = /^auto(matic)?$/i.test(selected?.numbering?.trim() || '');
    return <fieldset disabled={loading || disabled} className="min-w-0 bg-[#121B24] border border-[#1E2B38] rounded-2xl p-4 text-slate-300">
        {error ? <div role="alert">Couldn’t load invoice series. <button type="button" className="text-[#00E599]" onClick={reload}>Retry</button></div> :
        loading ? <p role="status">Checking invoice numbers…</p> : <>
            <div className="grid gap-3 sm:grid-cols-2 text-xs">
                <label className="min-w-0 sm:col-span-2">Sales voucher type
                    <select aria-label="Sales voucher type" className={field} value={kind} onChange={e=>chooseKind(e.target.value)}>
                        <option value="" disabled>Choose a voucher type</option>
                        {kinds.map(name=><option key={name} value={name}>{name}</option>)}
                    </select>
                </label>
                <label className="min-w-0">Invoice series
                    <select aria-label="Invoice series" className={field} disabled={!kind} value={key}
                        onChange={e=>{chooseKind(kind); choose(e.target.value);}}>
                        <option value="" disabled>Choose a series</option>
                        {seriesRows.map(row=><option key={invoiceSeriesKey(row)} value={invoiceSeriesKey(row)}>
                            {row.series || 'Default'}{row.next_number?' · '+row.prefix+'#'+seriesSuffix(row):''}
                        </option>)}
                    </select>
                </label>
                <label className="min-w-0">Invoice number
                    <input className={field+' font-mono'} value={number} onChange={e=>edit(e.target.value)}
                        disabled={!selected || (automatic && (model.reserved || !!selected.next_number))} placeholder="Enter number" autoComplete="off" maxLength={16}/>
                </label>
            </div>
            <p className="mt-2 text-xs text-slate-400" role="status">
                {model.reserved && automatic?'Automatic numbering. The saved number is reserved for this invoice.':!kind?'Choose the Sales voucher type from Tally.':!selected?'Choose an invoice series.':!selected.next_number?'No matching sequence this financial year. Check the first number in Tally.':
                    (selected.party_last?'Previously used for this customer. ':'')+(automatic?'Automatic numbering. Tally assigns the final number.':'Suggested from synced and queued invoices. Tally confirms the final number.')}
            </p>
            <button type="button" className="mt-2 py-1 text-xs text-[#00E599]" onClick={reload}>Refresh synced voucher types &amp; numbers</button>
        </>}
    </fieldset>;
}
