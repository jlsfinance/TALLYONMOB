import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { verifiedEmail, whatsappAccount } from './accountIdentity.js';
import { enforceRateLimit, getClientIp } from './auth.js';

function settings(env) {
    const domain = env.AUTHACTION_DOMAIN?.trim().replace(/^https:\/\//i, '').replace(/\/+$/, '').toLowerCase();
    const config = {
        origin: domain && 'https://' + domain,
        app: env.AUTHACTION_APPLICATION_ID?.trim(),
        client: env.AUTHACTION_CLIENT_ID?.trim(),
        secret: env.AUTHACTION_CLIENT_SECRET?.trim(),
        url: env.SUPABASE_URL?.trim() || env.VITE_SUPABASE_URL?.trim(),
        key: env.SUPABASE_SERVICE_ROLE_KEY?.trim()
    };
    const missing = Object.entries({
        AUTHACTION_DOMAIN:domain, AUTHACTION_APPLICATION_ID:config.app,
        AUTHACTION_CLIENT_ID:config.client, AUTHACTION_CLIENT_SECRET:config.secret,
        SUPABASE_URL:config.url, SUPABASE_SERVICE_ROLE_KEY:config.key
    }).filter(([,value]) => !value).map(([key]) => key);
    if (missing.length) return {issue:'Missing ' + missing.join(', ') + '.'};
    if (!/^[a-z0-9-]+(?:\.[a-z0-9-]+)?\.authaction\.com$/.test(domain))
        return {issue:'Check AUTHACTION_DOMAIN. Use the tenant host from Quickstart.'};
    return {config};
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

async function resolveIdentity(client, subject, phone, userId = null) {
    const {data, error} = await client.rpc('syncora_whatsapp_identity', {
        p_subject:subject, p_phone:phone, p_user:userId
    });
    if (error) throw error;
    if (userId && data !== userId) throw new Error('Account binding failed');
    return data;
}

async function sessionToken(client, subject, phone) {
    const admin = client.auth.admin;
    let id = await resolveIdentity(client, subject, phone);
    if (!id) {
        // Called only after AuthAction has verified the sender. No email is sent.
        // The random identifier contains neither the phone nor the provider ID.
        const {data, error} = await admin.createUser({
            email:'wa-' + randomBytes(24).toString('hex') + '@login.syncora.invalid',
            email_confirm:true,
            app_metadata:{syncora_login:'whatsapp'},
            user_metadata:{contact_mobile:phone}
        });
        const created = data?.user;
        if (error || !created?.id || !whatsappAccount(created)) throw new Error('Signup unavailable');
        try {
            id = await resolveIdentity(client, subject, phone, created.id);
        } catch (err) {
            // Only a definite uniqueness conflict proves this new user lost
            // a concurrent signup. Never delete on an ambiguous network error.
            if (err?.code !== '23505') throw err;
            const owner = await resolveIdentity(client, subject, phone);
            if (!owner || owner === created.id) throw err;
            const cleanup = await admin.deleteUser(created.id);
            if (cleanup.error) throw cleanup.error;
            id = owner;
        }
    }
    const {data:account,error:lookupError} = await admin.getUserById(id);
    if (lookupError || account?.user?.id !== id || !(verifiedEmail(account.user) || whatsappAccount(account.user)))
        throw new Error('Account not available');
    const {data, error} = await admin.generateLink({type:'magiclink', email:account.user.email});
    if (error || !data?.properties?.hashed_token) throw new Error('Login failed');
    if (data.user.id !== id) throw new Error('Account mismatch');
    return data.properties.hashed_token;
}

// Retain the existing per-instance limit during the database rollout. Once
// the RPC exists, network and permission failures must not silently skip it.
let warnedAboutBudget = false;
async function sharedBudget(client, req, res, action, secret) {
    const key = signature('budget:' + getClientIp(req), secret);
    const {data, error} = await client.rpc('syncora_wa_budget', {p_key:key, p_action:action});
    if (error?.code === 'PGRST202') {
        if (!warnedAboutBudget) console.warn('WhatsApp shared request budget pending migration');
        warnedAboutBudget = true;
        return true;
    }
    if (error || !Number.isInteger(data) || data < 0) {
        res.status(503).json({error:'verification_unavailable'});
        return false;
    }
    if (!data) return true;
    res.setHeader('Retry-After', String(data));
    res.status(429).json({error:'Too many requests. Please try again later.'});
    return false;
}

export function makeHandler({env = process.env, request = fetch, clientFactory = c =>
    createClient(c.url, c.key, {auth:{persistSession:false, autoRefreshToken:false}})} = {}) {
    return async function handler(req, res) {
        res.setHeader('Cache-Control', 'private, no-store');
        // The Android app runs on https://localhost and calls this broker cross-origin.
        const nativeApp = req.headers.origin === 'https://localhost';
        if (nativeApp) {
            res.setHeader('Access-Control-Allow-Origin', 'https://localhost');
            res.setHeader('Access-Control-Allow-Credentials', 'true');
            res.setHeader('Vary', 'Origin');
        }
        if (req.method === 'OPTIONS') {
            if (!nativeApp) return res.status(405).end();
            res.setHeader('Access-Control-Allow-Methods', 'POST, GET, OPTIONS');
            res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
            res.setHeader('Access-Control-Max-Age', '600');
            return res.status(204).end();
        }
        const {config, issue} = settings(env);
        // Only preview builds report configuration names. Never send values or provider errors.
        // Never include a phone, message, URL, provider identifiers or credentials.
        const event = name => { if (env.VERCEL_ENV === 'preview') console.info('WA flow: ' + name); };
        const diagnostic = setup => env.VERCEL_ENV === 'preview' && setup ? {setup} : {};
        if (req.method === 'GET') return res.json({enabled: !!config, ...diagnostic(issue)});
        if (req.method !== 'POST') return res.status(405).end();
        if (!config) return res.status(503).json({error:'not_configured', ...diagnostic(issue)});
        if ((req.headers.origin !== 'https://' + req.headers.host && !nativeApp) ||
            req.headers['content-type']?.split(';')[0] !== 'application/json')
            return res.status(403).end();
        const {action, handle, purpose = 'login'} = req.body || {};
        if (!['login','link'].includes(purpose)) return res.status(400).end();
        const linking = purpose === 'link';
        const expected = req.body?.phone;
        if (linking && action === 'start' &&
            (typeof expected !== 'string' || !/^[+][1-9][0-9]{7,14}$/.test(expected)))
            return res.status(400).json({error:'invalid_number'});
        if (!['start','status'].includes(action)) return res.status(400).end();
        if (!enforceRateLimit(req, res, {bucket:'wa-' + action, limit:action === 'status' ? 600 : 10})) return;
        const app = encodeURIComponent(config.app);
        const cookie = (value, age) => res.setHeader('Set-Cookie',
            '__Host-syncora-wa=' + value + '; Path=/; Secure; HttpOnly; SameSite=' + (nativeApp ? 'None' : 'Strict') + '; Max-Age=' + age);
        let stage;
        async function call(path, body, token) {
            stage = path === '/oauth2/m2m/token' ? 'Check AuthAction machine credentials and Management API access.'
                : path.endsWith('/transaction') ? 'Check the AuthAction application ID and its WhatsApp connection.'
                : 'WhatsApp verification did not complete. Start a new request.';
            const response = await request(config.origin + path, {
                method:body ? 'POST' : 'GET', cache:'no-store', redirect:'error', signal:AbortSignal.timeout(8000),
                headers:{'Content-Type':'application/json', ...(token && {Authorization:'Bearer ' + token})},
                body: body && JSON.stringify(body)
            });
            if (!response.ok) {
                if (path === '/oauth2/m2m/token') {
                    stage = 'AuthAction token request failed (HTTP ' + response.status + '). Check the tenant domain, Machine to Machine client ID and secret, and Management API access.';
                } else if (path.endsWith('/transaction')) {
                    stage = 'AuthAction WhatsApp request failed (HTTP ' + response.status + '). Check the application ID and enable its WhatsApp connection.';
                }
                throw new Error('Provider request failed');
            }
            const payload = await response.json();
            // WhatsApp endpoints can wrap the documented fields in a data envelope.
            if (path.startsWith('/api/v1/whatsapp') && payload?.data && typeof payload.data === 'object')
                return payload.data;
            return payload;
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
            const client = clientFactory(config);
            if (!await sharedBudget(client, req, res, action, config.secret)) return;
            let actor = null;
            if (linking) {
                const token = req.headers.authorization?.match(/^Bearer (\S+)$/i)?.[1];
                if (!token) return res.status(401).end();
                const {data, error} = await client.auth.getUser(token);
                if (error || !data?.user?.id || !verifiedEmail(data.user))
                    return res.status(401).end();
                actor = data.user.id;
            }
            if (action === 'start') {
                const {transactionId, webUrl, whatsappUrl, expiresAt} = await authenticated('transaction', {});
                const expires = Math.min(Date.parse(expiresAt), Date.now() + 600000);
                if (!transactionId || !(expires > Date.now()) || new URL(webUrl).origin !== 'https://wa.me')
                    throw new Error('Invalid provider transaction');
                const handle = randomBytes(18).toString('hex');
                const payload = Buffer.from(JSON.stringify({
                    transactionId, handle, expires, purpose, actor,
                    expected:linking ? signature(expected, config.secret) : null
                })).toString('base64url');
                cookie(payload + '.' + signature(payload, config.secret), Math.ceil((expires - Date.now()) / 1000));
                // Preserve the provider's exact prefilled message for app handoff.
                const web = new URL(webUrl);
                const native = whatsappUrl && URL.canParse(whatsappUrl) ? new URL(whatsappUrl) : null;
                const sameMessage = native?.protocol === 'whatsapp:' && native.host === 'send' &&
                    /^\/\d+$/.test(web.pathname) && native.searchParams.get('phone') === web.pathname.slice(1) &&
                    web.searchParams.get('text') && native.searchParams.get('text') === web.searchParams.get('text');
                event('started');
                return res.json({url:webUrl, ...(sameMessage ? {appUrl:whatsappUrl} : {}), handle, expiresAt:new Date(expires).toISOString()});
            }
            const tx = readTransaction(req.headers.cookie, handle, config.secret);
            if (!tx || tx.purpose !== purpose || tx.actor !== actor) {
                event('expired or missing browser transaction');
                return res.json({status:'expired'});
            }
            const result = await call('/api/v1/whatsapp-public/' + app + '/transaction/' +
                encodeURIComponent(tx.transactionId) + '/status');
            if (result.status === 'pending') {
                if (req.body.manual === true) event('provider pending on manual check');
                return res.json({status:'pending'});
            }
            event(result.status === 'verified' && result.nonce ? 'provider confirmed' : 'provider expired');
            cookie('', 0);
            if (result.status !== 'verified' || !result.nonce) return res.json({status:'expired'});
            const user = await authenticated('verify', {nonce:result.nonce});
            if (user.verified !== true || !user.userId || !user.phoneNumber)
                return res.status(403).json({error:'verification_failed'});
            stage = 'Check the Supabase project and its server credentials.';
            const phone = user.phoneNumber;
            if (typeof phone !== 'string' || !/^[+][1-9][0-9]{7,14}$/.test(phone))
                return res.status(403).json({error:'invalid_number'});
            const subject = createHash('sha256').update(config.origin + '/' + user.userId).digest('base64url');
            if (linking) {
                if (tx.expected !== signature(phone, config.secret))
                    return res.status(403).json({error:'number_mismatch'});
                await resolveIdentity(client, subject, phone, actor);
                return res.json({status:'linked', last4:phone.slice(-4)});
            }
            event('identity verified');
            const tokenHash = await sessionToken(client, subject, phone);
            event('session exchange ready');
            return res.json({status:'verified', tokenHash});
        } catch (error) {
            event(error?.code === '23505' ? 'link conflict' : 'verification request failed');
            if (error?.code === '23505') return res.status(409).json({error:'already_linked'});
            if (['PGRST202','42883'].includes(error?.code))
                return res.status(503).json({error:'linking_unavailable', ...diagnostic('Apply the WhatsApp linking migration.')});
            return res.status(502).json({error:'verification_unavailable', ...diagnostic(stage)});
        }
    };
}

export default makeHandler();
