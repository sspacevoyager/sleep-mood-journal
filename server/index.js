import express from 'express';
import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { db, tx, getMeta, setMeta, DATA_DIR } from './db.js';
import { initPush } from './push.js';
import { initBackups } from './backups.js';

const PORT = Number(process.env.PORT) || 8787;
const PASSWORD = process.env.APP_PASSWORD || '';
const SESSION_DAYS = 180;
const KV_KEYS = new Set(['settings', 'plan', 'habits', 'reminders']);
const BACKUPS_ON = process.env.BACKUPS !== '0';
const BACKUP_KEEP = Math.max(1, Number(process.env.BACKUP_KEEP) || 14);
const BACKUP_DIR = process.env.BACKUP_DIR || path.join(DATA_DIR, 'backups');
const VAPID_SUBJECT = process.env.VAPID_SUBJECT?.trim() || 'https://github.com/sspacevoyager/sleep-calculator';

// Login throttling
const WINDOW_MS = 15 * 6e4;
const MAX_FAILS_PER_IP = 8;      // per client, per window
const MAX_FAILS_GLOBAL = 50;     // across all clients, per window (stops distributed guessing)
const MAX_CONCURRENT_LOGINS = 4; // password hashing runs off the main thread, but cap the work

if (PASSWORD.length < 8) {
  console.error('APP_PASSWORD must be set and at least 8 characters long (see .env.example).');
  process.exit(1);
}

const app = express();
app.disable('x-powered-by');

// Only honour X-Forwarded-* headers from a proxy on this machine or a private network
// (e.g. nginx on the host, or the Docker bridge). If the app is exposed directly to the
// internet, those headers are ignored, so clients can't spoof their IP to dodge rate limits.
const TRUST_PROXY = process.env.TRUST_PROXY;
if (TRUST_PROXY) app.set('trust proxy', ['1', 'true'].includes(TRUST_PROXY) ? 'loopback, linklocal, uniquelocal' : TRUST_PROXY);

const CSP = [
  "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data:",
  "font-src 'self'", "connect-src 'self'", "manifest-src 'self'", "worker-src 'self'",
  "object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'"
].join('; ');

app.use((req, res, next) => {
  res.set({
    'Content-Security-Policy': CSP,
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'same-origin',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()'
  });
  if (req.secure) res.set('Strict-Transport-Security', 'max-age=31536000');
  if (req.path.startsWith('/api/')) res.set('Cache-Control', 'no-store');
  next();
});
app.use(express.json({ limit: '5mb' }));

/* ---------- auth ---------- */
const scrypt = promisify(crypto.scrypt);
const sha = s => crypto.createHash('sha256').update(s).digest('hex');

let salt = getMeta('password_salt');
if (!salt) { salt = crypto.randomBytes(16).toString('hex'); setMeta('password_salt', salt); }
const pwHash = crypto.scryptSync(PASSWORD, salt, 32);
if (getMeta('password_hash') !== pwHash.toString('hex')) {
  // First start, or APP_PASSWORD has changed: sign out every existing session.
  const { changes } = db.prepare('DELETE FROM sessions').run();
  setMeta('password_hash', pwHash.toString('hex'));
  if (changes) console.log(`Password changed: signed out ${changes} session(s).`);
}

async function checkPassword(pw) {
  if (typeof pw !== 'string' || pw.length > 1024) return false;
  return crypto.timingSafeEqual(await scrypt(pw, salt, 32), pwHash);
}

function getCookie(req, name) {
  const m = (req.headers.cookie || '').split(';').map(s => s.trim()).find(s => s.startsWith(name + '='));
  return m ? decodeURIComponent(m.slice(name.length + 1)) : null;
}
function cookieOpts(req) {
  const secure = process.env.COOKIE_SECURE ? process.env.COOKIE_SECURE === '1' : req.secure;
  return { httpOnly: true, sameSite: 'lax', secure, path: '/', maxAge: SESSION_DAYS * 864e5 };
}
function validSession(req) {
  const tok = getCookie(req, 'sid');
  if (!tok) return false;
  const row = db.prepare('SELECT expires_at FROM sessions WHERE token_hash = ?').get(sha(tok));
  return !!row && row.expires_at > Date.now();
}

const fails = new Map(); // ip -> { n, until }
let globalFails = [];     // timestamps of recent failed logins from any client
let loginsInFlight = 0;
setInterval(() => {
  const now = Date.now();
  for (const [ip, f] of fails) if (f.until <= now) fails.delete(ip);
  globalFails = globalFails.filter(t => t > now - WINDOW_MS);
}, 60e3).unref();

app.post('/api/login', async (req, res) => {
  const now = Date.now(), ip = req.ip || 'unknown';
  const f = fails.get(ip)?.until > now ? fails.get(ip) : null;
  globalFails = globalFails.filter(t => t > now - WINDOW_MS);
  if (f && f.n >= MAX_FAILS_PER_IP) return res.status(429).json({ error: 'Too many attempts. Try again in 15 minutes.' });
  if (globalFails.length >= MAX_FAILS_GLOBAL) return res.status(429).json({ error: 'Login is temporarily locked after many failed attempts. Try again in 15 minutes.' });
  if (loginsInFlight >= MAX_CONCURRENT_LOGINS) return res.status(429).json({ error: 'Too many login attempts at once. Try again in a moment.' });

  let ok;
  loginsInFlight++;
  try { ok = await checkPassword(req.body?.password); } finally { loginsInFlight--; }
  if (!ok) {
    fails.set(ip, { n: (f?.n || 0) + 1, until: now + WINDOW_MS });
    globalFails.push(now);
    return res.status(401).json({ error: 'Wrong password.' });
  }
  fails.delete(ip);
  const tok = crypto.randomBytes(32).toString('hex');
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
  db.prepare('INSERT INTO sessions (token_hash, created_at, expires_at) VALUES (?, ?, ?)').run(sha(tok), Date.now(), Date.now() + SESSION_DAYS * 864e5);
  res.cookie('sid', tok, cookieOpts(req)).json({ ok: true });
});

app.get('/api/health', (req, res) => res.json({ ok: true }));

// Everything below needs a session. Mutating requests must also carry a custom header,
// which a cross-site form or image can't send (simple CSRF protection on top of SameSite).
app.use('/api', (req, res, next) => {
  if (!validSession(req)) return res.status(401).json({ error: 'Not logged in.' });
  if (req.method !== 'GET' && req.get('X-Requested-With') !== 'sleep-app') return res.status(403).json({ error: 'Missing header.' });
  next();
});

app.post('/api/logout', (req, res) => {
  const tok = getCookie(req, 'sid');
  if (tok) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha(tok));
  res.clearCookie('sid', { path: '/' }).json({ ok: true });
});
app.post('/api/logout-others', (req, res) => {
  const { changes } = db.prepare('DELETE FROM sessions WHERE token_hash != ?').run(sha(getCookie(req, 'sid')));
  res.json({ ended: changes });
});

/* ---------- validation ---------- */
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const HM = /^([01]\d|2[0-3]):[0-5]\d$/;
class Bad extends Error {}
const time = v => (typeof v === 'string' && HM.test(v) ? v : '');
const int = (v, min, max) => { v = Number(v); return Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : 0; };
const scale = (v, min, max) => (v === null || v === undefined || v === '' ? null : Number.isInteger(+v) && +v >= min && +v <= max ? +v : null);

function cleanEntry(e) {
  if (!e || typeof e !== 'object') throw new Bad('Entry must be an object.');
  const o = { bed: time(e.bed), wake: time(e.wake) };
  if (!o.bed || !o.wake) throw new Bad('Bed and wake times are required (HH:MM).');
  Object.assign(o, {
    lat: int(e.lat, 0, 300), waso: int(e.waso, 0, 600), wakings: int(e.wakings, 0, 30),
    quality: scale(e.quality, 1, 5), mood: scale(e.mood, -3, 3), energy: scale(e.energy, 1, 5),
    anxiety: scale(e.anxiety, 0, 3), irrit: scale(e.irrit, 0, 3),
    caff: int(e.caff, 0, 20), caffLast: time(e.caffLast), alc: int(e.alc, 0, 30), exer: int(e.exer, 0, 600), nap: int(e.nap, 0, 600),
    contact: time(e.contact), activity: time(e.activity), dinner: time(e.dinner),
    tags: Array.isArray(e.tags) ? [...new Set(e.tags.filter(t => typeof t === 'string').map(t => t.slice(0, 40)))].slice(0, 20) : [],
    notes: typeof e.notes === 'string' ? e.notes.slice(0, 5000) : ''
  });
  return o;
}
const ID = /^[A-Za-z0-9_-]{8,64}$/;
function cleanCheckin(id, c) {
  if (!ID.test(id)) throw new Bad('Bad check-in id.');
  if (!c || typeof c !== 'object') throw new Bad('Check-in must be an object.');
  const ts = typeof c.ts === 'string' && !Number.isNaN(Date.parse(c.ts)) ? new Date(c.ts).toISOString() : null;
  if (!ts || !DATE.test(c.date || '')) throw new Bad('Check-in needs a timestamp and a date.');
  const o = { id, ts, date: c.date, mood: scale(c.mood, -3, 3), energy: scale(c.energy, 1, 5), anxiety: scale(c.anxiety, 0, 3),
    irrit: scale(c.irrit, 0, 3), note: typeof c.note === 'string' ? c.note.slice(0, 1000) : '' };
  if (o.mood === null) throw new Bad('Check-in needs a mood.');
  return o;
}
const cleanHabits = a => (Array.isArray(a) ? [...new Set(a.filter(x => typeof x === 'string').map(x => x.slice(0, 40)))].slice(0, 50) : []);

/* ---------- data ---------- */
function readAll() {
  const entries = {}, habitLog = {}, kv = {};
  for (const r of db.prepare('SELECT date, data FROM entries ORDER BY date').all()) entries[r.date] = JSON.parse(r.data);
  for (const r of db.prepare('SELECT date, habits FROM habit_log ORDER BY date').all()) habitLog[r.date] = JSON.parse(r.habits);
  for (const r of db.prepare('SELECT key, value FROM kv').all()) kv[r.key] = JSON.parse(r.value);
  const checkins = db.prepare('SELECT id, ts, date, mood, energy, anxiety, irrit, note FROM checkins ORDER BY ts').all().map(r => ({ ...r }));
  return { entries, habitLog, checkins, settings: kv.settings ?? null, plan: kv.plan ?? null, habits: kv.habits ?? null, reminders: kv.reminders ?? null };
}
const putEntry = db.prepare(`INSERT INTO entries (date, data, updated_at) VALUES (?, ?, ?)
  ON CONFLICT(date) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`);
const putHabits = db.prepare(`INSERT INTO habit_log (date, habits) VALUES (?, ?) ON CONFLICT(date) DO UPDATE SET habits = excluded.habits`);
const putCheckin = db.prepare(`INSERT INTO checkins (id, ts, date, mood, energy, anxiety, irrit, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT(id) DO UPDATE SET ts = excluded.ts, date = excluded.date, mood = excluded.mood, energy = excluded.energy,
  anxiety = excluded.anxiety, irrit = excluded.irrit, note = excluded.note`);
const saveCheckin = c => putCheckin.run(c.id, c.ts, c.date, c.mood, c.energy, c.anxiety, c.irrit, c.note);
const putKV = db.prepare(`INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`);

app.get('/api/state', (req, res) => res.json(readAll()));

app.put('/api/entries/:date', (req, res) => {
  if (!DATE.test(req.params.date)) throw new Bad('Bad date.');
  const e = cleanEntry(req.body);
  putEntry.run(req.params.date, JSON.stringify(e), new Date().toISOString());
  res.json(e);
});
app.delete('/api/entries/:date', (req, res) => {
  db.prepare('DELETE FROM entries WHERE date = ?').run(req.params.date);
  res.json({ ok: true });
});
app.put('/api/habit-log/:date', (req, res) => {
  if (!DATE.test(req.params.date)) throw new Bad('Bad date.');
  const h = cleanHabits(req.body?.habits);
  if (h.length) putHabits.run(req.params.date, JSON.stringify(h));
  else db.prepare('DELETE FROM habit_log WHERE date = ?').run(req.params.date);
  res.json({ habits: h });
});
app.put('/api/kv/:key', (req, res) => {
  if (!KV_KEYS.has(req.params.key)) throw new Bad('Unknown setting.');
  if (req.body === undefined || req.body === null) throw new Bad('Missing value.');
  putKV.run(req.params.key, JSON.stringify(req.body));
  res.json({ ok: true });
});

app.put('/api/checkins/:id', (req, res) => {
  const c = cleanCheckin(req.params.id, req.body);
  saveCheckin(c);
  res.json(c);
});
app.delete('/api/checkins/:id', (req, res) => {
  db.prepare('DELETE FROM checkins WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

/* ---------- push notifications ---------- */
const push = initPush({ subject: VAPID_SUBJECT });
app.get('/api/push', (req, res) => res.json({ publicKey: push.publicKey, devices: push.count() }));
// Push endpoints are public push-service URLs (Apple, Google, Mozilla, Microsoft). The server
// POSTs to them, so refuse IP literals, localhost and internal names.
const publicHost = h => !/^(\[.*\]|\d+(\.\d+){3})$/.test(h) && h.includes('.') && !/(^|\.)(localhost|local|internal|lan|home|arpa)$/i.test(h);
app.post('/api/push/subscribe', (req, res) => {
  const s = req.body?.subscription;
  let url;
  try { url = new URL(s?.endpoint); } catch { throw new Bad('Invalid subscription.'); }
  if (url.protocol !== 'https:' || url.port || !publicHost(url.hostname) || s.endpoint.length > 2048 || typeof s.keys?.p256dh !== 'string' || typeof s.keys?.auth !== 'string'
    || s.keys.p256dh.length > 200 || s.keys.auth.length > 100) throw new Bad('Invalid subscription.');
  db.prepare(`INSERT INTO push_subs (endpoint, p256dh, auth, label, created_at) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth, label = excluded.label`)
    .run(s.endpoint, s.keys.p256dh, s.keys.auth, String(req.body.label || '').slice(0, 80), Date.now());
  res.json({ devices: push.count() });
});
app.post('/api/push/unsubscribe', (req, res) => {
  db.prepare('DELETE FROM push_subs WHERE endpoint = ?').run(String(req.body?.endpoint || ''));
  res.json({ devices: push.count() });
});
app.post('/api/push/test', async (req, res) => {
  res.json(await push.sendToAll({ title: 'Test reminder', body: 'Reminders will look like this.', tag: 'test', url: '/habits' }));
});

/* ---------- backups ---------- */
const backups = BACKUPS_ON ? initBackups({ dir: BACKUP_DIR, keep: BACKUP_KEEP }) : null;
app.get('/api/backups', (req, res) => res.json({ enabled: !!backups, keep: BACKUP_KEEP, backups: backups ? backups.list().reverse() : [] }));
app.post('/api/backups', (req, res) => {
  if (!backups) throw new Bad('Automatic backups are turned off (BACKUPS=0).');
  res.json({ name: backups.run({ force: true }), backups: backups.list().reverse() });
});
app.get('/api/backups/:name', (req, res) => {
  const file = backups?.pathOf(req.params.name);
  if (!file) return res.status(404).json({ error: 'Backup not found.' });
  res.download(file, req.params.name);
});

app.get('/api/export', (req, res) => {
  res.set('Content-Disposition', `attachment; filename="sleep-diary-backup-${new Date().toISOString().slice(0, 10)}.json"`);
  res.json({ v: 3, exportedAt: new Date().toISOString(), ...readAll() });
});

// Accepts backups from this app (v2) and from the original single-file version (v1).
app.post('/api/import', (req, res) => {
  const d = req.body;
  if (!d || typeof d !== 'object' || typeof d.entries !== 'object') throw new Bad('Not a valid backup file.');
  let n = 0, skipped = 0;
  tx(() => {
    db.exec('DELETE FROM entries; DELETE FROM habit_log; DELETE FROM checkins;');
    for (const [date, e] of Object.entries(d.entries)) {
      try { if (!DATE.test(date)) throw new Bad(); putEntry.run(date, JSON.stringify(cleanEntry(e)), new Date().toISOString()); n++; }
      catch { skipped++; }
    }
    for (const [date, h] of Object.entries(d.habitLog || {})) if (DATE.test(date) && cleanHabits(h).length) putHabits.run(date, JSON.stringify(cleanHabits(h)));
    for (const c of Array.isArray(d.checkins) ? d.checkins : []) { try { saveCheckin(cleanCheckin(c.id, c)); } catch { /* skip invalid */ } }
    for (const k of KV_KEYS) if (d[k] && typeof d[k] === 'object') putKV.run(k, JSON.stringify(d[k]));
  });
  res.json({ imported: n, skipped });
});

app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));
app.use((err, req, res, next) => {
  if (err instanceof Bad) return res.status(400).json({ error: err.message || 'Bad request.' });
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON.' });
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'File too large.' });
  console.error(err);
  res.status(500).json({ error: 'Server error.' });
});

/* ---------- static app ---------- */
const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist, {
    index: false,
    setHeaders: (res, p) => res.set('Cache-Control', p.includes(`${path.sep}assets${path.sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache')
  }));
  app.use((req, res, next) => (req.method === 'GET' || req.method === 'HEAD' ? res.set('Cache-Control', 'no-cache').sendFile(path.join(dist, 'index.html')) : next()));
}

const server = app.listen(PORT, () => {
  console.log(`Sleep Calculator running on http://localhost:${PORT}`);
  push.start();
  backups?.start();
});

// Close the database cleanly on stop (docker stop, Ctrl+C), so its write-ahead log is merged
// into sleep.db and the file can be copied or replaced safely.
for (const sig of ['SIGTERM', 'SIGINT']) {
  process.once(sig, () => {
    server.close();
    try { db.close(); } catch {}
    process.exit(0);
  });
}
