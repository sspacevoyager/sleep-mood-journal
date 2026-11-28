import { test } from 'node:test';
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
