const express = require('express');
const { rateLimit } = require('express-rate-limit');
const router = express.Router();
const mailService = require('../services/mailService');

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

const limitContact = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 5,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { error: 'Too many contact requests. Try again later.' },
});

router.post('/', limitContact, async (req, res) => {
    const input = parseContact(req.body);
    if (!input) return res.status(400).json({ error: 'Enter a valid name, email, subject and message.' });

    try {
        await mailService.sendContactMail(input);
        res.status(200).json({ message: 'Success! Your message has been sent.' });
    } catch (error) {
        console.error('Contact mail failed:', error.code || error.name);
        res.status(500).json({ error: 'Failed to send message. Please try again later.' });
    }
});

module.exports = router;
