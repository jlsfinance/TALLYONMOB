// WhatsApp OTP login — server-side only. New file; existing auth untouched.
//
// Flow: phone -> 6-digit OTP (hash stored in Supabase, 5 min, 5 attempts)
// -> sent through the Render WhatsApp sender (WHATSAPP_OTP_API_URL/KEY)
// -> verify -> existing account for that phone, or a new Supabase user
// (the existing handle_new_user trigger grants the trial; one phone =
// one identity row = one trial) -> magic-link token_hash the browser
// exchanges for a normal Supabase session.
//
// Required env (server only, never NEXT_PUBLIC_/VITE_):
//   WHATSAPP_OTP_API_URL, WHATSAPP_OTP_API_KEY,
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
import crypto from 'crypto';
import nodemailer from 'nodemailer';
import { createClient } from '@supabase/supabase-js';

export const OTP_TTL_MS = 5 * 60 * 1000;
export const MAX_ATTEMPTS = 5;
export const RESEND_COOLDOWN_MS = 30 * 1000;
export const MAX_SENDS_PER_WINDOW = 3;
export const SEND_WINDOW_MS = 10 * 60 * 1000;

export function normalizePhone(input) {
  const d = String(input || '').replace(/\D/g, '');
  const ten = d.length === 10 ? d : d.length === 12 && d.startsWith('91') ? d.slice(2) : '';
  if (!/^[6-9]\d{9}$/.test(ten)) throw new Error('Sahi 10 ank ka mobile number daalein');
  return '91' + ten;
}

function pepper(env) {
  return env.WHATSAPP_OTP_API_KEY || env.SUPABASE_SERVICE_ROLE_KEY || '';
}

export function hashOtp(phone, otp, env = process.env) {
  return crypto.createHmac('sha256', pepper(env)).update(`${phone}:${otp}`).digest('hex');
}

export function syntheticEmail(phone) {
  // Internal identity email for phone-only users. No mail is ever sent to it:
  // generateLink returns the token directly. The user can later replace it
  // with a real email from settings and then log in either way.
  return `wa${phone}@whatsapp.tallyonmob.com`;
}

// Internal placeholder addresses (WhatsApp-first accounts) are not real
// inboxes. Such an account has no email login until the user links one.
export function isSyntheticEmail(email) {
  const e = String(email || '').toLowerCase();
  return e.endsWith('@whatsapp.tallyonmob.com') || e.endsWith('@login.syncora.invalid');
}

export function normalizeEmail(input) {
  const email = String(input || '').trim().toLowerCase();
  if (email.length > 254 || !/^[a-z0-9._%+'-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(email) || isSyntheticEmail(email)) {
    throw new Error('Sahi email address daalein');
  }
  return email;
}

export function missingEnv(env = process.env) {
  const need = ['WHATSAPP_OTP_API_URL', 'WHATSAPP_OTP_API_KEY', 'SUPABASE_SERVICE_ROLE_KEY'];
  const missing = need.filter((k) => !env[k]);
  if (!env.SUPABASE_URL && !env.VITE_SUPABASE_URL) missing.push('SUPABASE_URL');
  return missing;
}

export function supabaseAdmin(env = process.env) {
  return createClient(env.SUPABASE_URL || env.VITE_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

export async function sendOtp(phoneInput, { admin, fetchImpl = fetch, env = process.env, now = Date.now() } = {}) {
  const phone = normalizePhone(phoneInput);
  const { data: row } = await admin.from('whatsapp_login_otps').select('*').eq('phone', phone).maybeSingle();
  if (row) {
    const last = new Date(row.last_sent_at).getTime();
    if (now - last < RESEND_COOLDOWN_MS) {
      const wait = Math.ceil((RESEND_COOLDOWN_MS - (now - last)) / 1000);
      throw new Error(`Thoda rukein, ${wait} second baad phir OTP maangein`);
    }
    const windowStart = new Date(row.window_start).getTime();
    if (now - windowStart < SEND_WINDOW_MS && row.send_count >= MAX_SENDS_PER_WINDOW) {
      throw new Error('Bahut baar OTP maanga gaya hai. 10 minute baad phir koshish karein');
    }
  }
  const otp = String(crypto.randomInt(100000, 1000000));
  const inWindow = row && now - new Date(row.window_start).getTime() < SEND_WINDOW_MS;
  const { error: saveErr } = await admin.from('whatsapp_login_otps').upsert({
    phone,
    otp_hash: hashOtp(phone, otp, env),
    expires_at: new Date(now + OTP_TTL_MS).toISOString(),
    attempts: 0,
    last_sent_at: new Date(now).toISOString(),
    window_start: inWindow ? row.window_start : new Date(now).toISOString(),
    send_count: inWindow ? row.send_count + 1 : 1,
  });
  if (saveErr) throw new Error('OTP taiyaar nahi ho paya, phir koshish karein');

  const res = await fetchImpl(env.WHATSAPP_OTP_API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-api-key': env.WHATSAPP_OTP_API_KEY },
    body: JSON.stringify({
      phone,
      text: `Syncora login OTP: ${otp}\nYe code 5 minute tak valid hai. Kisi ke saath share mat karein.`,
    }),
  });
  if (!res.ok) throw new Error('WhatsApp par OTP nahi bheja ja saka, phir koshish karein');
  return { sent: true, phone };
}

export async function verifyOtp(phoneInput, otpInput, { admin, env = process.env, now = Date.now() } = {}) {
  const phone = normalizePhone(phoneInput);
  const otp = String(otpInput || '').replace(/\D/g, '');
  if (!/^\d{6}$/.test(otp)) return { ok: false, error: '6 ank ka OTP daalein' };
  const { data: row } = await admin.from('whatsapp_login_otps').select('*').eq('phone', phone).maybeSingle();
  if (!row) return { ok: false, error: 'Pehle OTP maangein' };
  if (now > new Date(row.expires_at).getTime()) {
    await admin.from('whatsapp_login_otps').delete().eq('phone', phone);
    return { ok: false, error: 'OTP ki miyad khatm ho gayi, naya OTP maangein' };
  }
  const attempts = (row.attempts || 0) + 1;
  const match = crypto.timingSafeEqual(
    Buffer.from(row.otp_hash),
    Buffer.from(hashOtp(phone, otp, env)),
  );
  if (!match) {
    if (attempts >= MAX_ATTEMPTS) {
      await admin.from('whatsapp_login_otps').delete().eq('phone', phone);
      return { ok: false, error: 'Bahut galat koshish ho gayi, naya OTP maangein' };
    }
    await admin.from('whatsapp_login_otps').update({ attempts }).eq('phone', phone);
    return { ok: false, error: 'Galat OTP hai, phir jaanch kar daalein' };
  }
  await admin.from('whatsapp_login_otps').delete().eq('phone', phone);
  return { ok: true, phone };
}

// The older PC-connector WhatsApp link lives in syncora_private (service
// role cannot read it directly). This RPC returns its owner for a verified
// phone so OTP login lands on that same account instead of creating a
// second one. Until the RPC migration is applied it is absent (PGRST202);
// then only whatsapp_identities is consulted.
export async function legacyWhatsAppOwner(admin, phone) {
  const { data, error } = await admin.rpc('syncora_whatsapp_owner_by_phone', { p_phone: '+' + phone });
  if (error) {
    if (['PGRST202', '42883'].includes(error.code)) return null;
    throw new Error('Account jaanch nahi ho payi, phir koshish karein');
  }
  return data || null;
}

async function syncProfilePhone(admin, userId, phone) {
  await admin.from('user_profiles').update({ whatsapp_phone: phone }).eq('id', userId);
}

// Find or create the account for a verified phone. With linkUserId (an
// already logged-in email user adding their number) the phone is attached
// to that account instead — no new account, no second trial, and never an
// automatic merge with a different account.
export async function resolveAccount(phone, { admin, linkUserId = null } = {}) {
  const { data: identity } = await admin
    .from('whatsapp_identities').select('*').eq('phone', phone).maybeSingle();
  const legacyOwner = identity ? null : await legacyWhatsAppOwner(admin, phone);

  if (linkUserId) {
    if ((identity && identity.user_id !== linkUserId) || (legacyOwner && legacyOwner !== linkUserId)) {
      throw new Error('Ye number pehle se dusre account se juda hai. Us account me login karke wahi se jodein');
    }
    if (!identity) {
      const { error } = await admin.from('whatsapp_identities').insert({ phone, user_id: linkUserId });
      if (error) throw new Error('Number joda nahi ja saka, phir koshish karein');
    }
    await syncProfilePhone(admin, linkUserId, phone);
    return { userId: linkUserId, isNew: false, linked: true };
  }

  if (identity) return { userId: identity.user_id, isNew: false, linked: false };

  if (legacyOwner) {
    // Same person, older link: adopt it into whatsapp_identities and log
    // into the existing account. No new account, no second trial.
    const { error } = await admin.from('whatsapp_identities').insert({ phone, user_id: legacyOwner });
    if (error) throw new Error('Login nahi ho paya, phir koshish karein');
    await syncProfilePhone(admin, legacyOwner, phone);
    return { userId: legacyOwner, isNew: false, linked: false };
  }

  const email = syntheticEmail(phone);
  const { data: created, error: createErr } = await admin.auth.admin.createUser({
    email,
    email_confirm: true,
    phone: '+' + phone,
    phone_confirm: true,
    user_metadata: { whatsapp_phone: phone, signup_method: 'whatsapp' },
  });
  let userId = created?.user?.id;
  if (createErr || !userId) {
    // User may already exist (e.g. identity row was lost): find by email.
    const { data: list } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
    userId = list?.users?.find((u) => u.email === email)?.id;
    if (!userId) throw new Error('Account nahi ban paya, phir koshish karein');
    const { error } = await admin.from('whatsapp_identities').insert({ phone, user_id: userId });
    if (error) throw new Error('Account nahi ban paya, phir koshish karein');
    return { userId, isNew: false, linked: false };
  }
  const { error: idErr } = await admin.from('whatsapp_identities').insert({ phone, user_id: userId });
  if (idErr) throw new Error('Account nahi ban paya, phir koshish karein');
  await syncProfilePhone(admin, userId, phone);
  return { userId, isNew: true, linked: false };
}

export async function sessionTokenFor(admin, userId) {
  const { data: got, error: getErr } = await admin.auth.admin.getUserById(userId);
  if (getErr || !got?.user?.email) throw new Error('Login nahi ho paya, phir koshish karein');
  const { data, error } = await admin.auth.admin.generateLink({
    type: 'magiclink',
    email: got.user.email,
  });
  const tokenHash = data?.properties?.hashed_token;
  if (error || !tokenHash) throw new Error('Login nahi ho paya, phir koshish karein');
  return tokenHash;
}

export async function trialInfo(admin, userId) {
  const { data } = await admin
    .from('trial_history').select('trial_start,trial_end').eq('user_id', userId).maybeSingle();
  return data || null;
}

// --- Account linking (Settings) -------------------------------------------
// One account, two ways in: an email user links WhatsApp by OTP (verify
// with a session, handled above); a WhatsApp user links a real email by
// proving the inbox with an email OTP and setting a password. Neither
// direction ever merges two accounts: an email/number already on another
// account is refused with a clear message.

export async function accountStatus(admin, user) {
  const { data: identity } = await admin
    .from('whatsapp_identities').select('phone').eq('user_id', user.id).maybeSingle();
  const emailLinked = !isSyntheticEmail(user.email);
  return {
    email: emailLinked ? user.email : null,
    email_linked: emailLinked,
    whatsapp_phone: identity?.phone || null,
    whatsapp_linked: !!identity,
  };
}

export async function findUserByEmail(admin, email) {
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw new Error('Account jaanch nahi ho payi, phir koshish karein');
    const found = data?.users?.find((u) => (u.email || '').toLowerCase() === email);
    if (found) return found;
    if (!data?.users || data.users.length < 1000) return null;
  }
  return null;
}

function emailLinkKey(userId) {
  return `email-link:${userId}`;
}

async function assertEmailLinkable(admin, user, email) {
  if (!isSyntheticEmail(user.email)) {
    throw new Error('Is account par email pehle se juda hai');
  }
  const other = await findUserByEmail(admin, email);
  if (other && other.id !== user.id) {
    throw new Error('Ye email pehle se dusre account se juda hai. Us account me login karke wahi se WhatsApp jodein, do account nahi banenge');
  }
}

export async function sendEmailLinkOtp(user, emailInput, { admin, env = process.env, now = Date.now(), mailImpl = null } = {}) {
  const email = normalizeEmail(emailInput);
  await assertEmailLinkable(admin, user, email);
  const key = emailLinkKey(user.id);
  const { data: row } = await admin.from('whatsapp_login_otps').select('*').eq('phone', key).maybeSingle();
  if (row) {
    const last = new Date(row.last_sent_at).getTime();
    if (now - last < RESEND_COOLDOWN_MS) {
      const wait = Math.ceil((RESEND_COOLDOWN_MS - (now - last)) / 1000);
      throw new Error(`Thoda rukein, ${wait} second baad phir OTP maangein`);
    }
    const windowStart = new Date(row.window_start).getTime();
    if (now - windowStart < SEND_WINDOW_MS && row.send_count >= MAX_SENDS_PER_WINDOW) {
      throw new Error('Bahut baar OTP maanga gaya hai. 10 minute baad phir koshish karein');
    }
  }
  const otp = String(crypto.randomInt(100000, 1000000));
  const inWindow = row && now - new Date(row.window_start).getTime() < SEND_WINDOW_MS;
  const { error: saveErr } = await admin.from('whatsapp_login_otps').upsert({
    phone: key,
    otp_hash: hashOtp(`${key}:${email}`, otp, env),
    expires_at: new Date(now + OTP_TTL_MS).toISOString(),
    attempts: 0,
    last_sent_at: new Date(now).toISOString(),
    window_start: inWindow ? row.window_start : new Date(now).toISOString(),
    send_count: inWindow ? row.send_count + 1 : 1,
  });
  if (saveErr) throw new Error('OTP taiyaar nahi ho paya, phir koshish karein');

  const send = mailImpl || (async () => {
    if (!env.MAIL_USER || !env.MAIL_PASS) throw new Error('Email OTP abhi nahi bheja ja sakta, phir koshish karein');
    const transport = nodemailer.createTransport({
      host: 'smtp.gmail.com', port: 587, secure: false, requireTLS: true,
      auth: { user: env.MAIL_USER.trim(), pass: env.MAIL_PASS.replace(/\s/g, '') },
      connectionTimeout: 4000, greetingTimeout: 4000, socketTimeout: 5000,
    });
    await transport.sendMail({
      from: { name: 'Syncora', address: env.MAIL_USER.trim() },
      to: email,
      replyTo: 'support@tallyonmob.com',
      subject: 'Syncora email link OTP',
      text: `Syncora me email jodne ka OTP: ${otp}\nYe code 5 minute tak valid hai. Kisi ke saath share mat karein.\nAgar aapne ye nahi maanga to is mail ko chhod dein.`,
    });
  });
  try {
    await send(email, otp);
  } catch (e) {
    await admin.from('whatsapp_login_otps').delete().eq('phone', key);
    throw e.message?.includes('Email OTP') ? e : new Error('Email par OTP nahi bheja ja saka, phir koshish karein');
  }
  return { sent: true, email };
}

export async function verifyEmailLink(user, emailInput, otpInput, password, { admin, env = process.env, now = Date.now() } = {}) {
  const email = normalizeEmail(emailInput);
  if (typeof password !== 'string' || password.length < 8) {
    throw new Error('Password kam se kam 8 akshar ka rakhein');
  }
  await assertEmailLinkable(admin, user, email);
  const key = emailLinkKey(user.id);
  const otp = String(otpInput || '').replace(/\D/g, '');
  if (!/^\d{6}$/.test(otp)) throw new Error('6 ank ka OTP daalein');
  const { data: row } = await admin.from('whatsapp_login_otps').select('*').eq('phone', key).maybeSingle();
  if (!row) throw new Error('Pehle email par OTP maangein');
  if (now > new Date(row.expires_at).getTime()) {
    await admin.from('whatsapp_login_otps').delete().eq('phone', key);
    throw new Error('OTP ki miyad khatm ho gayi, naya OTP maangein');
  }
  const expected = Buffer.from(hashOtp(`${key}:${email}`, otp, env));
  const actual = Buffer.from(row.otp_hash);
  const match = actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
  if (!match) {
    const attempts = (row.attempts || 0) + 1;
    if (attempts >= MAX_ATTEMPTS) {
      await admin.from('whatsapp_login_otps').delete().eq('phone', key);
      throw new Error('Bahut galat koshish ho gayi, naya OTP maangein');
    }
    await admin.from('whatsapp_login_otps').update({ attempts }).eq('phone', key);
    throw new Error('Galat OTP hai, phir jaanch kar daalein');
  }
  await admin.from('whatsapp_login_otps').delete().eq('phone', key);
  const { data, error } = await admin.auth.admin.updateUserById(user.id, {
    email,
    password,
    email_confirm: true,
    user_metadata: { ...(user.user_metadata || {}), email_linked: true },
  });
  if (error || data?.user?.id !== user.id) {
    throw new Error('Email joda nahi ja saka, phir koshish karein');
  }
  await admin.from('user_profiles').update({ email }).eq('id', user.id);
  return { linked: true, email };
}

// Shared handler so /api/whatsapp-otp can ride on an existing Vercel
// function (production already uses all 12 Hobby functions).
export async function handleWhatsAppOtp(req, res, { admin: injectedAdmin = null } = {}) {
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'POST only' });
  if (!injectedAdmin && missingEnv().length) return res.status(503).json({ ok: false, error: 'WhatsApp login abhi taiyaar ho raha hai, email se login karein' });
  try {
    const admin = injectedAdmin || supabaseAdmin();
    const action = req.body?.action;
    // A request carrying a session is a linking request. If that session is
    // invalid we refuse outright — falling through to plain login could
    // open (or create) a second account, which linking exists to prevent.
    const auth = req.headers.authorization || '';
    let sessionUser = null;
    if (auth.startsWith('Bearer ')) {
      const { data, error } = await admin.auth.getUser(auth.slice(7));
      if (error || !data?.user?.id) {
        return res.status(401).json({ ok: false, error: 'Session khatm ho gaya hai, phir login karke jodein' });
      }
      sessionUser = data.user;
    }
    if (['status', 'link-email-send', 'link-email-verify'].includes(action) && !sessionUser) {
      return res.status(401).json({ ok: false, error: 'Pehle login karein, phir jodein' });
    }
    if (action === 'status') {
      return res.json({ ok: true, ...(await accountStatus(admin, sessionUser)) });
    }
    if (action === 'link-email-send') {
      const r = await sendEmailLinkOtp(sessionUser, req.body?.email, { admin });
      return res.json({ ok: true, sent: true, email: r.email });
    }
    if (action === 'link-email-verify') {
      const r = await verifyEmailLink(sessionUser, req.body?.email, req.body?.otp, req.body?.password, { admin });
      return res.json({ ok: true, linked: true, email: r.email });
    }
    if (action === 'send') {
      if (sessionUser) {
        // Linking: refuse before sending if the number is taken (or is
        // already this account's), so no OTP is wasted and no merge implied.
        const phone = normalizePhone(req.body?.phone);
        const { data: identity } = await admin
          .from('whatsapp_identities').select('user_id').eq('phone', phone).maybeSingle();
        const owner = identity?.user_id || (await legacyWhatsAppOwner(admin, phone));
        if (owner === sessionUser.id) throw new Error('Ye number is account se pehle se juda hai');
        if (owner) throw new Error('Ye number pehle se dusre account se juda hai. Us account me login karke wahi se jodein');
      }
      const r = await sendOtp(req.body?.phone, { admin });
      return res.json({ ok: true, sent: true, phone: r.phone });
    }
    if (action === 'verify') {
      const v = await verifyOtp(req.body?.phone, req.body?.otp, { admin });
      if (!v.ok) return res.status(400).json({ ok: false, error: v.error });
      const account = await resolveAccount(v.phone, { admin, linkUserId: sessionUser?.id || null });
      if (account.linked) return res.json({ ok: true, linked: true });
      const tokenHash = await sessionTokenFor(admin, account.userId);
      const trial = account.isNew ? await trialInfo(admin, account.userId) : null;
      return res.json({ ok: true, token_hash: tokenHash, is_new: account.isNew, trial });
    }
    return res.status(400).json({ ok: false, error: 'action send, verify, status ya link-email' });
  } catch (e) { return res.status(400).json({ ok: false, error: e.message }); }
}
