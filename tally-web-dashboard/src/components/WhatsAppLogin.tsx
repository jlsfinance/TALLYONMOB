import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { MessageCircle, ArrowRight } from 'lucide-react';
import { Capacitor, CapacitorHttp } from '@capacitor/core';
import supabase from '../lib/supabase';

async function requestCode(data: { action: 'send' | 'verify'; phone: string; otp?: string }) {
    const headers = { 'Content-Type': 'application/json' };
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
export default function WhatsAppLogin({ onBusy }: { onBusy?: (busy: boolean) => void }) {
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

    useEffect(() => {
        onBusy?.(loading || anim === 'success');
        return () => onBusy?.(false);
    }, [onBusy, loading, anim]);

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
            const r = await requestCode({ action: 'send', phone: ten });
            const j = r.body;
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
            const r = await requestCode({ action: 'verify', phone: ten, otp });
            const j = r.body;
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

    const pull = filled * 8;
    const masked = ten.length === 10 ? `+91 ••••• ••${ten.slice(-3)}` : '';

    return (
        <div className="wa-login" data-anim={anim} data-checking={loading && otpSent && otp.length === 6 && anim === 'idle'}>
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
                .wa-stage { display:block; width:100%; height:100%; overflow:visible; }
                .wa-sling { --spring:cubic-bezier(.25,1.32,.38,1); }
                .wa-arm,.wa-elastic,.wa-target {transition:transform .36s var(--spring)}
                .wa-elastic {transform-origin:150px 118px}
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
                .wa-login[data-anim=wrong] .wa-result {animation:wa-appear .16s .18s both}
                .wa-login[data-anim=success] .wa-dot {opacity:0}
                @keyframes wa-pulse {to{filter:drop-shadow(0 0 7px #9185ff)}}
                @keyframes wa-snap {0%{transform:scaleY(2.5)} 34%{transform:scaleY(-.28)} 65%{transform:scaleY(.16)} 100%{transform:scaleY(.01)}}
                @keyframes wa-flight {0%{transform:translateY(48px)} 80%{transform:translateY(-119px)} 100%{transform:translateY(-114px)}}
                @keyframes wa-accepted {50%{transform:scale(1.25)} 100%{transform:scale(1.04)}}
                @keyframes wa-appear {from{opacity:0}to{opacity:1}}
                @keyframes wa-reject {35%{transform:scale(1.18)}100%{transform:scale(1)}}
                @keyframes wa-miss {0%,100%{transform:scaleY(2.5)}24%{transform:scaleY(-.2)}58%{transform:scaleY(.1)}80%{transform:scaleY(2.75)}}
                @keyframes wa-return {0%,100%{transform:translateY(48px)}34%{transform:translateY(-82px)}80%{transform:translateY(55px)}}
                .wa-login[data-anim=wrong] .wa-face {transform-origin:150px 150px;animation:wa-roll .65s ease-out}
                @keyframes wa-roll {34%{transform:rotate(0)}72%{transform:rotate(76deg)}100%{transform:rotate(0)}}
                @keyframes wa-shake {25%,75%{transform:translateX(-3px)}50%{transform:translateX(3px)}}
                .il[data-keyboard=true] .wa-sling {height:clamp(98px,26dvh,150px)}
                @media(max-height:480px){.wa-login .wa-sling{height:108px}.wa-login{gap:8px}}
                .wa-boxes { display: grid; grid-template-columns: repeat(6, 1fr); gap: 8px; width: 100%; }
                .wa-boxes input { position: static; width: 100%; min-width: 0; height: 56px; padding: 0; text-align: center; font-size: 22px; font-weight: 800; font-variant-numeric: tabular-nums; color: inherit; background: rgba(127,127,127,.08); border: 1.5px solid rgba(127,127,127,.45); border-radius: 14px; outline: 0; transform: none; transition: border-color .15s ease, box-shadow .15s ease, background .15s ease; }
                .wa-boxes input:focus { border-color: #25d366; box-shadow: 0 0 0 3px rgba(37,211,102,.25); background: rgba(37,211,102,.1); }
                .wa-boxes input.wa-filled { border-color: rgba(37,211,102,.75); }
                .wa-login[data-anim="wrong"] .wa-boxes input { border-color: rgba(255,90,90,.85); background: rgba(255,90,90,.1); }
                .wa-login[data-anim="success"] .wa-boxes input { border-color: #25d366; background: rgba(37,211,102,.16); }
                @media (prefers-reduced-motion: reduce) {
                    .wa-login .wa-sling *, .wa-login .wa-boxes, .wa-login .wa-submit {
                        animation:none !important; transition:none !important;
                    }
                    .wa-login .wa-result {opacity:1} .wa-login[data-anim=success] .wa-arm {transform:translateY(-114px) !important} .wa-login[data-anim=success] .wa-elastic {transform:scaleY(.01) !important}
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
                        <svg className="wa-stage" viewBox="0 0 300 236" fill="none">
                            <g className="wa-target" style={{ transform: 'scale(' + (.42 + filled * .1) + ')' }}>
                                <circle cx="150" cy="36" r="35" fill="#9682ff" opacity=".14"/>
                                <circle cx="150" cy="36" r="29" fill={anim === 'success' ? '#16b981' : '#4435a2'} stroke="#ada5ff" strokeWidth="2"/>
                                <circle cx="150" cy="31" r="8" fill="#9383f7"/>
                                <path d="M134 50 Q150 29 166 50 Q150 67 134 50" fill="#9383f7"/>
                                {anim === 'wrong' && <g className="wa-result"><circle cx="150" cy="36" r="29" fill="#d0364c"/>
                                    <path d="M141 27l18 18m0-18-18 18" stroke="white" strokeWidth="4" strokeLinecap="round"/></g>}
                            </g>
                            {digits.map((digit,i) => <circle key={i} className="wa-dot" data-on={!!digit} cx="150" cy={74+i*9} r={digit ? 2.3 : 1.5}/>)}
                            <g className="wa-elastic" style={{ transform: 'scaleY(' + (1 + pull / 32) + ')' }}>
                                <path d="M55 118L134 150H166L245 118" stroke="#7664e9" strokeWidth="5" vectorEffect="non-scaling-stroke" strokeLinejoin="round"/>
                                <path d="M55 118L134 150H166L245 118" stroke="#c4bcff" strokeWidth="1.6" vectorEffect="non-scaling-stroke"/>
                            </g>
                            <circle className="wa-pin" cx="55" cy="118" r="9"/><circle className="wa-pin" cx="245" cy="118" r="9"/>
                            <g className="wa-arm" style={{transform:'translateY('+pull+'px)'}}>
                                <circle cx="150" cy="150" r="26" fill="#fff" stroke="#ccbffd" strokeWidth="2"/>
                                <image className="wa-face" href="/otp-avatar.png" x="126" y="126" width="48" height="48"/>
                            </g>
                            {anim === 'success' && <g className="wa-result">
                                <rect x="93" y="74" width="114" height="32" rx="16" fill="#087654"/>
                                <path d="M108 90l5 5 10-11" stroke="white" strokeWidth="2.5" strokeLinecap="round"/>
                                <text x="133" y="95" fontSize="15" fontWeight="bold" fill="white">Verified</text>
                            </g>}
                        </svg>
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
