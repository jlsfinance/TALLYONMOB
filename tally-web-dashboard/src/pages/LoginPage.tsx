import { siteOrigin } from '../config/searchPages.mjs';
import type { RecoveryDelivery } from '../lib/recovery';
import RecoveryForm from '../components/login/RecoveryForm';
import InteractiveLogin from '../components/login/InteractiveLogin';
import { Mail, MessageCircle } from 'lucide-react';
import WhatsAppLogin from '../components/WhatsAppLogin';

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

export default function LoginPage() {
    const [waBusy, setWaBusy] = useState(false);
    const [expanded, expand] = useState(false);
    const [visible, show] = useState(false);
    const [message, report] = useState('');
    const [busy, setBusy] = useState('');
    const [last] = useState(() => {
        try { return localStorage.getItem('syncora.lastMethod'); } catch { return null; }
    });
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

    const pending = !!reset || otpSent || twoFactorRequired;
    const emailForm = reset ? (
        <RecoveryForm initialEmail={reset.email} delivery={reset.delivery} onBack={address => {
            setEmail(address);setPassword('');show(false);setReset(null);report('');
        }}/>
    ) : (
        <div className="access-expand" data-open={expanded}>
            <div><form onSubmit={e => handleSubmit(e)} style={{visibility:expanded?'visible':'hidden'}}>
                <fieldset disabled={loading}>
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
            expanded={expanded} pending={pending} recovering={!!reset} form={emailForm}
            toggleEmail={()=>{ expand(!expanded); report(''); }}
            />
    </>;
    function button(id: string, label: string, icon: React.ReactNode, click: () => void) {
        return <button type="button" className={'access-method ' + id} onClick={click}
            aria-expanded={id === 'email' ? expanded : undefined}
            disabled={loading || waBusy}>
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
                    {button('email', expanded ? 'Use WhatsApp instead' : 'Continue with email', expanded ? <MessageCircle/> : <Mail/>,() => {expand(!expanded); report('');})}
                </>}
                {(expanded || pending) && emailForm}
                <div className="access-error" role="alert">{message}</div>
                <footer>
                    {!oracleTest && !last && <p>90-day free trial · No card needed</p>}
                    <a href="/privacy">Privacy Policy</a> · <a href="/terms">Terms of Service</a>
                    <br/><a href="mailto:support@tallyonmob.com">Lost your number or need help signing in?</a>
                </footer>
            </section>
        </div>
    </main>;
}
