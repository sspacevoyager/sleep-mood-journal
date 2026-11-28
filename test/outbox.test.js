import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createOutbox } from '../client/src/lib/outbox.js';

const memory = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: k => m.delete(k) }; };
const offline = Object.assign(new Error('offline'), { network: true });

test('queues writes and keeps only the newest per URL', () => {
  const o = createOutbox(memory());
  o.add({ method: 'PUT', url: '/api/entries/2026-01-01', body: { mood: 1 } });
  o.add({ method: 'PUT', url: '/api/checkins/a1', body: { mood: 0 } });
  o.add({ method: 'PUT', url: '/api/entries/2026-01-01', body: { mood: 2 } });
  assert.deepEqual(o.list().map(x => [x.url, x.body.mood]), [['/api/checkins/a1', 0], ['/api/entries/2026-01-01', 2]]);
});

test('replays in order and empties the queue', async () => {
  const o = createOutbox(memory()), seen = [];
  o.add({ method: 'PUT', url: '/a' }); o.add({ method: 'DELETE', url: '/b' });
  const r = await o.flush(async op => seen.push(op.url));
  assert.deepEqual(seen, ['/a', '/b']);
  assert.deepEqual({ sent: r.sent, remaining: r.remaining }, { sent: 2, remaining: 0 });
});

test('stops on network errors and keeps the rest for later', async () => {
  const o = createOutbox(memory());
  o.add({ method: 'PUT', url: '/a' }); o.add({ method: 'PUT', url: '/b' });
  let n = 0;
  const r = await o.flush(async () => { if (n++ === 1) throw offline; });
  assert.deepEqual({ sent: r.sent, remaining: r.remaining }, { sent: 1, remaining: 1 });
  assert.equal(o.list()[0].url, '/b');
});

test('keeps writes when the session expired, drops ones the server rejects', async () => {
  const o = createOutbox(memory());
  o.add({ method: 'PUT', url: '/bad' }); o.add({ method: 'PUT', url: '/ok' });
  let r = await o.flush(async op => { if (op.url === '/bad') throw Object.assign(new Error('Bad'), { status: 400 }); });
  assert.deepEqual({ sent: r.sent, dropped: r.dropped, remaining: r.remaining }, { sent: 1, dropped: 1, remaining: 0 });
  o.add({ method: 'PUT', url: '/x' });
  r = await o.flush(async () => { throw Object.assign(new Error('Not logged in'), { status: 401 }); });
  assert.equal(r.remaining, 1);
});

test('survives corrupt storage', () => {
  const s = memory(); s.setItem('outbox.v1', '{not json');
  assert.deepEqual(createOutbox(s).list(), []);
});
