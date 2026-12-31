import type { RecoveryDelivery } from '../lib/recovery';
import RecoveryForm from '../components/login/RecoveryForm';
import { watchWhatsApp, progressText } from '../lib/watchWhatsApp';
import InteractiveLogin from '../components/login/InteractiveLogin';
import { Mail, MessageCircle } from 'lucide-react';
import WhatsAppLogin from '../components/WhatsAppLogin';
import { siteOrigin } from '../config/searchPages.mjs';

import { useEffect, useRef, useState } from 'react';
import { trackVerifiedSignup } from '../lib/signupAnalytics';
import { useLocation, useNavigate } from 'react-router-dom';
import { Capacitor } from '@capacitor/core';
import { useAuth } from '../contexts/AuthContext';

import { supabase } from '../lib/insforge';
import './SyncoraAccess.css';
import toast from 'react-hot-toast';
import { AuthContextType } from '../contexts/types';
import SEO from '../components/common/SEO';

import { getPartyMobileNumbersDestination } from '@/lib/partyMobileNumbersNavigation';

const oracleTest = window.location.hostname === 'test.tallyonmob.com';
const interactive = !oracleTest && import.meta.env.VITE_INTERACTIVE_LOGIN === 'true';

// Keep only the short-lived reference. The HttpOnly cookie is still required.
const pendingKey = 'syncora.pendingWhatsApp';
type Challenge = {expires:number; url:string; handle:string};
function restoreChallenge(): Challenge | null {
    try {
        const pending = JSON.parse(sessionStorage.getItem(pendingKey) || 'null');
        if (/^[a-f0-9]{36}$/.test(pending?.handle) && Number.isFinite(pending.expires) &&
            pending.expires > Date.now() && pending.expires <= Date.now()+600000)
            return {handle:pending.handle, expires:pending.expires, url:''};
    } catch {}
    return null;
}

export default function LoginPage() {
    const [waBusy, setWaBusy] = useState(false);
    const [expanded, expand] = useState(false);
    const [visible, show] = useState(false);
    const [message, report] = useState('');
    const [busy, setBusy] = useState('');
    const [last] = useState(() => {
        try { return localStorage.getItem('syncora.lastMethod'); } catch { return null; }
    });
    const checkWhatsApp = useRef<() => void>();
    const [progress,setProgress] = useState<keyof typeof progressText>('waiting');
    const [challenge, updateChallenge] = useState<Challenge | null>(restoreChallenge);
    const [wait, setWait] = useState(() => challenge ? Math.ceil((challenge.expires-Date.now())/1000) : 0);
    const cancelFallback = useRef<() => void>();
    useEffect(() => () => cancelFallback.current?.(), []);
    const setChallenge = (value:Challenge | null) => {
        cancelFallback.current?.();
        try {
            if (value) sessionStorage.setItem(pendingKey, JSON.stringify({handle:value.handle,expires:value.expires}));
            else sessionStorage.removeItem(pendingKey);
        } catch {}
        updateChallenge(value);
    };
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');

    const [loading, setLoading] = useState(false);
    const newRegistration = useRef(false);
    const [otpSent, setOtpSent] = useState(false);
    const [otpCode, setOtpCode] = useState('');
    const [twoFactorRequired, setTwoFactorRequired] = useState(false);
    const [twoFactorCode, setTwoFactorCode] = useState('');
    const [tempToken, setTempToken] = useState('');
    const [tempUserId, setTempUserId] = useState('');
    const [tempEmail, setTempEmail] = useState('');
    const [reset, setReset] = useState<{email:string; delivery?:RecoveryDelivery} | null>(null);
    const { signIn, signUp, verifyOtp, sendVerificationEmail, resetPasswordForEmail, verify2FALogin } = useAuth() as AuthContextType & { verifyOtp: any; sendVerificationEmail: any; resetPasswordForEmail: typeof import('../lib/recovery').requestRecovery; verify2FALogin: (token: string, userId: string, email: string, code: string) => Promise<{ error?: Error }> };

    const navigate = useNavigate();
    const { search } = useLocation();
    const destination = getPartyMobileNumbersDestination(search);
    const finishLogin = (method = 'email') => {
        try {
            localStorage.setItem('syncora.lastMethod', method);
            localStorage.setItem('syncora.lastLoginAt', String(Date.now()));
        } catch {}
        if (!interactive) toast.success('Signed in');
        navigate(destination || '/dashboard', { replace: true, state: interactive ? {fromLogin:true} : null });
    };
    const fail = (error: any) => {
        const msg = String(error?.message || '');
        if (interactive) {
            if (!navigator.onLine || /network|fetch|timeout|offline/i.test(msg))
                return report('Check your internet connection and try again.');
            if (/invalid login|invalid credentials|wrong password|user not found|account not found/i.test(msg))
                return report('Check your email and password. New here? Create an account below.');
            if (/expired|invalid otp|token/i.test(msg))
                return report('Verification failed. Request a new code and try again.');
            if (/too many|rate limit/i.test(msg))
                return report('Please wait a moment before trying again.');
            if (/password/i.test(msg)) return report('Choose a stronger password and try again.');
            if (/another identity/i.test(msg)) return report('This number is already linked. Sign in with your original account.');
            return report('Could not sign in. Please try again.');
        }
        if (/invalid login|invalid credentials|wrong password|user not found|account not found/i.test(msg)) {
            report('Check your email and password. If you’re new, create an account with these details.');
        } else if (!navigator.onLine || /network|fetch|timeout|unexpected|offline/i.test(msg)) {
            report('Couldn’t connect. Check your internet connection and try again.');
        } else report(msg || 'Couldn’t sign in. Please try again.');
    };

    const handleSubmit = async (e: React.FormEvent, create = false) => {
        e.preventDefault();
        if (loading) return;
        setBusy('email');
        report('');
        setLoading(true);
        try {
            if (twoFactorRequired) {
                const { error } = await verify2FALogin(tempToken, tempUserId, tempEmail, twoFactorCode);
                if (error) throw error;

                finishLogin();
                return;
            }

            if (otpSent) {
                const { data, error } = await verifyOtp(email, otpCode, 'signup');
                if (error) throw error;
                if (!data?.session?.user) throw new Error('Check your verification email and try again.');
                if (newRegistration.current && data?.session?.user && !Capacitor.isNativePlatform()) trackVerifiedSignup();
                newRegistration.current = false;

                finishLogin();
            } else if (!create) {
                newRegistration.current = false;
                const result = await signIn(email, password);
                if (result.data?.two_factor_required) {
                    setTwoFactorRequired(true);
                    setTempToken(result.data.temp_token);
                    setTempUserId(result.data.user_id);
                    setTempEmail(result.data.email);
                    toast.success('Two-factor authentication code required.');
                    setLoading(false);
                    return;
                }
                const { error } = result;
                if (error) {
                    if (error.message?.toLowerCase().includes('not verified') || error.message?.toLowerCase().includes('verify') || error.message?.toLowerCase().includes('email not confirmed')) {
                        const { error: sendError } = await sendVerificationEmail(email);
                        if (sendError) throw sendError;
                        setOtpSent(true);

                        toast('Email not verified. Check your email for a confirmation link or code.');
                        return;
                    }
                    throw error;
                }

                finishLogin();
            } else {
                newRegistration.current = false;
                const { data, error } = await signUp(email, password, '');
                if (error) {
                    if (error.message?.toLowerCase().includes('already exists') || error.message?.toLowerCase().includes('already registered')) {
                        report('User already exists! Please sign in instead.');

                        return;
                    }
                    throw error;
                }

                // Supabase may return an obfuscated user for an existing confirmed account.
                if (!data?.session && Array.isArray(data?.user?.identities) && data.user.identities.length === 0) {
                    setOtpSent(false);
                    setOtpCode('');

                    report('Try signing in or resetting your password.');
                    return;
                }

                // If autoconfirm is enabled on Supabase, the session is returned directly
                if (data?.session) {
                    if (data.session.user && !Capacitor.isNativePlatform()) trackVerifiedSignup();

                    finishLogin();
                } else {
                    newRegistration.current = true;
                    setOtpSent(true);

                }
            }
        } catch (error: any) {
            fail(error);
        } finally {
            setLoading(false);
        }
    };

    const handleResendConfirmation = async () => {
        setBusy('email');
        report('');
        const targetEmail = email.trim();
        if (!targetEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(targetEmail)) {
            report('Enter your email address first.');
            return;
        }
        setLoading(true);
        try {
            const { error } = await sendVerificationEmail(targetEmail);
            if (error) throw error;
            setEmail(targetEmail);
            setOtpSent(true);

            toast.success('If the account needs verification, check your inbox and spam folder.');
        } catch (error: any) {
            fail(error);
        } finally {
            setLoading(false);
        }
    };

    const handleResetPassword = async () => {
        setBusy('email');
        report('');
        const targetEmail = email.trim();
        if (!targetEmail) {
            setPassword('');
            show(false);
            setReset({email:''});
            return;
        }
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(targetEmail)) {
            report('Enter your email address first.');
            return;
        }
        setLoading(true);
        try {
            const result = await resetPasswordForEmail(targetEmail);
            if (!('delivery' in result)) return report(result.error.message);
            setPassword('');
            show(false);
            setReset({email:targetEmail,delivery:result.delivery});
        } catch (error: any) {
            fail(error);
        } finally {
            setLoading(false);
        }
    };

    // The broker binds the challenge to an HttpOnly cookie. Never accept a phone
    // number, account ID or token supplied by a WhatsApp deep link as identity.
    // The native app is served from https://localhost, so it must call the live broker.
    const endpoint = (Capacitor.isNativePlatform() ? siteOrigin : '') + '/api/whatsapp';
    async function broker(action: 'start' | 'status', signal?: AbortSignal, manual = false) {
        const response = await fetch(endpoint, {
            method: 'POST', cache: 'no-store', credentials: 'include', signal,
            headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({action, handle:challenge?.handle, manual})
        });
        const data = await response.json().catch(() => null);
        if (!response.ok || !data) {
            if (response.status === 409) throw new Error('This number is linked to another identity. Use your original sign-in method or contact support.');
            if (response.status === 429) throw new Error('Too many attempts. Please wait before trying WhatsApp again.');
            if (data?.setup) throw new Error('WhatsApp preview setup: ' + data.setup);
            throw new Error('WhatsApp could not connect. Retry or use email.');
        }
        return data;
    }

    async function startWhatsApp() {
        // Reserve a browsing context while the click still has user activation.
        // Never pass a session to the external page or give it an opener.
        let handoff: Window | null = null;
        const mobile = Capacitor.isNativePlatform() || window.matchMedia('(pointer: coarse)').matches;
        if (!mobile) {
            try {
                handoff = window.open('about:blank', '_blank');
                if (handoff) {
                    handoff.opener = null;
                    handoff.document.title = 'Opening WhatsApp';
                    handoff.document.body.textContent = 'Opening WhatsApp… Return to Syncora after sending the message.';
                    handoff.document.body.style.cssText = 'background:#101e34;color:white;font:18px system-ui;padding:10vw';
                }
            } catch { handoff?.close(); handoff=null; }
        }
        setBusy('whatsapp');
        setLoading(true);
        report('');
        setChallenge(null);
        const controller = new AbortController();
        const timeout = window.setTimeout(() => controller.abort(), 20000);
        try {
            const {url, appUrl, expiresAt, handle} = await broker('start', controller.signal);
            const expires = Date.parse(expiresAt);
            if (!handle || new URL(url).origin !== 'https://wa.me' || !(expires > Date.now()))
                throw new Error('Couldn’t start WhatsApp verification.');
            setWait(Math.ceil((expires - Date.now()) / 1000));
            setChallenge({url, expires, handle});
            // Keep the polling tab alive even if the user leaves for WhatsApp.
            const link = new URL(url);
            const phone = link.pathname.slice(1);
            const text = link.searchParams.get('text');
            if (handoff && !handoff.closed) {
                handoff.location.replace(url);
                handoff = null;
            } else if (mobile && /^\d+$/.test(phone) && text) {
                // Native URI handlers can read form-encoded spaces as literal plus signs.
                const native = typeof appUrl === 'string' && appUrl.startsWith('whatsapp://send?') &&
                    !appUrl.includes('+') ? appUrl : 'whatsapp://send?phone=' + phone + '&text=' + encodeURIComponent(text);
                // If the browser ignores the app URI, follow the verified HTTPS
                // link once. Never redirect on return or after a cancellation.
                if (!Capacitor.isNativePlatform() && !document.hidden) {
                    const clear = () => {
                        window.clearTimeout(fallback);
                        cancelFallback.current = undefined;
                        document.removeEventListener('visibilitychange', clear);
                        window.removeEventListener('pagehide', clear);
                    };
                    const fallback = window.setTimeout(() => {
                        clear();
                        if (!document.hidden && document.hasFocus() && restoreChallenge()?.handle === handle)
                            window.location.assign(url);
                    }, 1800);
                    cancelFallback.current = clear;
                    document.addEventListener('visibilitychange',clear);
                    window.addEventListener('pagehide',clear);
                }
                window.location.assign(native);
            } else if (restoreChallenge()) {
                // Popups blocked. Back returns to the same browser-bound verification.
                window.location.assign(url);
            }
        } catch (error) {
            handoff?.close();
            if (controller.signal.aborted) report('WhatsApp took too long. Please try again.');
            else fail(error);
        } finally {
            window.clearTimeout(timeout);
            setLoading(false);
        }
    }

    useEffect(() => {
        if (!challenge) return;
        let live = true;
        const reject = (error:unknown) => {
            if (!live) return;
            setLoading(false);
            fail(error);
            setChallenge(null);
        };
        const watcher = watchWhatsApp(challenge.expires,(signal,manual)=>broker('status', signal, manual),setWait,
            async result => {
                cancelFallback.current?.();
                try { sessionStorage.removeItem(pendingKey); } catch {}
                if (result.status === 'expired') { setWait(0); return; }
                if (result.status !== 'verified' || !result.tokenHash) {
                    reject(new Error('Verification failed'));
                    return;
                }
                setLoading(true);
                try {
                    const {data,error} = await supabase.auth.verifyOtp({token_hash:result.tokenHash,type:'magiclink'});
                    if (error || !data.session) throw error || new Error('Verification failed');
                    if (live) { setChallenge(null); finishLogin('whatsapp'); }
                } catch (error) { reject(error); }
            },reject,setProgress);
        checkWhatsApp.current = watcher.check;
        return () => { live=false; watcher.stop(); checkWhatsApp.current=undefined; };
    }, [challenge]);

    const pending = !!reset || otpSent || twoFactorRequired;
    const emailForm = reset ? (
        <RecoveryForm initialEmail={reset.email} delivery={reset.delivery} onBack={address => {
            setEmail(address);setPassword('');show(false);setReset(null);report('');
        }}/>
    ) : (
        <div className="access-expand" data-open={expanded}>
            <div><form onSubmit={e => handleSubmit(e)} style={{visibility:expanded?'visible':'hidden'}}>
                <fieldset disabled={loading || !!challenge}>
                    {!pending ? <>
                        <label><input type="email" required autoComplete="email" placeholder=" " value={email}
                            onChange={e=>{setEmail(e.target.value);report('');}}/><span>Email</span></label>
                        <label><input type={visible?'text':'password'} required autoComplete="current-password" placeholder=" " value={password}
                            onChange={e=>{setPassword(e.target.value);report('');}}/><span>Password</span>
                            <button type="button" aria-label={visible?"Hide password":"Show password"} onClick={()=>show(!visible)}>{visible?'Hide':'Show'}</button></label>
                        {!oracleTest && <button type="button" data-network onClick={handleResetPassword}>Forgot password?</button>}
                    </> : <>
                        <p>{twoFactorRequired ? "Enter your two-factor code." : "Check " + email + " for a verification link or code."}</p>
                        <label><input required autoComplete="one-time-code" inputMode="numeric" placeholder=" "
                            value={twoFactorRequired?twoFactorCode:otpCode}
                            onChange={e=>(twoFactorRequired?setTwoFactorCode:setOtpCode)(e.target.value)}/><span>Verification code</span></label>
                    </>}
                    <button className="access-submit" type="submit">{loading?<i className="access-spin" aria-label="Loading"/>:pending?'Verify':'Continue'}</button>
                    {!oracleTest && !pending && <button type="button" data-network className="il-create" onClick={e=>{
                        if (e.currentTarget.form?.reportValidity()) void handleSubmit(e,true);
                    }}>Create account with this email</button>}
                    {otpSent && <button type="button" data-network onClick={handleResendConfirmation}>Resend code</button>}
                    {pending && <button type="button" onClick={()=>{setTwoFactorRequired(false);setOtpSent(false);setOtpCode('');setTwoFactorCode('');report('');}}>Back</button>}
                    {!interactive && <p>You’ll stay signed in on this device.</p>}
                </fieldset>
            </form></div>
        </div>
    );
    if (interactive) return <>
        <SEO title="Sign in | Syncora" description="Access your Tally company on mobile and web." canonical={siteOrigin + '/login'} />
        <InteractiveLogin last={last} loading={loading} busy={busy} message={message}
            expanded={expanded} pending={pending} recovering={!!reset} form={emailForm} challenge={challenge} wait={wait}
            toggleEmail={()=>{ expand(!expanded); report(''); }}
            progress={progressText[progress]} checking={progress==='checking'} check={()=>checkWhatsApp.current?.()}
            start={startWhatsApp} cancel={()=>setChallenge(null)} />
    </>;
    function button(id: string, label: string, icon: React.ReactNode, click: () => void) {
        return <button type="button" className={'access-method ' + id} onClick={click}
            aria-expanded={id === 'email' ? expanded : undefined}
            disabled={loading || !!challenge || waBusy}>
            {icon}<span>{label}</span>
            {loading && busy === id ? <i className="access-spin" aria-label="Loading"/> :
                !expanded && last === id && <small>Last used</small>}
        </button>;
    }
    return <main className="access">
        <SEO title="Sign in | Syncora" description="Access your Tally company on mobile and web." canonical={siteOrigin + '/login'} />
        <div className="access-wrap">
            <header>
                <h1>{reset ? 'Reset password' : 'Syncora'}</h1>
                <p>{oracleTest ? 'Oracle test · Sign in with WhatsApp or email.' : 'Your Tally, on your phone.'}</p>
                <div className="access-art"><img src="/ledger-art.svg" alt="" width="320" height="192" /></div>
            </header>
            <section aria-label="Sign in">
                {!pending && <>
                    <div hidden={expanded}>
                    <p style={{fontSize:14}}>Verify a new number to create an account. If you already use email, sign in with email first and link WhatsApp.</p>
                    <WhatsAppLogin onBusy={setWaBusy}/>
                    </div>
                    {/* Purana text wala WhatsApp login hide hai (hataya nahi):
                        ab sirf OTP wala WhatsApp login dikhega. */}
                    {false && button('whatsapp','Continue with WhatsApp',
                        <svg aria-hidden="true" viewBox="0 0 24 24"><path fill="#25D366" d="M12 1a11 11 0 0 0-9.6 16.4L1 23l5.8-1.5A11 11 0 1 0 12 1Z"/><path fill="white" d="M8 6.2c-.5 0-1.9 1.1-1.9 2.9 0 2.6 4.2 8.3 9.2 8.3 1.2 0 2.6-1 2.7-2.5 0-.4-2.9-1.8-3.1-1.7l-1.3 1.5c-1.7-.6-3.4-2-4.1-3.6l1-1.4c.2-.3-.9-3.3-1.2-3.4Z"/></svg>,
                        startWhatsApp)}
                    {busy === 'whatsapp' && <div className="access-error" role="alert">{message}</div>}
                    {challenge && <div className="access-wait" role="group" aria-label="WhatsApp verification">
                        {wait > 0 ? <><p>Send the message in WhatsApp, then return here. Waiting · {Math.floor(wait / 60)}:{String(wait % 60).padStart(2, '0')}</p>
                        {challenge.url && <a href={challenge.url} target="_blank" rel="noreferrer">Open WhatsApp</a>}</> :
                        <button disabled={loading} onClick={startWhatsApp}>Resend verification</button>}
                        <button disabled={loading} onClick={() => setChallenge(null)}>Cancel</button>
                    </div>}
                    {button('email', expanded ? 'Use WhatsApp instead' : 'Continue with email', expanded ? <MessageCircle/> : <Mail/>,() => {expand(!expanded); report('');})}
                </>}
                {(expanded || pending) && emailForm}
                {busy !== 'whatsapp' && <div className="access-error" role="alert">{message}</div>}
                <footer>
                    {!oracleTest && !last && <p>90-day free trial · No card needed</p>}
                    <a href="/privacy">Privacy Policy</a> · <a href="/terms">Terms of Service</a>
                    <br/><a href="mailto:support@tallyonmob.com">Lost your number or need help signing in?</a>
                </footer>
            </section>
        </div>
    </main>;
}
