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

// Find or create the account for a verified phone. With linkUserId (an
// already logged-in email user adding their number) the phone is attached
// to that account instead — no new account, no second trial, and never an
// automatic merge with a different account.
export async function resolveAccount(phone, { admin, linkUserId = null } = {}) {
  const { data: identity } = await admin
    .from('whatsapp_identities').select('*').eq('phone', phone).maybeSingle();

  if (linkUserId) {
    if (identity && identity.user_id !== linkUserId) {
      throw new Error('Ye number pehle se dusre account se juda hai. Us account me login karke wahi se jodein');
    }
    if (!identity) {
      const { error } = await admin.from('whatsapp_identities').insert({ phone, user_id: linkUserId });
      if (error) throw new Error('Number joda nahi ja saka, phir koshish karein');
    }
    return { userId: linkUserId, isNew: false, linked: true };
  }

  if (identity) return { userId: identity.user_id, isNew: false, linked: false };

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

// Shared handler so /api/whatsapp-otp can ride on an existing Vercel
// function (production already uses all 12 Hobby functions).
export async function handleWhatsAppOtp(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'POST only' });
  if (missingEnv().length) return res.status(503).json({ ok: false, error: 'WhatsApp login abhi taiyaar ho raha hai, email se login karein' });
  try {
    const admin = supabaseAdmin();
    if (req.body?.action === 'send') {
      const r = await sendOtp(req.body?.phone, { admin });
      return res.json({ ok: true, sent: true, phone: r.phone });
    }
    if (req.body?.action === 'verify') {
      const v = await verifyOtp(req.body?.phone, req.body?.otp, { admin });
      if (!v.ok) return res.status(400).json({ ok: false, error: v.error });
      let linkUserId = null;
      const auth = req.headers.authorization || '';
      if (auth.startsWith('Bearer ')) { const { data } = await admin.auth.getUser(auth.slice(7)); linkUserId = data?.user?.id || null; }
      const account = await resolveAccount(v.phone, { admin, linkUserId });
      if (account.linked) return res.json({ ok: true, linked: true });
      const tokenHash = await sessionTokenFor(admin, account.userId);
      const trial = account.isNew ? await trialInfo(admin, account.userId) : null;
      return res.json({ ok: true, token_hash: tokenHash, is_new: account.isNew, trial });
    }
    return res.status(400).json({ ok: false, error: 'action send ya verify' });
  } catch (e) { return res.status(400).json({ ok: false, error: e.message }); }
}
