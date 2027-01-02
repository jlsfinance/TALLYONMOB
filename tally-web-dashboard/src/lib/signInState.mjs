import {verifiedEmail, whatsappAccount} from '../../api/_lib/accountIdentity.js';

// The suffix comes from a server function scoped to auth.uid(). Never use
// route state, an editable profile field or the phone-shaped email as proof.
export function signInState(id, auth, link) {
    const user = auth?.data?.user;
    if (!id || auth?.error || user?.id !== id || user.is_anonymous || !link || link.error)
        return 'error';
    const otpOnly = whatsappAccount(user) ||
        /^wa[0-9]{10,15}@whatsapp\.tallyonmob\.com$/i.test(user.email || '');
    if (!whatsappAccount(user) && !verifiedEmail(user)) return 'email';
    if (typeof link.data === 'string' && /^[0-9]{4}$/.test(link.data)) return 'ready';
    return !otpOnly && link.data === null ? 'missing' : 'error';
}
