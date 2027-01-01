import { createHmac } from 'node:crypto';
import nodemailer from 'nodemailer';
import { createClient } from '@supabase/supabase-js';
import { waitUntil } from '@vercel/functions';
import { getClientIp, enforceRateLimit } from './auth.js';
import { verifiedEmail } from './accountIdentity.js';

import {oracleSite} from './oracleSite.js';
const site = process.env.ORACLE_RECOVERY === '1' ? oracleSite() : 'https://tallyonmob.com';
const callback = site + '/auth/reset-password';

// Only Supabase generates and verifies recovery codes. Never return admin
// responses (including links, hashes or account details) to the caller.
async function deliver(client, email, transport, sender) {
    try {
        const {data, error} = await client.auth.admin.generateLink({
            type:'recovery', email, options:{redirectTo:callback}
        });
        if (error || !verifiedEmail(data?.user) || data.user.email.toLowerCase() !== email) return;
        const code = data.properties?.email_otp;
        if (!/^[0-9]{6,10}$/.test(code || '')) return;
        await transport.sendMail({
            from:{name:'Syncora',address:sender},
            to:{address:data.user.email,name:''},
            replyTo:'support@tallyonmob.com',
            subject:'Your Syncora password reset code',
            text:'Enter this one-time code on the Syncora reset screen:\n\n'+code+
                '\n\nNever share this code. If you did not request a reset, ignore this email.\nSyncora Support · support@tallyonmob.com',
            html:'<div style="font:16px/1.5 Arial;color:#152849"><h2>Reset your Syncora password</h2>'+
                '<p>Enter this code on the screen where you requested it.</p>'+
                '<strong style="font-size:30px;letter-spacing:5px">'+code+'</strong>'+
                '<p>Never share this code. If you did not request a reset, ignore this email.</p>'+
                '<p>Syncora Support · support@tallyonmob.com</p></div>'
        });
    } catch { console.warn('Recovery email delivery failed'); }
}

export function recoveryHandler({env = process.env, defer = waitUntil, mail = nodemailer.createTransport,
    connect = (url,key) => createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}})} = {}) {
    return async function handler(req,res) {
        res.setHeader('Cache-Control','private, no-store');
        const origin = req.headers.origin;
        if (origin === 'https://localhost') {
            res.setHeader('Access-Control-Allow-Origin',origin);
            res.setHeader('Vary','Origin');
            if (req.method === 'OPTIONS') {
                res.setHeader('Access-Control-Allow-Headers','Content-Type');
                res.setHeader('Access-Control-Allow-Methods','POST, OPTIONS');
                return res.status(204).end();
            }
        } else if (origin !== site && origin !== 'https://' + req.headers.host) return res.status(403).end();
        if (req.method !== 'POST') return res.status(405).end();
        if (req.headers['content-type']?.split(';')[0] !== 'application/json') return res.status(415).end();
        const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
        if (email.length > 254 || !/^[a-z0-9._%+'-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(email))
            return res.status(400).end();
        const url = env.SUPABASE_URL || env.VITE_SUPABASE_URL;
        const key = env.SUPABASE_SERVICE_ROLE_KEY;
        if (!url || !key) return res.status(503).end();
        const fingerprint = value => createHmac('sha256', key).update('recovery:'+value).digest('hex');
        const recipient = fingerprint('email:'+email);
        if (!enforceRateLimit(req,res,{bucket:'reset-ip',limit:10}) ||
            !enforceRateLimit(req,res,{bucket:'reset-email',subject:recipient,limit:1,windowMs:60000})) return;
        try {
            const client = connect(url.trim(),key.trim());
            const {data,error} = await client.rpc('syncora_recovery_budget',{
                p_ip:fingerprint('ip:'+getClientIp(req)),p_recipient:recipient
            });
            if (error || !Number.isInteger(data) || data < 0) return res.status(503).end();
            if (data > 0) {
                res.setHeader('Retry-After',String(data));
                return res.status(429).end();
            }
            // Choose the channel before responding. Never switch from code to
            // link in the background after the device has displayed a code field.
            if (!env.SUPABASE_RECOVERY_TEMPLATE && env.MAIL_USER && env.MAIL_PASS) {
                const transport = mail({host:'smtp.gmail.com',port:587,secure:false,requireTLS:true,
                    auth:{user:env.MAIL_USER.trim(),pass:env.MAIL_PASS.replace(/\s/g,'')},
                    connectionTimeout:4000,greetingTimeout:4000,socketTimeout:5000});
                const ready = await transport.verify().then(() => true, () => false);
                if (ready) {
                    defer(deliver(client,email,transport,env.MAIL_USER.trim()));
                    return res.status(202).json({accepted:true,delivery:'code'});
                }
            }

            const {error:resetError} = await client.auth.resetPasswordForEmail(email, {redirectTo:callback});
            if (resetError?.status === 429) return res.status(429).end();
            if (resetError && resetError.code !== 'user_not_found') return res.status(502).end();
            const delivery = env.SUPABASE_RECOVERY_TEMPLATE === 'code' ? 'code' : 'link';
            return res.status(202).json({accepted:true,delivery});
        } catch { return res.status(503).end(); }
    };
}
export default recoveryHandler();
