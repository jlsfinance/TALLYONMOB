const { createHash, timingSafeEqual } = require('node:crypto');
const express = require('express');
const router = express.Router();
const telegramService = require('../services/telegramService');

// Webhook endpoint for Telegram
router.post('/webhook', async (req, res) => {
    const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
    const supplied = req.get('x-telegram-bot-api-secret-token');
    if (!secret) return res.status(503).json({ error: 'Telegram webhook unavailable' });
    const hash = value => createHash('sha256').update(value).digest();
    if (!supplied || !timingSafeEqual(hash(supplied), hash(secret))) {
        return res.status(401).json({ error: 'Unauthorized' });
    }
    try {
        const { message, callback_query } = req.body;
        if (message) {
            await telegramService.handleMessage(message);
        } else if (callback_query) {
            await telegramService.handleCallbackQuery(callback_query);
        }
        res.status(200).send('OK');
    } catch (error) {
        console.error('Telegram Webhook Error:', error);
        res.status(200).send('OK'); // Always return 200 to Telegram
    }
});

module.exports = router;
