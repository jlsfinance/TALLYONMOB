import { missingEnv, resolveAccount, sessionTokenFor, supabaseAdmin, trialInfo, verifyOtp } from './_lib.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'POST only' });
  if (missingEnv().length) {
    return res.status(503).json({ ok: false, error: 'WhatsApp login abhi taiyaar ho raha hai, email se login karein' });
  }
  try {
    const admin = supabaseAdmin();
    const v = await verifyOtp(req.body?.phone, req.body?.otp, { admin });
    if (!v.ok) return res.status(400).json({ ok: false, error: v.error });

    // Logged-in email user adding their number: link, don't create/login.
    let linkUserId = null;
    const auth = req.headers.authorization || '';
    if (auth.startsWith('Bearer ')) {
      const { data } = await admin.auth.getUser(auth.slice(7));
      linkUserId = data?.user?.id || null;
    }

    const account = await resolveAccount(v.phone, { admin, linkUserId });
    if (account.linked) return res.json({ ok: true, linked: true });

    const tokenHash = await sessionTokenFor(admin, account.userId);
    const trial = account.isNew ? await trialInfo(admin, account.userId) : null;
    return res.json({ ok: true, token_hash: tokenHash, is_new: account.isNew, trial });
  } catch (e) {
    return res.status(400).json({ ok: false, error: e.message });
  }
}
