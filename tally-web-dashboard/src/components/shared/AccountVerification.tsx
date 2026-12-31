import { verifiedEmail, whatsappAccount } from '../../../api/_lib/accountIdentity.js';
import {useEffect, useState} from 'react';
import {useLocation, useNavigate} from 'react-router-dom';
import {supabase} from '@/lib/insforge';
import {useAuth} from '@/contexts/AuthContext';
import '../login/Verification.css';
import LinkWhatsApp from './LinkWhatsApp';

export default function AccountVerification({id}:{id:string}) {
    const {signOut,completeVerification} = useAuth() as {signOut:()=>Promise<void>;completeVerification:(id:string)=>Promise<void>};
    const navigate = useNavigate();
    const fromLogin = useLocation().state?.fromLogin === true;
    const [linkedNow,setLinkedNow] = useState(false);
    const [state,setState] = useState<'checking'|'missing'|'error'|'email'|'success'>('checking');
    const [attempt,retry] = useState(0);
    const [email,setEmail] = useState('');
    const [mobile,setMobile] = useState('');
    useEffect(()=>{
        let current = true;
        let cancelConfirmation: (() => void) | undefined;
        setState('checking');
        async function check() {
            const started = performance.now();
            const [{data:{user},error}, link] = await Promise.all([
                supabase.auth.getUser(),
                supabase.rpc('my_whatsapp_link'),
            ]);
            if (import.meta.env.DEV) performance.measure('login-account', {start: started});
            if (!current) return;
            if (error || user?.id !== id) throw new Error();
            const whatsappOnly = whatsappAccount(user);
            if (!whatsappOnly && !verifiedEmail(user)) {
                setState('email');
                return;
            }
            if (!whatsappOnly) setEmail(user.email || '');
            const number = user.user_metadata?.contact_mobile;
            setMobile(typeof number === 'string' ? number : '');
            if (link.error) throw link.error;
            if (/^\d{4}$/.test(link.data)) {
                if (import.meta.env.VITE_INTERACTIVE_LOGIN === 'true' && (fromLogin || linkedNow)) {
                    setState('success');
                    // A background tab must not consume the success animation.
                    await new Promise<void>(resolve => {
                        let timer: number | undefined;
                        function finish() {
                            window.clearTimeout(timer);
                            document.removeEventListener('visibilitychange', schedule);
                            resolve();
                        }
                        function schedule() {
                            window.clearTimeout(timer);
                            if (!document.hidden) timer = window.setTimeout(finish, 1600);
                        }
                        cancelConfirmation = finish;
                        document.addEventListener('visibilitychange', schedule);
                        schedule();
                    });
                    if (!current) return;
                }
                await completeVerification(id);
            } else setState(whatsappOnly ? 'error' : 'missing');
        }
        check().catch(()=>{if (current) setState('error');});
        return ()=>{current=false;cancelConfirmation?.();};
    },[id,attempt,fromLogin,linkedNow]);

    if (state === 'success') return <main className="il-verify il-success">
        <div role="status" aria-live="polite">
            <div className="il-confirmed" aria-hidden="true">
                <svg viewBox="0 0 64 64" width="64" height="64" fill="none">
                    <path d="M14 33l12 12L51 19" stroke="white" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round"/>
                </svg>
            </div>
            <h1>Signed in!</h1>
            <p>Opening your account…</p>
        </div>
    </main>;

    return <main className={import.meta.env.VITE_INTERACTIVE_LOGIN === 'true'
        ? 'il-verify' : 'min-h-screen grid place-items-center bg-[var(--background)] px-5 py-10'}>
        <section className="w-full max-w-md rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-7 shadow-sm">
            <p className="text-sm font-bold text-[var(--primary)]">Syncora</p>
            <h1 className="mt-2 text-2xl font-bold">Verify your account</h1>
            {state === 'checking' && <p role="status">Checking your sign-in…</p>}
            {state === 'error' && <p role="alert">We couldn’t check your account. Please try again.</p>}
            {state === 'email' && <p>Confirm your email address, then sign in with that email.</p>}
            {(state === 'error' || state === 'email') && <button className="mt-4 font-semibold" onClick={()=>retry(n=>n+1)}>Check again</button>}
            {state === 'missing' && <>
                <p className="mt-4 text-sm break-words">Email verified · {email}</p>
                <p className="mt-2 text-sm">Verify WhatsApp to finish setup. You can then sign in with either method.</p>
                <LinkWhatsApp userId={id} initial={mobile} onLinked={()=>{setLinkedNow(true);retry(n=>n+1);}}/>
            </>}
            {state !== 'checking' && <a className="mt-5 block text-sm underline" href="mailto:support@tallyonmob.com">Lost your number or linked the wrong account?</a>}
            {state !== 'checking' && <button className="mt-5 text-sm underline" onClick={async()=>{
                await signOut();
                navigate('/login',{replace:true});
            }}>Sign out</button>}
        </section>
    </main>;
}
