import { createClient } from '@supabase/supabase-js';

// Keep recovery separate from any signed-in account on this device.
const url = String(import.meta.env.VITE_SUPABASE_URL || '').trim();
const key = String(import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();
const route = '/auth/reset-password';
const memory = new Map<string, string>();
const storageKey = 'syncora-recovery';
const storage = {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => { memory.set(key, value); },
    removeItem: (key: string) => { memory.delete(key); }
};
function createRecoveryClient() {
    return createClient(url, key, {auth: {
        flowType: 'implicit', storageKey, storage, autoRefreshToken: false,
        detectSessionInUrl: false, persistSession: true
    }}).auth;
}
let client: ReturnType<typeof createRecoveryClient> | undefined;
function auth() { return client ??= createRecoveryClient(); }

export type RecoveryDelivery = 'code' | 'link';

export async function requestRecovery(email: string): Promise<
    {delivery: RecoveryDelivery; error: null} | {error: {status: number; message: string}}
> {
    const endpoint = location.hostname === 'localhost' ? 'https://tallyonmob.com/api/recovery' : '/api/recovery';
    const response = await fetch(endpoint, {
        method: 'POST', cache: 'no-store', credentials: 'same-origin',
        headers: {'Content-Type':'application/json'}, body: JSON.stringify({email: email.trim()}),
        signal: AbortSignal.timeout(25000)
    });
    if (response.status === 202) {
        const result = await response.json();
        if (result.accepted && (result.delivery === 'code' || result.delivery === 'link')) {
            return {error:null, delivery:result.delivery};
        }
    }
    const message = response.status === 429 ? 'Too many attempts. Please wait before requesting another email.'
        : response.status === 400 ? 'Enter a valid email address.' : 'Could not send a reset email. Please try again.';
    return {error:{status:response.status,message}};
}

export function verifyRecoveryCode(email: string, token: string) {
    return auth().verifyOtp({email: email.trim(), token: token.trim(), type: 'recovery'});
}

export async function savePassword(password: string) {
    const {error} = await auth().updateUser({password});
    if (!error) {
        await auth().signOut({scope: 'local'}).catch(() => {});
        memory.clear();
    }
    return {error};
}

// Run before the regular auth client inspects the URL. Consume credentials only once.
export function captureRecovery() {
    if (typeof window === 'undefined') return false;
    const hash = new URLSearchParams(location.hash.slice(1));
    const params = new URLSearchParams(location.search);
    const type = hash.get('type') || params.get('type');
    if (location.pathname !== route && type !== 'recovery') return false;
    const hasCallback = !!(location.search || location.hash);
    history.replaceState(history.state, '', route);
    if (hasCallback) {
        initialRecovery = (async () => {
            if (hash.has('error') || params.has('error')) return false;
            const code = params.get('code');
            if (code) {
                // Legacy PKCE links work only with the recovery verifier on the originating device.
                const original = 'sb-' + new URL(url).hostname.split('.')[0] + '-auth-token-code-verifier';
                const raw = localStorage.getItem(original);
                if (!raw || !String(JSON.parse(raw)).endsWith('/recovery')) return false;
                memory.set(storageKey + '-code-verifier', raw);
                const result = await auth().exchangeCodeForSession(code);
                if (!result.error) localStorage.removeItem(original);
                return !!result.data.session && !result.error;
            }
            if (type !== 'recovery') return false;
            const token_hash = params.get('token_hash');
            if (token_hash) {
                const result = await auth().verifyOtp({type: 'recovery', token_hash});
                return !!result.data.session && !result.error;
            }
            const access_token = hash.get('access_token'), refresh_token = hash.get('refresh_token');
            if (!access_token || !refresh_token) return false;
            const result = await auth().setSession({access_token, refresh_token});
            return !!result.data.session && !result.error;
        })().catch(() => false);
    }
    return true;
}
export let initialRecovery: Promise<boolean> | null = null;
