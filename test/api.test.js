import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const PORT = 18000 + Math.floor(Math.random() * 1000);
const URL = `http://127.0.0.1:${PORT}`;
const PASSWORD = 'test-password-123';
const dataDir = mkdtempSync(path.join(tmpdir(), 'sleep-test-'));
let server, cookie = '';

const call = (method, p, body, headers = {}) => fetch(URL + p, {
  method,
  headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'sleep-app', Cookie: cookie, ...headers },
  body: body === undefined ? undefined : JSON.stringify(body)
});

before(async () => {
  server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], {
    env: { ...process.env, APP_PASSWORD: PASSWORD, DATA_DIR: dataDir, PORT: String(PORT) },
    stdio: 'ignore'
  });
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(URL + '/api/health')).ok) return; } catch {}
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error('server did not start');
});
after(() => { server?.kill(); rmSync(dataDir, { recursive: true, force: true }); });

test('rejects requests without a session', async () => {
  assert.equal((await call('GET', '/api/state')).status, 401);
});

test('rejects a wrong password', async () => {
  assert.equal((await call('POST', '/api/login', { password: 'nope' })).status, 401);
});

test('logs in and sets an httpOnly session cookie', async () => {
  const r = await call('POST', '/api/login', { password: PASSWORD });
  assert.equal(r.status, 200);
  const set = r.headers.get('set-cookie');
  assert.match(set, /HttpOnly/i);
  cookie = set.split(';')[0];
});

test('requires the CSRF header on changes', async () => {
  const r = await call('PUT', '/api/kv/plan', { bed: '22:00', wake: '06:00' }, { 'X-Requested-With': '' });
  assert.equal(r.status, 403);
});

test('saves, validates and deletes diary entries', async () => {
  const saved = await (await call('PUT', '/api/entries/2026-01-02', { bed: '23:00', wake: '07:00', mood: 9, tags: ['Stress', 'Stress'], extra: 'x' })).json();
  assert.equal(saved.mood, null); // out of range is dropped
  assert.deepEqual(saved.tags, ['Stress']);
  assert.equal(saved.extra, undefined);
  assert.equal((await call('PUT', '/api/entries/2026-01-03', { wake: '07:00' })).status, 400);
  assert.equal((await call('PUT', '/api/entries/not-a-date', { bed: '23:00', wake: '07:00' })).status, 400);

  let state = await (await call('GET', '/api/state')).json();
  assert.deepEqual(Object.keys(state.entries), ['2026-01-02']);
  await call('DELETE', '/api/entries/2026-01-02');
  state = await (await call('GET', '/api/state')).json();
  assert.deepEqual(state.entries, {});
});

test('stores settings and only known keys', async () => {
  assert.equal((await call('PUT', '/api/kv/plan', { bed: '22:30', wake: '06:30' })).status, 200);
  assert.equal((await call('PUT', '/api/kv/whatever', { a: 1 })).status, 400);
  const state = await (await call('GET', '/api/state')).json();
  assert.deepEqual(state.plan, { bed: '22:30', wake: '06:30' });
});

test('imports a backup and exports it again', async () => {
  const backup = { entries: { '2026-02-01': { bed: '23:00', wake: '07:00', mood: 1 }, bad: { bed: 'x' } }, habitLog: { '2026-02-01': ['wake'] } };
  const r = await (await call('POST', '/api/import', backup)).json();
  assert.deepEqual(r, { imported: 1, skipped: 1 });
  const exp = await call('GET', '/api/export');
  assert.match(exp.headers.get('content-disposition'), /attachment/);
  const data = await exp.json();
  assert.equal(data.entries['2026-02-01'].mood, 1);
  assert.deepEqual(data.habitLog['2026-02-01'], ['wake']);
});

test('logout ends the session', async () => {
  await call('POST', '/api/logout');
  assert.equal((await call('GET', '/api/state')).status, 401);
});
