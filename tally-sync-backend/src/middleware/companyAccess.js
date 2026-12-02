const { supabase } = require('../config/supabase');
const { resolveUserCompanyAccess, hasPermissionInMatrix } = require('./rbac');

const companyParam = req => req.params.companyId;
const companyBody = req => req.body?.companyId;
const snakeBody = req => req.body?.company_id;
const snakeQuery = req => req.query.company_id;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

async function checkAccess(req, res, next, companyId, permission) {
    if (typeof companyId !== 'string' || !uuid.test(companyId)) {
        return res.status(400).json({ success: false, error: 'Valid company ID required' });
    }
    if (!supabase) return res.status(503).json({ success: false, error: 'Company access unavailable' });

    if (req.syncCompanyId) {
        const { data, error } = await supabase.from('companies').select('id')
            .eq('id', companyId).eq('is_active', true).maybeSingle();
        if (error) throw error;
        if (!data || req.syncCompanyId !== companyId) {
            return res.status(403).json({ success: false, error: 'Sync company access denied' });
        }
    } else {
        const access = await resolveUserCompanyAccess(supabase, req.user, companyId);
        const allowed = access.isOwner || access.isAdmin ||
            (permission && hasPermissionInMatrix(access.permissions, ...permission));
        if (!access.hasAccess || !allowed) {
            return res.status(403).json({ success: false, error: 'Company access denied' });
        }
        req.companyAccess = access;
    }
    req.authorizedCompanyId = companyId;
    return next();
}

function requireCompany(getCompanyId, permission) {
    return (req, res, next) => checkAccess(req, res, next, getCompanyId(req), permission);
}

function requireResourceCompany(table, getId, permission, idColumn = 'id') {
    return async (req, res, next) => {
        const id = getId(req);
        if (typeof id !== 'string' || !id || id.length > 128) {
            return res.status(400).json({ success: false, error: 'Valid record ID required' });
        }
        if (!supabase) return res.status(503).json({ success: false, error: 'Company access unavailable' });

        const { data, error } = await supabase.from(table).select('company_id').eq(idColumn, id).maybeSingle();
        if (error) throw error;
        if (!data) return res.status(403).json({ success: false, error: 'Company access denied' });
        return checkAccess(req, res, next, data.company_id, permission);
    };
}

module.exports = { requireCompany, requireResourceCompany, companyParam, companyBody, snakeBody, snakeQuery };
