import { watchWhatsApp, progressText } from '../../lib/watchWhatsApp';
import {useEffect, useRef, useState} from 'react';
import {Capacitor} from '@capacitor/core';
import {supabase} from '@/lib/insforge';
import {contactMobile, mobileHint} from '@/lib/contactMobile.mjs';
import {siteOrigin} from '../../config/searchPages.mjs';

type Challenge = {url:string; handle:string; expires:number};

async function requestLink(userId:string, action:'start'|'status', input:string, signal:AbortSignal) {
    const {data:{session}} = await supabase.auth.getSession();
    if (!session || session.user.id !== userId) throw new Error('Sign in again to link WhatsApp.');
    const endpoint = (Capacitor.isNativePlatform() ? siteOrigin : '') + '/api/whatsapp';
    const result = await fetch(endpoint, {
        method:'POST', credentials:'include', cache:'no-store', signal,
        headers:{'Content-Type':'application/json', Authorization:'Bearer ' + session.access_token},
        body:JSON.stringify({purpose:'link', action, [action === 'start' ? 'phone' : 'handle']:input})
    });
    const body = await result.json().catch(()=>null);
    if (result.status === 401) throw new Error('Sign in again with your verified account.');
    if (result.status === 409) throw new Error('This account or number already has a different WhatsApp link. No changes were made.');
    if (body?.error === 'number_mismatch') throw new Error('The sender did not match the number you entered. Start again from the correct WhatsApp account.');
    if (result.status === 429) throw new Error('Too many attempts. Wait a few minutes before trying again.');
    if (!result.ok || !body) throw new Error(body?.setup || 'Could not verify WhatsApp. Please try again.');
    return body;
}

export default function LinkWhatsApp({userId, initial, onLinked}:{userId:string; initial:string; onLinked?:()=>void}) {
    const checkNow = useRef<() => void>();
    const [progress,setProgress] = useState<keyof typeof progressText>('waiting');
    const [last4, setLast4] = useState<string | null>(null);
    const [checking, setChecking] = useState(true);
    const [attempt, retry] = useState(0);
    const [number, setNumber] = useState(initial);
    const [open, setOpen] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [challenge, setChallenge] = useState<Challenge|null>(null);
    const [remaining, setRemaining] = useState(0);

    useEffect(()=>{
        let current = true;
        async function readLink() {
            setChecking(true);
            setError('');
            try {
                const {data, error} = await supabase.rpc('my_whatsapp_link');
                if (error) {
                    if (current && error.code === 'PGRST202') {
                        setError('WhatsApp linking has not been set up on this project yet.');
                        return;
                    }
                    throw error;
                }
                if (current) setLast4(data || null);
            } catch {
                if (current) setError('Could not check your WhatsApp link. Please retry.');
            } finally { if (current) setChecking(false); }
        }
        void readLink();
        return ()=>{current = false;};
    },[attempt, userId]);

    async function start() {
        if (busy || challenge) return;
        const phone = contactMobile(number);
        if (!phone) {setError(mobileHint); return;}
        setBusy(true);
        setError('');
        try {
            const data = await requestLink(userId,'start',phone,AbortSignal.timeout(20000));
            const expires = Date.parse(data.expiresAt);
            if (!data.handle || new URL(data.url).origin !== 'https://wa.me' || !(expires > Date.now()))
                throw new Error('Could not open WhatsApp. Try again.');
            setRemaining(Math.ceil((expires - Date.now())/1000));
            setChallenge({handle:data.handle, url:data.url, expires});
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Could not start verification.');
        } finally {setBusy(false);}
    }

    useEffect(()=>{
        if (!challenge) return;
        const {expires,handle} = challenge;
        function stop(message:string) {
            setChallenge(null);
            setError(message);
        }
        const watcher = watchWhatsApp(expires,signal=>requestLink(userId,'status',handle,signal),
            setRemaining,data=>{
                if (data.status !== 'linked' || !/^\d{4}$/.test(data.last4))
                    return stop('Verification expired. Start again for a new message.');
                setLast4(data.last4);
                setChallenge(null);
                setOpen(false);
                onLinked?.();
            },error=>stop(error instanceof Error ? error.message : 'Could not verify WhatsApp.'),setProgress);
        checkNow.current=watcher.check;
        return ()=>{watcher.stop();checkNow.current=undefined;};
    },[challenge,userId]);

    const primary = 'inline-block rounded-xl bg-[var(--primary)] px-5 py-3 font-semibold text-white disabled:opacity-60';
    return <section className="mt-5 space-y-3 border-t border-[var(--border)] pt-5" aria-label="WhatsApp sign-in">
        <h3 className="font-semibold">WhatsApp sign-in</h3>
        {checking ? <p role="status">Checking your account…</p> :
            last4 ? <p role="status">WhatsApp linked · •••• {last4}. You can now use WhatsApp to sign in to this account.</p> :
            !open ? <>
                <p className="text-sm">Verify your WhatsApp number to open this same account, including your companies and plan.</p>
                {error ? <button className={primary} onClick={()=>retry(n=>n+1)}>Retry</button> :
                    <button className={primary} onClick={()=>setOpen(true)}>Link WhatsApp</button>}
            </> :
            <form className="space-y-3" onSubmit={e=>{e.preventDefault();void start();}}>
                <label className="block text-sm">WhatsApp number
                    <input className="mt-2 block w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 text-base"
                        type="tel" autoComplete="tel" maxLength={25} required disabled={busy || !!challenge}
                        value={number} onChange={e=>setNumber(e.target.value)} placeholder="+91 98765 43210"/>
                </label>
                {challenge ? <>
                    <p className="text-sm">Send the prepared message from this number, then return here. Only send messages you started yourself.</p>
                    <p>Waiting · {Math.floor(remaining/60)}:{String(remaining%60).padStart(2,'0')}</p>
                    <p role="status">{progressText[progress]}</p>
                    <button className={primary} type="button" disabled={progress==='checking'}
                        onClick={()=>checkNow.current?.()}>Check verification</button>
                    <a className={primary} href={challenge.url} target="_blank" rel="noreferrer">Open WhatsApp</a>
                </> : <button type="submit" className={primary} disabled={busy}>{busy?'Starting…':'Verify number'}</button>}
                <button className="px-4 py-3" type="button" disabled={busy}
                    onClick={()=>{setOpen(false);setError('');setChallenge(null);}}>Cancel</button>
            </form>}
        {error && <p role="alert" className="text-sm">{error}</p>}
    </section>;
}
