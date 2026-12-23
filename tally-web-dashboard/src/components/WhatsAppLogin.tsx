import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { MessageCircle, ArrowRight } from 'lucide-react';
import supabase from '../lib/supabase';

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

    const pull = filled * 4;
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
                .wa-sling { --mint:#68f2cb; --spring:cubic-bezier(.2,1.38,.38,1); position:relative; margin:auto; width:100%; max-width:340px; height:110px; pointer-events:none; }
                .wa-sling svg.wa-stage { display:block; width:100%; height:100%; overflow:visible; }
                .wa-elastic, .wa-emblem { transition:transform .38s var(--spring); }
                .wa-elastic { transform-origin:150px 18px; }
                .wa-emblem { transform-origin:150px 43px; }
                .wa-progress { stroke:var(--mint); transition:stroke-dashoffset .32s ease-out, stroke .15s; }
                .wa-pin { fill:#8391c4; transition:fill .2s, r .25s var(--spring); }
                .wa-pin[data-on=true] { fill:var(--mint); r:4px; }
                .wa-check { stroke-dasharray:1; stroke-dashoffset:1; }
                .wa-burst { opacity:0; transform-origin:150px 43px; }
                .wa-login[data-anim=success] .wa-elastic { transform:scaleY(.08) !important; opacity:0; transition:transform .24s ease-out, opacity .28s; }
                .wa-login[data-anim=success] .wa-emblem { animation:wa-release .56s ease-out both; }
                .wa-login[data-anim=success] .wa-symbol { opacity:0; transition:opacity .12s; }
                .wa-login[data-anim=success] .wa-check { stroke-dashoffset:0; transition:stroke-dashoffset .26s ease-out .16s; }
                .wa-login[data-anim=success] .wa-burst { animation:wa-ripple .48s ease-out .16s both; }
                .wa-login[data-anim=wrong] .wa-progress { stroke:#ff8f95; }
                .wa-login[data-anim=wrong] .wa-emblem { animation:wa-rebound .55s ease-out; }
                .wa-login[data-anim=wrong] .wa-boxes { animation:wa-shake .36s ease-out; }
                .wa-login[data-checking=true] .wa-progress { stroke-dasharray:24 12; transform-origin:150px 43px; animation:wa-verify 1s linear infinite; }
                @keyframes wa-verify { to { transform:rotate(360deg) } }
                @keyframes wa-release {
                    0% {transform:translateY(24px)}
                    42% {transform:translateY(-7px) scale(.94)}
                    73% {transform:translateY(3px) scale(1.05)}
                    100% {transform:translateY(0)}
                }
                @keyframes wa-ripple { from {opacity:.9;transform:scale(.85)} to {opacity:0;transform:scale(1.48)} }
                @keyframes wa-rebound {
                    0%,100% {transform:translateY(24px)}
                    32% {transform:translateY(12px) rotate(-8deg)}
                    60% {transform:translateY(27px) rotate(5deg)}
                }
                @keyframes wa-shake { 25%,75% {transform:translateX(-3px)} 50% {transform:translateX(3px)} }
                .il[data-keyboard=true] .wa-sling {height:78px}
                @media(max-height:480px) { .wa-login .wa-sling {height:64px} .wa-login {gap:8px} }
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
                    .wa-login[data-anim=success] .wa-emblem { transform:none !important; }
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
                        <svg className="wa-stage" viewBox="0 0 300 110" fill="none">
                            <g className="wa-elastic" style={{ transform: 'scaleY(' + (1 + pull / 25) + ')' }}>
                                <path d="M18 18 Q150 68 282 18" stroke="#899aea" strokeWidth="1.5" vectorEffect="non-scaling-stroke"/>
                                <path d="M18 18 Q150 68 282 18" stroke="#68f2cb" strokeWidth="2" pathLength="12"
                                    strokeDasharray="12" strokeDashoffset={12 - filled * 2} vectorEffect="non-scaling-stroke"
                                    style={{ transition: 'stroke-dashoffset .3s ease-out' }} />
                            </g>
                            {[18, 36, 54, 246, 264, 282].map((x, i) => (
                                <circle key={x} className="wa-pin" cx={x} cy="18" r="2.75" data-on={Boolean(digits[i])}/>
                            ))}
                            <g className="wa-emblem" style={{ transform: 'translateY(' + pull + 'px)' }}>
                                <circle className="wa-burst" cx="150" cy="43" r="34" stroke="#6df9d3" strokeWidth="2"/>
                                <circle cx="150" cy="43" r="38" fill="#83baff" fillOpacity=".11"/>
                                <circle cx="150" cy="43" r="32" fill="#101533" stroke="#566699" strokeWidth="2"/>
                                <g transform="rotate(-90 150 43)">
                                    <circle className="wa-progress" cx="150" cy="43" r="32" strokeWidth="3"
                                        pathLength="100" strokeDasharray="100" strokeDashoffset={100 - filled * 100 / 6} strokeLinecap="round"/>
                                </g>
                                <image className="wa-symbol" href="/app_icon.svg" x="128" y="21" width="44" height="44" />
                                <path className="wa-check" d="M136 43 L146 53 L165 33" pathLength="1" stroke="#68f2cb"
                                    strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
                            </g>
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
