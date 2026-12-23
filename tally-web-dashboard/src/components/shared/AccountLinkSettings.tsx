import { useCallback, useEffect, useState } from 'react';
import { Link2, Mail, MessageCircle, ShieldCheck } from 'lucide-react';
import toast from 'react-hot-toast';
import { supabase } from '@/lib/insforge';

// Settings: one account, two ways in.
// - Email account  -> link WhatsApp number (OTP on WhatsApp)
// - WhatsApp account -> link email (OTP on email + set password)
// Linking never creates a second account or a second trial; an email or
// number already on another account is refused by the server.

type Status = {
    email: string | null;
    email_linked: boolean;
    whatsapp_phone: string | null;
    whatsapp_linked: boolean;
};

async function callApi(body: Record<string, unknown>) {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) throw new Error('Session khatm ho gaya hai, phir login karein');
    const r = await fetch('/api/whatsapp-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify(body),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.ok) throw new Error(j.error || 'Kaam nahi ho paya, phir koshish karein');
    return j;
}

const inputCls = 'w-full p-2.5 rounded-lg border border-[var(--border)] bg-[var(--background)] text-[var(--on-surface)] text-sm focus:ring-2 focus:ring-[var(--primary)] outline-none';
const btnCls = 'px-4 py-2 bg-[var(--primary)] text-white rounded-lg font-medium hover:opacity-90 transition-opacity disabled:opacity-60 text-sm';

export default function AccountLinkSettings() {
    const [status, setStatus] = useState<Status | null>(null);
    const [loadError, setLoadError] = useState('');
    const [busy, setBusy] = useState(false);

    const [phone, setPhone] = useState('');
    const [phoneOtp, setPhoneOtp] = useState('');
    const [phoneOtpSent, setPhoneOtpSent] = useState(false);

    const [email, setEmail] = useState('');
    const [emailOtp, setEmailOtp] = useState('');
    const [emailOtpSent, setEmailOtpSent] = useState(false);
    const [password, setPassword] = useState('');

    const refresh = useCallback(async () => {
        try {
            const j = await callApi({ action: 'status' });
            setStatus(j as Status);
            setLoadError('');
        } catch (e: any) {
            setLoadError(e.message || 'Account ki jaankari nahi mili');
        }
    }, []);

    useEffect(() => { void refresh(); }, [refresh]);

    const run = async (fn: () => Promise<void>) => {
        setBusy(true);
        try { await fn(); } catch (e: any) { toast.error(e.message || 'Kaam nahi ho paya'); }
        finally { setBusy(false); }
    };

    const sendPhoneOtp = () => run(async () => {
        await callApi({ action: 'send', phone });
        setPhoneOtpSent(true);
        toast.success('OTP aapke WhatsApp par bheja gaya hai');
    });

    const verifyPhoneOtp = () => run(async () => {
        await callApi({ action: 'verify', phone, otp: phoneOtp });
        toast.success('WhatsApp number is account se jud gaya. Ab WhatsApp OTP se bhi login hoga');
        setPhoneOtpSent(false); setPhoneOtp('');
        await refresh();
    });

    const sendEmailOtp = () => run(async () => {
        await callApi({ action: 'link-email-send', email });
        setEmailOtpSent(true);
        toast.success('OTP aapke email par bheja gaya hai');
    });

    const verifyEmailOtp = () => run(async () => {
        await callApi({ action: 'link-email-verify', email, otp: emailOtp, password });
        toast.success('Email is account se jud gaya. Ab email + password se bhi login hoga');
        setEmailOtpSent(false); setEmailOtp(''); setPassword('');
        await refresh();
    });

    return (
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-6 shadow-sm space-y-5">
            <div className="flex items-center gap-3">
                <div className="p-2 bg-emerald-100 text-emerald-700 rounded-lg"><Link2 size={24} /></div>
                <div>
                    <h2 className="text-lg font-bold text-[var(--on-surface)]">Login jodein — Email + WhatsApp</h2>
                    <p className="text-sm text-[var(--text-muted)]">
                        Ek hi account, dono tareeke se login. Jodne se dusra account ya dusra trial nahi banta —
                        company, data aur plan wahi rahenge.
                    </p>
                </div>
            </div>

            {loadError ? (
                <div className="text-sm text-[var(--text-muted)]">
                    {loadError}{' '}
                    <button type="button" className="underline font-medium" onClick={() => void refresh()}>Phir jaanchein</button>
                </div>
            ) : !status ? (
                <p className="text-sm text-[var(--text-muted)]">Account ki jaankari la rahe hain…</p>
            ) : (
                <div className="grid gap-4 sm:grid-cols-2">
                    <div className="rounded-lg border border-[var(--border)] bg-[var(--background)] p-4 space-y-3">
                        <div className="flex items-center gap-2 font-semibold text-[var(--on-surface)]">
                            <MessageCircle size={18} className="text-emerald-600" /> WhatsApp login
                        </div>
                        {status.whatsapp_linked ? (
                            <p className="text-sm text-[var(--text-muted)] flex items-center gap-2">
                                <ShieldCheck size={16} className="text-emerald-600" />
                                Juda hai{status.whatsapp_phone ? ` · •••• ${status.whatsapp_phone.slice(-4)}` : ''}.
                                WhatsApp OTP se is account me login hoga.
                            </p>
                        ) : !phoneOtpSent ? (
                            <>
                                <p className="text-sm text-[var(--text-muted)]">Apna WhatsApp number jodein, phir number + OTP se bhi login hoga.</p>
                                <input type="tel" inputMode="numeric" autoComplete="tel" maxLength={13}
                                    value={phone} onChange={(e) => setPhone(e.target.value.replace(/[^\d+]/g, ''))}
                                    placeholder="10 ank ka mobile number" className={inputCls} />
                                <button type="button" className={btnCls} disabled={busy || phone.replace(/\D/g, '').length < 10} onClick={sendPhoneOtp}>
                                    {busy ? 'OTP bhej rahe hain…' : 'WhatsApp par OTP bhejo'}
                                </button>
                            </>
                        ) : (
                            <>
                                <p className="text-sm text-[var(--text-muted)]">OTP {phone} ke WhatsApp par gaya hai. 5 minute tak valid hai.</p>
                                <input type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6}
                                    value={phoneOtp} onChange={(e) => setPhoneOtp(e.target.value.replace(/\D/g, ''))}
                                    placeholder="6 ank ka OTP" className={inputCls} />
                                <div className="flex gap-2 flex-wrap">
                                    <button type="button" className={btnCls} disabled={busy || phoneOtp.length !== 6} onClick={verifyPhoneOtp}>
                                        {busy ? 'Jaanch ho rahi hai…' : 'OTP daalkar number jodo'}
                                    </button>
                                    <button type="button" className="px-3 py-2 text-sm underline" disabled={busy} onClick={sendPhoneOtp}>Naya OTP bhejo</button>
                                </div>
                            </>
                        )}
                    </div>

                    <div className="rounded-lg border border-[var(--border)] bg-[var(--background)] p-4 space-y-3">
                        <div className="flex items-center gap-2 font-semibold text-[var(--on-surface)]">
                            <Mail size={18} className="text-sky-600" /> Email login
                        </div>
                        {status.email_linked ? (
                            <p className="text-sm text-[var(--text-muted)] flex items-center gap-2">
                                <ShieldCheck size={16} className="text-emerald-600" />
                                Juda hai{status.email ? ` · ${status.email}` : ''}. Email + password se is account me login hoga.
                            </p>
                        ) : !emailOtpSent ? (
                            <>
                                <p className="text-sm text-[var(--text-muted)]">Apna email jodein, phir email + password se bhi login hoga.</p>
                                <input type="email" autoComplete="email"
                                    value={email} onChange={(e) => setEmail(e.target.value)}
                                    placeholder="aapka@email.com" className={inputCls} />
                                <button type="button" className={btnCls} disabled={busy || !email.includes('@')} onClick={sendEmailOtp}>
                                    {busy ? 'OTP bhej rahe hain…' : 'Email par OTP bhejo'}
                                </button>
                            </>
                        ) : (
                            <>
                                <p className="text-sm text-[var(--text-muted)]">OTP {email} par gaya hai. 5 minute tak valid hai. Saath me login password bhi bana lein.</p>
                                <input type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6}
                                    value={emailOtp} onChange={(e) => setEmailOtp(e.target.value.replace(/\D/g, ''))}
                                    placeholder="6 ank ka OTP" className={inputCls} />
                                <input type="password" autoComplete="new-password"
                                    value={password} onChange={(e) => setPassword(e.target.value)}
                                    placeholder="Naya password (kam se kam 8 akshar)" className={inputCls} />
                                <div className="flex gap-2 flex-wrap">
                                    <button type="button" className={btnCls} disabled={busy || emailOtp.length !== 6 || password.length < 8} onClick={verifyEmailOtp}>
                                        {busy ? 'Jaanch ho rahi hai…' : 'OTP daalkar email jodo'}
                                    </button>
                                    <button type="button" className="px-3 py-2 text-sm underline" disabled={busy} onClick={sendEmailOtp}>Naya OTP bhejo</button>
                                </div>
                            </>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}
