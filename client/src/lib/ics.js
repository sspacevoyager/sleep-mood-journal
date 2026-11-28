import { pad, startOfDay } from './time.js';
import { remMin, remDesc } from './sleep.js';

/** Repeating daily calendar events with an alert, one per enabled reminder (floating local time). */
export function icsText(reminders, plan) {
  const now = new Date(), CRLF = '\r\n';
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const esc = s => String(s).replace(/\\/g, '\\\\').replace(/[,;]/g, m => '\\' + m).replace(/\n/g, '\\n');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Sleep Calculator//Reminders//EN', 'CALSCALE:GREGORIAN', 'X-WR-CALNAME:Sleep reminders'];
  for (const r of reminders.filter(r => r.on)) {
    const start = startOfDay(now); start.setMinutes(remMin(r, plan));
    if (start <= now) start.setDate(start.getDate() + 1);
    const dt = `${start.getFullYear()}${pad(start.getMonth() + 1)}${pad(start.getDate())}T${pad(start.getHours())}${pad(start.getMinutes())}00`;
    lines.push('BEGIN:VEVENT', `UID:${r.id}-${stamp}@sleep-calculator`, `DTSTAMP:${stamp}`, `DTSTART:${dt}`, 'DURATION:PT5M', 'RRULE:FREQ=DAILY',
      `SUMMARY:${esc(r.label)}`, `DESCRIPTION:${esc(remDesc(r) + ' (from Sleep Calculator)')}`, 'TRANSP:TRANSPARENT',
      'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(r.label)}`, 'TRIGGER:PT0M', 'END:VALARM', 'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.join(CRLF) + CRLF;
}
