import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { circStats, dkey, addDays, wrap, dur } from '../client/src/lib/time.js';
import { derive, target, level, sleepDebt, computeAlerts, moodSwing, series, remMin, DEFAULT_SETTINGS } from '../client/src/lib/sleep.js';
import { icsText } from '../client/src/lib/ics.js';

const S = { ...DEFAULT_SETTINGS };
const daysAgo = n => dkey(addDays(new Date(), -n));
const entry = (bed, wake, extra = {}) => ({ bed, wake, lat: 0, waso: 0, ...extra });

test('derive handles nights that cross midnight', () => {
  assert.deepEqual(derive(entry('23:00', '07:00')), { inBed: 480, asleep: 480, eff: 1 });
  const d = derive(entry('01:30', '06:00', { lat: 20, waso: 10 }));
  assert.equal(d.inBed, 270);
  assert.equal(d.asleep, 240);
  assert.equal(derive({ bed: '', wake: '07:00' }), null);
});

test('targets and levels follow the age group', () => {
  assert.deepEqual(target(S), { min: 7, max: 9, target: 8 });
  assert.equal(target({ ...S, ageGroup: 'teen' }).target, 9);
  assert.equal(target({ ...S, ageGroup: 'custom', customHours: 7.5 }).min, 7);
  assert.equal(level(450, S).cls, 'good');
  assert.equal(level(360, S).cls, 'ok');
  assert.equal(level(270, S).cls, 'bad');
});

test('circular stats average bedtimes either side of midnight', () => {
  const s = circStats([23 * 60, 60]); // 23:00 and 01:00
  assert.equal(Math.round(s.mean), 0); // midnight, not noon
  assert.ok(Math.abs(s.sd - 60) < 1);
  assert.equal(wrap(-30), 1410);
  assert.equal(dur(95), '1h 35m');
});

test('sleep debt sums shortfall against the target over logged nights', () => {
  const entries = {};
  for (let i = 0; i < 7; i++) entries[daysAgo(i)] = entry('00:00', '07:00'); // 7 h a night, target 8 h
  const d = sleepDebt(entries, S, 7);
  assert.equal(d.n, 7);
  assert.equal(d.min, 7 * 60);
});

test('alerts flag short sleep together with elevated mood', () => {
  const entries = {};
  for (let i = 0; i < 3; i++) entries[daysAgo(i)] = entry('02:00', '06:30', { mood: 2, energy: 5 });
  const ids = computeAlerts(entries, S).map(a => a.id);
  assert.ok(ids.includes('short-high'));
});

test('alerts flag several low-mood days', () => {
  const entries = {};
  for (let i = 0; i < 5; i++) entries[daysAgo(i)] = entry('23:00', '07:00', { mood: -2 });
  assert.ok(computeAlerts(entries, S).some(a => a.id === 'low'));
});

test('no alerts for a stable week', () => {
  const entries = {};
  for (let i = 0; i < 7; i++) entries[daysAgo(i)] = entry('23:00', '07:00', { mood: 0, energy: 3 });
  assert.deepEqual(computeAlerts(entries, S), []);
});

test('mood swing is the mean day-to-day change', () => {
  const entries = {};
  [0, 2, 0, 2, 0].forEach((m, i) => { entries[daysAgo(4 - i)] = entry('23:00', '07:00', { mood: m }); });
  assert.equal(moodSwing(series(entries, 5)), 2);
});

test('reminders resolve relative to the saved schedule', () => {
  const plan = { bed: '23:00', wake: '07:00' };
  assert.equal(remMin({ anchor: 'bed', offset: -60 }, plan), 22 * 60);
  assert.equal(remMin({ anchor: 'wake', offset: 30 }, plan), 7 * 60 + 30);
  assert.equal(remMin({ anchor: 'fixed', time: '12:15' }, plan), 12 * 60 + 15);
});

test('calendar export contains one daily event per enabled reminder', () => {
  const ics = icsText([
    { id: 'a', label: 'Wind down, dim lights', anchor: 'bed', offset: -60, on: true },
    { id: 'b', label: 'Off', anchor: 'bed', offset: 0, on: false }
  ], { bed: '23:00', wake: '07:00' });
  assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, 1);
  assert.match(ics, /RRULE:FREQ=DAILY/);
  assert.match(ics, /SUMMARY:Wind down\\, dim lights/);
  assert.match(ics, /DTSTART:\d{8}T220000/);
  assert.ok(ics.includes('\r\n'));
});

test('daily mood prefers the diary rating and keeps the range from check-ins', async () => {
  const { dailyMood, mergeCheckins } = await import('../client/src/lib/sleep.js');
  const entries = { '2026-03-01': entry('23:00', '07:00', { mood: 0 }), '2026-03-02': entry('23:00', '07:00') };
  const checkins = [
    { date: '2026-03-01', mood: 2, energy: 4 }, { date: '2026-03-01', mood: -1 },
    { date: '2026-03-02', mood: 1, energy: 3 }, { date: '2026-03-02', mood: 2, energy: 5 },
    { date: '2026-03-03', mood: -2 }
  ];
  const m = dailyMood(entries, checkins);
  assert.deepEqual(m['2026-03-01'], { mood: 0, min: -1, max: 2, checkins: 2 });
  assert.deepEqual(m['2026-03-02'], { mood: 1.5, min: 1, max: 2, checkins: 2 });
  assert.deepEqual(m['2026-03-03'], { mood: -2, min: -2, max: -2, checkins: 1 }); // check-in only day still counts
  const merged = mergeCheckins(entries, checkins);
  assert.equal(merged['2026-03-01'].mood, 0); // diary value kept
  assert.equal(merged['2026-03-02'].mood, 2); // filled from check-ins (1.5 rounds to 2)
  assert.equal(merged['2026-03-02'].energy, 4);
  assert.equal(merged['2026-03-03'], undefined); // no sleep entry is invented
  assert.equal(entries['2026-03-02'].mood, undefined); // input not mutated
});

describe('personal baseline alerts', async () => {
  const { baseline } = await import('../client/src/lib/sleep.js');
  // 4 weeks of steady ~7h 45m nights and balanced mood, then the recent days vary per test
  const history = () => {
    const e = {};
    for (let i = 3; i <= 30; i++) e[daysAgo(i)] = entry(i % 2 ? '23:15' : '23:00', '07:00', { mood: 0, energy: 3, quality: 3 });
    return e;
  };

  test('baseline needs at least 10 nights and ignores the last 3 days', () => {
    const e = history();
    e[daysAgo(0)] = entry('03:00', '06:00');
    const b = baseline(e);
    assert.equal(b.nights, 28);
    assert.ok(Math.abs(b.sleep - 472.5) < 1);
    assert.equal(b.mood, 0);
    assert.equal(baseline({ [daysAgo(4)]: entry('23:00', '07:00') }), null);
  });

  test('flags sleeping well below your own normal while feeling energetic', () => {
    const e = history();
    for (let i = 0; i < 3; i++) e[daysAgo(i)] = entry('00:45', '07:00', { mood: 1, energy: 4, quality: 4 }); // 6h 15m: not "short" by the fixed rule
    const ids = computeAlerts(e, S).map(a => a.id);
    assert.ok(ids.includes('less-need'), ids.join());
    assert.ok(!ids.includes('short-high'));
  });

  test('notes a drop below normal without other signs as information only', () => {
    const e = history();
    for (let i = 0; i < 3; i++) e[daysAgo(i)] = entry('00:45', '07:00', { mood: 0, energy: 3 });
    const a = computeAlerts(e, S).find(x => x.id === 'sleep-drop');
    assert.equal(a?.level, 'info');
  });

  test('detects sleep shrinking night after night', () => {
    const e = history();
    e[daysAgo(3)] = entry('23:00', '07:00'); e[daysAgo(2)] = entry('23:45', '07:00'); e[daysAgo(1)] = entry('00:30', '07:00'); e[daysAgo(0)] = entry('01:15', '07:00');
    assert.ok(computeAlerts(e, S).some(a => a.id === 'sleep-decline'));
  });

  test('detects mood rising or falling over several days', () => {
    const up = history(), down = history();
    [-0, 1, 1, 2, 3].forEach((m, i) => { up[daysAgo(4 - i)] = entry('23:00', '07:00', { mood: m, energy: 3 }); });
    [0, -1, -1, -2, -2].forEach((m, i) => { down[daysAgo(4 - i)] = entry('23:00', '07:00', { mood: m, energy: 3 }); });
    assert.ok(computeAlerts(up, S).some(a => a.id === 'mood-rising'));
    const downIds = computeAlerts(down, S).map(a => a.id);
    assert.ok(downIds.includes('mood-falling') || downIds.includes('low'), downIds.join());
  });

  test('a stable month raises nothing', () => {
    const e = history();
    for (let i = 0; i < 3; i++) e[daysAgo(i)] = entry('23:00', '07:00', { mood: 0, energy: 3 });
    assert.deepEqual(computeAlerts(e, S), []);
  });
});

test('rhythm score counts anchors within 45 minutes of your habitual time', async () => {
  const { rhythm } = await import('../client/src/lib/sleep.js');
  const steady = {};
  for (let i = 0; i <= 28; i++) steady[daysAgo(i)] = entry('23:00', '07:00', { contact: '08:00', activity: '09:00', dinner: '18:30' });
  const r = rhythm(steady);
  assert.equal(r.days, 7);
  assert.equal(Math.round(r.score * 10) / 10, 5);
  assert.equal(r.anchors.find(a => a.key === 'dinner').mean, 18 * 60 + 30);

  const messy = structuredClone(steady);
  for (let i = 0; i <= 6; i++) messy[daysAgo(i)] = entry(i % 2 ? '01:30' : '23:00', i % 2 ? '10:00' : '07:00', { contact: i % 2 ? '12:00' : '08:00', activity: '09:00', dinner: i % 2 ? '21:00' : '18:30' });
  assert.ok(rhythm(messy).score < 4);
  assert.equal(rhythm({}).score, null);
});
