import nodemailer from 'nodemailer';
import { isIP } from 'node:net';
import { handleWhatsAppOtp } from './_lib/whatsappOtp.js';

const WINDOW_MS = 15 * 60 * 1000;
const PER_IP_LIMIT = 5;
const INSTANCE_LIMIT = 100;
const counts = new Map();
let windowStarted = Date.now();
let total = 0;

function parseContact(body) {
    if (!body || typeof body !== 'object') return null;
    const { name, email, subject = '', message } = body;
    if (![name, email, subject, message].every(value => typeof value === 'string')) return null;
    if ([name, email, subject].some(value => /[\r\n\x00-\x1f\x7f]/.test(value))) return null;

    const input = { name: name.trim(), email: email.trim(), subject: subject.trim(), message: message.trim() };
    if (!input.name || input.name.length > 120 || input.email.length > 254 ||
        !/^[^\s@<>,;:"()\\]+@(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z0-9-]{2,63}$/i.test(input.email) ||
        input.subject.length > 160 || !input.message || input.message.length > 5000) return null;
    return input;
}

function allowRequest(req) {
    const now = Date.now();
    if (now - windowStarted >= WINDOW_MS) {
        counts.clear();
        windowStarted = now;
        total = 0;
    }
    const forwarded = process.env.VERCEL === '1' ? req.headers?.['x-vercel-forwarded-for'] : null;
    const ip = typeof forwarded === 'string' && isIP(forwarded) ? forwarded : (req.socket?.remoteAddress || 'unknown');
    const count = counts.get(ip) || 0;
    if (count >= PER_IP_LIMIT || total >= INSTANCE_LIMIT) return false;
    counts.set(ip, count + 1);
    total++;
    return true;
}

export default async function handler(req, res) {
    if (req.query?.flow === 'whatsapp-otp') return handleWhatsAppOtp(req, res);
    if (req.method !== 'POST') {
        res.setHeader('Allow', 'POST');
        return res.status(405).json({ error: 'Method Not Allowed' });
    }

    if (!allowRequest(req)) {
        res.setHeader('Retry-After', Math.max(1, Math.ceil((windowStarted + WINDOW_MS - Date.now()) / 1000)));
        return res.status(429).json({ error: 'Too many contact requests. Try again later.' });
    }

    const input = parseContact(req.body);
    if (!input) return res.status(400).json({ error: 'Enter a valid name, email, subject and message.' });

    const mailbox = process.env.MAIL_USER;
    const password = process.env.MAIL_PASS;
    if (!mailbox || !password) return res.status(503).json({ error: 'Contact email unavailable' });

    const { name, email, subject, message } = input;
    try {
        const transporter = nodemailer.createTransport({
            service: 'gmail',
            auth: { user: mailbox, pass: password },
        });
        await transporter.sendMail({
            from: mailbox,
            to: mailbox,
            replyTo: { address: email },
            subject: 'TallyLink Contact: ' + (subject || 'New Message') + ' from ' + name,
            text: ['Name: ' + name, 'Email: ' + email, 'Subject: ' + subject, '', message].join('\n'),
        });
        return res.status(200).json({ message: 'Email sent successfully' });
    } catch (error) {
        console.error('Contact mail failed:', error.code || error.name);
        return res.status(500).json({ error: 'Failed to send email' });
    }
}
