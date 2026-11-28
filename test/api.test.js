import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const PASSWORD = 'test-password-123';
let nextPort = 18000 + Math.floor(Math.random() * 500) * 2;
const dirs = [];
const tempDir = () => { const d = mkdtempSync(path.join(tmpdir(), 'sleep-test-')); dirs.push(d); return d; };
after(() => dirs.forEach(d => rmSync(d, { recursive: true, force: true })));

async function startServer({ password = PASSWORD, dataDir = tempDir(), env = {} } = {}) {
  const port = nextPort++;
  const proc = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], {
    env: { ...process.env, TRUST_PROXY: '', APP_PASSWORD: password, DATA_DIR: dataDir, PORT: String(port), ...env },
    stdio: 'ignore'
  });
  const url = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(url + '/api/health')).ok) break; } catch {}
    await new Promise(r => setTimeout(r, 100));
  }
  const stop = () => new Promise(r => { proc.once('exit', r); proc.kill(); });
  return { url, dataDir, stop };
}

function client(url) {
  const c = {
    cookie: '',
    call: (method, p, body, headers = {}) => fetch(url + p, {
      method,
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'sleep-app', Cookie: c.cookie, ...headers },
      body: body === undefined ? undefined : JSON.stringify(body)
    }),
    login: async (password = PASSWORD, headers) => {
      const r = await c.call('POST', '/api/login', { password }, headers);
      if (r.ok) c.cookie = r.headers.get('set-cookie').split(';')[0];
      return r;
    }
  };
  return c;
}

describe('core API', () => {
  let srv, c;
  before(async () => { srv = await startServer(); c = client(srv.url); });
  after(() => srv.stop());

  test('rejects requests without a session', async () => {
    assert.equal((await c.call('GET', '/api/state')).status, 401);
  });

  test('rejects a wrong password', async () => {
    assert.equal((await c.login('nope')).status, 401);
  });

  test('logs in and sets an httpOnly, SameSite session cookie', async () => {
    const r = await c.login();
    assert.equal(r.status, 200);
    assert.match(r.headers.get('set-cookie'), /HttpOnly/i);
    assert.match(r.headers.get('set-cookie'), /SameSite=Lax/i);
  });

  test('requires the CSRF header on changes', async () => {
    const r = await c.call('PUT', '/api/kv/plan', { bed: '22:00', wake: '06:00' }, { 'X-Requested-With': '' });
    assert.equal(r.status, 403);
  });

  test('saves, validates and deletes diary entries', async () => {
    const saved = await (await c.call('PUT', '/api/entries/2026-01-02', { bed: '23:00', wake: '07:00', mood: 9, tags: ['Stress', 'Stress'], extra: 'x' })).json();
    assert.equal(saved.mood, null); // out of range is dropped
    assert.deepEqual(saved.tags, ['Stress']);
    assert.equal(saved.extra, undefined);
    assert.equal((await c.call('PUT', '/api/entries/2026-01-03', { wake: '07:00' })).status, 400);
    assert.equal((await c.call('PUT', '/api/entries/not-a-date', { bed: '23:00', wake: '07:00' })).status, 400);

    let state = await (await c.call('GET', '/api/state')).json();
    assert.deepEqual(Object.keys(state.entries), ['2026-01-02']);
    await c.call('DELETE', '/api/entries/2026-01-02');
    state = await (await c.call('GET', '/api/state')).json();
    assert.deepEqual(state.entries, {});
  });

  test('stores settings and only known keys', async () => {
    assert.equal((await c.call('PUT', '/api/kv/plan', { bed: '22:30', wake: '06:30' })).status, 200);
    assert.equal((await c.call('PUT', '/api/kv/whatever', { a: 1 })).status, 400);
    const state = await (await c.call('GET', '/api/state')).json();
    assert.deepEqual(state.plan, { bed: '22:30', wake: '06:30' });
  });

  test('imports a backup and exports it again', async () => {
    const backup = { entries: { '2026-02-01': { bed: '23:00', wake: '07:00', mood: 1 }, bad: { bed: 'x' } }, habitLog: { '2026-02-01': ['wake'] } };
    const r = await (await c.call('POST', '/api/import', backup)).json();
    assert.deepEqual(r, { imported: 1, skipped: 1 });
    const exp = await c.call('GET', '/api/export');
    assert.match(exp.headers.get('content-disposition'), /attachment/);
    const data = await exp.json();
    assert.equal(data.entries['2026-02-01'].mood, 1);
    assert.deepEqual(data.habitLog['2026-02-01'], ['wake']);
  });

  test('sends security headers and never caches API responses', async () => {
    const r = await c.call('GET', '/api/state');
    assert.match(r.headers.get('content-security-policy'), /default-src 'self'.*frame-ancestors 'none'/);
    assert.equal(r.headers.get('cache-control'), 'no-store');
    assert.equal(r.headers.get('x-frame-options'), 'DENY');
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(r.headers.get('strict-transport-security'), null); // only sent over HTTPS
  });

  test('logout ends the session', async () => {
    await c.call('POST', '/api/logout');
    assert.equal((await c.call('GET', '/api/state')).status, 401);
  });
});

describe('push notifications', () => {
  test('creates VAPID keys once, validates and stores subscriptions', async () => {
    const dataDir = tempDir();
    let srv = await startServer({ dataDir });
    const c = client(srv.url);
    await c.login();
    const { publicKey, devices } = await (await c.call('GET', '/api/push')).json();
    assert.match(publicKey, /^[A-Za-z0-9_-]{80,}$/);
    assert.equal(devices, 0);

    const sub = { endpoint: 'https://push.example.com/abc', keys: { p256dh: 'BPk', auth: 'xyz' } };
    assert.equal((await c.call('POST', '/api/push/subscribe', { subscription: { ...sub, endpoint: 'http://insecure.example.com/x' } })).status, 400);
    assert.equal((await c.call('POST', '/api/push/subscribe', { subscription: { endpoint: 'https://x.example.com' } })).status, 400);
    for (const endpoint of ['https://127.0.0.1/x', 'https://[::1]/x', 'https://localhost/x', 'https://router.lan/x', 'https://metadata.internal/x', 'https://push.example.com:8443/x']) {
      assert.equal((await c.call('POST', '/api/push/subscribe', { subscription: { ...sub, endpoint } })).status, 400, endpoint);
    }
    assert.equal((await (await c.call('POST', '/api/push/subscribe', { subscription: sub })).json()).devices, 1);
    assert.equal((await (await c.call('POST', '/api/push/subscribe', { subscription: sub })).json()).devices, 1); // idempotent
    await srv.stop();

    srv = await startServer({ dataDir });
    const c2 = client(srv.url); await c2.login();
    const again = await (await c2.call('GET', '/api/push')).json();
    assert.equal(again.publicKey, publicKey); // keys survive restarts, so subscriptions stay valid
    assert.equal(again.devices, 1);
    assert.equal((await (await c2.call('POST', '/api/push/unsubscribe', { endpoint: sub.endpoint })).json()).devices, 0);
    await srv.stop();
  });
});

describe('check-ins', () => {
  test('saves idempotently, validates and deletes', async () => {
    const srv = await startServer();
    const c = client(srv.url);
    await c.login();
    const ci = { ts: '2026-03-01T09:15:00.000Z', date: '2026-03-01', mood: 2, energy: 4, note: 'Good morning', extra: 1 };
    assert.equal((await c.call('PUT', '/api/checkins/abc12345', ci)).status, 200);
    assert.equal((await c.call('PUT', '/api/checkins/abc12345', { ...ci, mood: 1 })).status, 200); // retry/update, not a duplicate
    assert.equal((await c.call('PUT', '/api/checkins/abc12346', { ...ci, mood: null })).status, 400);
    assert.equal((await c.call('PUT', '/api/checkins/bad id!', ci)).status, 400);
    assert.equal((await c.call('PUT', '/api/checkins/abc12347', { ...ci, ts: 'nope' })).status, 400);
    let { checkins } = await (await c.call('GET', '/api/state')).json();
    assert.equal(checkins.length, 1);
    assert.deepEqual({ mood: checkins[0].mood, energy: checkins[0].energy, note: checkins[0].note, extra: checkins[0].extra }, { mood: 1, energy: 4, note: 'Good morning', extra: undefined });

    const exp = await (await c.call('GET', '/api/export')).json();
    assert.equal(exp.checkins.length, 1);
    await c.call('DELETE', '/api/checkins/abc12345');
    ({ checkins } = await (await c.call('GET', '/api/state')).json());
    assert.equal(checkins.length, 0);
    await c.call('POST', '/api/import', exp);
    ({ checkins } = await (await c.call('GET', '/api/state')).json());
    assert.equal(checkins.length, 1); // restored from the backup
    await srv.stop();
  });
});

describe('backups', () => {
  test('writes a snapshot on start, lists, downloads and rotates', async () => {
    const dataDir = tempDir();
    const srv = await startServer({ dataDir, env: { BACKUP_KEEP: '2' } });
    const c = client(srv.url);
    await c.login();
    await c.call('POST', '/api/backups'); // snapshot taken while a session exists
    let r = await (await c.call('GET', '/api/backups')).json();
    assert.equal(r.enabled, true);
    assert.equal(r.backups.length, 1);
    assert.match(r.backups[0].name, /^sleep-\d{4}-\d{2}-\d{2}\.db$/);
    const file = await c.call('GET', `/api/backups/${r.backups[0].name}`);
    assert.equal(file.status, 200);
    const bytes = Buffer.from(await file.arrayBuffer());
    assert.equal(bytes.subarray(0, 15).toString(), 'SQLite format 3');
    const { DatabaseSync } = await import('node:sqlite');
    const snapPath = path.join(dataDir, 'snap-check.db');
    (await import('node:fs')).writeFileSync(snapPath, bytes);
    const snap = new DatabaseSync(snapPath);
    assert.equal(snap.prepare('SELECT COUNT(*) AS n FROM sessions').get().n, 0); // logged in, yet no sessions in the backup
    snap.close();
    assert.equal((await c.call('GET', '/api/backups/..%2Fsleep.db')).status, 404);
    assert.equal((await c.call('GET', '/api/backups/sleep.db')).status, 404);

    // rotation keeps only BACKUP_KEEP files
    const fs = await import('node:fs');
    for (const d of ['2026-01-01', '2026-01-02']) fs.copyFileSync(path.join(dataDir, 'backups', r.backups[0].name), path.join(dataDir, 'backups', `sleep-${d}.db`));
    r = await (await c.call('POST', '/api/backups')).json();
    assert.equal(r.backups.length, 2);
    assert.ok(!r.backups.some(b => b.name === 'sleep-2026-01-01.db'));
    await srv.stop();
  });

  test('can be turned off', async () => {
    const srv = await startServer({ env: { BACKUPS: '0' } });
    const c = client(srv.url);
    await c.login();
    assert.deepEqual(await (await c.call('GET', '/api/backups')).json(), { enabled: false, keep: 14, backups: [] });
    assert.equal((await c.call('POST', '/api/backups')).status, 400);
    await srv.stop();
  });
});

describe('sessions', () => {
  test('changing APP_PASSWORD signs out existing sessions; restarting with the same password does not', async () => {
    const dataDir = tempDir();
    let srv = await startServer({ dataDir });
    const c = client(srv.url);
    await c.login();
    await srv.stop();

    srv = await startServer({ dataDir }); // same password
    assert.equal((await fetch(srv.url + '/api/state', { headers: { Cookie: c.cookie } })).status, 200);
    await srv.stop();

    srv = await startServer({ dataDir, password: 'a-new-password-456' });
    assert.equal((await fetch(srv.url + '/api/state', { headers: { Cookie: c.cookie } })).status, 401);
    const c2 = client(srv.url);
    assert.equal((await c2.login()).status, 401); // old password no longer works
    assert.equal((await c2.login('a-new-password-456')).status, 200);
    await srv.stop();
  });

  test('"log out other devices" keeps only the current session', async () => {
    const srv = await startServer();
    const phone = client(srv.url), laptop = client(srv.url);
    await phone.login(); await laptop.login();
    const r = await (await laptop.call('POST', '/api/logout-others')).json();
    assert.equal(r.ended, 1);
    assert.equal((await phone.call('GET', '/api/state')).status, 401);
    assert.equal((await laptop.call('GET', '/api/state')).status, 200);
    await srv.stop();
  });
});

describe('login throttling', () => {
  test('locks a client out after 8 failures, even with the right password', async () => {
    const srv = await startServer();
    const c = client(srv.url);
    for (let i = 0; i < 8; i++) assert.equal((await c.login('wrong')).status, 401);
    assert.equal((await c.login()).status, 429);
    await srv.stop();
  });

  test('ignores spoofed X-Forwarded-For when TRUST_PROXY is off', async () => {
    const srv = await startServer();
    const c = client(srv.url);
    for (let i = 0; i < 8; i++) await c.login('wrong', { 'X-Forwarded-For': `203.0.113.${i}` });
    assert.equal((await c.login(PASSWORD, { 'X-Forwarded-For': '203.0.113.99' })).status, 429);
    await srv.stop();
  });

  test('locks login globally after 50 failures from many addresses', async () => {
    // Behind a trusted local proxy, each X-Forwarded-For counts as a different client.
    const srv = await startServer({ env: { TRUST_PROXY: '1' } });
    const c = client(srv.url);
    for (let i = 0; i < 50; i++) assert.equal((await c.login('wrong', { 'X-Forwarded-For': `198.51.100.${i}` })).status, 401);
    assert.equal((await c.login(PASSWORD, { 'X-Forwarded-For': '198.51.100.200' })).status, 429);
    await srv.stop();
  });
});

describe('static app', () => {
  test('serves the app for GET and HEAD with a CSP', async () => {
    const srv = await startServer({ env: { NODE_ENV: 'production' } });
    const r = await fetch(srv.url + '/insights', { method: 'HEAD' });
    // dist/ only exists after `npm run build`; without it the route is a plain 404.
    if (r.status !== 404) {
      assert.equal(r.status, 200);
      assert.match(r.headers.get('content-security-policy'), /script-src 'self'/);
    }
    await srv.stop();
  });
});

describe('shutdown', () => {
  test('closes the database cleanly so sleep.db is self-contained', async () => {
    const fs = await import('node:fs');
    const dataDir = tempDir();
    const srv = await startServer({ dataDir, env: { BACKUPS: '0' } });
    const c = client(srv.url);
    await c.login();
    await c.call('PUT', '/api/entries/2026-04-01', { bed: '23:00', wake: '07:00' });
    await srv.stop();
    assert.equal(fs.existsSync(path.join(dataDir, 'sleep.db-wal')), false);
  });
});
