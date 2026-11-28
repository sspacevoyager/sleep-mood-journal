// Pure helpers for deciding which reminders are due, in the user's own time zone.

const pad = n => String(n).padStart(2, '0');
const wrap = m => ((Math.round(m) % 1440) + 1440) % 1440;
const toMin = hm => (typeof hm === 'string' && /^\d{2}:\d{2}$/.test(hm) ? Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3)) : null);

export function isValidTimeZone(tz) {
  if (typeof tz !== 'string' || !tz) return false;
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true; } catch { return false; }
}

/** Local date (YYYY-MM-DD) and minutes since midnight for `date` in `timeZone`. */
export function localParts(date, timeZone) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  }).formatToParts(date).map(p => [p.type, p.value]));
  return { dateKey: `${parts.year}-${parts.month}-${parts.day}`, minutes: Number(parts.hour) * 60 + Number(parts.minute) };
}

export function reminderMinutes(r, plan) {
  if (r.anchor === 'fixed') return toMin(r.time);
  const base = toMin(r.anchor === 'bed' ? plan.bed : plan.wake);
  return base == null ? null : wrap(base + (Number(r.offset) || 0));
}

const prevDay = key => {
  const d = new Date(`${key}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
};

/**
 * Reminders whose time arrived within the last `windowMin` minutes and that haven't fired
 * for this occurrence yet. `fired` maps reminder id -> date key of the last occurrence sent.
 */
export function dueReminders({ now, timeZone, plan, reminders, fired = {}, windowMin = 5 }) {
  const { dateKey, minutes } = localParts(now, timeZone);
  const due = [];
  for (const r of reminders || []) {
    if (!r?.on || typeof r.id !== 'string') continue;
    const t = reminderMinutes(r, plan);
    if (t == null) continue;
    const late = wrap(minutes - t);
    if (late > windowMin) continue;
    const occurrence = minutes >= t ? dateKey : prevDay(dateKey); // a 23:59 reminder seen at 00:01
    if (fired[r.id] === occurrence) continue;
    due.push({ reminder: r, occurrence, minutes: t });
  }
  return due;
}

const BODIES = {
  wind: 'Time to start winding down: dim the lights and slow things down.',
  screens: 'Screens off for the night. Your bed is ready in 30 minutes.',
  bed: 'It\'s your bedtime. Lights out and sleep well.',
  log: 'How did you sleep? Logging takes about 30 seconds.',
  caff: 'Last chance for caffeine today.',
  light: 'Step outside for 10–30 minutes of daylight.'
};

export function notificationFor(r, timeText) {
  return {
    title: r.label || 'Reminder',
    body: BODIES[r.id] || `Scheduled for ${timeText}.`,
    tag: `reminder-${r.id}`,
    url: r.id === 'log' ? '/diary' : '/'
  };
}

export function formatTime(minutes, timeFormat) {
  const h = Math.floor(minutes / 60), m = minutes % 60;
  if (timeFormat === '12') return `${((h + 11) % 12) + 1}:${pad(m)} ${h < 12 ? 'AM' : 'PM'}`;
  return `${pad(h)}:${pad(m)}`;
}
