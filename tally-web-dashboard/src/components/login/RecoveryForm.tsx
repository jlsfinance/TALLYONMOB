import { useEffect, useRef, useState, type FormEvent } from 'react';
import { type RecoveryDelivery, requestRecovery, savePassword, verifyRecoveryCode } from '../../lib/recovery';

type Props = {
    initialEmail?: string;
    delivery?: RecoveryDelivery;
    callback?: Promise<boolean> | null;
    onBack?: (email: string) => void;
};

export default function RecoveryForm({initialEmail = '', delivery, callback, onBack}: Props) {
    const [step, setStep] = useState(callback ? 'checking' : delivery ?? 'request');
    const [email, setEmail] = useState(initialEmail);
    const [code, setCode] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [resendIn, setResendIn] = useState(delivery ? 60 : 0);
    const input = useRef<HTMLInputElement>(null);

    useEffect(() => {
        let active = true;
        callback?.then(valid => {
            if (!active) return;
            setStep(valid ? 'password' : 'request');
            if (!valid) setError('This link is invalid, expired or already used. Request another reset email.');
        });
        return () => { active = false; };
    }, [callback]);

    useEffect(() => {
        if ((step !== 'code' && step !== 'link') || resendIn <= 0) return;
        const timer = window.setTimeout(() => setResendIn(n => n - 1), 1000);
        return () => clearTimeout(timer);
    }, [step, resendIn]);

    useEffect(() => {
        if (!busy) input.current?.focus();
    }, [step, busy]);

    async function send() {
        if (busy) return;
        setBusy(true);
        setError('');
        try {
            const result = await requestRecovery(email);
            if (!('delivery' in result)) throw result.error;
            setEmail(email.trim());
            setCode('');
            setResendIn(60);
            setStep(result.delivery);
        } catch (e: any) {
            setError(e?.status === 429 ? 'Too many requests. Please wait before trying again.' : 'Could not send a reset email. Please try again.');
        } finally { setBusy(false); }
    }

    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (busy) return;
        if (step === 'request') return send();
        if (step === 'link') return;
        const form = new FormData(event.currentTarget);
        setBusy(true);
        setError('');
        try {
            if (step === 'code') {
                const result = await verifyRecoveryCode(email, code);
                if (result.error || !result.data.session) throw result.error || new Error();
                setCode('');
                setStep('password');
            } else if (step === 'password') {
                const password = String(form.get('password') || '');
                if (password.length < 8) return setError('Use at least 8 characters.');
                if (password !== form.get('confirm')) return setError('Passwords do not match.');
                const result = await savePassword(password);
                if (result.error) throw result.error;
                setStep('done');
            }
        } catch (e: any) {
            if (e?.status === 429) setError('Too many attempts. Please wait before trying again.');
            else if (!e?.status || e.status >= 500) setError('Could not connect. Check your internet and retry.');
            else if (step === 'code') {
                setCode('');
                setError('Invalid or expired code. Use the latest email.');
            } else if (['same_password','weak_password'].includes(e.code)) {
                setError('Choose a stronger password different from the old one.');
            } else {
                setStep('request');
                setError('Your reset session expired. Request another reset email.');
            }
        } finally { setBusy(false); }
    }

    const back = () => onBack ? onBack(email.trim()) : window.location.assign('/login');
    return <form className="recovery" onSubmit={submit}>
        <fieldset disabled={busy} key={step}>
            {step === 'checking' && <p role="status">Checking your link…</p>}
            {step === 'request' && <label><input type="email" ref={input} autoComplete="email" required placeholder=" " value={email} onChange={e => setEmail(e.target.value)}/><span>Email</span></label>}
            {step === 'code' && <>
                <p role="status">Enter the one-time code sent to <strong>{email}</strong>.</p>
                <label><input ref={input} type="text" aria-label="Email code" autoComplete="one-time-code" inputMode="numeric" required
                    placeholder=" " pattern="[0-9]{6,10}" value={code} onChange={e => {setCode(e.target.value.replace(/\D/g,'').slice(0,10));setError('');}}/>
                    <span>Email code</span></label>
            </>}
            {step === 'link' && <div role="status" className="reset-link-sent">
                <p><strong>Check your inbox</strong></p>
                <p>Open the reset link in the latest email to <strong>{email}</strong>. Choose your new password on the page that opens.</p>
                <p>Can’t find the email? Check spam or double-check your email address.</p>
            </div>}
            {step === 'password' && <>
                <p>Choose a new password with at least 8 characters.</p>
                <label><input ref={input} type="password" name="password" autoComplete="new-password" required minLength={8} placeholder=" "/><span>New password</span></label>
                <label><input type="password" name="confirm" autoComplete="new-password" required minLength={8} placeholder=" "/><span>Confirm password</span></label>
            </>}
            {error && <p className="il-message" role="alert">{error}</p>}
            {step === 'done' ? <>
                <p role="status">Password updated. Use your new password to sign in.</p>
                <button className="access-submit" type="button" onClick={back}>Sign in</button>
            </> : step !== 'checking' && <>
                {step !== 'link' && <button className="access-submit" type="submit">{busy ? 'Please wait…' : step === 'code' ? 'Verify code' : step === 'password' ? 'Save new password' : 'Send reset email'}</button>}
                {(step === 'code' || step === 'link') && <>
                    <button type="button" disabled={busy || resendIn > 0} onClick={send}>{busy ? 'Please wait…' : (step === 'link' ? 'Resend link' : 'Resend code') + (resendIn ? ' in '+resendIn+'s' : '')}</button>
                    <button type="button" onClick={() => {setStep('request');setCode('');setError('');}}>Change email</button>
                </>}
                <button type="button" onClick={back}>Back to sign in</button>
            </>}
        </fieldset>
    </form>;
}
