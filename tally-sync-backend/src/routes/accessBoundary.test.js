const { createHmac } = require('node:crypto');
const request = require('supertest');

const mockDb = { auth: { getUser: jest.fn() }, from: jest.fn() };
jest.mock('../config/supabaseIdentity', () => ({ supabaseIdentity: mockDb }));

const app = require('../index');
const { saveCompanyRecords } = require('../services/companyRecords');
const companyA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const companyB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const linkB = 'plink_companyB';
const syncKey = 'a-test-secret-with-more-than-32-characters';

function mockRead(rows, filters) {
    return rows.filter(row => filters.every(([column, value]) => row[column] === value));
}

beforeEach(() => {
    jest.clearAllMocks();
    mockDb.auth.getUser.mockImplementation(async token => ({
        data: { user: token === 'owner-a' ? { id: 'owner-a' } : null },
    }));
    const tables = {
        user_profiles: [],
        company_users: [],
        companies: [{ id: companyA, owner_id: 'owner-a', is_active: true },
            { id: companyB, owner_id: 'owner-b', is_active: true }],
        ledgers: [],
        vouchers: [],
        payment_links: [{ razorpay_link_id: linkB, company_id: companyB }],
        report_templates: [],
    };
    mockDb.from.mockImplementation(table => {
        const filters = [];
        const chain = {
            select: () => chain,
            eq: (column, value) => { filters.push([column, value]); return chain; },
            order: () => chain,
            maybeSingle: async () => ({ data: mockRead(tables[table], filters)[0] || null }),
            then: resolve => resolve({ data: mockRead(tables[table], filters) }),
        };
        return chain;
    });
});

test.each([
    ['get', '/api/v1/data/list-companies'],
    ['get', '/api/v1/data/' + companyA + '/dashboard'],
    ['get', '/api/v1/backup/export/' + companyA],
    ['post', '/api/v1/backup/restore/' + companyA],
    ['post', '/api/v1/ai/query'],
    ['post', '/api/v1/reports/run'],
    ['get', '/api/v1/portal/company'],
    ['post', '/api/v1/reminders/send-email'],
    ['post', '/api/v1/notifications/register'],
    ['post', '/api/v1/recurring/process'],
    ['post', '/api/v1/payments/pending'],
    ['post', '/api/v1/sync'],
])('%s %s requires credentials before data access', async (method, path) => {
    await request(app)[method](path).expect(401);
    expect(mockDb.from).not.toHaveBeenCalled();
});

test('returns only the requesting account companies and denies other tenants', async () => {
    const headers = { Authorization: 'Bearer owner-a' };
    const list = await request(app).get('/api/v1/data/list-companies').set(headers).expect(200);
    expect(list.body.companies).toEqual([companyA]);
    await request(app).get('/api/v1/data/' + companyA + '/dashboard').set(headers).expect(200);
    await request(app).get('/api/v1/data/' + companyB + '/dashboard').set(headers).expect(403);
    await request(app).get('/api/v1/payments/status/' + linkB).set(headers).expect(403);
});

test('rejects backup requests for tables outside the approved set', async () => {
    const headers = { Authorization: 'Bearer owner-a' };
    await request(app).get('/api/v1/backup/export/' + companyA).set(headers)
        .query({ tables: 'report_templates' }).expect(400);
    await request(app).post('/api/v1/backup/restore/' + companyA).set(headers)
        .send({ data: { report_templates: { records: [{ id: 'row' }] } } }).expect(400);
    expect(mockDb.from).not.toHaveBeenCalledWith('report_templates');
});

test('binds the legacy sync key to its company and excludes destructive routes', async () => {
    const originalKey = process.env.SYNC_API_KEY;
    const originalCompany = process.env.SYNC_COMPANY_ID;
    process.env.SYNC_API_KEY = syncKey;
    process.env.SYNC_COMPANY_ID = companyA;
    try {
        await request(app).post('/api/v1/sync').set('X-API-Key', syncKey)
            .send({ companyId: companyB }).expect(403);
        await request(app).delete('/api/v1/sync/sync/data/' + companyA + '/ledgers')
            .set('X-API-Key', syncKey).expect(401);
        await request(app).post('/api/v1/sync').set('X-API-Key', syncKey)
            .send({ companyId: companyA }).expect(400);
    } finally {
        if (originalKey === undefined) delete process.env.SYNC_API_KEY;
        else process.env.SYNC_API_KEY = originalKey;
        if (originalCompany === undefined) delete process.env.SYNC_COMPANY_ID;
        else process.env.SYNC_COMPANY_ID = originalCompany;
    }
});

test('does not update another company when a record ID is already taken', async () => {
    const updateFilters = [];
    const chain = {
        upsert: jest.fn(() => ({ select: async () => ({ data: [] }) })),
        update: jest.fn(() => chain),
        eq: (key, value) => { updateFilters.push([key, value]); return chain; },
        select: () => chain,
        maybeSingle: async () => ({ data: null }),
    };
    mockDb.from.mockReturnValue(chain);
    await expect(saveCompanyRecords('ledgers', companyA, [
        { id: 'existing', company_id: companyB, name: 'Example' },
    ])).rejects.toThrow('unavailable for this company');
    expect(chain.upsert).toHaveBeenCalledWith(
        [{ id: 'existing', company_id: companyA, name: 'Example' }],
        { onConflict: 'id', ignoreDuplicates: true },
    );
    expect(updateFilters).toEqual([['company_id', companyA], ['id', 'existing']]);
});

test('keeps signed Razorpay webhooks independent of login', async () => {
    const originalSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
    process.env.RAZORPAY_WEBHOOK_SECRET = 'test-webhook-secret';
    try {
        const payload = '{"event":"test.notification","payload":{}}';
        const signature = createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET)
            .update(payload).digest('hex');
        await request(app).post('/api/v1/payments/webhook?delivery=test')
            .type('json').set('X-Razorpay-Signature', signature).send(payload).expect(200);
        await request(app).post('/api/v1/payments/webhook')
            .type('json').send(payload).expect(401);
        expect(mockDb.auth.getUser).not.toHaveBeenCalled();
    } finally {
        if (originalSecret === undefined) delete process.env.RAZORPAY_WEBHOOK_SECRET;
        else process.env.RAZORPAY_WEBHOOK_SECRET = originalSecret;
    }
});

test('bounds general JSON requests and returns CORS headers only for allowed origins', async () => {
    await request(app).post('/api/v1/ai/query').send({ query: 'x'.repeat(140000) }).expect(413);
    const allowed = await request(app).get('/').set('Origin', 'https://tallyonmob.vercel.app');
    const denied = await request(app).get('/').set('Origin', 'https://untrusted.example');
    expect(allowed.headers['access-control-allow-origin']).toBe('https://tallyonmob.vercel.app');
    expect(denied.headers['access-control-allow-origin']).toBeUndefined();
});
