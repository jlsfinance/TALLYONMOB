import LinkWhatsApp from './LinkWhatsApp';
import { useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/lib/insforge';
import { contactMobile, mobileHint } from '@/lib/contactMobile.mjs';

export default function ContactProfile({compact = false}: {compact?: boolean}) {
    const {user} = useAuth() as {user: {id: string; user_metadata?: {contact_mobile?: string}} | null};
    if (!user) return null;
    const stored = user.user_metadata?.contact_mobile;
    const number = typeof stored === 'string' ? stored : '';
    const editor = <MobileEditor key={user.id} userId={user.id} initial={number}/>;
    if (!compact) return editor;
    return <details className="my-4">
        <summary className="cursor-pointer py-3 font-medium text-[var(--primary)]">
            {number ? 'Edit mobile number or link WhatsApp' : 'Add mobile number or link WhatsApp'}
        </summary>
        {editor}
    </details>;
}

function MobileEditor({userId, initial}: {userId:string; initial:string}) {
    const [saved, setSaved] = useState(initial);
    const [input, setInput] = useState(initial);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    async function save(remove = false) {
        if (busy) return;
        const number = remove ? null : contactMobile(input);
        setNotice('');
        if (!remove && !number) { setError(mobileHint); return; }
        setBusy(true);
        setError('');
        try {
            const session = await supabase.auth.getSession();
            if (session.data.session?.user.id !== userId) {
                setError('Your account changed. Refresh this page and try again.');
                return;
            }
            const {data, error} = await supabase.auth.updateUser({data:{contact_mobile:number}});
            if (error || data.user?.id !== userId || (data.user.user_metadata?.contact_mobile ?? null) !== number)
                throw new Error();
            setSaved(number || '');
            setInput(number || '');
            setNotice(remove ? 'Mobile number removed.' : 'Mobile number saved.');
        } catch {
            setError('Could not update your profile. Check your connection and try again.');
        } finally { setBusy(false); }
    }
    return <section id="profile" className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 text-[var(--on-surface)]">
        <h2 className="text-lg font-bold">Profile</h2>
        <form className="mt-4 space-y-3" onSubmit={event=>{event.preventDefault(); void save();}}>
            <label className="block text-sm font-medium">Mobile number (optional)
                <input type="tel" autoComplete="tel" inputMode="tel" value={input} disabled={busy}
                    maxLength={25} placeholder="+91 98765 43210" aria-describedby="mobile-help mobile-message"
                    className="mt-2 block w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 text-base"
                    onChange={e=>{setInput(e.target.value); setError(''); setNotice('');}}/>
            </label>
            <p id="mobile-help" className="text-sm text-[var(--on-surface-variant)]">For your account only. This won’t change your login or WhatsApp alerts.</p>
            <div className="flex flex-wrap gap-3">
                <button type="submit" disabled={busy || input === saved}
                    className="rounded-xl bg-[var(--primary)] px-5 py-3 font-semibold text-white disabled:opacity-60">
                    {busy ? 'Saving…' : saved ? 'Save changes' : 'Add mobile number'}
                </button>
                {saved && <button type="button" disabled={busy} className="px-3 py-3" onClick={()=>void save(true)}>Remove number</button>}
            </div>
            <p id="mobile-message" role="status" className="text-sm">{error || notice}</p>
        </form>
        <LinkWhatsApp userId={userId} initial={saved} key={saved}/>
    </section>;
}
