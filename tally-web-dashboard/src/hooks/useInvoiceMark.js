import {useEffect,useState} from 'react';
import {supabase} from '@/lib/supabase';
import {readInvoiceMark} from '../lib/invoiceMarkStore.mjs';
import {signable} from '../lib/invoiceMarks.mjs';

// Keep strokes out of persisted query caches, invoice rows and localStorage.
export function useInvoiceMark(pay,invoice) {
    const id=pay.company?.id;
    const enabled=id && pay.user?.id && signable(invoice) && (!invoice.company_id || invoice.company_id===id);
    const key=enabled?JSON.stringify([id,pay.user.id]):'';
    const [record,setRecord]=useState(null);
    const [attempt,setAttempt]=useState(0);
    const read=async (draft,previous)=>({key,...await readInvoiceMark(supabase,id,draft,previous)});
    useEffect(()=>{
        if(!key) {setRecord(null);return;}
        let stale=false;
        read().then(row=>{if(!stale)setRecord(row);}).catch(()=>{if(!stale)setRecord({key,error:true});});
        return ()=>{stale=true;};
    },[key,attempt]);
    const current=key && record?.key===key?record:null;
    const profile=current?.profile;
    return {profile,active:profile?.seal || profile?.signed ? profile : null,
        manager:current?.manager,error:current?.error,loading:!!key && !current,
        retry:()=>{setRecord(null);setAttempt(n=>n+1);},
        save:async draft=>{
            if (!current?.manager) throw new Error('Missing permission');
            setRecord(await read(draft,current.profile));
        }};
}
