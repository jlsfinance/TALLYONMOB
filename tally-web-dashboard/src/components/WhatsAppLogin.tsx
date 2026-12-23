import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { MessageCircle, ArrowRight } from 'lucide-react';
import supabase from '../lib/supabase';

// WhatsApp OTP login — first and largest option on the login page.
// Email/Google login below it are unchanged.
export default function WhatsAppLogin() {
    const [phone, setPhone] = useState('');
    const [otp, setOtp] = useState('');
    const [otpSent, setOtpSent] = useState(false);
    const [loading, setLoading] = useState(false);
    const [cooldown, setCooldown] = useState(0);
    const navigate = useNavigate();

    useEffect(() => {
        if (!cooldown) return;
        const t = setTimeout(() => setCooldown(cooldown - 1), 1000);
        return () => clearTimeout(t);
    }, [cooldown]);

    const sendOtp = async () => {
        setLoading(true);
        try {
            const r = await fetch('/api/whatsapp-otp', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action: 'send', phone }),
            });
            const j = await r.json().catch(() => ({}));
            if (!r.ok || !j.ok) throw new Error(j.error || 'OTP nahi bheja ja saka');
            setOtpSent(true);
            setCooldown(30);
            toast.success('OTP aapke WhatsApp par bheja gaya hai');
        } catch (e: any) {
            toast.error(e.message || 'OTP nahi bheja ja saka');
        } finally {
            setLoading(false);
        }
    };

    const verify = async () => {
        setLoading(true);
        try {
            const r = await fetch('/api/whatsapp-otp', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action: 'verify', phone, otp }),
            });
            const j = await r.json().catch(() => ({}));
            if (!r.ok || !j.ok) throw new Error(j.error || 'OTP sahi nahi hai');
            const { error } = await supabase.auth.verifyOtp({ token_hash: j.token_hash, type: 'magiclink' });
            if (error) throw error;
            toast.success(j.is_new ? 'Account ban gaya, 90 din ka free trial shuru!' : 'Welcome back!');
            navigate('/dashboard');
        } catch (e: any) {
            toast.error(e.message || 'Login nahi ho paya');
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="wa-login">
            <style>{`
                .wa-login { margin-bottom: 6px; text-align: left; }
                .wa-login .login-field { display: flex; align-items: center; gap: 9px; min-height: 52px; padding: 0 14px; margin-top: 6px; border: 1.5px solid rgba(37,211,102,.55); border-radius: 12px; background: rgba(37,211,102,.08); }
                .wa-login .login-field input { flex: 1; min-width: 0; border: 0; outline: 0; background: transparent; color: inherit; font: inherit; font-size: 16px; padding: 12px 0; }
                .wa-login .login-field input::placeholder { color: inherit; opacity: .55; }
                .wa-login .wa-submit { width: 100%; min-height: 48px; display: flex; align-items: center; justify-content: center; gap: 10px; border: 0; border-radius: 12px; background: #25d366; color: #06351c; font-size: 14px; font-weight: 800; cursor: pointer; box-shadow: 0 10px 24px rgba(37,211,102,.28); transition: transform .15s ease, box-shadow .15s ease; }
                .wa-login .wa-submit:hover:not(:disabled) { transform: translateY(-1px); box-shadow: 0 14px 30px rgba(37,211,102,.34); }
                .wa-login .wa-submit:disabled { opacity: .6; cursor: default; }
                .wa-login label { display: block; margin-bottom: 12px; font-size: 12px; font-weight: 700; }
                .wa-login .wa-hint { display: block; margin: 4px 0 8px; font-weight: 400; opacity: .75; }
                .wa-login .wa-resend { margin-top: 10px; background: none; border: 0; font-size: 12px; font-weight: 700; cursor: pointer; color: inherit; opacity: .8; }
                .wa-login .wa-resend:disabled { opacity: .45; cursor: default; }
            `}</style>
            {!otpSent ? (
                <>
                    <label>Mobile number (WhatsApp)
                        <span className="login-field"><MessageCircle size={17} />
                            <input type="tel" inputMode="numeric" autoComplete="tel" maxLength={13}
                                value={phone} onChange={(e) => setPhone(e.target.value.replace(/[^\d+]/g, ''))}
                                placeholder="10 ank ka mobile number" />
                        </span>
                    </label>
                    <button type="button" className="wa-submit" disabled={loading || phone.replace(/\D/g, '').length < 10} onClick={sendOtp}>
                        <MessageCircle size={19} />{loading ? 'OTP bhej rahe hain…' : 'WhatsApp par OTP bhejo'}
                    </button>
                </>
            ) : (
                <>
                    <label>WhatsApp OTP
                        <span className="wa-hint">OTP {phone} ke WhatsApp par gaya hai. 5 minute tak valid hai.</span>
                        <span className="login-field"><MessageCircle size={17} />
                            <input type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6}
                                value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))}
                                placeholder="6 ank ka OTP" />
                        </span>
                    </label>
                    <button type="button" className="wa-submit" disabled={loading || otp.length !== 6} onClick={verify}>
                        {loading ? 'Jaanch ho rahi hai…' : 'OTP daalkar login karo'}{!loading && <ArrowRight size={17} />}
                    </button>
                    <button type="button" className="wa-resend" disabled={loading || cooldown > 0} onClick={sendOtp}>
                        {cooldown > 0 ? `Naya OTP ${cooldown} second baad` : 'Naya OTP bhejo'}
                    </button>
                </>
            )}
        </div>
    );
}
