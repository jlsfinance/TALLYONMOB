import makeWASocket, {
    Browsers,
    areJidsSameUser,
    BufferJSON,
    DEFAULT_CONNECTION_CONFIG,
    DisconnectReason,
    fetchLatestBaileysVersion,
    initAuthCreds,
    isJidBroadcast,
    isJidGroup,
    isJidNewsletter,
    isJidStatusBroadcast,
    isLidUser,
    jidDecode,
    jidNormalizedUser,
    makeCacheableSignalKeyStore,
    proto,
} from '@whiskeysockets/baileys';
import express from 'express';
import fs from 'fs';
import path from 'path';
import pino from 'pino';
import QRCode from 'qrcode';
import qrcodeTerminal from 'qrcode-terminal';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Prevent broken stdout/stderr pipes when launched headless from GUI apps (fixes EPIPE: broken pipe, write)
process.stdout?.on?.('error', () => {});
process.stderr?.on?.('error', () => {});

const localTmpDir = process.env.WHATSAPP_TMP_DIR
    || (process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Syncora', 'whatsapp-tmp') : path.join(__dirname, '.tmp'));
const logFilePath = process.env.WHATSAPP_LOG_FILE
    || (process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Syncora', 'whatsapp-notifier.log') : path.join(__dirname, 'whatsapp-notifier.log'));

try {
    fs.mkdirSync(localTmpDir, { recursive: true });
    fs.mkdirSync(path.dirname(logFilePath), { recursive: true });
} catch {
    // Non-fatal
}

function writeLog(level, message) {
    const line = `[${new Date().toISOString()}] [${level}] ${message}`;
    try {
        try {
            if (fs.existsSync(logFilePath) && fs.statSync(logFilePath).size > 1024 * 1024) {
                fs.writeFileSync(logFilePath, '');
            }
        } catch { }
        fs.appendFileSync(logFilePath, line + '\n');
    } catch { }

    try {
        const stream = level === 'ERROR' ? process.stderr : process.stdout;
        if (stream && !stream.destroyed && stream.writable) {
            stream.write(line + '\n');
        }
    } catch { }
}

function loadEnvFile(filePath) {
    const vars = {};
    if (!fs.existsSync(filePath)) return vars;
    try {
        const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
        for (const raw of lines) {
            const line = raw.trim();
            if (!line || line.startsWith('#')) continue;
            const idx = line.indexOf('=');
            if (idx <= 0) continue;
            const k = line.slice(0, idx).trim();
            let v = line.slice(idx + 1).trim();
            if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
                v = v.slice(1, -1);
            }
            if (k && !(k in vars)) vars[k] = v;
        }
    } catch {
        // Ignore unreadable .env
    }
    return vars;
}

const localEnv = loadEnvFile(path.join(__dirname, '.env'));
const backendEnv = loadEnvFile(path.resolve(__dirname, '../../tally-sync-backend/.env'));
const SUPABASE_URL = (process.env.SUPABASE_URL || localEnv.SUPABASE_URL || backendEnv.SUPABASE_URL || '').replace(/\/+$/, '');
const SUPABASE_SERVICE_ROLE_KEY =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    localEnv.SUPABASE_SERVICE_ROLE_KEY ||
    backendEnv.SUPABASE_SERVICE_ROLE_KEY ||
    '';
const PORT = Number(process.env.WHATSAPP_NOTIFIER_PORT || 3001);

// Store Baileys auth state in %LOCALAPPDATA%\Syncora\whatsapp-baileys-auth so app upgrades never wipe QR login.
const localAuthFallback = path.join(__dirname, '.baileys_auth');
const appDataAuthDir = process.env.LOCALAPPDATA
    ? path.join(process.env.LOCALAPPDATA, 'Syncora', 'whatsapp-baileys-auth')
    : localAuthFallback;
const authDataPath =
    process.env.WHATSAPP_AUTH_DIR ||
    (fs.existsSync(appDataAuthDir) || !fs.existsSync(localAuthFallback)
        ? appDataAuthDir
        : localAuthFallback);

try {
    fs.mkdirSync(authDataPath, { recursive: true });
} catch {
    // Non-fatal
}

const silentLogger = pino({ level: 'silent' });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// ============================================================================
// Crash-safe atomic multi-file auth store for Windows
// ============================================================================
function fixFileName(file) {
    return file?.replace(/\//g, '__')?.replace(/:/g, '-');
}

async function renameWithRetry(src, dest) {
    let lastErr = null;
    for (let attempt = 0; attempt < 6; attempt++) {
        try {
            await fs.promises.rename(src, dest);
            return;
        } catch (err) {
            lastErr = err;
            if (!/EBUSY|EPERM|EACCES/i.test(err?.code || err?.message || '')) {
                throw err;
            }
            await sleep(30 * (attempt + 1));
        }
    }
    throw lastErr;
}

async function atomicWriteJsonFile(filePath, data) {
    const tmpPath = `${filePath}.tmp.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 7)}`;
    const payload = JSON.stringify(data, BufferJSON.replacer);
    let handle = null;
    try {
        handle = await fs.promises.open(tmpPath, 'w');
        await handle.writeFile(payload, 'utf8');
        try {
            await handle.sync();
        } catch {
            // Some virtual filesystems do not support fsync
        }
        await handle.close();
        handle = null;
        await renameWithRetry(tmpPath, filePath);
    } catch (err) {
        if (handle) {
            try { await handle.close(); } catch { }
        }
        try { await fs.promises.unlink(tmpPath); } catch { }
        throw err;
    }
}

function cleanupOrphanAuthTempFiles(folder) {
    try {
        if (!fs.existsSync(folder)) return;
        for (const name of fs.readdirSync(folder)) {
            if (name.includes('.tmp.')) {
                try { fs.rmSync(path.join(folder, name), { force: true }); } catch { }
            }
        }
    } catch { }
}

async function createAtomicMultiFileAuthState(folder) {
    await fs.promises.mkdir(folder, { recursive: true });
    cleanupOrphanAuthTempFiles(folder);

    const writeQueues = new Map();
    const pendingAll = new Set();

    const enqueueFileOp = (filePath, fn) => {
        const prev = writeQueues.get(filePath) || Promise.resolve();
        const next = prev.catch(() => {}).then(fn);
        writeQueues.set(filePath, next);
        pendingAll.add(next);
        next.finally(() => {
            pendingAll.delete(next);
            if (writeQueues.get(filePath) === next) {
                writeQueues.delete(filePath);
            }
        });
        return next;
    };

    const writeData = (data, file) => {
        const filePath = path.join(folder, fixFileName(file));
        return enqueueFileOp(filePath, () => atomicWriteJsonFile(filePath, data));
    };

    const readData = async (file) => {
        const filePath = path.join(folder, fixFileName(file));
        const pending = writeQueues.get(filePath);
        if (pending) {
            try { await pending; } catch { }
        }
        try {
            const raw = await fs.promises.readFile(filePath, 'utf8');
            if (!raw || !raw.trim()) return null;
            return JSON.parse(raw, BufferJSON.reviver);
        } catch {
            return null;
        }
    };

    const removeData = (file) => {
        const filePath = path.join(folder, fixFileName(file));
        return enqueueFileOp(filePath, async () => {
            try {
                await fs.promises.unlink(filePath);
            } catch {
                // Ignore missing
            }
        });
    };

    let creds = await readData('creds.json');
    if (!creds || typeof creds !== 'object') {
        const backupCreds = await readData('creds.json.bak');
        if (backupCreds && typeof backupCreds === 'object' && backupCreds.noiseKey && backupCreds.signedIdentityKey) {
            writeLog('WARN', 'Recovered Baileys creds from creds.json.bak after incomplete creds.json');
            creds = backupCreds;
            await writeData(creds, 'creds.json');
        } else {
            creds = initAuthCreds();
        }
    }

    // Baileys sets me before the user confirms phone pairing.
    if (pendingPhonePair(creds)) creds = initAuthCreds();
    const saveCreds = async () => {
        if (pendingPhonePair(creds)) return;
        await writeData(creds, 'creds.json');
        if (creds?.me?.id) {
            await writeData(creds, 'creds.json.bak');
        }
    };

    const flushPendingWrites = async () => {
        let safety = 0;
        while (pendingAll.size > 0 && safety < 20) {
            safety++;
            await Promise.allSettled(Array.from(pendingAll));
        }
    };

    return {
        state: {
            creds,
            keys: {
                get: async (type, ids) => {
                    const data = {};
                    await Promise.all(
                        ids.map(async (id) => {
                            let value = await readData(`${type}-${id}.json`);
                            if (type === 'app-state-sync-key' && value) {
                                value = proto.Message.AppStateSyncKeyData.fromObject(value);
                            }
                            data[id] = value;
                        }),
                    );
                    return data;
                },
                set: async (data) => {
                    const tasks = [];
                    for (const category in data) {
                        for (const id in data[category]) {
                            const value = data[category][id];
                            const file = `${category}-${id}.json`;
                            tasks.push(value ? writeData(value, file) : removeData(file));
                        }
                    }
                    await Promise.all(tasks);
                },
            },
        },
        saveCreds,
        flushPendingWrites,
        hasLinkedCreds: () => Boolean(creds?.me?.id && !pendingPhonePair(creds)),
    };
}

function pendingPhonePair(creds) {
    return Boolean(creds?.pairingCode && !creds.registered && !creds.account);
}

function hasLinkedCredsOnDisk(folder) {
    for (const name of ['creds.json', 'creds.json.bak']) {
        try {
            const p = path.join(folder, name);
            if (!fs.existsSync(p)) continue;
            const raw = fs.readFileSync(p, 'utf8');
            if (!raw || !raw.trim()) continue;
            const parsed = JSON.parse(raw);
            if (parsed?.me?.id && !pendingPhonePair(parsed)) return true;
        } catch {
            // Try backup
        }
    }
    return false;
}

// ============================================================================
// Runtime State & Resiliency Guards
// ============================================================================
let isReady = false;
let lastQr = null;
let connectedPhone = null;
let lastError = null;
let isResetting = false;
let isShuttingDown = false;
let sock = null;
let authStore = null;
let connectionEpoch = 0;
let connectInFlight = null;
let reconnectTimer = null;
let reconnectAttempt = 0;
let consecutiveBadSession = 0;
let consecutiveReplaced = 0;
let qrCycleCount = 0;
let isQrPausedForIdle = false;
let lastQrViewAt = 0;
let cachedWaVersion = null;
const sentMessageIds = new Set();

process.on('unhandledRejection', (err) => {
    const msg = err?.message || String(err);
    writeLog('ERROR', `Unhandled rejection in whatsapp-notifier: ${msg}`);
    if (!/EBUSY|EPERM|EPIPE|Connection Closed|Timed Out/i.test(msg)) {
        lastError = msg;
    }
});

process.on('uncaughtException', (err) => {
    const msg = err?.message || String(err);
    writeLog('ERROR', `Uncaught exception in whatsapp-notifier: ${msg}`);
    if (/EBUSY|EPERM|EPIPE/i.test(msg)) return;
    lastError = msg;
});

function trackSent(msg) {
    const id = msg?.key?.id;
    if (!id) return;
    sentMessageIds.add(id);
    if (sentMessageIds.size > 500) {
        const first = sentMessageIds.values().next().value;
        sentMessageIds.delete(first);
    }
}

function normalizePhone(raw) {
    const digits = String(raw || '').replace(/\D+/g, '');
    if (digits.length === 10) return '91' + digits;
    if (digits.length < 10) return '';
    return digits;
}

function extractPhoneFromJid(jid) {
    if (!jid) return null;
    const decoded = jidDecode(jid);
    if (decoded?.user) return decoded.user;
    const raw = String(jid).split('@')[0].split(':')[0].replace(/\D+/g, '');
    return raw || null;
}

function extractMessageText(msg) {
    const content = msg?.message;
    if (!content) return '';
    const inner =
        content.ephemeralMessage?.message ||
        content.viewOnceMessage?.message ||
        content.viewOnceMessageV2?.message ||
        content;
    return (
        inner.conversation ||
        inner.extendedTextMessage?.text ||
        inner.imageMessage?.caption ||
        inner.videoMessage?.caption ||
        inner.documentMessage?.caption ||
        ''
    );
}

function isSelfChatMessage(msg, user) {
    if (!user) return false;
    const remoteJid = msg?.key?.remoteJid;
    const remoteJidAlt = msg?.key?.remoteJidAlt;
    const candidates = [remoteJid, remoteJidAlt].filter(Boolean);
    const ownJids = [user.id, user.lid].filter(Boolean);
    for (const candidate of candidates) {
        for (const own of ownJids) {
            try {
                if (areJidsSameUser(candidate, own)) return true;
            } catch { }
        }
    }
    return false;
}

async function resolveSenderDigits(msg, activeSock) {
    const remoteJid = msg?.key?.remoteJid;
    const remoteJidAlt = msg?.key?.remoteJidAlt;
    if (remoteJidAlt && !isLidUser(remoteJidAlt)) {
        const d = extractPhoneFromJid(remoteJidAlt);
        if (d) return d;
    }
    if (remoteJid && isLidUser(remoteJid)) {
        try {
            const pn = await activeSock?.signalRepository?.lidMapping?.getPNForLID?.(remoteJid);
            const d = extractPhoneFromJid(pn);
            if (d) return d;
        } catch { }
    }
    return extractPhoneFromJid(remoteJid) || '';
}

// ============================================================================
// Syncora WhatsApp Bot Commands (preserved identically)
// ============================================================================
function formatBotHelp() {
    return [
        '*Syncora WhatsApp Bot*',
        '',
        '/start - account aur sync status',
        '/status - last sync aur companies',
        '/link email license-key - WhatsApp link karna',
        '/help - ye message',
        '',
        'Sync start/finish aur voucher PDFs automatically yahan aayenge.',
    ].join('\n');
}

const UNLINKED_MSG = [
    'WhatsApp account link nahi hai.',
    '',
    'Notifications paane ke liye apna email aur license key bhejo:',
    '`/link you@email.com TOM-2026-XXXX-XXXX`',
    '',
    'License key PC app me (License / About screen) milegi.',
].join('\n');

async function supabaseRest(restPath, options = {}) {
    if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
        throw new Error('Supabase server config unavailable in whatsapp-notifier');
    }
    const resp = await fetch(`${SUPABASE_URL}/rest/v1/${restPath}`, {
        ...options,
        headers: {
            apikey: SUPABASE_SERVICE_ROLE_KEY,
            Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
            'Content-Type': 'application/json',
            ...(options.headers || {}),
        },
        signal: AbortSignal.timeout(10000),
    });
    const text = await resp.text();
    let json = null;
    try {
        json = text ? JSON.parse(text) : null;
    } catch {
        json = null;
    }
    return { ok: resp.ok, status: resp.status, data: json };
}

async function profileForPhone(digits) {
    const clean = normalizePhone(digits);
    if (!clean) return null;
    const short10 = clean.startsWith('91') && clean.length === 12 ? clean.slice(2) : clean;
    const { ok, data } = await supabaseRest(
        `user_profiles?or=(whatsapp_phone.eq.${encodeURIComponent(clean)},whatsapp_phone.eq.${encodeURIComponent(short10)})&select=id,full_name,email,whatsapp_phone&limit=1`
    );
    if (!ok || !Array.isArray(data) || data.length === 0) return null;
    return data[0];
}

async function statusMessageForPhone(digits) {
    const user = await profileForPhone(digits);
    if (!user) return UNLINKED_MSG;

    const { ok: compOk, data: companies } = await supabaseRest(
        `companies?or=(owner_id.eq.${user.id},user_id.eq.${user.id})&select=id,name,last_sync_at&order=name.asc`
    );
    const list = compOk && Array.isArray(companies) ? companies : [];
    const displayName = user.full_name || user.email || 'Syncora User';
    if (!list.length) {
        return [
            `*${displayName}*`,
            '',
            'Koi company sync nahi hui.',
            'PC par Syncora Connector kholo aur sync chalao.',
        ].join('\n');
    }

    const { ok: histOk, data: histRows } = await supabaseRest(
        `sync_history?owner_id=eq.${user.id}&select=status,sync_type,total_records,completed_at&order=completed_at.desc.nullslast&limit=1`
    );
    const h = histOk && Array.isArray(histRows) && histRows.length > 0 ? histRows[0] : null;
    const when = h?.completed_at
        ? new Date(h.completed_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })
        : '-';

    const rows = list.slice(0, 10).map((c) => {
        const t = c.last_sync_at
            ? new Date(c.last_sync_at).toLocaleString('en-IN', {
                timeZone: 'Asia/Kolkata',
                dateStyle: 'medium',
                timeStyle: 'short',
            })
            : 'kabhi nahi';
        return `- *${c.name}*: ${t}`;
    });

    return [
        '*Syncora Status*',
        '',
        displayName,
        `Companies: ${list.length}`,
        '',
        ...rows,
        '',
        `Last sync: ${h ? `${h.sync_type} / ${h.total_records} records / ${h.status}` : '-'}`,
        when,
        '',
        '_Sync start/finish aur voucher PDFs yahan aayenge._',
    ].join('\n');
}

async function linkPhoneCommand(digits, emailRaw, keyRaw) {
    const email = String(emailRaw || '').trim().toLowerCase();
    const key = String(keyRaw || '').trim().toUpperCase();
    const cleanPhone = normalizePhone(digits);
    if (!cleanPhone || !email.includes('@') || key.length < 8) {
        return 'Format: `/link you@email.com TOM-2026-XXXX-XXXX`';
    }

    const { ok: licOk, data: lics } = await supabaseRest(
        `user_licenses?email=eq.${encodeURIComponent(email)}&select=user_id,status,expires_at,license_key&order=created_at.desc&limit=1`
    );
    const row = licOk && Array.isArray(lics) && lics.length > 0 ? lics[0] : null;
    if (!row || String(row.license_key || '').trim().toUpperCase() !== key) {
        return 'Email ya license key match nahi hui.';
    }
    if (row.status !== 'active' || (row.expires_at && new Date(row.expires_at).getTime() < Date.now())) {
        return 'License active nahi hai. Renew karke dobara try karo.';
    }

    const existing = await profileForPhone(cleanPhone);
    if (existing && existing.id !== row.user_id) {
        return 'Ye WhatsApp number pehle se dusre account se linked hai.';
    }

    const { ok: updOk } = await supabaseRest(`user_profiles?id=eq.${row.user_id}`, {
        method: 'PATCH',
        body: JSON.stringify({ whatsapp_phone: cleanPhone }),
    });
    if (!updOk) {
        return 'Link nahi ho paya. Thodi der baad try karo.';
    }

    return '*Linked!* Ab `/status` bhejo.';
}

async function resolveChatJid(phone, ownerCopy) {
    const digits = normalizePhone(phone);
    if (!digits) throw new Error('Valid phone number with country code is required');
    if (ownerCopy && digits !== connectedPhone) throw new Error('Linked WhatsApp account changed');
    if (digits === connectedPhone) return { jid: digits + '@s.whatsapp.net', digits };
    const [contact] = (await sock.onWhatsApp(digits)) || [];
    if (!contact?.exists || !contact.jid) throw new Error('Party number could not be verified on WhatsApp');
    return { jid: contact.jid, digits };
}

// ============================================================================
// Baileys Connection & Self-Healing Reconnect State Machine
// ============================================================================
function clearReconnectTimer() {
    if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
    }
}

function disposeSocket(targetSock) {
    if (!targetSock) return;
    try {
        targetSock.ev?.removeAllListeners?.('creds.update');
        targetSock.ev?.removeAllListeners?.('connection.update');
        targetSock.ev?.removeAllListeners?.('messages.upsert');
    } catch { }
    try {
        targetSock.end(undefined);
    } catch { }
}

function scheduleReconnect(delayMs) {
    if (isShuttingDown || isResetting) return;
    clearReconnectTimer();
    reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        void connectWhatsApp(false);
    }, delayMs);
}

function formatFriendlyCloseError(statusCode, rawMsg) {
    if (statusCode === DisconnectReason.restartRequired) {
        return 'Restarting WhatsApp session...';
    }
    if (statusCode === DisconnectReason.badSession) {
        return 'Session validation issue — reconnecting...';
    }
    if (statusCode === DisconnectReason.connectionReplaced) {
        return 'Session opened elsewhere — retrying...';
    }
    if (/ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENETUNREACH|EHOSTUNREACH|WebSocket|Connection Terminated|Timed Out/i.test(rawMsg)) {
        return 'Waiting for internet / WhatsApp server — auto-reconnecting...';
    }
    return rawMsg ? `Reconnecting (${rawMsg})` : 'Reconnecting...';
}

async function resolveWaVersion() {
    if (cachedWaVersion) return cachedWaVersion;
    try {
        const res = await Promise.race([
            fetchLatestBaileysVersion(),
            sleep(5000).then(() => null),
        ]);
        if (res?.isLatest && Array.isArray(res.version)) {
            cachedWaVersion = res.version;
            writeLog('INFO', `Using latest Baileys WA Web version v${cachedWaVersion.join('.')}`);
            return cachedWaVersion;
        }
    } catch {
        // Offline at boot — fall back to bundled default version
    }
    return DEFAULT_CONNECTION_CONFIG.version;
}

async function connectWhatsApp(forceImmediate = false) {
    if (isShuttingDown || isResetting) return;
    if (forceImmediate) {
        clearReconnectTimer();
        isQrPausedForIdle = false;
        reconnectAttempt = 0;
    }
    if (connectInFlight) return connectInFlight;

    connectInFlight = (async () => {
        const myEpoch = ++connectionEpoch;
        const previousSock = sock;
        sock = null;
        disposeSocket(previousSock);

        try {
            if (pendingPhonePair(authStore?.state.creds)) authStore = null;
            if (!authStore) {
                authStore = await createAtomicMultiFileAuthState(authDataPath);
            }
            if (myEpoch !== connectionEpoch || isShuttingDown || isResetting) return;

            const version = await resolveWaVersion();
            if (myEpoch !== connectionEpoch || isShuttingDown || isResetting) return;

            const newSock = makeWASocket({
                version,
                auth: {
                    creds: authStore.state.creds,
                    keys: makeCacheableSignalKeyStore(authStore.state.keys, silentLogger),
                },
                logger: silentLogger,
                browser: Browsers.windows('Chrome'),
                syncFullHistory: false,
                markOnlineOnConnect: false,
                connectTimeoutMs: 60_000,
                defaultQueryTimeoutMs: 60_000,
                keepAliveIntervalMs: 25_000,
                emitOwnEvents: true,
            });
            sock = newSock;

            newSock.ev.on('creds.update', async () => {
                if (myEpoch !== connectionEpoch) return;
                try {
                    await authStore.saveCreds();
                } catch (err) {
                    writeLog('ERROR', `Failed saving WhatsApp creds: ${err?.message || err}`);
                }
            });

            newSock.ev.on('connection.update', async (update) => {
                if (myEpoch !== connectionEpoch || isShuttingDown) return;

                const { connection, lastDisconnect, qr } = update;

                if (qr) {
                    const isFirstQr = !lastQr;
                    isReady = false;
                    lastQr = qr;
                    lastError = null;
                    reconnectAttempt = 0;
                    consecutiveBadSession = 0;
                    consecutiveReplaced = 0;

                    if (isFirstQr) {
                        writeLog('INFO', `QR generated for WhatsApp linking (http://127.0.0.1:${PORT}/qr)`);
                    }
                    if (Boolean(process.stdout?.isTTY)) {
                        try {
                            qrcodeTerminal.generate(qr, { small: true });
                        } catch { }
                    }
                }

                if (connection === 'open') {
                    isReady = true;
                    lastQr = null;
                    lastError = null;
                    reconnectAttempt = 0;
                    consecutiveBadSession = 0;
                    consecutiveReplaced = 0;
                    qrCycleCount = 0;
                    isQrPausedForIdle = false;
                    connectedPhone = extractPhoneFromJid(newSock.user?.id || authStore.state.creds?.me?.id);
                    try {
                        await authStore.saveCreds();
                    } catch { }
                    writeLog('INFO', `WhatsApp client READY (phone: ${connectedPhone || 'unknown'})`);
                }

                if (connection === 'close') {
                    isReady = false;
                    connectedPhone = null;
                    if (sock === newSock) {
                        sock = null;
                    }
                    disposeSocket(newSock);

                    if (isShuttingDown || isResetting) return;

                    const statusCode = lastDisconnect?.error?.output?.statusCode ?? lastDisconnect?.error?.statusCode;
                    const rawMsg = lastDisconnect?.error?.message || String(lastDisconnect?.error || 'Connection closed');
                    const isLinked = authStore.hasLinkedCreds() || hasLinkedCredsOnDisk(authDataPath);

                    writeLog('WARN', `WhatsApp connection closed (code=${statusCode ?? 'none'}, linked=${isLinked}): ${rawMsg}`);

                    // 1. Expected restart right after QR scan (515)
                    if (statusCode === DisconnectReason.restartRequired) {
                        lastError = null;
                        reconnectAttempt = 0;
                        scheduleReconnect(500);
                        return;
                    }

                    // 2. Explicit remote logout / device unlinked (401)
                    if (statusCode === DisconnectReason.loggedOut) {
                        lastQr = null;
                        lastError = 'WhatsApp unlinked (logged out) — scan QR again';
                        writeLog('WARN', 'WhatsApp logged out (401). Clearing saved auth state for fresh QR.');
                        void resetSession();
                        return;
                    }

                    // 3. Corrupt / bad session (500): retry a few times before declaring failure
                    if (statusCode === DisconnectReason.badSession) {
                        consecutiveBadSession++;
                        if (consecutiveBadSession <= 3) {
                            lastError = 'Session check failed — retrying connection...';
                            scheduleReconnect(3000 * consecutiveBadSession);
                        } else {
                            lastError = 'Session could not be resumed (500). Open WhatsApp QR and click Reset Session.';
                        }
                        return;
                    }

                    // 4. Connection replaced (440): retry briefly for restart handoffs, avoid ping-pong loops
                    if (statusCode === DisconnectReason.connectionReplaced) {
                        consecutiveReplaced++;
                        if (consecutiveReplaced <= 2) {
                            lastError = 'Session replaced momentarily — reconnecting...';
                            scheduleReconnect(consecutiveReplaced === 1 ? 3000 : 10000);
                        } else {
                            lastError = 'WhatsApp Web session was opened elsewhere. Click Refresh to reconnect.';
                        }
                        return;
                    }

                    // 5. Unlinked QR timeout: avoid infinite idle reconnect spam if nobody is viewing /qr
                    if (!isLinked) {
                        qrCycleCount++;
                        const recentlyViewedQr = (Date.now() - lastQrViewAt) < 5 * 60 * 1000;
                        if (!recentlyViewedQr && qrCycleCount >= 2) {
                            lastQr = null;
                            lastError = null;
                            isQrPausedForIdle = true;
                            writeLog('INFO', 'Paused unlinked QR polling while idle; open /qr or click Refresh to resume.');
                            return;
                        }
                        lastError = null;
                        scheduleReconnect(2000);
                        return;
                    }

                    // 6. Linked session hit transient network / boot / sleep / server drop: NEVER wipe auth, backoff forever
                    reconnectAttempt++;
                    const backoffSchedule = [2000, 4000, 8000, 15000, 30000];
                    const delayMs = backoffSchedule[Math.min(reconnectAttempt - 1, backoffSchedule.length - 1)];
                    lastError = formatFriendlyCloseError(statusCode, rawMsg);
                    scheduleReconnect(delayMs);
                }
            });

            newSock.ev.on('messages.upsert', async (event) => {
                if (myEpoch !== connectionEpoch || isShuttingDown) return;
                if (event?.type !== 'notify' || !Array.isArray(event.messages)) return;

                for (const msg of event.messages) {
                    try {
                        if (!isReady || !msg?.message) continue;
                        const msgId = msg.key?.id;
                        if (msgId && sentMessageIds.has(msgId)) continue;

                        const remoteJid = msg.key?.remoteJid;
                        if (!remoteJid || isJidGroup(remoteJid) || isJidBroadcast(remoteJid) || isJidStatusBroadcast(remoteJid) || isJidNewsletter(remoteJid)) {
                            continue;
                        }
                        if (msg.key?.fromMe && !isSelfChatMessage(msg, newSock.user)) {
                            continue;
                        }

                        const text = String(extractMessageText(msg) || '').trim();
                        if (!text) continue;

                        const firstToken = text.split(/\s+/)[0].toLowerCase().replace(/^\//, '');
                        if (!['start', 'status', 'help', 'link'].includes(firstToken)) continue;

                        const senderDigits = await resolveSenderDigits(msg, newSock);
                        if (!senderDigits) continue;

                        let replyText = null;
                        if (firstToken === 'start') {
                            if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
                                replyText = `Namaste! Syncora WhatsApp bot active hai.\n\n${formatBotHelp()}`;
                            } else {
                                const user = await profileForPhone(senderDigits);
                                if (!user) {
                                    replyText = `Namaste! Main Syncora WhatsApp bot hoon.\n\n${UNLINKED_MSG}`;
                                } else {
                                    const statusReply = await statusMessageForPhone(senderDigits);
                                    replyText = `*${user.full_name || user.email}*\n\nWhatsApp linked hai. Sync notifications aur voucher PDFs yahan aayenge.\n\n${statusReply}`;
                                }
                            }
                        } else if (firstToken === 'status') {
                            replyText = SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY
                                ? await statusMessageForPhone(senderDigits)
                                : 'Status check ke liye Supabase env configure nahi hai.';
                        } else if (firstToken === 'help') {
                            replyText = formatBotHelp();
                        } else if (firstToken === 'link') {
                            const parts = text.split(/\s+/);
                            replyText = SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY
                                ? await linkPhoneCommand(senderDigits, parts[1], parts[2])
                                : 'Linking ke liye Supabase env configure nahi hai.';
                        }

                        if (replyText && isReady && sock === newSock) {
                            const replyTarget = remoteJid || jidNormalizedUser(msg.key?.remoteJidAlt || '');
                            const sent = await newSock.sendMessage(replyTarget, { text: replyText });
                            trackSent(sent);
                        }
                    } catch (err) {
                        writeLog('ERROR', `WhatsApp bot handler error: ${err?.message || err}`);
                    }
                }
            });
        } catch (err) {
            const msg = err?.message || String(err);
            writeLog('ERROR', `Failed to start Baileys socket: ${msg}`);
            if (!isShuttingDown && !isResetting) {
                reconnectAttempt++;
                const backoffSchedule = [2000, 4000, 8000, 15000, 30000];
                const delayMs = backoffSchedule[Math.min(reconnectAttempt - 1, backoffSchedule.length - 1)];
                lastError = formatFriendlyCloseError(undefined, msg);
                scheduleReconnect(delayMs);
            }
        } finally {
            connectInFlight = null;
        }
    })();

    return connectInFlight;
}

async function clearAuthDirectory() {
    if (authStore) {
        try { await authStore.flushPendingWrites(); } catch { }
        authStore = null;
    }
    for (let attempt = 0; attempt < 5; attempt++) {
        try {
            if (fs.existsSync(authDataPath)) {
                for (const entry of fs.readdirSync(authDataPath)) {
                    fs.rmSync(path.join(authDataPath, entry), { recursive: true, force: true, maxRetries: 4, retryDelay: 200 });
                }
            }
            break;
        } catch {
            await sleep(250);
        }
    }
    try {
        fs.mkdirSync(authDataPath, { recursive: true });
    } catch { }
}

async function resetSession() {
    if (isResetting || isShuttingDown) return;
    isResetting = true;
    clearReconnectTimer();
    try {
        isReady = false;
        lastQr = null;
        connectedPhone = null;
        lastError = null;
        reconnectAttempt = 0;
        consecutiveBadSession = 0;
        consecutiveReplaced = 0;
        qrCycleCount = 0;
        isQrPausedForIdle = false;
        connectionEpoch++;

        const active = sock;
        sock = null;
        if (active) {
            if (active.user) {
                try {
                    await Promise.race([active.logout(), sleep(2000)]);
                } catch { }
            }
            disposeSocket(active);
        }

        await clearAuthDirectory();
        lastQrViewAt = Date.now();
    } finally {
        isResetting = false;
    }
    void connectWhatsApp(true);
}

// ============================================================================
// HTTP API Server (127.0.0.1:3001)
// ============================================================================
const app = express();
app.use(express.json({ limit: '25mb' }));

app.get('/status', (_req, res) => {
    res.json({
        ready: isReady,
        hasQr: Boolean(lastQr),
        connectedPhone,
        error: lastError,
        engine: 'baileys',
        paused: isQrPausedForIdle,
    });
});

let nextPairAttempt = 0;
app.post('/pair-device', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const host = req.get('host');
    if (!['127.0.0.1', 'localhost'].some(h => host === h + ':' + PORT)
        || req.get('origin') !== 'http://' + host || !req.is('application/json'))
        return res.sendStatus(403);
    const input = String(req.body?.phone ?? '').trim().replace(/[ ()-]/g, '');
    const number = /^[6-9][0-9]{9}$/.test(input) ? '91' + input : input.replace(/^[+]/, '');
    if (!/^[1-9][0-9]{7,14}$/.test(number)) return res.sendStatus(400);
    const socket = sock;
    if (!socket || isReady || !lastQr || isResetting || isShuttingDown || socket.authState?.creds?.registered)
        return res.sendStatus(409);
    if (Date.now() < nextPairAttempt) return res.sendStatus(429);
    nextPairAttempt = Date.now() + 60000;
    lastQrViewAt = Date.now();
    try {
        writeLog('INFO', 'Phone linking requested');
        const code = await socket.requestPairingCode(number);
        if (sock !== socket || !/^[A-Z0-9]{8}$/i.test(code)) return res.sendStatus(503);
        writeLog('INFO', 'Phone linking code generated');
        res.json({code});
    } catch { res.sendStatus(503); }
});

app.get('/qr', async (_req, res) => {
    try {
        lastQrViewAt = Date.now();
        if (!isReady && !lastQr && !isResetting && !isShuttingDown && (!sock || isQrPausedForIdle)) {
            void connectWhatsApp(true);
        }

        let bodyHtml = '';
        if (isReady) {
            bodyHtml = `
                <div class="badge ok">Connected</div>
                <h1>WhatsApp Linked &amp; Ready</h1>
                <p>Connected number: <strong>+${connectedPhone || 'Linked'}</strong></p>
                <p class="muted">Ab Syncora Connector se sync start/complete/failed reports aur voucher PDFs isi WhatsApp par aayenge. Commands try karo: <code>/status</code>, <code>/help</code>.</p>
                <button class="btn" onclick="resetSession()">Disconnect / Switch Number</button>
            `;
        } else if (lastQr) {
            const dataUrl = await QRCode.toDataURL(lastQr, { width: 300, margin: 2 });
            bodyHtml = `
                <div class="badge wait">Scan QR Code</div>
                <h1>Link WhatsApp</h1>
                <details id="pair">
                  <summary style="cursor:pointer;color:#5eead4;font-weight:bold">Link with phone number</summary>
                  <p>Enter 10 digits for India or include your country code.</p>
                  <form id="pairForm">
                    <input aria-label="WhatsApp number" type="tel" placeholder="+91XXXXXXXXXX" required maxlength="22" style="padding:10px;border-radius:8px">
                    <button class="btn">Get 8-character code</button>
                  </form>
                  <p id="pairResult" role="status"></p>
                  <p>On your phone open Linked devices → Link a device → Link with phone number instead. Enter the code there. Do not share it.</p>
                </details>
                <p>Apne phone me <strong>WhatsApp &rarr; Linked Devices &rarr; Link a Device</strong> khol kar ye QR scan karo:</p>
                <img src="${dataUrl}" alt="WhatsApp QR Code" class="qr" />
                <p class="muted">Agar phone me <strong>"Can't link new devices"</strong> aaye: Linked Devices me purane unused devices (max 4 limit) log out karo, phir <strong>Reset Session / Fresh QR</strong> dabao.</p>
                <button class="btn" onclick="resetSession()">Reset Session / Fresh QR</button>
            `;
        } else {
            bodyHtml = `
                <div class="badge wait">${isResetting ? 'Resetting...' : lastError ? 'Reconnecting...' : 'Starting...'}</div>
                <h1>WhatsApp Connect Ho Raha Hai</h1>
                <p>QR code ya saved session load hone ka wait karo...</p>
                ${lastError ? `<p class="err">${String(lastError).replace(/</g, '&lt;')}</p>` : ''}
                <p class="muted">Page har 4 second me auto-refresh hota hai.</p>
                <div class="actions">
                  <button class="btn" onclick="retryConnection()">Retry Connection</button>
                  <button class="btn" onclick="resetSession()">Reset Session / Fresh QR</button>
                </div>
            `;
        }

        const refreshSeconds = isReady ? 20 : lastQr ? 12 : 4;
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.send(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />

  <title>Syncora WhatsApp QR</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: #0b1120; color: #e2e8f0; margin: 0; display: grid; place-items: center; min-height: 100vh; }
    .card { background: #111827; border: 1px solid #1f2937; border-radius: 16px; padding: 28px 32px; max-width: 440px; text-align: center; box-shadow: 0 20px 40px rgba(0,0,0,.45); }
    .badge { display: inline-block; padding: 4px 12px; border-radius: 999px; font-size: 12px; font-weight: 600; margin-bottom: 12px; }
    .ok { background: rgba(16,185,129,.15); color: #34d399; border: 1px solid rgba(16,185,129,.35); }
    .wait { background: rgba(245,158,11,.15); color: #fbbf24; border: 1px solid rgba(245,158,11,.35); }
    .qr { border-radius: 12px; background: #fff; padding: 8px; margin: 14px auto; display: block; }
    .muted { color: #94a3b8; font-size: 13px; line-height: 1.45; }
    .err { color: #f87171; font-size: 13px; }
    .actions { display: flex; gap: 8px; justify-content: center; flex-wrap: wrap; }
    .btn { margin-top: 12px; padding: 9px 16px; border-radius: 8px; border: 1px solid #334155; background: #1e293b; color: #e2e8f0; font-weight: 600; font-size: 13px; cursor: pointer; }
    .btn:hover { background: #334155; }
    code { background: #1e293b; padding: 2px 6px; border-radius: 4px; }
  </style>
</head>
<body>
  <div class="card">${bodyHtml}</div>
  <script>
    const pair = document.getElementById('pair');
    setInterval(async () => {
      if (!pair?.open) return location.reload();
      try {
        const status = await (await fetch('/status', {cache:'no-store'})).json();
        if (status.ready || status.isReady || !status.hasQr) location.reload();
      } catch {}
    }, ${refreshSeconds} * 1000);
    const form = document.getElementById('pairForm');
    let expiry;
    form?.addEventListener('submit', async event => {
      event.preventDefault();
      clearTimeout(expiry);
      const result = document.getElementById('pairResult');
      const button = form.querySelector('button');
      button.disabled = true;
      result.textContent = 'Requesting code…';
      try {
        const response = await fetch('/pair-device', {method:'POST', headers:{'Content-Type':'application/json'},
          body:JSON.stringify({phone:form.querySelector('input').value})});
        if (!response.ok) {
          result.textContent = response.status === 400 ? 'Include the country code and digits only.' :
            response.status === 429 ? 'Wait one minute before requesting another code.' : 'Reload QR and try again.';
          return;
        }
        const {code} = await response.json();
        result.textContent = code.slice(0,4) + ' – ' + code.slice(4);
        expiry = setTimeout(() => {result.textContent = 'Request a new code if needed.'}, 60000);
      } catch { result.textContent = 'Connection failed. Try again.'; }
      finally { button.disabled = false; }
    });
    async function resetSession() {
      const btns = document.querySelectorAll('.btn');
      btns.forEach(b => { b.disabled = true; });
      try { await fetch('/reset-session', { method: 'POST' }); } catch {}
      setTimeout(() => location.reload(), 1200);
    }
    async function retryConnection() {
      const btns = document.querySelectorAll('.btn');
      btns.forEach(b => { b.disabled = true; });
      try { await fetch('/reconnect', { method: 'POST' }); } catch {}
      setTimeout(() => location.reload(), 1000);
    }
  </script>
</body>
</html>`);
    } catch (err) {
        res.status(500).send(err?.message || 'QR render failed');
    }
});

app.get('/qr.png', async (_req, res) => {
    try {
        lastQrViewAt = Date.now();
        if (!lastQr) return res.status(404).end();
        const png = await QRCode.toBuffer(lastQr, { width: 320, margin: 2 });
        res.setHeader('Content-Type', 'image/png');
        res.setHeader('Cache-Control', 'no-store');
        return res.send(png);
    } catch (err) {
        return res.status(500).send(err?.message || 'QR image failed');
    }
});

app.post('/reset-session', (_req, res) => {
    void resetSession();
    res.json({ ok: true });
});

app.post('/reconnect', (_req, res) => {
    lastQrViewAt = Date.now();
    consecutiveBadSession = 0;
    consecutiveReplaced = 0;
    if (!isReady && !isResetting && !isShuttingDown) {
        void connectWhatsApp(true);
    }
    res.json({ ok: true });
});

app.post('/send', async (req, res) => {
    try {
        if (!isReady || !sock || !sock.user) {
            return res.status(503).json({
                error: 'WhatsApp client not ready. Open http://127.0.0.1:' + PORT + '/qr and scan the QR code.',
            });
        }
        const { phone, message } = req.body || {};
        if (!phone || !message) {
            return res.status(400).json({ error: 'phone and message required' });
        }
        const { jid, digits } = await resolveChatJid(phone, req.body.ownerCopy === true);
        const sent = await sock.sendMessage(jid, { text: String(message) });
        trackSent(sent);
        return res.json({ ok: true, to: digits });
    } catch (err) {
        return res.status(500).json({ error: err?.message || 'Failed to send WhatsApp message' });
    }
});

app.post('/send-document', async (req, res) => {
    try {
        if (!isReady || !sock || !sock.user) {
            return res.status(503).json({
                error: 'WhatsApp client not ready. Open http://127.0.0.1:' + PORT + '/qr and scan the QR code.',
            });
        }
        const { phone, filename, caption, pdfBase64, mimeType } = req.body || {};
        if (!phone || !pdfBase64) {
            return res.status(400).json({ error: 'phone and pdfBase64 required' });
        }
        const { jid, digits } = await resolveChatJid(phone, req.body.ownerCopy === true);
        const buffer = Buffer.from(String(pdfBase64), 'base64');
        const safeFileName = filename || 'voucher.pdf';
        const sent = await sock.sendMessage(jid, {
            document: buffer,
            mimetype: mimeType || 'application/pdf',
            fileName: safeFileName,
            caption: caption ? String(caption) : undefined,
        });
        trackSent(sent);
        return res.json({ ok: true, to: digits, filename: safeFileName });
    } catch (err) {
        return res.status(500).json({ error: err?.message || 'Failed to send WhatsApp document' });
    }
});

let httpServer = null;

async function gracefulShutdown(reason) {
    if (isShuttingDown) return;
    isShuttingDown = true;
    isReady = false;
    clearReconnectTimer();
    connectionEpoch++;
    writeLog('INFO', `Graceful shutdown requested (${reason}); preserving saved WhatsApp session...`);

    const forceExitTimer = setTimeout(() => process.exit(0), 2200);
    forceExitTimer.unref?.();

    const active = sock;
    sock = null;
    // IMPORTANT: Call end() to close WebSocket locally WITHOUT calling logout() so session stays linked.
    disposeSocket(active);

    if (authStore) {
        try {
            await authStore.saveCreds();
        } catch { }
        try {
            await authStore.flushPendingWrites();
        } catch { }
    }

    if (httpServer) {
        try {
            httpServer.close(() => process.exit(0));
            httpServer.closeAllConnections?.();
        } catch {
            process.exit(0);
        }
    } else {
        process.exit(0);
    }
}

app.post('/shutdown', (_req, res) => {
    res.json({ ok: true });
    setTimeout(() => void gracefulShutdown('HTTP /shutdown'), 40);
});

process.on('SIGINT', () => void gracefulShutdown('SIGINT'));
process.on('SIGTERM', () => void gracefulShutdown('SIGTERM'));
process.on('SIGBREAK', () => void gracefulShutdown('SIGBREAK'));

httpServer = app.listen(PORT, '127.0.0.1', () => {
    writeLog('INFO', `WhatsApp Baileys notifier listening on http://127.0.0.1:${PORT} (QR page: http://127.0.0.1:${PORT}/qr)`);
    void connectWhatsApp(true);
});
