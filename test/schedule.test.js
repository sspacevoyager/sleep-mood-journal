import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import * as webpush from 'web-push';
import { dueReminders, localParts, formatTime, isValidTimeZone, notificationFor } from '../server/schedule.js';

const plan = { bed: '23:00', wake: '07:00' };
const reminders = [
  { id: 'wind', label: 'Wind down', anchor: 'bed', offset: -60, on: true },
  { id: 'bed', label: 'Bed', anchor: 'bed', offset: 0, on: true },
  { id: 'log', label: 'Log', anchor: 'wake', offset: 30, on: true },
  { id: 'off', label: 'Off', anchor: 'fixed', time: '22:00', on: false },
  { id: 'late', label: 'Late', anchor: 'fixed', time: '23:59', on: true }
];

test('localParts converts to the user\'s time zone', () => {
  const t = new Date('2026-06-01T20:30:00Z');
  assert.deepEqual(localParts(t, 'Europe/Amsterdam'), { dateKey: '2026-06-01', minutes: 22 * 60 + 30 }); // UTC+2 in summer
  assert.deepEqual(localParts(t, 'America/New_York'), { dateKey: '2026-06-01', minutes: 16 * 60 + 30 });
  assert.deepEqual(localParts(new Date('2026-06-01T23:30:00Z'), 'Asia/Tokyo'), { dateKey: '2026-06-02', minutes: 8 * 60 + 30 });
});

test('a reminder is due within 5 minutes of its time, in local time', () => {
  // 22:02 in Amsterdam (summer, UTC+2) = 20:02 UTC
  const due = dueReminders({ now: new Date('2026-06-01T20:02:00Z'), timeZone: 'Europe/Amsterdam', plan, reminders });
  assert.deepEqual(due.map(d => [d.reminder.id, d.occurrence]), [['wind', '2026-06-01']]);
  assert.equal(dueReminders({ now: new Date('2026-06-01T20:06:00Z'), timeZone: 'Europe/Amsterdam', plan, reminders }).length, 0);
  assert.equal(dueReminders({ now: new Date('2026-06-01T19:59:00Z'), timeZone: 'Europe/Amsterdam', plan, reminders }).length, 0);
});

test('a reminder fires once per occurrence', () => {
  const now = new Date('2026-06-01T20:02:00Z');
  assert.equal(dueReminders({ now, timeZone: 'Europe/Amsterdam', plan, reminders, fired: { wind: '2026-06-01' } }).length, 0);
  assert.equal(dueReminders({ now, timeZone: 'Europe/Amsterdam', plan, reminders, fired: { wind: '2026-05-31' } }).length, 1);
});

test('a late-evening reminder seen just after midnight belongs to the previous day', () => {
  const due = dueReminders({ now: new Date('2026-06-01T22:01:00Z'), timeZone: 'Europe/Amsterdam', plan, reminders }); // 00:01 local
  assert.deepEqual(due.map(d => [d.reminder.id, d.occurrence]), [['late', '2026-06-01']]);
});

test('disabled reminders never fire', () => {
  const due = dueReminders({ now: new Date('2026-06-01T20:00:00Z'), timeZone: 'Europe/Amsterdam', plan, reminders });
  assert.ok(!due.some(d => d.reminder.id === 'off'));
});

test('helpers', () => {
  assert.equal(isValidTimeZone('Europe/Amsterdam'), true);
  assert.equal(isValidTimeZone('Not/AZone'), false);
  assert.equal(formatTime(22 * 60 + 5, '24'), '22:05');
  assert.equal(formatTime(22 * 60 + 5, '12'), '10:05 PM');
  assert.equal(formatTime(0, '12'), '12:00 AM');
  assert.equal(notificationFor({ id: 'log', label: 'Log your sleep' }, '07:30').url, '/diary');
  assert.match(notificationFor({ id: 'custom1', label: 'Walk' }, '12:00').body, /12:00/);
});

test('push payloads are encrypted and signed with VAPID', () => {
  const ecdh = crypto.createECDH('prime256v1');
  ecdh.generateKeys();
  const subscription = {
    endpoint: 'https://push.example.com/send/abc',
    keys: { p256dh: ecdh.getPublicKey().toString('base64url'), auth: crypto.randomBytes(16).toString('base64url') }
  };
  const vapid = webpush.generateVAPIDKeys();
  const req = webpush.generateRequestDetails(subscription, JSON.stringify({ title: 'Hi' }), {
    vapidDetails: { subject: 'mailto:test@example.com', publicKey: vapid.publicKey, privateKey: vapid.privateKey }, TTL: 60
  });
  assert.equal(req.headers['Content-Encoding'], 'aes128gcm');
  assert.match(req.headers.Authorization, /^vapid t=.+, k=/);
  assert.ok(!req.body.toString().includes('Hi')); // payload is not readable in transit
});
