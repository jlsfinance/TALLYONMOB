import { useEffect, useState, type FormEvent } from 'react';
import { useLocation } from 'react-router-dom';
import { initialRecovery, requestRecovery, savePassword, verifyRecoveryCode } from '../lib/recovery';
import SyncoraBrand from '../components/common/SyncoraBrand';

export default function ResetPassword() {
    const location = useLocation();
    const [email, setEmail] = useState<string>(location.state?.email || '');
    const [code, setCode] = useState('');
    const [step, setStep] = useState(initialRecovery ? 'checking' : email ? 'code' : 'request');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');

    useEffect(() => {
        document.title = 'Reset password | Syncora';
        initialRecovery?.then(valid => {
            setStep(valid ? 'password' : 'request');
            if (!valid) setError('This link is invalid, expired or already used. Request a new email below.');
        });
    }, []);

    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (busy) return;
        const form = new FormData(event.currentTarget);
        setBusy(true);
        setError('');
        try {
            if (step === 'request') {
                const result = await requestRecovery(email);
                if (result.error) throw result.error;
                setStep('code');
            } else if (step === 'code') {
                const result = await verifyRecoveryCode(email, code);
                if (result.error || !result.data.session) throw result.error || new Error();
                setStep('password');
                setCode('');
            } else if (step === 'password') {
                const password = String(form.get('password') || '');
                if (password.length < 8) return setError('Use at least 8 characters.');
                if (password !== form.get('confirm')) return setError('Passwords do not match.');
                const result = await savePassword(password);
                if (result.error) throw result.error;
                setStep('done');
            }
        } catch (e: any) {
            if (e?.status === 429) setError('Please wait a minute before trying again.');
            else if (!e?.status) setError('Could not connect. Check your internet and retry.');
            else if (step === 'code') setError('Invalid or expired code. Use the latest email.');
            else if (step === 'password' && ['same_password','weak_password'].includes(e.code)) setError('Choose a stronger password different from the old one.');
            else {
                setStep('request');
                setError('Unable to reset your password. Request a fresh link and try again.');
            }
        } finally { setBusy(false); }
    }

    return <main style={{minHeight:'100dvh',display:'grid',placeItems:'center',background:'#eef4fc',padding:18,color:'#152849'}}>
        <section style={{width:'100%',maxWidth:420,padding:'32px 24px',background:'white',borderRadius:22,boxShadow:'0 16px 48px #132f5c12'}}>
            <SyncoraBrand theme="auto" subtitle="TALLY ON MOBILE" iconSize={36} wordmarkHeight={16}/>
            <h1 style={{fontSize:26,fontWeight:700,margin:'26px 0 12px'}}>{step === 'done' ? 'Password updated' : step === 'password' ? 'Choose a new password' : 'Reset password'}</h1>
            {step === 'checking' ? <p>Checking your link…</p> : step === 'done' ? <p>You can now sign in on your phone or PC with your new password.</p> :
            <form key={step} onSubmit={submit} style={{display:'grid',gap:16}}>
                <style>{'.recovery-input{width:100%;display:block;font-size:16px;background:white;border:1px solid #aebed2;padding:12px;border-radius:10px;margin-top:5px;color:#152849}'}</style>
                {step === 'request' && <><p>Use the email linked to your Syncora account. For WhatsApp-only accounts, sign in with WhatsApp.</p>
                    <label>Email<input className="recovery-input" type="email" autoComplete="email" required value={email} onChange={e=>setEmail(e.target.value)}/></label></>}
                {step === 'code' && <><p>If an account exists for {email}, open the link in your latest email. If the email includes a code, enter it here.</p>
                    <label>Email code<input className="recovery-input" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6,10}" required value={code} onChange={e=>setCode(e.target.value)}/></label></>}
                {step === 'password' && <><label>New password<input className="recovery-input" type="password" name="password" autoComplete="new-password" required minLength={8} placeholder="At least 8 characters"/></label>
                    <label>Confirm password<input className="recovery-input" type="password" name="confirm" autoComplete="new-password" required minLength={8}/></label></>}
                {error && <p role="alert" style={{color:'#b42318'}}>{error}</p>}
                <button disabled={busy} style={{background:'#154ed2',color:'white',borderRadius:10,padding:13,fontWeight:600}}>{busy ? 'Please wait…' : step === 'request' ? 'Send reset email' : step === 'code' ? 'Verify code' : 'Save new password'}</button>
                {step !== 'request' && <button type="button" disabled={busy} onClick={()=>{setCode('');setStep('request');setError('')}}>Request another email</button>}
            </form>}
            <a href="/login" style={{display:'block',color:'#154ed2',marginTop:22}}>Back to sign in</a>
        </section>
    </main>;
}
