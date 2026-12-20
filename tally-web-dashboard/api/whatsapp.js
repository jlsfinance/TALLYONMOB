import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { enforceRateLimit } from './_lib/auth.js';

function settings(env) {
    const domain = env.AUTHACTION_DOMAIN?.trim().replace(/^https:\/\//, '').replace(/\/$/, '');
    const config = {
        origin: domain && 'https://' + domain,
        app: env.AUTHACTION_APPLICATION_ID,
        client: env.AUTHACTION_CLIENT_ID,
        secret: env.AUTHACTION_CLIENT_SECRET,
        url: env.SUPABASE_URL || env.VITE_SUPABASE_URL,
        key: env.SUPABASE_SERVICE_ROLE_KEY
    };
    if (!Object.values(config).every(Boolean) || !/^[a-z0-9-]+\.[a-z0-9-]+\.authaction\.com$/i.test(domain)) return null;
    return config;
}

// Keep the transaction ID out of URLs and browser JavaScript. A separate
// per-tab handle prevents one tab from finishing a different tab's login.
function signature(payload, secret) {
    return createHmac('sha256', secret).update('syncora-whatsapp:' + payload).digest('hex');
}
function readTransaction(cookie, handle, secret) {
    const value = cookie?.match(/(?:^|;\s*)__Host-syncora-wa=([^;]+)/)?.[1] || '';
    const [payload, mac] = value.split('.');
    if (!/^[a-f0-9]{64}$/.test(mac || '') ||
        !timingSafeEqual(Buffer.from(mac), Buffer.from(signature(payload, secret)))) return null;
    const tx = JSON.parse(Buffer.from(payload, 'base64url').toString());
    return tx.handle === handle && tx.expires > Date.now() ? tx : null;
}

async function sessionToken(config, verified, admin) {
    // Only the provider's stable subject owns this private login alias.
    // Never match a phone number against a company contact or user-editable profile.
    const subject = createHash('sha256').update(config.origin + '/' + verified.userId).digest('base64url');
    const email = 'wa-' + subject.toLowerCase() + '@login.syncora.invalid';
    const created = await admin.createUser({
        email, email_confirm: true, app_metadata: { authaction_subject: subject }
    });
    if (created.error && !['email_exists', 'user_already_exists'].includes(created.error.code)) throw created.error;
    const {data, error} = await admin.generateLink({type: 'magiclink', email});
    if (error || data?.user?.app_metadata?.authaction_subject !== subject || !data.properties?.hashed_token)
        throw new Error('Account binding failed');
    return data.properties.hashed_token;
}

export function makeHandler({env = process.env, request = fetch, adminFactory = c =>
    createClient(c.url, c.key, {auth:{persistSession:false, autoRefreshToken:false}}).auth.admin} = {}) {
    return async function handler(req, res) {
        res.setHeader('Cache-Control', 'private, no-store');
        const config = settings(env);
        if (req.method === 'GET') return res.json({enabled: !!config});
        if (req.method !== 'POST') return res.status(405).end();
        if (!config) return res.status(503).json({error:'not_configured'});
        if (req.headers.origin !== 'https://' + req.headers.host ||
            req.headers['content-type']?.split(';')[0] !== 'application/json')
            return res.status(403).end();
        const {action, handle} = req.body || {};
        if (!['start','status'].includes(action)) return res.status(400).end();
        if (!enforceRateLimit(req, res, {bucket:'wa-' + action, limit:action === 'start' ? 10 : 600})) return;
        const app = encodeURIComponent(config.app);
        const cookie = (value, age) => res.setHeader('Set-Cookie',
            '__Host-syncora-wa=' + value + '; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=' + age);
        async function call(path, body, token) {
            const response = await request(config.origin + path, {
                method:body ? 'POST' : 'GET', redirect:'error', signal:AbortSignal.timeout(8000),
                headers:{'Content-Type':'application/json', ...(token && {Authorization:'Bearer ' + token})},
                body: body && JSON.stringify(body)
            });
            if (!response.ok) throw new Error('Provider request failed');
            return response.json();
        }
        async function authenticated(path, body) {
            const result = await call('/oauth2/m2m/token', {
                client_id:config.client, client_secret:config.secret, audience:config.origin,
                grant_type:'client_credentials'
            });
            if (!result.access_token) throw new Error('Missing provider token');
            return call('/api/v1/whatsapp/' + app + '/' + path, body, result.access_token);
        }
        try {
            if (action === 'start') {
                const {transactionId, webUrl, expiresAt} = await authenticated('transaction', {});
                const expires = Math.min(Date.parse(expiresAt), Date.now() + 600000);
                if (!transactionId || !(expires > Date.now()) || new URL(webUrl).origin !== 'https://wa.me')
                    throw new Error('Invalid provider transaction');
                const handle = randomBytes(18).toString('hex');
                const payload = Buffer.from(JSON.stringify({transactionId, handle, expires})).toString('base64url');
                cookie(payload + '.' + signature(payload, config.secret), Math.ceil((expires - Date.now()) / 1000));
                return res.json({url:webUrl, handle, expiresAt:new Date(expires).toISOString()});
            }
            const tx = readTransaction(req.headers.cookie, handle, config.secret);
            if (!tx) return res.json({status:'expired'});
            const result = await call('/api/v1/whatsapp-public/' + app + '/transaction/' +
                encodeURIComponent(tx.transactionId) + '/status');
            if (result.status === 'pending') return res.json({status:'pending'});
            cookie('', 0);
            if (result.status !== 'verified' || !result.nonce) return res.json({status:'expired'});
            const user = await authenticated('verify', {nonce:result.nonce});
            if (user.verified !== true || !user.userId || !user.phoneNumber)
                return res.status(403).json({error:'verification_failed'});
            const tokenHash = await sessionToken(config, user, adminFactory(config));
            return res.json({status:'verified', tokenHash});
        } catch {
            return res.status(502).json({error:'verification_unavailable'});
        }
    };
}

export default makeHandler();
