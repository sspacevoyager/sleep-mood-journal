import express from 'express';
import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { db, tx } from './db.js';

const PORT = Number(process.env.PORT) || 8787;
const PASSWORD = process.env.APP_PASSWORD || '';
const SESSION_DAYS = 180;
const KV_KEYS = new Set(['settings', 'plan', 'habits', 'reminders']);

if (PASSWORD.length < 8) {
  console.error('APP_PASSWORD must be set and at least 8 characters long (see .env.example).');
  process.exit(1);
}

const app = express();
app.disable('x-powered-by');
if (process.env.TRUST_PROXY) app.set('trust proxy', process.env.TRUST_PROXY === '1' ? 1 : process.env.TRUST_PROXY);
app.use(express.json({ limit: '5mb' }));
app.use((req, res, next) => {
  res.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'DENY' });
  next();
});

/* ---------- auth ---------- */
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const salt = crypto.randomBytes(16);
const pwHash = crypto.scryptSync(PASSWORD, salt, 32);
const checkPassword = pw => typeof pw === 'string' && crypto.timingSafeEqual(crypto.scryptSync(pw, salt, 32), pwHash);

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
app.post('/api/login', (req, res) => {
  const ip = req.ip, f = fails.get(ip);
  if (f && f.n >= 8 && f.until > Date.now()) return res.status(429).json({ error: 'Too many attempts. Try again in 15 minutes.' });
  if (!checkPassword(req.body?.password)) {
    const cur = f && f.until > Date.now() ? f : { n: 0 };
    fails.set(ip, { n: cur.n + 1, until: Date.now() + 15 * 6e4 });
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
    tags: Array.isArray(e.tags) ? [...new Set(e.tags.filter(t => typeof t === 'string').map(t => t.slice(0, 40)))].slice(0, 20) : [],
    notes: typeof e.notes === 'string' ? e.notes.slice(0, 5000) : ''
  });
  return o;
}
const cleanHabits = a => (Array.isArray(a) ? [...new Set(a.filter(x => typeof x === 'string').map(x => x.slice(0, 40)))].slice(0, 50) : []);

/* ---------- data ---------- */
function readAll() {
  const entries = {}, habitLog = {}, kv = {};
  for (const r of db.prepare('SELECT date, data FROM entries ORDER BY date').all()) entries[r.date] = JSON.parse(r.data);
  for (const r of db.prepare('SELECT date, habits FROM habit_log ORDER BY date').all()) habitLog[r.date] = JSON.parse(r.habits);
  for (const r of db.prepare('SELECT key, value FROM kv').all()) kv[r.key] = JSON.parse(r.value);
  return { entries, habitLog, settings: kv.settings ?? null, plan: kv.plan ?? null, habits: kv.habits ?? null, reminders: kv.reminders ?? null };
}
const putEntry = db.prepare(`INSERT INTO entries (date, data, updated_at) VALUES (?, ?, ?)
  ON CONFLICT(date) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`);
const putHabits = db.prepare(`INSERT INTO habit_log (date, habits) VALUES (?, ?) ON CONFLICT(date) DO UPDATE SET habits = excluded.habits`);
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

app.get('/api/export', (req, res) => {
  res.set('Content-Disposition', `attachment; filename="sleep-diary-backup-${new Date().toISOString().slice(0, 10)}.json"`);
  res.json({ v: 2, exportedAt: new Date().toISOString(), ...readAll() });
});

// Accepts backups from this app (v2) and from the original single-file version (v1).
app.post('/api/import', (req, res) => {
  const d = req.body;
  if (!d || typeof d !== 'object' || typeof d.entries !== 'object') throw new Bad('Not a valid backup file.');
  let n = 0, skipped = 0;
  tx(() => {
    db.exec('DELETE FROM entries; DELETE FROM habit_log;');
    for (const [date, e] of Object.entries(d.entries)) {
      try { if (!DATE.test(date)) throw new Bad(); putEntry.run(date, JSON.stringify(cleanEntry(e)), new Date().toISOString()); n++; }
      catch { skipped++; }
    }
    for (const [date, h] of Object.entries(d.habitLog || {})) if (DATE.test(date) && cleanHabits(h).length) putHabits.run(date, JSON.stringify(cleanHabits(h)));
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
  app.use((req, res, next) => (req.method === 'GET' ? res.set('Cache-Control', 'no-cache').sendFile(path.join(dist, 'index.html')) : next()));
}

app.listen(PORT, () => console.log(`Sleep Calculator running on http://localhost:${PORT}`));
