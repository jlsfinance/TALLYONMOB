import { isIP } from 'node:net';

const DEFAULT_SUPABASE_URL = 'https://pfqmqpboomwtxgyfqnsn.supabase.co';
const buckets = new Map();

export function getSupabaseConfig() {
    const url = String(
        process.env.SUPABASE_URL
        || process.env.VITE_SUPABASE_URL
        || DEFAULT_SUPABASE_URL
    ).trim().replace(/\/$/, '');
    const apiKey = String(
        process.env.SUPABASE_ANON_KEY
        || process.env.VITE_SUPABASE_ANON_KEY
        || process.env.SUPABASE_SERVICE_ROLE_KEY
        || ''
    ).trim();
    return { url, apiKey };
}

export function verifiedEmail(user) {
    return !!user?.email_confirmed_at && !user.is_anonymous && !!user.email &&
        !user.email.toLowerCase().endsWith('@login.syncora.invalid');
}

export async function requireSupabaseUser(req, res, { fetchImpl = fetch, config = getSupabaseConfig() } = {}) {
    const authHeader = String(req?.headers?.authorization || req?.headers?.Authorization || '');
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    const token = match?.[1]?.trim();

    if (!token) {
        res.status(401).json({ error: 'Authentication required' });
        return null;
    }

    if (!config.url || !config.apiKey) {
        res.status(503).json({ error: 'Authentication service is not configured' });
        return null;
    }

    try {
        const response = await fetchImpl(`${config.url}/auth/v1/user`, {
            method: 'GET',
            headers: {
                apikey: config.apiKey,
                Authorization: `Bearer ${token}`,
            },
            signal: AbortSignal.timeout(8000),
        });

        if (!response.ok) {
            res.status(401).json({ error: 'Invalid or expired session' });
            return null;
        }

        const user = await response.json();
        if (!user?.id) {
            res.status(401).json({ error: 'Invalid or expired session' });
            return null;
        }

        if (!verifiedEmail(user)) {
            res.status(403).json({error:'Verify your email to continue.'});
            return null;
        }
        const link = await fetchImpl(config.url + '/rest/v1/rpc/my_whatsapp_link', {
            method:'POST',
            headers:{apikey:config.apiKey, Authorization:'Bearer ' + token, 'Content-Type':'application/json'},
            body:'{}', signal:AbortSignal.timeout(8000)
        });
        if (!link.ok) throw new Error('Link check failed');
        if (!/^\d{4}$/.test(await link.json())) {
            res.status(403).json({error:'Verify WhatsApp to continue.'});
            return null;
        }
        return { user, token };
    } catch {
        res.status(503).json({ error: 'Authentication verification unavailable' });
        return null;
    }
}

export function getClientIp(req) {
    const forwarded = req?.headers?.['x-vercel-forwarded-for'] || req?.headers?.['x-forwarded-for'];
    const candidate = typeof forwarded === 'string' ? forwarded.split(',')[0].trim() : '';
    if (candidate && isIP(candidate)) return candidate;
    return req?.socket?.remoteAddress || 'unknown';
}

export function enforceRateLimit(req, res, { bucket = 'api', limit = 30, windowMs = 15 * 60 * 1000, subject } = {}) {
    const now = Date.now();
    const keySubject = String(subject || getClientIp(req));
    const key = `${bucket}:${keySubject}`;

    if (buckets.size > 2000) {
        for (const [k, entry] of buckets.entries()) {
            if (now - entry.windowStart >= windowMs) buckets.delete(k);
        }
    }

    let entry = buckets.get(key);
    if (!entry || now - entry.windowStart >= windowMs) {
        entry = { count: 0, windowStart: now };
        buckets.set(key, entry);
    }

    if (entry.count >= limit) {
        const retryAfter = Math.max(1, Math.ceil((entry.windowStart + windowMs - now) / 1000));
        res.setHeader('Retry-After', String(retryAfter));
        res.status(429).json({ error: 'Too many requests. Please try again later.' });
        return false;
    }

    entry.count += 1;
    return true;
}
