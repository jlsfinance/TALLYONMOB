import {useEffect, useState} from 'react';
import {companyRounding} from './companyRounding.mjs';

type Rule = {ledger:string,mode:string};
export function useCompanyRounding(db:any,company:string,kind:string,family:string) {
    const key = company && kind && ['Sales','Purchase'].includes(family)
        ? JSON.stringify([company,kind,family]) : '';
    const [result,setResult]=useState<{key:string,rule:Rule|null,failed:boolean}>();
    useEffect(()=>{
        if (!key) return;
        const controller=new AbortController();
        const timer=setTimeout(()=>controller.abort(),6000);
        let active=true;
        companyRounding(db,company,kind,family,controller.signal)
            .then(rule=>{if(active) setResult({key,rule,failed:false});})
            .catch(()=>{if(active) setResult({key,rule:null,failed:true});})
            .finally(()=>clearTimeout(timer));
        return ()=>{active=false;clearTimeout(timer);controller.abort();};
    },[key,company,kind,family,db]);
    const current=result?.key===key ? result : null;
    return {loading:!!key && !current, failed:current?.failed, rule:current?.rule};
}
