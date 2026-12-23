import { missingEnv, sendOtp, resolveAccount, sessionTokenFor, supabaseAdmin, trialInfo, verifyOtp } from './_lib/whatsappOtp.js';
// Ek hi function (Vercel Hobby 12-function limit): action send ya verify
export default async function handler(req, res) {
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
