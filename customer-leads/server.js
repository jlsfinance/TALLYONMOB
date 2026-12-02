const express = require('express');
const { createHash, randomUUID, timingSafeEqual } = require('node:crypto');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3502;

// Paths
const LEGACY_FILE = path.join(__dirname, 'leads.json');
const LEADS_FILE = process.env.LEADS_DATA_FILE || path.join(__dirname, '.data', 'leads.json');
const WHATSAPP_BOT_WEBHOOK = process.env.WHATSAPP_WEBHOOK_URL || 'http://127.0.0.1:3503/webhook/lead';

// Middleware
app.use(express.json({ limit: '16kb' }));

// ─── Helper: Read/Write leads ─────────────────────────────────────────────

function readLeads() {
    const source = (process.env.LEADS_DATA_FILE || fs.existsSync(LEADS_FILE)) ? LEADS_FILE : LEGACY_FILE;
    if (!fs.existsSync(source)) return [];
    const data = JSON.parse(fs.readFileSync(source, 'utf8'));
    if (!Array.isArray(data)) throw new Error('Lead data is invalid');
    return data;
}

function writeLeads(leads) {
    fs.mkdirSync(path.dirname(LEADS_FILE), { recursive: true, mode: 0o700 });
    const temporaryFile = LEADS_FILE + '.' + randomUUID() + '.tmp';
    fs.writeFileSync(temporaryFile, JSON.stringify(leads, null, 2), { encoding: 'utf8', mode: 0o600 });
    try {
        fs.renameSync(temporaryFile, LEADS_FILE);
    } finally {
        if (fs.existsSync(temporaryFile)) fs.unlinkSync(temporaryFile);
    }
}

function requireLeadAdmin(req, res, next) {
    const secret = process.env.LEADS_ADMIN_TOKEN;
    if (!secret || secret.length < 32) return res.status(503).json({ error: 'Lead administration unavailable' });
    const token = /^Bearer (\S+)$/i.exec(req.get('authorization') || '')?.[1];
    const hash = value => createHash('sha256').update(value).digest();
    if (!token || !timingSafeEqual(hash(token), hash(secret))) {
        return res.status(401).json({ error: 'Unauthorized' });
    }
    res.set('Cache-Control', 'no-store');
    return next();
}

// ─── Serve index.html on root ──────────────────────────────────────────────

app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'index.html'));
});

// ─── POST /api/lead — Accept lead submissions ─────────────────────────────

app.post('/api/lead', async (req, res) => {
    const { name: rawName, phone, amount: submittedAmount, city: rawCity } = req.body || {};
    const name = typeof rawName === 'string' ? rawName.trim() : '';
    const city = typeof rawCity === 'string' ? rawCity.trim() : '';
    const amount = typeof submittedAmount === 'string' && /^\d+$/.test(submittedAmount.trim())
        ? Number(submittedAmount) : submittedAmount;

    if (!name || name.length > 120 || !city || city.length > 120 ||
        typeof phone !== 'string' || !/^[0-9]{10}$/.test(phone) ||
        !Number.isSafeInteger(amount) || amount <= 0) {
        return res.status(400).json({ success: false, message: 'Enter a name, 10-digit phone, city and a positive whole-rupee amount.' });
    }

    const lead = {
        id: randomUUID(),
        name,
        phone,
        amount,
        city,
        source: 'landing-page',
        createdAt: new Date().toISOString()
    };

    // Save to leads.json
    try {
        const leads = readLeads();
        leads.push(lead);
        writeLeads(leads);
        console.log("[LEAD] New lead saved");
    } catch (err) {
        console.error('[LEAD] Failed to save lead:', err.message);
        return res.status(500).json({
            success: false,
            message: 'Failed to save lead. Please try again.'
        });
    }

    // Send WhatsApp notification (if webhook URL is configured)
    if (WHATSAPP_BOT_WEBHOOK) {
        try {
            const notificationPayload = {
                type: 'lead_notification',
                lead: {
                    name,
                    phone,
                    amount: `₹${Number(amount).toLocaleString()}`,
                    city
                },
                message: `🔔 *New Loan Lead!*\n\n👤 *Name:* ${name}\n📞 *Phone:* ${phone}\n💰 *Amount:* ₹${Number(amount).toLocaleString()}\n🏙️ *City:* ${city}\n🕐 *Time:* ${new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}`
            };

            const webhookRes = await fetch(WHATSAPP_BOT_WEBHOOK, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(notificationPayload),
                signal: AbortSignal.timeout(5000)
            });

            if (webhookRes.ok) {
                console.log('[WA] WhatsApp notification sent successfully');
            } else {
                console.warn(`[WA] WhatsApp webhook responded with status ${webhookRes.status}`);
            }
        } catch (err) {
            // Don't break the request if webhook fails — just log it
            console.warn('[WA] Failed to send WhatsApp notification:', err.message);
        }
    }

    // Return success
    return res.status(201).json({
        success: true,
        message: 'Lead submitted successfully! We will contact you shortly.',
        lead: {
            id: lead.id,
            name: lead.name,
            amount: lead.amount,
            createdAt: lead.createdAt
        }
    });
});

// ─── GET /api/leads — List all leads (admin) ──────────────────────────────

app.get('/api/leads', requireLeadAdmin, (req, res) => {
    const leads = readLeads();
    return res.json({
        success: true,
        count: leads.length,
        leads: leads.slice(-50).reverse() // Latest 50
    });
});

// ─── GET /api/stats — Lead statistics ────────────────────────────────────

app.get('/api/stats', requireLeadAdmin, (req, res) => {
    const leads = readLeads();
    const total = leads.length;
    const today = new Date().toISOString().slice(0, 10);
    const todayCount = leads.filter(l => l.createdAt && l.createdAt.startsWith(today)).length;

    // Amount ranges
    const amountRanges = {
        small: leads.filter(l => Number(l.amount) > 0 && Number(l.amount) <= 25000).length,
        medium: leads.filter(l => Number(l.amount) > 25000 && Number(l.amount) <= 100000).length,
        large: leads.filter(l => Number(l.amount) > 100000).length
    };

    return res.json({
        success: true,
        total,
        today: todayCount,
        amountRanges
    });
});

// ─── Start Server ─────────────────────────────────────────────────────────

if (require.main === module) app.listen(PORT, () => {
    console.log(`
╔══════════════════════════════════════════════╗
║     JLS Finance — Lead Capture Server        ║
╠══════════════════════════════════════════════╣
║  URL:     http://localhost:${PORT}              ║
║  API:     http://localhost:${PORT}/api/lead    ║
║  Leads:   http://localhost:${PORT}/api/leads   ║
║  Stats:   http://localhost:${PORT}/api/stats   ║
║  Data:    ${LEADS_FILE.replace(/\\/g, '/')}   ║
║                                              ║
║  WhatsApp: ${WHATSAPP_BOT_WEBHOOK ? '✓ Connected' : '✗ Not configured'}        ║
╚══════════════════════════════════════════════╝
    `);
});

module.exports = app;
