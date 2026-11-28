import * as webpush from 'web-push';
import { db, getMeta, setMeta } from './db.js';
import { dueReminders, formatTime, isValidTimeZone, notificationFor } from './schedule.js';

const readKV = key => { const r = db.prepare('SELECT value FROM kv WHERE key = ?').get(key); return r ? JSON.parse(r.value) : null; };

/** Creates (once) and loads this installation's VAPID keys, and returns the push helpers. */
export function initPush({ subject, log = console }) {
  let publicKey = getMeta('vapid_public'), privateKey = getMeta('vapid_private');
  if (!publicKey || !privateKey) {
    ({ publicKey, privateKey } = webpush.generateVAPIDKeys());
    setMeta('vapid_public', publicKey);
    setMeta('vapid_private', privateKey);
  }
  webpush.setVapidDetails(subject, publicKey, privateKey);

  const subs = () => db.prepare('SELECT endpoint, p256dh, auth FROM push_subs').all();
  const count = () => db.prepare('SELECT COUNT(*) AS n FROM push_subs').get().n;

  async function sendToAll(payload) {
    let sent = 0, failed = 0;
    for (const s of subs()) {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(payload), { TTL: 3600, urgency: 'high' });
        sent++;
      } catch (e) {
        failed++;
        // 404/410: the browser dropped this subscription (app uninstalled, permission revoked).
        if (e.statusCode === 404 || e.statusCode === 410) db.prepare('DELETE FROM push_subs WHERE endpoint = ?').run(s.endpoint);
        else log.warn?.(`Push to ${new URL(s.endpoint).host} failed: ${e.statusCode || ''} ${e.message}`);
      }
    }
    return { sent, failed };
  }

  let running = false;
  async function tick(now = new Date()) {
    if (running || !count()) return [];
    running = true;
    try {
      const settings = readKV('settings') || {};
      const plan = readKV('plan') || { bed: '23:00', wake: '07:00' };
      const reminders = readKV('reminders') || [];
      const timeZone = isValidTimeZone(settings.timeZone) ? settings.timeZone : Intl.DateTimeFormat().resolvedOptions().timeZone;
      const fired = JSON.parse(getMeta('push_fired') || '{}');
      const due = dueReminders({ now, timeZone, plan, reminders, fired });
      if (!due.length) return [];
      for (const d of due) fired[d.reminder.id] = d.occurrence; // mark first, so a slow send can't fire twice
      setMeta('push_fired', JSON.stringify(fired));
      for (const d of due) await sendToAll(notificationFor(d.reminder, formatTime(d.minutes, settings.timeFormat)));
      return due;
    } finally { running = false; }
  }

  return { publicKey, count, sendToAll, tick, start: () => setInterval(() => tick().catch(e => log.error?.(e)), 30e3).unref() };
}
