import { useEffect } from 'react';
import { remDesc, remMin } from './lib/sleep.js';
import { addDays, dkey } from './lib/time.js';
import { pushActiveHere } from './push.js';

const FIRED_KEY = 'reminders.fired';
const readFired = () => { try { return JSON.parse(localStorage.getItem(FIRED_KEY)) || {}; } catch { return {}; } };

export async function notify(r, body, toast) {
  toast?.(`⏰ ${r.label}`, 8000);
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  const opts = { body: body || remDesc(r), tag: r.id, icon: '/icon.svg', badge: '/icon.svg' };
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) return reg.showNotification(r.label, opts);
    new Notification(r.label, opts);
  } catch { /* some browsers refuse notifications outside an installed app */ }
}

/** Fires reminders whose time has just come (within 2 minutes), at most once per occurrence. */
export function useReminderRunner(data, toast) {
  useEffect(() => {
    if (!data) return;
    const check = () => {
      if (pushActiveHere()) return; // the server sends this device's reminders
      const now = new Date(), nm = now.getHours() * 60 + now.getMinutes(), fired = readFired();
      let changed = false;
      for (const r of data.reminders) {
        if (!r.on) continue;
        const t = remMin(r, data.plan);
        if (t == null) continue;
        const diff = (((nm - t) % 1440) + 1440) % 1440;
        if (diff > 2) continue;
        const occ = dkey(nm >= t ? now : addDays(now, -1));
        if (fired[r.id] === occ) continue;
        fired[r.id] = occ; changed = true;
        notify(r, null, toast);
      }
      if (changed) try { localStorage.setItem(FIRED_KEY, JSON.stringify(fired)); } catch {}
    };
    check();
    const id = setInterval(check, 20000);
    return () => clearInterval(id);
  }, [data, toast]);
}
