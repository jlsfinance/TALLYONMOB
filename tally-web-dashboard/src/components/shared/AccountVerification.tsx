import {useEffect, useState} from 'react';
import {useNavigate} from 'react-router-dom';
import {supabase} from '@/lib/insforge';
import {useAuth} from '@/contexts/AuthContext';
import LinkWhatsApp from './LinkWhatsApp';

const proofKey = 'syncora.pendingWhatsApp';
type Proof = {handle:string; last4:string; expires:number};

export function pendingWhatsApp():Proof|null {
    try {
        const proof = JSON.parse(sessionStorage.getItem(proofKey) || 'null');
        if (proof?.expires > Date.now() && /^\d{4}$/.test(proof.last4) && proof.handle) return proof;
    } catch { /* A fresh link is always possible after email sign-in. */ }
    return null;
}

export function rememberWhatsApp({handle,last4,expires}:Proof) {
    try { sessionStorage.setItem(proofKey, JSON.stringify({handle,last4,expires})); }
    catch { /* The email-first verification step can still finish signup. */ }
}

export default function AccountVerification({id}:{id:string}) {
    const {signOut,completeVerification} = useAuth() as {signOut:()=>Promise<void>;completeVerification:(id:string)=>Promise<void>};
    const navigate = useNavigate();
    const [state,setState] = useState<'checking'|'missing'|'error'|'email'>('checking');
    const [attempt,retry] = useState(0);
    const [proof,setProof] = useState(pendingWhatsApp);
    const [email,setEmail] = useState('');
    const [mobile,setMobile] = useState('');
    const [busy,setBusy] = useState(false);
    const [message,setMessage] = useState('');

    useEffect(()=>{
        let current = true;
        setState('checking');
        async function check() {
            const {data:{user},error} = await supabase.auth.getUser();
            if (!current) return;
            if (error || user?.id !== id) throw new Error();
            if (!user.email_confirmed_at || !user.email || user.is_anonymous ||
                user.email.toLowerCase().endsWith('@login.syncora.invalid')) {
                setState('email');
                return;
            }
            setEmail(user.email);
            const number = user.user_metadata?.contact_mobile;
            setMobile(typeof number === 'string' ? number : '');
            const link = await supabase.rpc('my_whatsapp_link');
            if (!current) return;
            if (link.error) throw link.error;
            if (/^\d{4}$/.test(link.data)) {
                discard();
                await completeVerification(id);
            } else setState('missing');
        }
        check().catch(()=>{if (current) setState('error');});
        return ()=>{current=false;};
    },[id,attempt]);

    function discard() {
        try { sessionStorage.removeItem(proofKey); } catch { /* Storage unavailable. */ }
        setProof(null);
    }

    async function finish() {
        if (!proof || busy) return;
        setBusy(true);
        setMessage('');
        try {
            const {data:{session}} = await supabase.auth.getSession();
            if (session?.user.id !== id) throw new Error();
            const response = await fetch('/api/whatsapp',{
                method:'POST',credentials:'same-origin',cache:'no-store',
                headers:{Authorization:'Bearer '+session.access_token,'Content-Type':'application/json'},
                body:JSON.stringify({action:'finish',purpose:'link',handle:proof.handle,last4:proof.last4}),
                signal:AbortSignal.timeout(15000)
            });
            const data = await response.json().catch(()=>null);
            if (response.ok && data?.status === 'linked') {
                discard();
                retry(n=>n+1);
            } else if (response.status === 409 || data?.status === 'expired') {
                discard();
                setMessage(response.status === 409 ? 'This number is already linked. Use your original account.' :
                    'Your WhatsApp verification expired. Verify the number again below.');
            } else throw new Error();
        } catch { setMessage('Could not complete verification. Try again.'); }
        finally { setBusy(false); }
    }

    return <main className="min-h-screen grid place-items-center bg-[var(--background)] px-5 py-10">
        <section className="w-full max-w-md rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-7 shadow-sm">
            <p className="text-sm font-bold text-[var(--primary)]">Syncora</p>
            <h1 className="mt-2 text-2xl font-bold">Verify your account</h1>
            {state === 'checking' && <p role="status">Checking your sign-in…</p>}
            {state === 'error' && <p role="alert">We couldn’t check your account. Please try again.</p>}
            {state === 'email' && <p>Confirm your email address, then sign in with that email.</p>}
            {(state === 'error' || state === 'email') && <button className="mt-4 font-semibold" onClick={()=>retry(n=>n+1)}>Check again</button>}
            {state === 'missing' && <>
                <p className="mt-4 text-sm break-words">Email verified · {email}</p>
                {message && <p role="alert" className="mt-3 text-sm">{message}</p>}
                {proof ? <>
                    <p className="my-4">Link WhatsApp ending in <strong>{proof.last4}</strong> to this email? Only continue if this is your number.</p>
                    <button className="rounded-xl bg-[var(--primary)] px-5 py-3 font-semibold text-white" disabled={busy} onClick={finish}>Link and continue</button>
                    <button className="block py-3" disabled={busy} onClick={discard}>Verify another number</button>
                </> : <>
                    <p className="mt-2 text-sm">Verify WhatsApp to finish setup. You can then sign in with either method.</p>
                    <LinkWhatsApp userId={id} initial={mobile} onLinked={()=>retry(n=>n+1)}/>
                </>}
            </>}
            {state !== 'checking' && <button className="mt-5 text-sm underline" disabled={busy} onClick={async()=>{
                discard();
                await signOut();
                navigate('/login',{replace:true});
            }}>Sign out</button>}
        </section>
    </main>;
}
