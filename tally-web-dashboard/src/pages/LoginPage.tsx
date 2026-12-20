import { contactMobile, mobileHint } from '../lib/contactMobile.mjs';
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

import { getPartyMobileNumbersDestination, PARTY_MOBILE_NUMBERS_OAUTH_KEY } from '@/lib/partyMobileNumbersNavigation';

export default function LoginPage() {
    const [expanded, expand] = useState(false);
    const [visible, show] = useState(false);
    const [message, report] = useState('');
    const [mobile, setMobile] = useState('');
    const [offer, setOffer] = useState(false);
    const [busy, setBusy] = useState('');
    const [last] = useState(() => {
        try { return localStorage.getItem('syncora.lastMethod'); } catch { return null; }
    });
    const [wait, setWait] = useState(0);
    const [challenge, setChallenge] = useState<{expires:number; url:string; handle:string} | null>(null);
    const apple = Capacitor.getPlatform() !== 'android' && import.meta.env.VITE_APPLE_LOGIN === 'true';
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
    const [resetPasswordSent, setResetPasswordSent] = useState(false);
    const { signIn, signUp, verifyOtp, sendVerificationEmail, signInWithGoogle, resetPasswordForEmail, verify2FALogin } = useAuth() as AuthContextType & { verifyOtp: any; sendVerificationEmail: any; resetPasswordForEmail: any; verify2FALogin: (token: string, userId: string, email: string, code: string) => Promise<{ error?: Error }> };

    const navigate = useNavigate();
    const { search } = useLocation();
    const destination = getPartyMobileNumbersDestination(search);
    const finishLogin = (method = 'email') => {
        try { localStorage.setItem('syncora.lastMethod', method); } catch {}
        toast.success('Signed in');
        navigate(destination || '/dashboard', { replace: true });
    };
    const fail = (error: any) => {
        const msg = String(error?.message || '');
        if (/invalid login|invalid credentials|wrong password|user not found|account not found/i.test(msg)) {
            setOffer(true);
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
        setOffer(false);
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
                const number = contactMobile(mobile);
                if (number === null) {
                    setOffer(true);
                    report(mobileHint);
                    return;
                }
                const { data, error } = await signUp(email, password, '', number || undefined);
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

    const oauth = async (provider: 'google' | 'apple') => {
        setBusy(provider);
        report('');
        setLoading(true);
        try {
            if (destination && !Capacitor.isNativePlatform()) {
                sessionStorage.setItem(PARTY_MOBILE_NUMBERS_OAUTH_KEY, '1');
            } else {
                sessionStorage.removeItem(PARTY_MOBILE_NUMBERS_OAUTH_KEY);
            }
            const { error } = provider === 'google' ? await signInWithGoogle()
                : await supabase.auth.signInWithOAuth({provider, options:{redirectTo: location.origin + '/auth/callback'}});
            if (Capacitor.isNativePlatform()) setLoading(false);
            if (error) throw error;
        } catch (error: any) {
            sessionStorage.removeItem(PARTY_MOBILE_NUMBERS_OAUTH_KEY);
            fail(error);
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
        if (!targetEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(targetEmail)) {
            report('Enter your email address first.');
            return;
        }
        setLoading(true);
        try {
            const { error } = await resetPasswordForEmail(targetEmail);
            if (error) throw error;
            setResetPasswordSent(true);
            toast.success('If an account exists with this email, a password reset link has been sent.');
        } catch (error: any) {
            fail(error);
        } finally {
            setLoading(false);
        }
    };

    // The broker binds the challenge to an HttpOnly cookie. Never accept a phone
    // number, account ID or token supplied by a WhatsApp deep link as identity.
    async function broker(action: 'start' | 'status', signal?: AbortSignal) {
        const response = await fetch('/api/whatsapp', {
            method: 'POST', cache: 'no-store', credentials: 'same-origin', signal,
            headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({action, handle:challenge?.handle})
        });
        const data = await response.json().catch(() => null);
        if (!response.ok || !data) {
            if (response.status === 409) throw new Error('This number is linked to another identity. Use your original sign-in method or contact support.');
            if (response.status === 429) throw new Error('Too many attempts. Please wait before trying WhatsApp again.');
            if (data?.setup) throw new Error('WhatsApp preview setup: ' + data.setup);
            throw new Error('WhatsApp could not connect. Retry or use Google or email.');
        }
        return data;
    }

    async function startWhatsApp() {
        setBusy('whatsapp');
        setLoading(true);
        report('');
        setChallenge(null);
        const controller = new AbortController();
        const timeout = window.setTimeout(() => controller.abort(), 20000);
        try {
            const {url, expiresAt, handle} = await broker('start', controller.signal);
            const expires = Date.parse(expiresAt);
            if (!handle || new URL(url).origin !== 'https://wa.me' || !(expires > Date.now()))
                throw new Error('Couldn’t start WhatsApp verification.');
            setWait(Math.ceil((expires - Date.now()) / 1000));
            setChallenge({url, expires, handle});
            // Keep the polling tab alive even if the user leaves for WhatsApp.
            const link = new URL(url);
            const phone = link.pathname.slice(1);
            const text = link.searchParams.get('text');
            if (window.matchMedia('(pointer: coarse)').matches && /^\d+$/.test(phone) && text) {
                // Native URI handlers can read form-encoded spaces as literal plus signs.
                window.location.assign('whatsapp://send?phone=' + phone + '&text=' + encodeURIComponent(text));
            }
        } catch (error) {
            if (controller.signal.aborted) report('WhatsApp took too long. Please try again.');
            else fail(error);
        } finally {
            window.clearTimeout(timeout);
            setLoading(false);
        }
    }

    useEffect(() => {
        if (!challenge) return;
        const controller = new AbortController();
        const signal = controller.signal;
        let timer: number;
        const tick = () => {
            const remaining = Math.max(0, Math.ceil((challenge.expires - Date.now()) / 1000));
            setWait(remaining);
            if (!remaining) controller.abort();
        };
        const clock = window.setInterval(tick, 1000);
        async function poll() {
            try {
                const {tokenHash, status} = await broker('status', signal);
                if (signal.aborted) return;
                if (status === 'pending') {
                    timer = window.setTimeout(poll, 2000);
                    return;
                }
                if (status !== 'verified' || !tokenHash) throw new Error('Verification expired. Try again.');
                clearInterval(clock);
                setLoading(true);
                const {data, error} = await supabase.auth.verifyOtp({token_hash: tokenHash, type: 'magiclink'});
                if (error || !data.session) throw error || new Error('Verification failed. Try again.');
                finishLogin('whatsapp');
            } catch (error) {
                setLoading(false);
                if (!signal.aborted) { fail(error); setChallenge(null); }
            }
        }
        timer = window.setTimeout(poll, 2000);
        return () => { controller.abort(); clearInterval(clock); clearTimeout(timer); };
    }, [challenge]);

    const pending = otpSent || twoFactorRequired;
    function button(id: string, label: string, icon: React.ReactNode, click: () => void) {
        return <button type="button" className={'access-method ' + id} onClick={click}
            aria-expanded={id === 'email' ? expanded : undefined}
            disabled={loading || !!challenge}>
            {icon}<span>{label}</span>
            {loading && busy === id ? <i className="access-spin" aria-label="Loading"/> :
                last === id && <small>Last used</small>}
        </button>;
    }
    return <main className="access">
        <SEO title="Sign in | Syncora" description="Access your Tally company on mobile and web." canonical={siteOrigin + '/login'} />
        <div className="access-wrap">
            <header>
                <h1>Syncora</h1>
                <p>Your Tally, on your phone.</p>
                <div className="access-art"><img src="/ledger-art.svg" alt="" width="320" height="192" /></div>
            </header>
            <section aria-label="Sign in">
                {!pending && <>
                    <p style={{fontSize:14}}>First time using WhatsApp here? Link it in Profile if you already have an account.</p>
                    {button('whatsapp','Continue with WhatsApp',
                        <svg aria-hidden="true" viewBox="0 0 24 24"><path fill="#25D366" d="M12 1a11 11 0 0 0-9.6 16.4L1 23l5.8-1.5A11 11 0 1 0 12 1Z"/><path fill="white" d="M8 6.2c-.5 0-1.9 1.1-1.9 2.9 0 2.6 4.2 8.3 9.2 8.3 1.2 0 2.6-1 2.7-2.5 0-.4-2.9-1.8-3.1-1.7l-1.3 1.5c-1.7-.6-3.4-2-4.1-3.6l1-1.4c.2-.3-.9-3.3-1.2-3.4Z"/></svg>,
                        startWhatsApp)}
                    {busy === 'whatsapp' && <div className="access-error" role="alert">{message}</div>}
                    {challenge && <div className="access-wait" role="group" aria-label="WhatsApp verification">
                        {wait > 0 ? <><p>Send the message in WhatsApp, then return here. Waiting · {Math.floor(wait / 60)}:{String(wait % 60).padStart(2, '0')}</p>
                        <a href={challenge.url} target="_blank" rel="noreferrer">Open WhatsApp</a></> :
                        <button disabled={loading} onClick={startWhatsApp}>Resend verification</button>}
                        <button disabled={loading} onClick={() => setChallenge(null)}>Cancel</button>
                    </div>}
                    {button('google','Continue with Google',<svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true"><path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/><path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/><path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/><path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.47 4.53 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/></svg>,() => oauth('google'))}
                    {apple && button('apple','Continue with Apple',
                        <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M17.05 12.54c.03 3.27 2.87 4.36 2.9 4.38-.03.08-.45 1.55-1.5 3.07-.91 1.31-1.86 2.62-3.35 2.65-1.46.03-1.94-.86-3.61-.86-1.68 0-2.21.83-3.59.89-1.44.05-2.54-1.43-3.46-2.74C2.57 17.25 1.15 12.36 3.07 9.04a5.37 5.37 0 0 1 4.55-2.76c1.42-.03 2.76.95 3.62.95.86 0 2.47-1.17 4.17-1  .71.03 2.71.29 3.99 2.16-.1.06-2.38 1.39-2.35 4.15ZM14.3 4.46c.76-.91 1.27-2.18 1.13-3.46-1.1.04-2.43.73-3.22 1.65-.71.81-1.33 2.1-1.16 3.35 1.23.09 2.49-.62 3.25-1.54Z"/></svg>,() => oauth('apple'))}
                    {button('email','Continue with email',null,() => {expand(!expanded); report('');})}
                </>}
                <div className="access-expand" data-open={expanded}>
                    <div><form onSubmit={e => handleSubmit(e)} style={{visibility:expanded?'visible':'hidden'}}>
                        <fieldset disabled={loading || !!challenge}>
                            {!pending ? <>
                                <label><input type="email" required autoComplete="email" placeholder=" " value={email}
                                    onChange={e=>{setEmail(e.target.value);setMobile('');setOffer(false);report('');setResetPasswordSent(false);}}/><span>Email</span></label>
                                <label><input type={visible?'text':'password'} required autoComplete="current-password" placeholder=" " value={password}
                                    onChange={e=>{setPassword(e.target.value);setOffer(false);report('');}}/><span>Password</span>
                                    <button type="button" onClick={()=>show(!visible)}>{visible?'Hide':'Show'}</button></label>
                                <button type="button" onClick={handleResetPassword}>Forgot password?</button>
                                {resetPasswordSent && <p role="status">Check your email for a reset link.</p>}
                            </> : <>
                                <p>{twoFactorRequired?'Enter your two-factor code.':'Check '+email+' for a verification link or code.'}</p>
                                <label><input required autoComplete="one-time-code" inputMode="numeric" placeholder=" "
                                    value={twoFactorRequired?twoFactorCode:otpCode}
                                    onChange={e=>(twoFactorRequired?setTwoFactorCode:setOtpCode)(e.target.value)}/><span>Verification code</span></label>
                            </>}
                            <button className="access-submit" type="submit">{loading?<i className="access-spin" aria-label="Loading"/>:pending?'Verify':'Continue'}</button>
                            {offer && <>
                                <label><input type="tel" inputMode="tel" autoComplete="tel" maxLength={25}
                                    value={mobile} placeholder=" " onChange={e=>{setMobile(e.target.value);report('');}}/>
                                    <span>Mobile number (optional)</span>
                                </label>
                                <p>For your new profile. Indian numbers use +91.</p>
                                <button type="button" onClick={e=>handleSubmit(e,true)}>Create account with this email</button>
                            </>}
                            {otpSent && <button type="button" onClick={handleResendConfirmation}>Resend code</button>}
                            {pending && <button type="button" onClick={()=>{setTwoFactorRequired(false);setOtpSent(false);setOtpCode('');setTwoFactorCode('');report('');}}>Back</button>}
                            <p>You’ll stay signed in on this device.</p>
                        </fieldset>
                    </form></div>
                </div>
                {busy !== 'whatsapp' && <div className="access-error" role="alert">{message}</div>}
                <footer>
                    {!last && <p>90-day free trial · No card needed</p>}
                    <a href="/privacy">Privacy Policy</a> · <a href="/terms">Terms of Service</a>
                    <br/><a href="mailto:support@tallyonmob.com">Need help signing in?</a>
                </footer>
            </section>
        </div>
    </main>;
}
