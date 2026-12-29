import {useQueries} from '@tanstack/react-query';
import {applyLastMrp,lastSaleMrp} from './itemMrp.mjs';
import type {MrpLine} from '../components/vouchers/ItemMrp';

export function useSaleMrp<T extends MrpLine>(db:any,user:string,company:string,date:string,
    kinds:string[],rows:T[],nameOf:(item:T)=>string) {
    const names=Array.from(new Set(rows.map(nameOf).filter(Boolean)));
    const types=Array.from(new Set(['Sales',...kinds])).sort();
    const results=useQueries({queries:names.map(name=>({
        queryKey:['last-sale-mrp',user,company,date,types,name],
        enabled:!!company && !!date && !!kinds.length,
        refetchOnWindowFocus:false,retry:false,
        queryFn:async({signal}:{signal?:AbortSignal})=>{
            const controller=new AbortController();
            const abort=()=>controller.abort();
            signal?.addEventListener('abort',abort);
            const timer=setTimeout(abort,7000);
            try {return await lastSaleMrp(db,company,name,date,types,controller.signal);}
            finally {clearTimeout(timer);signal?.removeEventListener('abort',abort);}
        }
    }))});
    const byName=new Map(names.map((name,i)=>[name,results[i]]));
    const lines:T[]=rows.map(row=>{
        const result=byName.get(nameOf(row));
        if(!result || row.mrp_modified) return row;
        if(result.isFetching) return {...row,mrp_loading:true};
        if(result.isError) return {...row,mrp_error:true};
        return applyLastMrp(row,result.data);
    });
    return {lines,loading:results.some(r=>r.isFetching),failed:results.some(r=>r.isError)};
}
