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
import { sendWithPool } from './whatsappSender.js';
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
  if (!/^[6-9]\d{9}$/.test(ten)) throw new Error('Enter a valid 10-digit mobile number.');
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
    throw new Error('Enter a valid email address.');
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

export async function sendOtp(phoneInput, { admin, fetchImpl = sendWithPool, env = process.env, now = Date.now() } = {}) {
  const phone = normalizePhone(phoneInput);
  const { data: row } = await admin.from('whatsapp_login_otps').select('*').eq('phone', phone).maybeSingle();
  if (row) {
    const last = new Date(row.last_sent_at).getTime();
    if (now - last < RESEND_COOLDOWN_MS) {
      const wait = Math.ceil((RESEND_COOLDOWN_MS - (now - last)) / 1000);
      throw new Error(`Please wait ${wait}s before requesting another code.`);
    }
    const windowStart = new Date(row.window_start).getTime();
    if (now - windowStart < SEND_WINDOW_MS && row.send_count >= MAX_SENDS_PER_WINDOW) {
      throw new Error('Too many requests. Please try again in 10 minutes.');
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
  if (saveErr) throw new Error('We could not generate a code. Please try again.');

  const res = await fetchImpl(env.WHATSAPP_OTP_API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-api-key': env.WHATSAPP_OTP_API_KEY },
    body: JSON.stringify({
      phone,
      text: `Your Syncora sign-in code is ${otp}.\nThis code expires in 5 minutes. Do not share it with anyone.`,
    }),
  });
  if (!res.ok) throw new Error('We could not send the code via WhatsApp. Please try again.');
  return { sent: true, phone };
}

export async function verifyOtp(phoneInput, otpInput, { admin, env = process.env, now = Date.now() } = {}) {
  const phone = normalizePhone(phoneInput);
  const otp = String(otpInput || '').replace(/\D/g, '');
  if (!/^\d{6}$/.test(otp)) return { ok: false, error: 'Enter the 6-digit verification code.' };
  const { data: row } = await admin.from('whatsapp_login_otps').select('*').eq('phone', phone).maybeSingle();
  if (!row) return { ok: false, error: 'Request a verification code first.' };
  if (now > new Date(row.expires_at).getTime()) {
    await admin.from('whatsapp_login_otps').delete().eq('phone', phone);
    return { ok: false, error: 'This code has expired. Request a new code.' };
  }
  const attempts = (row.attempts || 0) + 1;
  const match = crypto.timingSafeEqual(
    Buffer.from(row.otp_hash),
    Buffer.from(hashOtp(phone, otp, env)),
  );
  if (!match) {
    if (attempts >= MAX_ATTEMPTS) {
      await admin.from('whatsapp_login_otps').delete().eq('phone', phone);
      return { ok: false, error: 'Too many incorrect attempts. Request a new code.' };
    }
    await admin.from('whatsapp_login_otps').update({ attempts }).eq('phone', phone);
    return { ok: false, error: 'Incorrect code. Check the digits and try again.' };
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
    throw new Error('We could not verify your account. Please try again.');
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
      throw new Error('This number is linked to another account. Sign in to that account to continue.');
    }
    if (!identity) {
      const { error } = await admin.from('whatsapp_identities').insert({ phone, user_id: linkUserId });
      if (error) throw new Error('We could not link this number. Please try again.');
    }
    await syncProfilePhone(admin, linkUserId, phone);
    return { userId: linkUserId, isNew: false, linked: true };
  }

  if (identity) return { userId: identity.user_id, isNew: false, linked: false };

  if (legacyOwner) {
    // Same person, older link: adopt it into whatsapp_identities and log
    // into the existing account. No new account, no second trial.
    const { error } = await admin.from('whatsapp_identities').insert({ phone, user_id: legacyOwner });
    if (error) throw new Error('We could not sign you in. Please try again.');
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
    if (!userId) throw new Error('We could not create your account. Please try again.');
    const { error } = await admin.from('whatsapp_identities').insert({ phone, user_id: userId });
    if (error) throw new Error('We could not create your account. Please try again.');
    return { userId, isNew: false, linked: false };
  }
  const { error: idErr } = await admin.from('whatsapp_identities').insert({ phone, user_id: userId });
  if (idErr) throw new Error('We could not create your account. Please try again.');
  await syncProfilePhone(admin, userId, phone);
  return { userId, isNew: true, linked: false };
}

export async function sessionTokenFor(admin, userId) {
  const { data: got, error: getErr } = await admin.auth.admin.getUserById(userId);
  if (getErr || !got?.user?.email) throw new Error('We could not sign you in. Please try again.');
  const { data, error } = await admin.auth.admin.generateLink({
    type: 'magiclink',
    email: got.user.email,
  });
  const tokenHash = data?.properties?.hashed_token;
  if (error || !tokenHash) throw new Error('We could not sign you in. Please try again.');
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
    if (error) throw new Error('We could not verify your account. Please try again.');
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
    throw new Error('This account already has a linked email address.');
  }
  const other = await findUserByEmail(admin, email);
  if (other && other.id !== user.id) {
    throw new Error('This email is linked to another account. Sign in to that account to link WhatsApp.');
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
      throw new Error(`Please wait ${wait}s before requesting another code.`);
    }
    const windowStart = new Date(row.window_start).getTime();
    if (now - windowStart < SEND_WINDOW_MS && row.send_count >= MAX_SENDS_PER_WINDOW) {
      throw new Error('Too many requests. Please try again in 10 minutes.');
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
  if (saveErr) throw new Error('We could not generate a code. Please try again.');

  const send = mailImpl || (async () => {
    if (!env.MAIL_USER || !env.MAIL_PASS) throw new Error('Email OTP delivery is temporarily unavailable. Please try again later.');
    const transport = nodemailer.createTransport({
      host: 'smtp.gmail.com', port: 587, secure: false, requireTLS: true,
      auth: { user: env.MAIL_USER.trim(), pass: env.MAIL_PASS.replace(/\s/g, '') },
      connectionTimeout: 4000, greetingTimeout: 4000, socketTimeout: 5000,
    });
    await transport.sendMail({
      from: { name: 'Syncora', address: env.MAIL_USER.trim() },
      to: email,
      replyTo: 'support@tallyonmob.com',
      subject: 'Verify your email address for Syncora',
      text: `Your code to link this email address to Syncora is ${otp}.\nThis code expires in 5 minutes. Do not share it with anyone.\nIf you did not request this code, you can ignore this email.`,
    });
  });
  try {
    await send(email, otp);
  } catch (e) {
    await admin.from('whatsapp_login_otps').delete().eq('phone', key);
    throw e.message?.includes('Email OTP') ? e : new Error('We could not email the code. Please try again.');
  }
  return { sent: true, email };
}

export async function verifyEmailLink(user, emailInput, otpInput, password, { admin, env = process.env, now = Date.now() } = {}) {
  const email = normalizeEmail(emailInput);
  if (typeof password !== 'string' || password.length < 8) {
    throw new Error('Use at least 8 characters for your password.');
  }
  await assertEmailLinkable(admin, user, email);
  const key = emailLinkKey(user.id);
  const otp = String(otpInput || '').replace(/\D/g, '');
  if (!/^\d{6}$/.test(otp)) throw new Error('Enter the 6-digit verification code.');
  const { data: row } = await admin.from('whatsapp_login_otps').select('*').eq('phone', key).maybeSingle();
  if (!row) throw new Error('Request an email verification code first.');
  if (now > new Date(row.expires_at).getTime()) {
    await admin.from('whatsapp_login_otps').delete().eq('phone', key);
    throw new Error('This code has expired. Request a new code.');
  }
  const expected = Buffer.from(hashOtp(`${key}:${email}`, otp, env));
  const actual = Buffer.from(row.otp_hash);
  const match = actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
  if (!match) {
    const attempts = (row.attempts || 0) + 1;
    if (attempts >= MAX_ATTEMPTS) {
      await admin.from('whatsapp_login_otps').delete().eq('phone', key);
      throw new Error('Too many incorrect attempts. Request a new code.');
    }
    await admin.from('whatsapp_login_otps').update({ attempts }).eq('phone', key);
    throw new Error('Incorrect code. Check the digits and try again.');
  }
  await admin.from('whatsapp_login_otps').delete().eq('phone', key);
  const { data, error } = await admin.auth.admin.updateUserById(user.id, {
    email,
    password,
    email_confirm: true,
    user_metadata: { ...(user.user_metadata || {}), email_linked: true },
  });
  if (error || data?.user?.id !== user.id) {
    throw new Error('We could not link this email address. Please try again.');
  }
  await admin.from('user_profiles').update({ email }).eq('id', user.id);
  return { linked: true, email };
}

// Shared handler so /api/whatsapp-otp can ride on an existing Vercel
// function (production already uses all 12 Hobby functions).
export async function handleWhatsAppOtp(req, res, { admin: injectedAdmin = null } = {}) {
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'POST only' });
  if (!injectedAdmin && missingEnv().length) return res.status(503).json({ ok: false, error: 'WhatsApp sign-in is temporarily unavailable. Sign in with email.' });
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
        return res.status(401).json({ ok: false, error: 'Your session expired. Sign in again to link your account.' });
      }
      sessionUser = data.user;
    }
    if (['status', 'link-email-send', 'link-email-verify'].includes(action) && !sessionUser) {
      return res.status(401).json({ ok: false, error: 'Sign in before linking your account.' });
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
        if (owner === sessionUser.id) throw new Error('This number is already linked to your account.');
        if (owner) throw new Error('This number is linked to another account. Sign in to that account to continue.');
      }
      const r = await sendOtp(req.body?.phone, { admin });
      return res.json({ ok: true, sent: true, phone: r.phone });
    }
    if (action === 'verify') {
      const v = await verifyOtp(req.body?.phone, req.body?.otp, { admin });
      if (!v.ok) return res.status(400).json({ ok: false, error: v.error });
      const account = await resolveAccount(v.phone, { admin, linkUserId: sessionUser?.id || null });
      if (account.linked) return res.json({ ok: true, linked: true });
      const [tokenHash, trial] = await Promise.all([
        sessionTokenFor(admin, account.userId),
        account.isNew ? trialInfo(admin, account.userId) : null,
      ]);
      return res.json({ ok: true, token_hash: tokenHash, is_new: account.isNew, trial });
    }
    return res.status(400).json({ ok: false, error: 'Unsupported verification request.' });
  } catch (e) { return res.status(400).json({ ok: false, error: e.message }); }
}
