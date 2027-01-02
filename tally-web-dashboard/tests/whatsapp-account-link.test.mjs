// Synthetic tests for Settings account linking (email <-> WhatsApp).
// Fake in-memory Supabase admin; no real user, mail or WhatsApp message.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
    accountStatus, handleWhatsAppOtp, resolveAccount,
    sendEmailLinkOtp, verifyEmailLink,
} from '../api/_lib/whatsappOtp.js';

const ENV = { WHATSAPP_OTP_API_KEY: 'synthetic-test-key' };

function fakeAdmin({ users = [], identities = [], profiles = [], legacyOwner = null, legacyRpcMissing = false } = {}) {
    const store = {
        whatsapp_login_otps: [],
        whatsapp_identities: [...identities],
        user_profiles: [...profiles],
    };
    const state = { users: [...users], created: 0 };
    function query(table, op, payload) {
        const filters = [];
        const q = {
            eq(k, v) { filters.push([k, v]); return q; },
            match(row) { return filters.every(([k, v]) => row[k] === v); },
            async maybeSingle() {
                return { data: store[table].find((r) => q.match(r)) || null, error: null };
            },
            then(resolve) {
                let error = null;
                if (op === 'insert') {
                    const dup = store[table].some((r) =>
                        (payload.phone && r.phone === payload.phone) ||
                        (table === 'whatsapp_identities' && r.user_id === payload.user_id));
                    if (dup) error = { message: 'duplicate' };
                    else store[table].push({ ...payload });
                } else if (op === 'upsert') {
                    const i = store[table].findIndex((r) => r.phone === payload.phone);
                    if (i >= 0) store[table][i] = { ...payload }; else store[table].push({ ...payload });
                } else if (op === 'update') {
                    store[table].forEach((r) => { if (q.match(r)) Object.assign(r, payload); });
                } else if (op === 'delete') {
                    store[table] = store[table].filter((r) => !q.match(r));
                }
                resolve({ data: null, error });
            },
        };
        return q;
    }
    return {
        store, state,
        from(table) {
            return {
                select: () => query(table, 'select'),
                insert: (p) => query(table, 'insert', p),
                upsert: (p) => query(table, 'upsert', p),
                update: (p) => query(table, 'update', p),
                delete: () => query(table, 'delete'),
            };
        },
        async rpc(name) {
            assert.equal(name, 'syncora_whatsapp_owner_by_phone');
            if (legacyRpcMissing) return { data: null, error: { code: 'PGRST202' } };
            return { data: legacyOwner, error: null };
        },
        auth: {
            async getUser(token) {
                const user = state.users.find((u) => u.token === token);
                return user ? { data: { user }, error: null } : { data: { user: null }, error: { message: 'bad' } };
            },
            admin: {
                async listUsers() { return { data: { users: state.users }, error: null }; },
                async createUser(attrs) {
                    state.created += 1;
                    const user = { id: `new-${state.created}`, ...attrs };
                    state.users.push(user);
                    return { data: { user }, error: null };
                },
                async getUserById(id) {
                    return { data: { user: state.users.find((u) => u.id === id) || null }, error: null };
                },
                async updateUserById(id, attrs) {
                    const user = state.users.find((u) => u.id === id);
                    if (!user) return { data: null, error: { message: 'not found' } };
                    Object.assign(user, attrs);
                    return { data: { user }, error: null };
                },
                async generateLink({ email }) {
                    const user = state.users.find((u) => u.email === email);
                    return { data: { user, properties: { hashed_token: 'synthetic-token' } }, error: null };
                },
            },
        },
    };
}

const emailUser = { id: 'u-email', email: 'owner@example.com', token: 'tok-email', user_metadata: {} };
const waUser = { id: 'u-wa', email: 'wa919999999999@whatsapp.tallyonmob.com', token: 'tok-wa', user_metadata: {} };

test('email account links WhatsApp: same account, no new user', async () => {
    const admin = fakeAdmin({ users: [emailUser], profiles: [{ id: 'u-email', email: emailUser.email }] });
    const r = await resolveAccount('919876543210', { admin, linkUserId: 'u-email' });
    assert.deepEqual(r, { userId: 'u-email', isNew: false, linked: true });
    assert.equal(admin.state.created, 0);
    assert.equal(admin.store.whatsapp_identities[0].user_id, 'u-email');
    assert.equal(admin.store.user_profiles[0].whatsapp_phone, '919876543210');
    const s = await accountStatus(admin, emailUser);
    assert.equal(s.email_linked, true);
    assert.equal(s.whatsapp_linked, true);
});

test('number already on another account is refused, never merged', async () => {
    const admin = fakeAdmin({
        users: [emailUser, waUser],
        identities: [{ phone: '919876543210', user_id: 'u-wa' }],
    });
    await assert.rejects(
        resolveAccount('919876543210', { admin, linkUserId: 'u-email' }),
        /another account/,
    );
    assert.equal(admin.store.whatsapp_identities.length, 1);
});

test('legacy PC-connector link: OTP login opens that same account', async () => {
    const admin = fakeAdmin({
        users: [emailUser], legacyOwner: 'u-email',
        profiles: [{ id: 'u-email', email: emailUser.email }],
    });
    const r = await resolveAccount('919876543210', { admin });
    assert.deepEqual(r, { userId: 'u-email', isNew: false, linked: false });
    assert.equal(admin.state.created, 0);
    assert.equal(admin.store.whatsapp_identities[0].user_id, 'u-email');
});

test('legacy link owned by someone else blocks linking to this account', async () => {
    const admin = fakeAdmin({ users: [emailUser, waUser], legacyOwner: 'u-wa' });
    await assert.rejects(
        resolveAccount('919876543210', { admin, linkUserId: 'u-email' }),
        /another account/,
    );
});

test('WhatsApp account links email by email OTP + password, same account', async () => {
    const user = { ...waUser };
    const admin = fakeAdmin({ users: [user], profiles: [{ id: 'u-wa', email: user.email }] });
    let mailed = null;
    await sendEmailLinkOtp(user, 'Person@Example.com', {
        admin, env: ENV, mailImpl: async (email, otp) => { mailed = { email, otp }; },
    });
    assert.equal(mailed.email, 'person@example.com');
    await assert.rejects(
        verifyEmailLink(user, 'person@example.com', '000000', 'password123', { admin, env: ENV }),
        /Incorrect code/,
    );
    const r = await verifyEmailLink(user, 'person@example.com', mailed.otp, 'password123', { admin, env: ENV });
    assert.equal(r.linked, true);
    assert.equal(user.email, 'person@example.com');
    assert.equal(user.password, 'password123');
    assert.equal(admin.store.user_profiles[0].email, 'person@example.com');
    assert.equal(admin.state.created, 0);
    const s = await accountStatus(admin, user);
    assert.equal(s.email_linked, true);
    // Second email link on the now-email account is refused.
    await assert.rejects(
        sendEmailLinkOtp(user, 'other@example.com', { admin, env: ENV, mailImpl: async () => {} }),
        /already has a linked email/,
    );
});

test('email already on another account is refused before any mail', async () => {
    const admin = fakeAdmin({ users: [{ ...waUser }, emailUser] });
    let mailed = false;
    await assert.rejects(
        sendEmailLinkOtp(waUser, 'owner@example.com', {
            admin, env: ENV, mailImpl: async () => { mailed = true; },
        }),
        /another account/,
    );
    assert.equal(mailed, false);
});

test('handler: invalid session on verify is refused, no second account', async () => {
    const admin = fakeAdmin({ users: [emailUser] });
    let status = 0; let body = null;
    const res = { status(c) { status = c; return this; }, json(b) { body = b; return this; } };
    await handleWhatsAppOtp(
        { method: 'POST', headers: { authorization: 'Bearer stale-token' }, body: { action: 'verify', phone: '9876543210', otp: '123456' } },
        res, { admin },
    );
    assert.equal(status, 401);
    assert.equal(body.ok, false);
    assert.equal(admin.state.created, 0);
});

test('handler: status requires login and reports both links', async () => {
    const admin = fakeAdmin({
        users: [emailUser],
        identities: [{ phone: '919876543210', user_id: 'u-email' }],
    });
    const run = async (headers) => {
        let status = 200; let body = null;
        const res = { status(c) { status = c; return this; }, json(b) { body = b; return this; } };
        await handleWhatsAppOtp({ method: 'POST', headers, body: { action: 'status' } }, res, { admin });
        return { status, body };
    };
    assert.equal((await run({})).status, 401);
    const ok = await run({ authorization: 'Bearer tok-email' });
    assert.equal(ok.body.email_linked, true);
    assert.equal(ok.body.whatsapp_linked, true);
    assert.equal(ok.body.whatsapp_phone, '919876543210');
});

test('Oracle HTTP adapter keeps authenticated linking separate from sign-in', async t => {
    const {otpServer} = await import('../oracle-otp.mjs');
    const admin = fakeAdmin({
        users:[emailUser, {id:'guest', token:'guest', is_anonymous:true}],
        identities:[{phone:'919876543210',user_id:'u-email'}],
    });
    const server=otpServer((req,res)=>handleWhatsAppOtp(req,res,{admin}));
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    t.after(()=>server.close());
    const call=(action,authorization)=>fetch('http://127.0.0.1:'+server.address().port+'/api/whatsapp-otp',{
        method:'POST',headers:{'content-type':'application/json',...(authorization?{authorization}:{})},
        body:JSON.stringify({action,phone:'9876543210'})
    });
    const result=await call('status','Bearer tok-email');
    assert.equal(result.status,200);
    assert.equal((await result.json()).whatsapp_linked,true);
    for(const action of ['status','link-email-send','link-email-verify']){
        assert.equal((await call(action)).status,401);
    }
    for(const auth of ['Basic abc','Bearer guest','Bearer stale','Bearer a, Bearer b']){
        assert.equal((await call('verify',auth)).status,401);
    }
    const taken=await call('send','Bearer tok-email');
    assert.equal(taken.status,400);
    assert.match((await taken.json()).error,/already linked/);
    assert.equal(admin.state.created,0);
});
