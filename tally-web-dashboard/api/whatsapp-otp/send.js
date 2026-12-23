import { missingEnv, sendOtp, supabaseAdmin } from './_lib.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'POST only' });
  if (missingEnv().length) {
    return res.status(503).json({ ok: false, error: 'WhatsApp login abhi taiyaar ho raha hai, email se login karein' });
  }
  try {
    const r = await sendOtp(req.body?.phone, { admin: supabaseAdmin() });
    return res.json({ ok: true, sent: true, phone: r.phone });
  } catch (e) {
    return res.status(400).json({ ok: false, error: e.message });
  }
}
