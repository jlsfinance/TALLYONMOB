import {useEffect,useState} from 'react';
import {useAuth} from './contexts/AuthContext';
import WhatsAppLogin from './components/WhatsAppLogin';
import {supabase} from './lib/supabase';

type Details={inviter:string;company:string;role:string;last:string};

export default function StaffInvitation(){
 const {user,loading}=useAuth() as any;
 const [id]=useState(()=>new URLSearchParams(location.hash.slice(1)).get('invite'));
 const [info,setInfo]=useState<Details>();
 const [stage,setStage]=useState<'loading'|'ready'|'login'|'joining'|'joined'|'invalid'|'failed'|'offline'>('loading');
 useEffect(()=>{
  if(!id){setStage('invalid');return}
  const ctl=new AbortController();
  fetch('/api/staff-whatsapp',{method:'POST',headers:{'Content-Type':'application/json'},
   body:JSON.stringify({preview:id}),signal:ctl.signal,cache:'no-store'})
   .then(async r=>{
    if(!r.ok){setStage(r.status===404?'invalid':'offline');return}
    const {message}=await r.json();
    if(!message?.company)throw Error();
    setInfo(message);setStage('ready');
   }).catch(()=>{if(!ctl.signal.aborted)setStage('offline')});
  return ()=>ctl.abort();
 },[id]);
 async function join(){
  setStage('joining');
  try{
   const {data,error}=await supabase.rpc('oracle_staff',{p_action:'accept',p_id:id});
   if(error||data!==true)throw Error();
   setStage('joined');
  }catch{setStage('failed')}
 }
 return <main className="min-h-screen grid place-items-center bg-slate-100 px-4 py-10 text-slate-900">
 <section className="w-full max-w-md rounded-3xl bg-white p-6 shadow-lg">
 <p className="text-xs font-bold tracking-widest text-blue-700">SYNCORA · STAFF INVITATION</p>
 {stage==='loading'&&<p role="status">Checking your invitation…</p>}
 {stage==='offline'&&<p className="my-5">Unable to check the invitation. <button onClick={()=>location.reload()}>Try again</button></p>}
 {stage==='invalid'&&<p className="my-5">This invitation is unavailable, expired or already used. You can still create an independent account.</p>}
 {info&&<>
 <h1 className="mt-4 text-2xl font-bold break-words">{info.inviter} invited you to join {info.company}</h1>
 <p className="my-4 rounded-xl bg-blue-50 p-4">Your role · <strong className="capitalize">{info.role.replaceAll('_',' ')}</strong><br/>WhatsApp number ending in {info.last}</p>
 {stage==='ready'&&<>
 <p className="mb-4">Continue only if you recognise this company. {user?'Your account must be linked to the invited number.':'After WhatsApp verification you will join with the role shown above. New users will also get a Syncora account.'}</p>
 <button disabled={loading} className="w-full rounded-xl bg-blue-700 px-4 py-3 font-bold text-white" onClick={()=>user?join():setStage('login')}>{user?'Accept and join':'Accept and continue with WhatsApp'}</button>
 </>}
 {stage==='login'&&<WhatsAppLogin onVerified={join}/>}
 {stage==='joining'&&<p role="status">Checking membership…</p>}
 {stage==='joined'&&<p className="font-bold text-emerald-700">You joined {info.company} as {info.role}.</p>}
 {stage==='failed'&&<p role="alert">Could not confirm membership. Check the invited number and whether you already have access. You can still use your account.</p>}
 </>}
 {stage!=='joining'&&<a className="block mt-5 text-center text-blue-700 underline" href={user?'/select-company':'/login'}>{stage==='joined'?'Open companies':user?'Continue without joining':'Sign in or sign up separately'}</a>}
 </section></main>
}
