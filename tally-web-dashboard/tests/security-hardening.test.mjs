import test from 'node:test';
import assert from 'node:assert/strict';
import { requireSupabaseUser, enforceRateLimit } from '../api/_lib/auth.js';
import { assertClientAccess } from '../api/_lib/appwrite.js';
import tallySyncHandler from '../api/tally/sync.js';
import aiCallHandler from '../api/ai/call.js';
import aiChatHandler from '../api/ai/chat.js';
import aiLedgerMatchHandler from '../api/ai/ledger-match.js';
import invoiceExtractHandler from '../api/invoice/extract.js';
import generateXmlHandler from '../api/generate-xml.js';
import generateGstJsonHandler from '../api/generate-gst-json.js';
import invoicesHandler from '../api/invoices/index.js';
import ledgerMappingsHandler from '../api/ledger-mappings/index.js';

function createMockRes() {
  const result = { status: 200, headers: {}, body: null, ended: false };
  const res = {
    setHeader(k, v) {
      result.headers[k] = v;
    },
    status(code) {
      result.status = code;
      return this;
    },
    json(payload) {
      result.body = payload;
      return this;
    },
    end() {
      result.ended = true;
      return this;
    },
  };
  return { res, result };
}

test('requireSupabaseUser rejects missing or invalid tokens and accepts valid sessions', async () => {
  const r1 = createMockRes();
  const res1 = await requireSupabaseUser(
    { headers: {} },
    r1.res,
    { config: { url: 'https://example.supabase.co', apiKey: 'anon-key' } }
  );
  assert.equal(res1, null);
  assert.equal(r1.result.status, 401);

  const r2 = createMockRes();
  const res2 = await requireSupabaseUser(
    { headers: { authorization: 'Bearer bad-jwt' } },
    r2.res,
    {
      config: { url: 'https://example.supabase.co', apiKey: 'anon-key' },
      fetchImpl: async () => ({ ok: false, status: 401 }),
    }
  );
  assert.equal(res2, null);
  assert.equal(r2.result.status, 401);

  const r3 = createMockRes();
  const res3 = await requireSupabaseUser(
    { headers: { authorization: 'Bearer valid-jwt' } },
    r3.res,
    {
      config: { url: 'https://example.supabase.co', apiKey: 'anon-key' },
      fetchImpl: async url => url.endsWith('/rpc/my_whatsapp_link')
        ? Response.json('1234')
        : Response.json({ id: 'user-123', email: 'u@example.com', email_confirmed_at: '2026-01-01' }),
    }
  );
  assert.equal(res3?.user?.id, 'user-123');
});

test('enforceRateLimit throttles requests exceeding window limit', () => {
  const bucket = 'test-rl-' + Date.now();
  for (let i = 0; i < 2; i++) {
    const { res, result } = createMockRes();
    const ok = enforceRateLimit({ headers: {} }, res, { bucket, limit: 2, subject: 'u1' });
    assert.equal(ok, true);
    assert.equal(result.status, 200);
  }
  const blocked = createMockRes();
  const ok = enforceRateLimit({ headers: {} }, blocked.res, { bucket, limit: 2, subject: 'u1' });
  assert.equal(ok, false);
  assert.equal(blocked.result.status, 429);
  assert.ok(blocked.result.headers['Retry-After']);
});

test('unauthenticated requests to protected /api/* handlers return 401', async () => {
  const endpoints = [
    ['GET', tallySyncHandler, { query: {} }],
    ['POST', aiCallHandler, { body: { userPrompt: 'hi' } }],
    ['POST', aiChatHandler, { body: { query: 'hi' } }],
    ['POST', aiLedgerMatchHandler, { body: { narration: 'x', ledgerList: ['Cash'] } }],
    ['POST', invoiceExtractHandler, { body: { base64Pdf: 'abc' } }],
    ['POST', generateXmlHandler, { body: { clientId: 'c1' } }],
    ['POST', generateGstJsonHandler, { body: { clientId: 'c1', invoices: [] } }],
    ['GET', invoicesHandler, { query: { clientId: 'c1' } }],
    ['GET', ledgerMappingsHandler, { query: { clientId: 'c1' } }],
  ];

  for (const [method, fn, extra] of endpoints) {
    const { res, result } = createMockRes();
    await fn({ method, headers: {}, ...extra }, res);
    assert.equal(result.status, 401, `Expected 401 for ${method} handler`);
  }
});

test('connectorDownload=1 remains public and authenticated /api/tally/sync ignores user-supplied tallyUrl SSRF', async () => {
  const originalFetch = globalThis.fetch;
  const originalAnon = process.env.SUPABASE_ANON_KEY;
  process.env.SUPABASE_ANON_KEY = 'test-anon-key';
  const fetchedUrls = [];

  try {
    // 1. Public connector download remains accessible without JWT
    globalThis.fetch = async (url) => {
      fetchedUrls.push(String(url));
      return { ok: false, status: 503 };
    };
    const dl = createMockRes();
    await tallySyncHandler({ method: 'GET', headers: {}, query: { connectorDownload: '1' } }, dl.res);
    assert.equal(dl.result.status, 307);
    assert.ok(String(dl.result.headers.Location).includes('SyncoraConnector-Setup-'));

    // 2. Authenticated sync call with malicious tallyUrl ignores user parameter
    fetchedUrls.length = 0;
    globalThis.fetch = async (url) => {
      fetchedUrls.push(String(url));
      if (String(url).includes('/auth/v1/user')) {
        return Response.json({ id: 'user-1', email: 'u1@example.com', email_confirmed_at: '2026-01-01' });
      }
      if (String(url).endsWith('/rpc/my_whatsapp_link')) return Response.json('1234');
      throw new Error('ECONNREFUSED');
    };
    const syncRes = createMockRes();
    await tallySyncHandler(
      {
        method: 'GET',
        headers: { authorization: 'Bearer ok-token' },
        query: {
          type: 'ledgers',
          tallyUrl: 'http://169.254.169.254/latest/meta-data/iam/security-credentials/',
        },
      },
      syncRes.res
    );
    assert.equal(syncRes.result.status, 200);
    assert.equal(syncRes.result.body.ok, false);
    assert.ok(fetchedUrls.some((u) => u.includes('127.0.0.1:9000')));
    assert.equal(fetchedUrls.some((u) => u.includes('169.254.169.254')), false);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalAnon === undefined) delete process.env.SUPABASE_ANON_KEY;
    else process.env.SUPABASE_ANON_KEY = originalAnon;
  }
});

test('assertClientAccess fails closed when owner_id is missing or mismatched', async () => {
  const mockDb = (doc) => ({
    getDocument: async () => doc,
    listDocuments: async () => ({ documents: doc ? [doc] : [] }),
  });

  await assert.rejects(
    () => assertClientAccess({ databases: mockDb({ $id: 'c1', name: 'No Owner' }), userId: 'u1', clientId: 'c1' }),
    (err) => err?.code === 403
  );

  await assert.rejects(
    () => assertClientAccess({ databases: mockDb({ $id: 'c1', owner_id: 'u2' }), userId: 'u1', clientId: 'c1' }),
    (err) => err?.code === 403
  );

  const okCompany = await assertClientAccess({
    databases: mockDb({ $id: 'c1', owner_id: 'u1' }),
    userId: 'u1',
    clientId: 'c1',
  });
  assert.equal(okCompany.$id, 'c1');
});
