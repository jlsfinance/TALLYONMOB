const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
require('dotenv').config();
const { authenticate } = require('./middleware/auth');

const app = express();
const PORT = process.env.PORT || 5000;

const allowedOrigins = new Set([
    'https://tallyonmob.com',
    'https://tallyonmob.vercel.app', // Keep existing app sessions working during migration.
    ...(process.env.NODE_ENV !== 'production' ? ['http://localhost:5173', 'http://127.0.0.1:5173'] : []),
    ...[process.env.FRONTEND_URL, ...(process.env.CORS_ALLOWED_ORIGINS || process.env.ALLOWED_ORIGINS || '').split(',')]
        .filter(Boolean).map(origin => origin.trim().replace(/\/$/, '')),
]);
app.use(helmet());
app.use(cors({
    origin: (origin, callback) => callback(null, !origin || allowedOrigins.has(origin)),
}));
const webhooks = /^\/api\/v1\/(payments|subscriptions)\/webhook\/?$/i;
app.post('/api/v1/subscriptions/ampay-webhook-:mode', express.raw({type:()=>true,limit:'64kb',inflate:false}));
const parseJson = express.json({
    limit: '128kb',
    verify: (req, _res, buffer) => {
        if (webhooks.test(req.path)) req.rawBody = buffer;
    },
});
const parseBatchJson = express.json({ limit: '5mb' });
app.use((req, res, next) => {
    if (Buffer.isBuffer(req.body)) return next();
    const largePayload = (req.method === 'POST' &&
        /^\/api\/v1\/(sync(?:\/batch|\/sync\/with-items)?|backup\/restore\/[^/]+)\/?$/i.test(req.path));
    return (largePayload ? parseBatchJson : parseJson)(req, res, next);
});
app.use(morgan(':method :status :response-time ms'));

// Import Routes
const syncRoutes = require('./routes/syncRoutes');
const dataRoutes = require('./routes/dataRoutes');
const telegramRoutes = require('./routes/telegramRoutes');
const contactRoutes = require('./routes/contactRoutes');
const reminderRoutes = require('./routes/reminderRoutes');
const aiRoutes = require('./routes/aiRoutes');
const paymentRoutes = require('./routes/paymentRoutes');
const teamRoutes = require('./routes/teamRoutes');
const backupRoutes = require('./routes/backupRoutes');
const notificationRoutes = require('./routes/notificationRoutes');
const recurringRoutes = require('./routes/recurring');
const portalRoutes = require('./routes/portal');
const reportRoutes = require('./routes/reports');
const identityRoutes = require('./routes/identityRoutes');

// Use Routes
app.use('/api/v1/sync', syncRoutes);
app.use('/api/v1/data', authenticate, dataRoutes);
app.use('/api/v1/telegram', telegramRoutes);
app.use('/api/v1/contact', contactRoutes);
app.use('/api/v1/reminders', authenticate, reminderRoutes);
app.use('/api/v1/ai', authenticate, aiRoutes);
app.use('/api/v1/payments', paymentRoutes);
app.use('/api/v1/subscriptions', require('./routes/subscriptionRoutes').subscriptionRoutes);
app.use('/api/v1/team', teamRoutes);
app.use('/api/v1/backup', authenticate, backupRoutes);
app.use('/api/v1/notifications', authenticate, notificationRoutes);
app.use('/api/v1/recurring', authenticate, recurringRoutes);
app.use('/api/v1/portal', authenticate, portalRoutes);
app.use('/api/v1/reports', authenticate, reportRoutes);
app.use('/api/v1/companies', identityRoutes);

// Health Check
app.get('/', (req, res) => {
    res.send({ status: 'Online', service: 'Tally Sync Backend' });
});

app.use((error, _req, res, next) => {
    if (res.headersSent) return next(error);
    if (error.type === 'entity.too.large') return res.status(413).json({ error: 'Request body too large' });
    if (error.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON' });
    console.error('Request failed:', error.code || error.name);
    return res.status(500).json({ error: 'Request failed' });
});

if (require.main === module) app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
    console.log(`Endpoints:`);
    console.log(`- POST /api/v1/sync (Sync Tally Data)`);
    console.log(`- GET  /api/v1/data (Web Dashboard)`);

});

module.exports = app;
