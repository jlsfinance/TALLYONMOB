import {useEffect,useState} from 'react';
import {supabase} from '@/lib/insforge';
import toast from 'react-hot-toast';

type Account={id:string,email:string,active?:boolean};
type Change={actor:string,target:string,granted:boolean,happened_at:string};
async function request(op:string, params:Record<string,unknown>={}) {
    const {data:{session}}=await supabase.auth.getSession();
    if(!session) throw Error('Sign in again.');
    const response=await fetch('/api/whatsapp-otp',{method:'POST',cache:'no-store',
        headers:{'Content-Type':'application/json',Authorization:'Bearer '+session.access_token},
        body:JSON.stringify({action:'platform-role',op,...params})});
    const data=await response.json().catch(()=>null);
    if(!response.ok || !data || data.error) throw Error(data?.error||'Admin service unavailable.');
    return data;
}
export default function PlatformAdmins(){
    const [admins,setAdmins]=useState<Account[]>([]);
    const [history,setHistory]=useState<Change[]>([]);
    const [search,setSearch]=useState('');
    const [selected,select]=useState<Account|null>(null);
    const [grant,setGrant]=useState(true);
    const [last4,setLast4]=useState('');
    const [otp,setOtp]=useState('');
    const [busy,setBusy]=useState(false);
    const [error,setError]=useState('');
    const button='rounded-lg bg-blue-600 text-white px-3 py-2 text-sm font-semibold disabled:opacity-50';
    const input='rounded-lg border border-[var(--border)] bg-transparent p-2 min-w-0 flex-1 text-sm';
    function choose(account:Account|null,add=true){
        select(account);setGrant(add);setLast4('');setOtp('');setError('');
    }
    async function run(fn:()=>Promise<void>){
        setBusy(true);setError('');
        try{await fn();}catch(e:any){setError(e.message||'Please retry.');}finally{setBusy(false);}
    }
    async function load(){
        const result=await request('list');
        setAdmins(result.admins);setHistory(result.history);
    }
    useEffect(()=>{void run(load);},[]);
    const args={target:selected?.id,grant};
    const last=admins.filter(a=>a.active).length<=1;
    return <section className="space-y-4 text-sm">
        <div className="border rounded-xl p-4 space-y-3">
            <h2 className="font-bold text-lg">Admin Management</h2>
            <p>Platform admins can manage all companies, licences and admin access. They have unlimited companies and Tally serials.</p>
            {admins.map(a=><div key={a.id} className="flex items-center justify-between gap-2">
                <span className="break-all">{a.email}{!a.active?' (inactive)':''}</span>
                <button disabled={busy||!!selected||(a.active&&last)} className="text-red-500 disabled:opacity-50"
                    onClick={()=>choose(a,false)}>{a.active&&last?'Last active admin':'Remove'}</button>
            </div>)}
            {!selected && <form className="flex flex-wrap gap-2" onSubmit={e=>{e.preventDefault();void run(async()=>choose(await request('find',{search})));}}>
                <input aria-label="Account email or WhatsApp" className={input} placeholder="Email or 10-digit WhatsApp number" value={search} onChange={e=>setSearch(e.target.value)}/>
                <button disabled={busy||!search.trim()} className={button}>Find account</button>
            </form>}
            {selected && <div className="space-y-3 border-t pt-3">
                <p className="font-semibold break-all">{grant?'Grant platform admin access to':'Remove platform admin access from'} {selected.email}?</p>
                {last4 && <div><p>Enter the code sent to your WhatsApp ending in {last4}. Valid for 5 minutes.</p>
                    <input className={input} aria-label="WhatsApp code" placeholder="6-digit code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={otp} onChange={e=>setOtp(e.target.value.replace(/\D/g,''))}/></div>}
                <div className="flex gap-3 flex-wrap items-center">
                    <button className={button} disabled={busy} onClick={()=>run(async()=>{
                        setOtp('');setLast4((await request('send',args)).last4);
                    })}>{last4?'Resend code':'Send code to my WhatsApp'}</button>
                    {last4 && <button className={button} disabled={busy||otp.length!==6} onClick={()=>run(async()=>{
                        const result=await request('confirm',{...args,otp});
                        if(result.ok!==true) throw Error('Confirmation unavailable.');
                        toast.success(grant?'Admin added':'Admin removed');
                        choose(null);setSearch('');
                        if(!grant && selected.id===(await supabase.auth.getSession()).data.session?.user.id){window.location.replace('/dashboard');return;}
                        await load();
                    })}>{grant?'Confirm addition':'Confirm removal'}</button>}
                    <button disabled={busy} onClick={()=>choose(null)}>Cancel</button>
                </div>
            </div>}
            {error && <p role="alert" className="text-red-500">{error} <button className="underline" disabled={busy} onClick={()=>run(load)}>Refresh</button></p>}
        </div>
        <div className="border rounded-xl p-4 space-y-2">
            <h3 className="font-bold">Admin history · Latest 100 changes</h3>
            {!history.length&&!busy&&!error&&<p>No changes recorded yet.</p>}
            {history.map((event,i)=><div key={i} className="border-t py-2 break-all">
                <strong>{event.granted?'Added':'Removed'} · {event.target}</strong>
                <p>By {event.actor} · {new Date(event.happened_at).toLocaleString()}</p>
            </div>)}
        </div>
    </section>;
}
