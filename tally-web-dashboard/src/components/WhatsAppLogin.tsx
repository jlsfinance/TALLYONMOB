import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { MessageCircle, ArrowRight, Check } from 'lucide-react';
import supabase from '../lib/supabase';

// WhatsApp OTP login — first and largest option on the login page.
// Layout is deliberately self-contained (unique wa-* classes, no <label><span>
// field) so the interactive login page's floating-label CSS
// (.il label span { position:absolute }) can never pull the number box
// over the button again — that overlap is what broke tapping on phones.
//
// OTP screen: Lavneet's slingshot animation. The Syncora badge sits in an
// elastic slingshot; every digit pulls it back a step, deleting releases
// it, a wrong code launches it into a red glass bounce with a shake, and
// a correct code launches it through with a verified tick.
export default function WhatsAppLogin() {
    const [phone, setPhone] = useState('');
    const [digits, setDigits] = useState<string[]>(['', '', '', '', '', '']);
    const [otpSent, setOtpSent] = useState(false);
    const [loading, setLoading] = useState(false);
    const [cooldown, setCooldown] = useState(0);
    const [anim, setAnim] = useState<'idle' | 'wrong' | 'success'>('idle');
    const [error, setError] = useState('');
    const boxRefs = useRef<Array<HTMLInputElement | null>>([]);
    const phoneRef = useRef<HTMLInputElement | null>(null);
    const navigate = useNavigate();

    const otp = digits.join('');
    const filled = digits.filter(Boolean).length;
    const ten = (() => {
        const d = phone.replace(/\D/g, '');
        return d.length === 12 && d.startsWith('91') ? d.slice(2) : d;
    })();

    useEffect(() => {
        if (!cooldown) return;
        const t = setTimeout(() => setCooldown(cooldown - 1), 1000);
        return () => clearTimeout(t);
    }, [cooldown]);

    useEffect(() => {
        if (otpSent) boxRefs.current[0]?.focus();
    }, [otpSent]);

    const sendOtp = async () => {
        if (loading) return;
        if (!/^[6-9]\d{9}$/.test(ten)) {
            setError('Sahi 10 ank ka mobile number daalein');
            phoneRef.current?.focus();
            return;
        }
        setError('');
        setLoading(true);
        try {
            const r = await fetch('/api/whatsapp-otp', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action: 'send', phone: ten }),
            });
            const j = await r.json().catch(() => ({}));
            if (!r.ok || !j.ok) throw new Error(j.error || 'OTP nahi bheja ja saka');
            setDigits(['', '', '', '', '', '']);
            setAnim('idle');
            setOtpSent(true);
            setCooldown(30);
            toast.success('OTP aapke WhatsApp par bheja gaya hai');
        } catch (e: any) {
            setError(e.message || 'OTP nahi bheja ja saka');
            toast.error(e.message || 'OTP nahi bheja ja saka');
        } finally {
            setLoading(false);
        }
    };

    const verify = async () => {
        if (loading || anim === 'success') return;
        if (otp.length !== 6) {
            setError('6 ank ka OTP daalein');
            boxRefs.current[filled < 6 ? filled : 5]?.focus();
            return;
        }
        setError('');
        setLoading(true);
        try {
            const r = await fetch('/api/whatsapp-otp', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action: 'verify', phone: ten, otp }),
            });
            const j = await r.json().catch(() => ({}));
            if (!r.ok || !j.ok) throw new Error(j.error || 'OTP sahi nahi hai');
            const { error: authError } = await supabase.auth.verifyOtp({ token_hash: j.token_hash, type: 'magiclink' });
            if (authError) throw authError;
            setAnim('success');
            toast.success(j.is_new ? 'Account ban gaya, 90 din ka free trial shuru!' : 'Welcome back!');
            setTimeout(() => navigate('/dashboard'), 750);
        } catch (e: any) {
            setAnim('wrong');
            setError(e.message || 'Login nahi ho paya');
            setTimeout(() => setAnim('idle'), 700);
        } finally {
            setLoading(false);
        }
    };

    const setDigit = (i: number, value: string) => {
        const clean = value.replace(/\D/g, '');
        setError('');
        if (anim === 'wrong') setAnim('idle');
        if (!clean) {
            const next = [...digits];
            next[i] = '';
            setDigits(next);
            return;
        }
        if (clean.length > 1) {
            const all = clean.slice(0, 6).split('');
            setDigits([...all, ...Array(6 - all.length).fill('')]);
            boxRefs.current[Math.min(all.length, 5)]?.focus();
            return;
        }
        const next = [...digits];
        next[i] = clean;
        setDigits(next);
        if (i < 5) boxRefs.current[i + 1]?.focus();
    };

    const onBoxKey = (i: number, e: React.KeyboardEvent<HTMLInputElement>) => {
        if (e.key === 'Backspace' && !digits[i] && i > 0) {
            e.preventDefault();
            const next = [...digits];
            next[i - 1] = '';
            setDigits(next);
            boxRefs.current[i - 1]?.focus();
        }
        if (e.key === 'Enter') verify();
    };

    const pull = anim === 'idle' ? filled * 4 : 24;
    const masked = ten.length === 10 ? `+91 ••••• ••${ten.slice(-3)}` : '';

    return (
        <div className={`wa-login${anim === 'wrong' ? ' wa-shake' : ''}`} data-anim={anim}>
            <style>{`
                .wa-login { display: grid; gap: 12px; width: 100%; min-width: 0; margin-bottom: 6px; text-align: left; box-sizing: border-box; }
                .wa-login *, .wa-login *::before, .wa-login *::after { box-sizing: border-box; }
                .wa-login .wa-label { display: block; position: static; margin: 0; font-size: 12px; font-weight: 700; text-align: left; }
                .wa-login .wa-field { position: static; display: flex; align-items: center; gap: 9px; width: 100%; min-height: 54px; padding: 0 14px; border: 1.5px solid rgba(37,211,102,.55); border-radius: 14px; background: rgba(37,211,102,.08); color: inherit; }
                .wa-login .wa-field:focus-within { border-color: #25d366; box-shadow: 0 0 0 3px rgba(37,211,102,.22); }
                .wa-login .wa-field svg { flex: none; }
                .wa-login .wa-prefix { flex: none; font-size: 16px; font-weight: 700; opacity: .85; }
                .wa-login .wa-field input { position: static; flex: 1 1 auto; min-width: 0; width: 100%; border: 0; outline: 0; background: transparent; color: inherit; font: inherit; font-size: 16px; line-height: 1.4; padding: 13px 0; transform: none; }
                .wa-login .wa-field input::placeholder { color: inherit; opacity: .55; }
                .wa-login .wa-submit { position: static; width: 100%; min-height: 54px; display: flex; align-items: center; justify-content: center; gap: 10px; border: 0; border-radius: 14px; background: #25d366; color: #06351c; font-size: 15px; font-weight: 800; cursor: pointer; box-shadow: 0 10px 24px rgba(37,211,102,.28); transition: transform .15s ease, box-shadow .15s ease, opacity .15s ease; touch-action: manipulation; -webkit-tap-highlight-color: transparent; }
                .wa-login .wa-submit:hover:not(:disabled) { transform: translateY(-1px); box-shadow: 0 14px 30px rgba(37,211,102,.34); }
                .wa-login .wa-submit:active:not(:disabled) { transform: scale(.985); }
                .wa-login .wa-submit:disabled { opacity: .65; cursor: wait; }
                .wa-login .wa-error { margin: 0; font-size: 13px; font-weight: 600; color: #e05252; text-align: left; }
                .wa-login .wa-hint { margin: 0; font-size: 13px; opacity: .8; text-align: center; }
                .wa-login .wa-change { justify-self: center; background: none; border: 0; min-height: 36px; padding: 4px 10px; font-size: 13px; font-weight: 700; cursor: pointer; color: #70efda; }
                .wa-login .wa-resend { justify-self: center; background: none; border: 0; min-height: 40px; padding: 4px 10px; font-size: 13px; font-weight: 700; cursor: pointer; color: inherit; opacity: .85; }
                .wa-login .wa-resend:disabled { opacity: .45; cursor: default; }
                .wa-sling { position: relative; height: 118px; display: grid; place-items: start center; overflow: visible; }
                .wa-sling svg.wa-bands { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }
                .wa-sling .wa-band { stroke: rgba(112,239,218,.65); stroke-width: 2; fill: none; stroke-linecap: round; transition: opacity .25s ease; }
                .wa-sling .wa-anchor { fill: rgba(112,239,218,.8); }
                .wa-badge { position: relative; margin-top: 14px; width: 58px; height: 58px; border-radius: 50%; display: grid; place-items: center; background: radial-gradient(circle at 35% 30%, #2b4470, #101e34 72%); border: 1.5px solid rgba(112,239,218,.5); box-shadow: 0 12px 28px rgba(3,9,27,.45), 0 0 0 6px rgba(112,239,218,.07); transition: transform .45s cubic-bezier(.22,1.35,.36,1), opacity .3s ease; will-change: transform; }
                .wa-badge img { width: 38px; height: 38px; display: block; }
                .wa-badge .wa-tick { position: absolute; inset: 0; display: grid; place-items: center; color: #25d366; opacity: 0; transform: scale(.5); }
                .wa-login[data-anim="success"] .wa-badge { transform: translateY(-64px) scale(.72) !important; opacity: 0; transition: transform .55s cubic-bezier(.5,0,.8,.4), opacity .45s ease .15s; }
                .wa-login[data-anim="success"] .wa-band { opacity: 0; }
                .wa-login[data-anim="success"] .wa-tick { opacity: 1; transform: scale(1); transition: opacity .3s ease .35s, transform .4s cubic-bezier(.22,1.5,.36,1) .35s; }
                .wa-login[data-anim="wrong"] .wa-badge { animation: wa-bounce .65s cubic-bezier(.36,.07,.19,.97) both; }
                .wa-login[data-anim="wrong"] .wa-glass { opacity: 1; }
                .wa-glass { position: absolute; left: 12%; right: 12%; top: 2px; height: 10px; border-radius: 6px; background: linear-gradient(180deg, rgba(255,90,90,.5), rgba(255,90,90,.08)); opacity: 0; transition: opacity .2s ease; pointer-events: none; }
                @keyframes wa-bounce {
                    0% { transform: translateY(24px) scale(.91); }
                    38% { transform: translateY(-34px) scale(1.02); }
                    55% { transform: translateY(-22px) scale(.97); }
                    75% { transform: translateY(10px) scale(.99); }
                    100% { transform: translateY(24px) scale(.91); }
                }
                .wa-shake { animation: wa-shake .45s cubic-bezier(.36,.07,.19,.97) both; }
                @keyframes wa-shake {
                    10%, 90% { transform: translateX(-1px); }
                    20%, 80% { transform: translateX(2px); }
                    30%, 50%, 70% { transform: translateX(-4px); }
                    40%, 60% { transform: translateX(4px); }
                }
                .wa-boxes { display: grid; grid-template-columns: repeat(6, 1fr); gap: 8px; width: 100%; }
                .wa-boxes input { position: static; width: 100%; min-width: 0; height: 56px; padding: 0; text-align: center; font-size: 22px; font-weight: 800; font-variant-numeric: tabular-nums; color: inherit; background: rgba(127,127,127,.08); border: 1.5px solid rgba(127,127,127,.45); border-radius: 14px; outline: 0; transform: none; transition: border-color .15s ease, box-shadow .15s ease, background .15s ease; }
                .wa-boxes input:focus { border-color: #25d366; box-shadow: 0 0 0 3px rgba(37,211,102,.25); background: rgba(37,211,102,.1); }
                .wa-boxes input.wa-filled { border-color: rgba(37,211,102,.75); }
                .wa-login[data-anim="wrong"] .wa-boxes input { border-color: rgba(255,90,90,.85); background: rgba(255,90,90,.1); }
                .wa-login[data-anim="success"] .wa-boxes input { border-color: #25d366; background: rgba(37,211,102,.16); }
                @media (prefers-reduced-motion: reduce) {
                    .wa-badge, .wa-login .wa-submit { transition: none; }
                    .wa-shake, .wa-login[data-anim="wrong"] .wa-badge { animation: none; }
                }
            `}</style>
            {!otpSent ? (
                <>
                    <div className="wa-label" id="wa-phone-label">Mobile number (WhatsApp)</div>
                    <div className="wa-field">
                        <MessageCircle size={17} aria-hidden />
                        <span className="wa-prefix">+91</span>
                        <input
                            ref={phoneRef}
                            type="tel"
                            inputMode="numeric"
                            autoComplete="tel"
                            aria-labelledby="wa-phone-label"
                            maxLength={13}
                            value={phone}
                            onChange={(e) => { setPhone(e.target.value.replace(/[^\d+]/g, '')); setError(''); }}
                            onKeyDown={(e) => { if (e.key === 'Enter') sendOtp(); }}
                            placeholder="10 ank ka mobile number"
                        />
                    </div>
                    {error && <p className="wa-error" role="alert">{error}</p>}
                    <button type="button" className="wa-submit" disabled={loading} onClick={sendOtp}>
                        <MessageCircle size={19} aria-hidden />
                        {loading ? 'OTP bhej rahe hain…' : 'WhatsApp par OTP bhejo'}
                    </button>
                </>
            ) : (
                <>
                    <div className="wa-sling" aria-hidden="true">
                        <svg className="wa-bands" viewBox="0 0 300 118" preserveAspectRatio="none">
                            <path className="wa-band" d={`M18 26 Q 84 ${34 + pull} 150 ${43 + pull}`} />
                            <path className="wa-band" d={`M282 26 Q 216 ${34 + pull} 150 ${43 + pull}`} />
                            <circle className="wa-anchor" cx="18" cy="26" r="3.5" />
                            <circle className="wa-anchor" cx="282" cy="26" r="3.5" />
                        </svg>
                        <div className="wa-glass" />
                        <div
                            className="wa-badge"
                            style={anim === 'idle' ? { transform: `translateY(${pull}px) scale(${1 - filled * 0.015})` } : undefined}
                        >
                            <img src="/app_icon.svg" alt="" />
                            <span className="wa-tick"><Check size={30} strokeWidth={3.2} /></span>
                        </div>
                    </div>
                    <p className="wa-hint">OTP {masked} ke WhatsApp par gaya hai. 5 minute tak valid hai.</p>
                    <div className="wa-boxes" role="group" aria-label="WhatsApp OTP">
                        {digits.map((d, i) => (
                            <input
                                key={i}
                                ref={(el) => { boxRefs.current[i] = el; }}
                                className={d ? 'wa-filled' : undefined}
                                type="text"
                                inputMode="numeric"
                                autoComplete={i === 0 ? 'one-time-code' : 'off'}
                                aria-label={`Digit ${i + 1} of 6`}
                                maxLength={i === 0 ? 6 : 1}
                                value={d}
                                onChange={(e) => setDigit(i, e.target.value)}
                                onKeyDown={(e) => onBoxKey(i, e)}
                                onFocus={(e) => e.target.select()}
                            />
                        ))}
                    </div>
                    {error && <p className="wa-error" role="alert" aria-live="polite">{error}</p>}
                    <button type="button" className="wa-submit" disabled={loading || anim === 'success'} onClick={verify}>
                        {anim === 'success' ? 'Verified!' : loading ? 'Jaanch ho rahi hai…' : 'OTP daalkar login karo'}
                        {!loading && anim !== 'success' && <ArrowRight size={17} aria-hidden />}
                    </button>
                    <button type="button" className="wa-resend" disabled={loading || cooldown > 0} onClick={sendOtp}>
                        {cooldown > 0 ? `Naya OTP ${cooldown} second baad` : 'Naya OTP bhejo'}
                    </button>
                    <button
                        type="button"
                        className="wa-change"
                        disabled={loading}
                        onClick={() => { setOtpSent(false); setDigits(['', '', '', '', '', '']); setAnim('idle'); setError(''); }}
                    >
                        Number badlein
                    </button>
                </>
            )}
        </div>
    );
}
