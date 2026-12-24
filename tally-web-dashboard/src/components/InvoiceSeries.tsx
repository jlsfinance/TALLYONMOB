import {useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import {supabase} from '@/lib/supabase';
import {readAllPages} from '../lib/readAllPages.mjs';
import {invoiceSeriesKey, recommendSeries,seriesSuffix} from '../lib/invoiceSeries.mjs';

type Option = {
    kind: string; series: string; prefix: string; next_number: string | null;
    party_last: string | null; numbering: string | null;
};

export function useInvoiceSeries(company:string, date:string, party:string) {
    const [choice,setChoice] = useState('');
    const [manual,setManual] = useState<{key:string; value:string} | null>(null);
    const query = useQuery<Option[]>(['invoice-series',company,date,party],async()=>{
        const {data,error} = await readAllPages(()=>supabase.rpc('invoice_series_options',{
            p_company:company, p_date:date, p_party:party || null
        }),500);
        if(error) throw error;
        return data.length ? data : [{kind:'Sales',series:'Default',prefix:'',next_number:null,party_last:null,numbering:null}];
    },{enabled:!!company && !!date,retry:1,refetchOnWindowFocus:false});
    const options = query.data || [];
    const selected = choice ? options.find(row=>invoiceSeriesKey(row)===choice) : recommendSeries(options);
    const key = selected ? invoiceSeriesKey(selected) : '';
    const number = manual && manual.key===key ? manual.value : selected?.next_number || '';
    const choose = (key:string) => {setChoice(key); setManual(null);};
    return {options,selected,key,number,choose,loading:query.isFetching,error:query.isError,
        reset:()=>choose(''), reload:()=>{setManual(null);void query.refetch();},
        edit:(value:string)=>{setChoice(key);setManual({key,value});}};
}

export function InvoiceSeries({model,disabled}:{model:ReturnType<typeof useInvoiceSeries>;disabled:boolean}) {
    const {options,selected,key,number,choose,loading,error,reload,edit}=model;
    const field='mt-1.5 w-full min-w-0 rounded-xl border border-[#314259] bg-[#0B1118] px-3 py-3 text-sm font-semibold text-white focus:border-[#00E599]';
    const automatic = /^auto(matic)?$/i.test(selected?.numbering?.trim() || '');
    return <fieldset disabled={loading || disabled} className="min-w-0 bg-[#121B24] border border-[#1E2B38] rounded-2xl p-4 text-slate-300">
        {error ? <div role="alert">Couldn’t load invoice series. <button type="button" className="text-[#00E599]" onClick={reload}>Retry</button></div> :
        loading ? <p role="status">Checking invoice numbers…</p> : <>
            <div className="grid gap-3 sm:grid-cols-2 text-xs">
                <label className="min-w-0">Invoice type &amp; series
                    <select className={field} value={key} onChange={e=>choose(e.target.value)}>
                        <option value="" disabled>Choose a series</option>
                        {options.map(row=><option key={invoiceSeriesKey(row)} value={invoiceSeriesKey(row)}>
                            {row.kind}{' · '+(row.series || 'Default')}{row.next_number?' · '+row.prefix+'#'+seriesSuffix(row):''}
                        </option>)}
                    </select>
                </label>
                <label className="min-w-0">Invoice number
                    <input className={field+' font-mono'} value={number} onChange={e=>edit(e.target.value)}
                        disabled={!selected || (automatic && !!selected.next_number)} placeholder="Enter number" autoComplete="off" maxLength={16}/>
                </label>
            </div>
            <p className="mt-2 text-xs text-slate-400" role="status">
                {!selected?'Select the type for this sale.':!selected.next_number?'No matching sequence this financial year. Check the first number in Tally.':
                    (selected.party_last?'Previously used for this customer. ':'')+(automatic?'Automatic numbering. Tally assigns the final number.':'Suggested from synced and queued invoices. Tally confirms the final number.')}
            </p>
        </>}
    </fieldset>;
}
