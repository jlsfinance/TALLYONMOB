import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { MessageCircle, ArrowRight } from 'lucide-react';
import { Capacitor, CapacitorHttp } from '@capacitor/core';
import supabase from '../lib/supabase';

async function requestCode(data: { action: 'send' | 'verify'; phone: string; otp?: string }, linkUserId?: string) {
    const headers: Record<string,string> = { 'Content-Type': 'application/json' };
    if (linkUserId !== undefined) {
        const {data:{session}} = await supabase.auth.getSession();
        if (!linkUserId || session?.user.id !== linkUserId || !session.access_token)
            throw new Error('Sign in again to link WhatsApp.');
        headers.Authorization = 'Bearer ' + session.access_token;
    }
    if (Capacitor.isNativePlatform()) {
        const result = await CapacitorHttp.post({
            url: 'https://tallyonmob.com/api/whatsapp-otp', headers, data,
            connectTimeout: 15000, readTimeout: 30000, responseType: 'json',
        });
        return { ok: result.status >= 200 && result.status < 300, body: result.data || {} };
    }
    const response = await fetch('/api/whatsapp-otp', { method: 'POST', headers, body: JSON.stringify(data) });
    return { ok: response.ok, body: await response.json().catch(() => ({})) };
}

// WhatsApp OTP login — first and largest option on the login page.
// Layout is deliberately self-contained (unique wa-* classes, no <label><span>
// field) so the interactive login page's floating-label CSS
// (.il label span { position:absolute }) can never pull the number box
// over the button again — that overlap is what broke tapping on phones.
//
// Each digit draws the sling back. Only the verification response releases it.
async function timedLogin<T>(step: string, request: Promise<T>): Promise<T> {
    const start = performance.now();
    try {
        return await request;
    } finally {
        if (import.meta.env.DEV) performance.measure('login-' + step, { start });
    }
}

export default function WhatsAppLogin({ onBusy, onVerified, linkUserId, initialPhone }: {
    onVerified?: () => Promise<void>; onBusy?: (busy: boolean) => void;
    linkUserId?: string; initialPhone?: string;
}) {
    const [phone, setPhone] = useState(initialPhone || '');
    const [digits, setDigits] = useState<string[]>(['', '', '', '', '', '']);
    const [delivery, setDelivery] = useState<'phone' | 'sending' | 'sent' | 'failed'>('phone');
    const otpSent = delivery !== 'phone';
    const sending = delivery === 'sending';
    const inFlight = useRef(false);
    const autoAttempt = useRef('');
    const [loading, setLoading] = useState(false);
    const [cooldown, setCooldown] = useState(0);
    const [anim, setAnim] = useState<'idle' | 'wrong' | 'success'>('idle');
    const [error, setError] = useState('');
    const boxRefs = useRef<Array<HTMLInputElement | null>>([]);
    const phoneRef = useRef<HTMLInputElement | null>(null);
    const navigate = useNavigate();

    useEffect(() => {
        onBusy?.(sending || loading || anim === 'success');
        return () => onBusy?.(false);
    }, [onBusy, sending, loading, anim]);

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
        if (inFlight.current || loading || sending || anim === 'success' || (otpSent && cooldown)) return;
        if (!/^[6-9]\d{9}$/.test(ten)) {
            setError('Enter a valid 10-digit mobile number.');
            phoneRef.current?.focus();
            return;
        }
        setError('');
        inFlight.current = true;
        autoAttempt.current = '';
        setDigits(Array(6).fill(''));
        setAnim('idle');
        setDelivery('sending');
        try {
            const r = await timedLogin('send', requestCode({ action: 'send', phone: ten }, linkUserId));
            const j = r.body;
            if (!r.ok || !j.ok) throw new Error(j.error || 'We could not send the code. Please try again.');
            setDelivery('sent');
            // Warm only static route modules while the user enters the code.
            void Promise.allSettled([import('../pages/SelectCompanyPage'), import('../pages/LiveKeepingsDashboard')]);
            setCooldown(30);
            toast.success('Verification code sent via WhatsApp.');
        } catch (e: any) {
            setDelivery('failed');
            setError(e.message || 'We could not send the code. Please try again.');
            toast.error(e.message || 'We could not send the code. Please try again.');
        } finally {
            inFlight.current = false;
        }
    };

    const verify = async () => {
        if (delivery !== 'sent' || inFlight.current || loading || anim === 'success') return;
        if (otp.length !== 6) {
            setError('Enter the 6-digit verification code.');
            boxRefs.current[filled < 6 ? filled : 5]?.focus();
            return;
        }
        setError('');
        inFlight.current = true;
        autoAttempt.current = otp;
        setLoading(true);
        try {
            const r = await timedLogin('verify', requestCode({ action: 'verify', phone: ten, otp }, linkUserId));
            const j = r.body;
            if (!r.ok || !j.ok) throw new Error(j.error || 'Incorrect code. Please try again.');
            if (linkUserId !== undefined) {
                if (j.linked !== true) throw new Error('Could not confirm your WhatsApp link.');
                await onVerified?.();
                toast.success('WhatsApp linked.');
                return;
            }
            if (!j.token_hash) throw new Error('Could not start your session. Request a new code.');
            const { error: authError } = await timedLogin('session', supabase.auth.verifyOtp({ token_hash: j.token_hash, type: 'magiclink' }));
            if (authError) throw authError;
            setAnim('success');
            toast.success(j.is_new ? 'Your account is ready. Your 90-day free trial has started.' : 'Welcome back!');
            if (onVerified) await onVerified();
            else navigate('/dashboard', { replace: true });
        } catch (e: any) {
            setAnim('wrong');
            setError(/unexpected token|<html|not valid json/i.test(e?.message || '')
                ? 'The sign-in service did not respond correctly. Please request a new code.'
                : e.message || 'We could not sign you in. Please try again.');
            setTimeout(() => setAnim('idle'), 700);
        } finally {
            inFlight.current = false;
            setLoading(false);
        }
    };

    useEffect(() => {
        if (delivery !== 'sent' || loading || anim === 'success') return;
        if (otp.length !== 6) { autoAttempt.current = ''; return; }
        if (autoAttempt.current !== otp) void verify();
    }, [otp, delivery, loading, anim]);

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

    const pull = filled * 8;
    const masked = ten.length === 10 ? `+91 ••••• ••${ten.slice(-3)}` : '';

    return (
        <div className="wa-login" data-code={otpSent} data-anim={anim} data-checking={loading && otpSent && otp.length === 6 && anim === 'idle'}>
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
                .wa-sling { width:100%; height:clamp(158px,28svh,224px); pointer-events:none; }
                .wa-otp-stage { display:block; width:100%; height:100%; overflow:visible; }
                .wa-sling { --spring:cubic-bezier(.25,1.32,.38,1); }
                .wa-arm,.wa-elastic,.wa-target {transition:transform .36s var(--spring)}
                .wa-elastic {transform-origin:150px 102px}
                .wa-target {transform-origin:150px 36px}
                .wa-pin {fill:#f8f8ff;stroke:#7568eb;stroke-width:3}
                .wa-dot {fill:#a7a9c8;transition:fill .2s}
                .wa-dot[data-on=true] {fill:#8675ff}
                .wa-login[data-checking=true] .wa-target {animation:wa-pulse .72s infinite alternate}
                .wa-login:is([data-anim=success],[data-anim=wrong]) .wa-elastic {animation:wa-snap .56s ease-out both}
                .wa-login[data-anim=success] .wa-arm {animation:wa-flight .38s cubic-bezier(.52,0,.24,1) both}
                .wa-login[data-anim=success] .wa-target {animation:wa-accepted .38s .29s both}
                .wa-login[data-anim=wrong] .wa-arm {animation:wa-return .65s ease-in-out both}
                .wa-login[data-anim=wrong] .wa-target {animation:wa-reject .4s .2s both}
                .wa-login[data-anim=wrong] .wa-elastic {animation:wa-miss .65s ease-in-out both}
                .wa-login[data-anim=wrong] .wa-boxes {animation:wa-shake .36s .2s ease-out}
                .wa-result {opacity:0}
                .wa-login[data-anim=success] .wa-result {animation:wa-appear .2s .38s both}
                .wa-login[data-anim=wrong] .wa-result {animation:wa-appear .12s .32s both}
                .wa-login[data-anim=success] :is(.wa-dot,.wa-elastic,.wa-pin) {opacity:0;transition:opacity .16s .24s}
                @keyframes wa-pulse {to{filter:drop-shadow(0 0 7px #9185ff)}}
                @keyframes wa-snap {0%{transform:scaleY(2)} 34%{transform:scaleY(-.28)} 65%{transform:scaleY(.16)} 100%{transform:scaleY(.01)}}
                @keyframes wa-flight {0%{transform:translateY(48px)} 80%{transform:translateY(-119px)} 100%{transform:translateY(-114px)}}
                @keyframes wa-accepted {50%{transform:scale(1.32)} 100%{transform:scale(1.22)}}
                @keyframes wa-appear {from{opacity:0}to{opacity:1}}
                @keyframes wa-reject {35%{transform:scale(1.32)}100%{transform:scale(1.22)}}
                @keyframes wa-miss {0%,100%{transform:scaleY(2)}24%{transform:scaleY(-.2)}58%{transform:scaleY(.1)}80%{transform:scaleY(2.16)}}
                @keyframes wa-return {0%,100%{transform:translateY(48px)}34%{transform:translateY(-112px)}80%{transform:translateY(55px)}}
                .wa-login[data-anim=wrong] .wa-face {transform-origin:150px 150px;animation:wa-roll .65s ease-out}
                @keyframes wa-roll {34%{transform:rotate(64deg)}72%{transform:rotate(-24deg)}100%{transform:rotate(0)}}
                @keyframes wa-shake {25%,75%{transform:translateX(-3px)}50%{transform:translateX(3px)}}
                .il[data-keyboard=true] .wa-sling {height:clamp(110px,30dvh,186px)}
                @media(max-height:480px){.wa-login .wa-sling{height:108px}.wa-login{gap:8px}}
                .wa-boxes { display: grid; grid-template-columns: repeat(6, 1fr); gap: 8px; width: 100%; }
                .wa-boxes input { position: static; width: 100%; min-width: 0; height: 56px; padding: 0; text-align: center; font-size: 22px; font-weight: 800; font-variant-numeric: tabular-nums; color: inherit; background: rgba(127,127,127,.08); border: 1.5px solid rgba(127,127,127,.45); border-radius: 14px; outline: 0; transform: none; transition: border-color .15s ease, box-shadow .15s ease, background .15s ease; }
                .wa-boxes input:focus { border-color: #25d366; box-shadow: 0 0 0 3px rgba(37,211,102,.25); background: rgba(37,211,102,.1); }
                .wa-boxes input.wa-filled { border-color: rgba(37,211,102,.75); }
                .wa-login[data-anim="wrong"] .wa-boxes input { border-color: rgba(255,90,90,.85); background: rgba(255,90,90,.1); }
                .wa-login[data-anim="success"] .wa-boxes input { border-color: #25d366; background: rgba(37,211,102,.16); }

                .wa-login[data-code=true] {gap:10px;margin:0;min-width:0}
                .wa-title {text-align:center}
                .wa-title h2 {font-family:inherit;font-size:24px;font-weight:700;line-height:1.2;letter-spacing:-.04em;margin:0 0 6px;color:inherit}
                .wa-title p {font-size:12px;opacity:.85;margin:0}
                .wa-title strong {white-space:nowrap}
                .wa-target {filter:drop-shadow(0 5px 8px #6556ec55)}
                .wa-face {filter:drop-shadow(0 3px 4px #39259238)}
                .wa-pin {filter:drop-shadow(0 2px 2px #39259235)}
                .wa-login[data-anim=wrong] h2 {color:#cd2345}
                .wa-impact {transform-origin:150px 36px;animation:wa-ring .36s .28s both}
                @keyframes wa-ring {from{transform:scale(.85);opacity:1}to{transform:scale(1.65);opacity:0}}
                .wa-login[data-code=true] .wa-submit {background:linear-gradient(110deg,#7362ef,#5746d7);color:white;min-height:46px;font-weight:650;border-radius:13px;box-shadow:0 6px 14px #5037cf29}
                .wa-login[data-code=true] .wa-submit:enabled:hover {filter:brightness(1.06)}
                .wa-login[data-anim=success] .wa-submit {background:#087654}
                .wa-options {display:flex;align-items:center;justify-content:space-between;gap:4px;flex-wrap:wrap}
                .wa-login .wa-options button {min-height:40px;padding:4px 6px;font-weight:500;font-size:12px}
                .wa-options .wa-resend:disabled {opacity:.82; font-variant-numeric:tabular-nums}
                .wa-login .wa-boxes {gap:clamp(4px,1.3vw,8px);grid-template-columns:repeat(6,minmax(0,1fr))}
                .wa-login .wa-boxes input {height:clamp(42px,12vw,49px);font-size:20px;font-weight:600;border-radius:12px}
                .wa-login .wa-boxes input.wa-filled {border-color:#a297f4}
                .wa-login .wa-boxes input:focus {border-color:#6756e9;box-shadow:0 0 0 3px #7161ee24;outline:none;background:#8675ff14}
                .wa-login[data-anim=wrong] .wa-boxes input {border-color:#db5974}
                .wa-login[data-anim=success] .wa-boxes input {border-color:#16ac83}
                .wa-login .wa-sling {height:clamp(160px,36dvh,282px)}
                .access-wrap section > div:not([hidden]):has(.wa-sling) ~ .access-method.email {display:none}
                @media(max-height:600px){.wa-login .wa-sling{height:clamp(105px,29dvh,170px)}.wa-login[data-code=true]{gap:7px}.wa-title h2{font-size:21px}}
                @media (prefers-reduced-motion: reduce) {
                    .wa-login .wa-sling *, .wa-login .wa-boxes, .wa-login .wa-submit {
                        animation:none !important; transition:none !important;
                    }
                    .wa-login .wa-result {opacity:1} .wa-login[data-anim=success] .wa-arm {transform:translateY(-114px) !important} .wa-login[data-anim=success] .wa-elastic {transform:scaleY(.01) !important}
                }
            `}</style>
            {!otpSent ? (
                <>
                    <div className="wa-label" id="wa-phone-label">WhatsApp number</div>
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
                            placeholder="10-digit mobile number"
                        />
                    </div>
                    {error && <p className="wa-error" role="alert">{error}</p>}
                    <button type="button" className="wa-submit" disabled={loading} onClick={sendOtp}>
                        <MessageCircle size={19} aria-hidden />
                        {loading ? 'Sending code…' : 'Send code via WhatsApp'}
                    </button>
                </>
            ) : (
                <>
                    <div className="wa-title">
                        <h2>{anim === 'wrong' ? 'Try again' : anim === 'success' ? 'Code verified' : 'Enter your code'}</h2>
                        <p>WhatsApp · <strong>{masked}</strong> · Valid for 5 min</p>
                    </div>
                    <div className="wa-sling" aria-hidden="true">
                        <svg className="wa-otp-stage" viewBox="16 -13 268 260" fill="none">
                            <defs>
                                <radialGradient id="wa-well" cx=".5" cy=".8" r=".85">
                                    <stop stopColor="#8576ef"/><stop offset="1" stopColor="#211958"/>
                                </radialGradient>
                                <linearGradient id="wa-band"><stop stopColor="#6250d8"/><stop offset=".5" stopColor="#aba1ff"/><stop offset="1" stopColor="#6250d8"/></linearGradient>
                            </defs>
                            <g className="wa-target" style={{ transform: 'scale(' + (.8 + filled * .07) + ')' }}>
                                <circle cx="150" cy="36" r="35" fill="#9682ff" opacity=".14"/>
                                <circle cx="150" cy="36" r="29" fill={anim === 'success' ? '#16b981' : 'url(#wa-well)'} stroke="#ada5ff" strokeWidth="2"/>
                                <circle cx="150" cy="31" r="8" fill="#9383f7"/>
                                <path d="M134 50 Q150 29 166 50 Q150 67 134 50" fill="#9383f7"/>
                                {anim === 'wrong' && <g className="wa-result"><circle className="wa-impact" cx="150" cy="36" r="32" stroke="#df3859" strokeWidth="2"/><circle cx="150" cy="36" r="29" fill="#d0364c"/>
                                    <path d="M141 27l18 18m0-18-18 18" stroke="white" strokeWidth="4" strokeLinecap="round"/></g>}
                            </g>
                            {digits.map((digit,i) => <circle key={i} className="wa-dot" data-on={!!digit} cx="150" cy={72 + filled * 2 + i * (7 + pull / 7)} r={digit ? 2.3 : 1.5}/>)}
                            <g className="wa-elastic" style={{ transform: 'scaleY(' + (1 + pull / 48) + ')' }}>
                                <path d="M34 102L131 150Q150 154 169 150L266 102" stroke="url(#wa-band)" strokeWidth="7" vectorEffect="non-scaling-stroke" strokeLinejoin="round"/>
                                <path d="M34 102L131 150Q150 154 169 150L266 102" stroke="#c4bcff" strokeWidth="2" vectorEffect="non-scaling-stroke"/>
                            </g>
                            <circle className="wa-pin" cx="34" cy="102" r="11"/><circle className="wa-pin" cx="266" cy="102" r="11"/>
                            <g className="wa-arm" style={{transform:'translateY('+pull+'px)'}}>
                                <circle cx="150" cy="150" r="36" fill="#fff" stroke="#ccbffd" strokeWidth="2"/>
                                <image className="wa-face" href="/otp-avatar.png" x="116" y="116" width="68" height="68"/>
                            </g>
                            {anim === 'success' && <g className="wa-result">
                                <rect x="93" y="79" width="114" height="32" rx="16" fill="#087654"/>
                                <path d="M108 95l5 5 10-11" stroke="white" strokeWidth="2.5" strokeLinecap="round"/>
                                <text x="133" y="100" fontSize="15" fontWeight="bold" fill="white">Verified</text>
                            </g>}
                        </svg>
                    </div>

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
                                maxLength={6}
                                readOnly={loading || anim === 'success' || delivery === 'failed'}
                                onPaste={(e) => {
                                    const code = e.clipboardData.getData('text').replace(/\D/g, '');
                                    if (code.length === 6 && !e.currentTarget.readOnly) {
                                        e.preventDefault();
                                        setDigit(0, code);
                                    }
                                }}
                                value={d}
                                onChange={(e) => setDigit(i, e.target.value)}
                                onKeyDown={(e) => onBoxKey(i, e)}
                                onFocus={(e) => e.target.select()}
                            />
                        ))}
                    </div>
                    {error && <p className="wa-error" role="alert" aria-live="polite">{error}</p>}
                    <button type="button" className="wa-submit" disabled={sending || loading || anim === 'success'} onClick={delivery === 'failed' ? sendOtp : verify}>
                        {sending ? 'Sending code...' : delivery === 'failed' ? 'Retry sending' : anim === 'success' ? 'Verified' : loading ? 'Verifying…' : linkUserId ? 'Verify and link' : 'Verify and sign in'}
                        {!loading && anim !== 'success' && <ArrowRight size={17} aria-hidden />}
                    </button>
                    <div className="wa-options">
                    <button type="button" className="wa-resend" hidden={delivery === 'failed'} disabled={sending || loading || cooldown > 0 || anim === 'success'} onClick={sendOtp}>
                        {cooldown > 0 ? `Resend in 0:${String(cooldown).padStart(2, "0")}` : 'Resend code'}
                    </button>
                    <button
                        type="button"
                        className="wa-change"
                        disabled={sending || loading || anim === 'success'}
                        onClick={() => { setDelivery('phone'); setCooldown(0); setDigits(['', '', '', '', '', '']); setAnim('idle'); setError(''); }}
                    >
                        Change number
                    </button>
                    </div>
                </>
            )}
        </div>
    );
}
