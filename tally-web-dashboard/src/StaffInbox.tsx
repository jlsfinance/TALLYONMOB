import {useEffect,useState} from 'react';
import {useAuth} from './contexts/AuthContext';
import {supabase} from './lib/supabase';
import toast from 'react-hot-toast';
type Invite={id:string,company:string,phone:string,role:string,status:string};
export function StaffInbox({company}:{company?:string}){
 const {user,verifiedId}=useAuth() as any;
 const [rows,setRows]=useState<Invite[]>([]);
 const [busy,setBusy]=useState(false);
 useEffect(()=>{
  let current=true;
  setRows([]);
  if(!user?.id||verifiedId!==user.id)return;
  async function refresh(){
   const {data,error}=await supabase.rpc('oracle_staff',{p_action:company?'list':'pending',p_company:company??null});
   if(current)setRows(error||!Array.isArray(data)?[]:data);
  }
  void refresh();
  window.addEventListener('staff-invited',refresh);
  window.addEventListener('focus',refresh);
  return ()=>{current=false;window.removeEventListener('staff-invited',refresh);window.removeEventListener('focus',refresh)};
 },[user?.id,verifiedId,company]);
 async function act(id:string,action:string){
  setBusy(true);
  try{
   const {data,error}=await supabase.rpc('oracle_staff',{p_action:action,p_id:id,p_company:company??null});
   if(error||data!==true)throw Error();
   setRows(prev=>prev.filter(x=>x.id!==id));
   if(action==='accept')location.reload();
  }catch{toast.error('Invitation unavailable. Check your account and membership.')}finally{setBusy(false)}
 }
 if(!rows.length)return null;
 return <section className={company?'my-4':'fixed inset-x-3 top-4 mx-auto max-w-md z-[10000] max-h-[70vh] overflow-auto'}>
 {rows.map(x=><div className="rounded-xl bg-white text-slate-900 shadow-lg border p-4" key={x.id}>
 <strong>WhatsApp staff invite · {company?'+'+x.phone:x.company}</strong>
 <div>Role · {x.role} {company?' · '+x.status:''}</div>
 {(company?['cancel']:['accept','decline']).map(a=><button type="button" className="capitalize px-4 py-2 mt-2 mr-2 rounded-lg bg-blue-700 text-white" disabled={busy} key={a} onClick={()=>act(x.id,a)}>{a}</button>)}
 </div>)}</section>
}
