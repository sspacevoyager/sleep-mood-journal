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
