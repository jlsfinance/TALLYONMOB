import {useEffect,useState} from 'react';
import {supabase} from '@/lib/insforge';
import WhatsAppLogin from '../WhatsAppLogin';

export default function LinkWhatsApp({userId, initial, onLinked}:{userId:string; initial:string; onLinked?:()=>void}) {
    const [last4, setLast4] = useState<string | null>(null);
    const [checking, setChecking] = useState(true);
    const [attempt, retry] = useState(0);
    const [open, setOpen] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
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
            <div>
                <WhatsAppLogin linkUserId={userId} initialPhone={initial} onBusy={setBusy}
                    onVerified={async()=>{
                        const {data,error} = await supabase.rpc('my_whatsapp_link');
                        if (error || !data) throw new Error('Please refresh to confirm your number.');
                        setLast4(data);
                        setOpen(false);
                        onLinked?.();
                    }} />
                <button disabled={busy} type="button" onClick={()=>setOpen(false)}>Cancel</button>
            </div>}
        {error && <p role="alert" className="text-sm">{error}</p>}
    </section>;
}
