const { supabaseIdentity } = require('../config/supabaseIdentity');
const { createHash, timingSafeEqual } = require('node:crypto');
const logger = require('../utils/logger');


// Middleware for verifying Supabase JWT
const authenticate = async (req, res, next) => {
    const token = /^Bearer\s+(\S+)$/i.exec(req.get('authorization') || '')?.[1];
    if (!token) {
        return res.status(401).json({ success: false, error: 'Unauthorized: Missing token' });
    }

    const db = supabaseIdentity;
    if (!db || !db.auth || typeof db.auth.getUser !== 'function') {
        return res.status(503).json({ success: false, error: 'Authentication service unavailable' });
    }

    try {
        const { data, error } = await db.auth.getUser(token);
        const user = data?.user;

        if (error || !user) {
            return res.status(401).json({ success: false, error: 'Unauthorized: Invalid token' });
        }

        req.user = user;
        req.authToken = token;
        return next();
    } catch (error) {
        logger.error('Authentication Error:', error);
        return res.status(401).json({ success: false, error: 'Unauthorized: Invalid token' });
    }
};

// The legacy Node sync credential is bound to one configured company.
function authenticateSync(getCompanyId) {
    return (req, res, next) => {
        if (req.headers.authorization) return authenticate(req, res, next);

        const expectedKey = process.env.SYNC_API_KEY;
        const expectedCompany = process.env.SYNC_COMPANY_ID;
        const apiKey = req.get('x-api-key');
        if (!expectedKey || !expectedCompany || !apiKey || expectedKey.length < 32) {
            return res.status(401).json({ success: false, error: 'Sync credentials required' });
        }
        const hash = value => createHash('sha256').update(value).digest();
        if (!timingSafeEqual(hash(apiKey), hash(expectedKey))) {
            return res.status(401).json({ success: false, error: 'Invalid sync credentials' });
        }
        if (getCompanyId(req) !== expectedCompany) {
            return res.status(403).json({ success: false, error: 'Company does not match sync credentials' });
        }
        req.syncCompanyId = expectedCompany;
        return next();
    };
}

module.exports = { authenticate, authenticateSync };
