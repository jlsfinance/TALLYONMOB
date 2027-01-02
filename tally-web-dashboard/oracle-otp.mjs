import {oracleSite} from './api/_lib/oracleSite.js';
const origin=oracleSite();
import {sendWithPool} from './api/_lib/oracleSender.js';
import {roleAction} from './api/_lib/roleAction.js';
import {createServer} from 'node:http';
import {handleWhatsAppOtp} from './api/_lib/whatsappOtp.js';

// This service is reachable only through the Oracle Access gateway.
export function otpServer(handle = handleWhatsAppOtp) {
  return createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', 'application/json');
    res.status = code => { res.statusCode = code; return res; };
    const start = performance.now();
    res.json = data => {
      const ms = Math.round(performance.now() - start);
      res.setHeader('Server-Timing', 'otp;dur=' + ms);
      if (['send','verify'].includes(req.body?.action))
        console.info('otp-duration', req.body.action, res.statusCode, ms);
      res.end(JSON.stringify(data));
    };
    const fail = code => res.status(code).json({ok:false,error:'WhatsApp OTP unavailable. Use email.'});
    if (req.url !== '/api/whatsapp-otp') return fail(404);
    if (req.method !== 'POST') return fail(405);
    if (req.headers.origin && req.headers.origin !== origin) return fail(403);
    if (req.headers['content-type']?.split(';')[0] !== 'application/json') return fail(415);
    try {
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 4096) return fail(413);
        chunks.push(chunk);
      }
      req.body = JSON.parse(Buffer.concat(chunks).toString());
      if (req.body?.action === 'platform-role') return await roleAction(req,res);
      const action = req.body?.action;
      const linking = ['status','link-email-send','link-email-verify'].includes(action);
      if (!linking && !['send','verify'].includes(action)) return fail(400);
      // A malformed or expired session must never become an anonymous sign-in.
      const auth = req.headersDistinct.authorization ?? [];
      if (linking || auth.length) {
        if (auth.length !== 1 || !/^Bearer [^,\s]+$/.test(auth[0])) return fail(401);
      }
      await handle(req,res,{fetchImpl:sendWithPool});
    } catch { if (!res.headersSent) fail(400); }
  });
}

if (process.argv[1] && import.meta.url === (await import('node:url')).pathToFileURL(process.argv[1]).href) {
  const {SUPABASE_URL, WHATSAPP_OTP_API_URL, WHATSAPP_OTP_API_KEY, SUPABASE_SERVICE_ROLE_KEY} = process.env;
  if (!/^http:\/\/(kong|supabase-kong):8000$/.test(SUPABASE_URL) ||
      !WHATSAPP_OTP_API_KEY || !SUPABASE_SERVICE_ROLE_KEY ||
      new URL(WHATSAPP_OTP_API_URL).protocol !== 'https:') throw Error('Oracle OTP configuration incomplete');
  otpServer().listen(8787, '0.0.0.0');
}
