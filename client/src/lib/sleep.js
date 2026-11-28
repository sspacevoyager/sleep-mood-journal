import { toMin, wrap, num, avg, dkey, addDays, circStats, fromKey, dur, hrs } from './time.js';

export const DEFAULT_SETTINGS = {
  ageGroup: 'adult', customHours: 8, cycle: 90, latency: 15, timeFormat: 'auto', tempUnit: 'C', alerts: false,
  warnPlan: { signs: '', helps: '', contacts: '' }
};
export const DEFAULT_PLAN = { bed: '23:00', wake: '07:00' };

export const HABIT_PRESETS = [
  { id: 'wake', name: 'Wake up at the same time (±30 min)', why: 'A steady wake time is the strongest anchor for your body clock, and it matters for mood stability too.', on: true },
  { id: 'light', name: '10–30 min of daylight after waking', why: 'Morning light sets your internal clock and makes it easier to fall asleep that night.', on: true },
  { id: 'caffeine', name: 'No caffeine after my cutoff', why: 'Caffeine has a half-life of about 5–6 hours, so an afternoon coffee is still active at bedtime.', on: true },
  { id: 'screens', name: 'Screens off 30 min before bed', why: 'Less stimulation and less bright light help you wind down.', on: true },
  { id: 'meals', name: 'Regular meal times', why: 'Steady daily routines (meals, social time) support a stable body clock and mood.', on: false },
  { id: 'move', name: 'Exercise or a walk (done 2 h+ before bed)', why: 'Daytime activity deepens sleep, but hard workouts late can delay it.', on: false },
  { id: 'alcohol', name: 'No alcohol within 3 h of bed', why: 'Alcohol breaks up the second half of the night and reduces REM sleep.', on: false },
  { id: 'winddown', name: 'Wind-down routine', why: 'Dim lights, reading, stretching or a warm shower tell your body it\'s night.', on: false },
  { id: 'log', name: 'Log sleep & mood', why: 'Ticks itself when today\'s diary entry is saved.', on: true }
];
export const REM_DEFAULTS = [
  { id: 'wind', label: 'Start winding down', anchor: 'bed', offset: -60, on: true },
  { id: 'screens', label: 'Screens off', anchor: 'bed', offset: -30, on: true },
  { id: 'bed', label: 'Time for bed', anchor: 'bed', offset: 0, on: true },
  { id: 'log', label: 'Log your sleep & mood', anchor: 'wake', offset: 30, on: true },
  { id: 'caff', label: 'Last caffeine of the day', anchor: 'bed', offset: -480, on: false },
  { id: 'light', label: 'Get some daylight', anchor: 'wake', offset: 15, on: false }
];

export const MOODS = [
  { v: -3, t: '−3', title: 'Severely low' }, { v: -2, t: '−2', title: 'Low' }, { v: -1, t: '−1', title: 'Mildly low' },
  { v: 0, t: '0', title: 'Balanced' }, { v: 1, t: '+1', title: 'Mildly elevated' }, { v: 2, t: '+2', title: 'Elevated' }, { v: 3, t: '+3', title: 'Very elevated' }
];
export const MOOD_COLORS = ['#3730a3', '#4f46e5', '#818cf8', '#10b981', '#fbbf24', '#f59e0b', '#ea580c'];
export const moodColor = v => MOOD_COLORS[Math.round(v) + 3];
export const moodLabel = v => MOODS[Math.round(v) + 3]?.title ?? '';
export const moodText = v => MOODS[Math.round(v) + 3]?.t ?? '';

const steps = (labels, start) => labels.map((t, i) => ({ v: i + start, t: String(i + start), title: t }));
export const SCALES = {
  quality: { label: 'Sleep quality', opts: steps(['Very poor', 'Poor', 'OK', 'Good', 'Great'], 1) },
  mood: { label: 'Mood today', opts: MOODS.map(m => ({ ...m, color: moodColor(m.v) })) },
  energy: { label: 'Energy', opts: steps(['Very low', 'Low', 'Normal', 'High', 'Very high'], 1) },
  anxiety: { label: 'Anxiety', opts: steps(['None', 'Mild', 'Moderate', 'Severe'], 0) },
  irrit: { label: 'Irritability', opts: steps(['None', 'Mild', 'Moderate', 'Severe'], 0) }
};
export const TAGS = ['Stress', 'Late screens', 'Social event', 'Travel', 'Work late', 'Illness / pain', 'Racing thoughts', 'Conflict', 'Hormonal', 'Noise / disturbed'];

const AGE = { teen: { min: 8, max: 10 }, adult: { min: 7, max: 9 }, older: { min: 7, max: 8 } };
export function target(s) {
  if (s.ageGroup === 'custom') { const t = Math.min(12, Math.max(4, +s.customHours || 8)); return { min: t - 0.5, max: t + 0.5, target: t }; }
  const a = AGE[s.ageGroup] || AGE.adult;
  return { min: a.min, max: a.max, target: (a.min + a.max) / 2 };
}
export function level(sleepMin, s) {
  const h = sleepMin / 60, T = target(s);
  if (h > T.max + 0.01) return { cls: 'good', label: 'Long' };
  if (h >= T.min - 0.01) return { cls: 'good', label: 'In your range' };
  if (h >= T.min - 1.5) return { cls: 'ok', label: 'A bit short' };
  return { cls: 'bad', label: 'Too short' };
}
export const tempRange = s => (s.tempUnit === 'F' ? '60–68 °F' : '16–20 °C');

export function blankEntry(settings, plan) {
  return { bed: plan.bed, wake: plan.wake, lat: settings.latency, waso: 0, wakings: 0, quality: null, mood: null, energy: null, anxiety: null, irrit: null,
    caff: 0, caffLast: '', alc: 0, exer: 0, nap: 0, tags: [], notes: '' };
}
export function derive(e) {
  if (!e) return null;
  const b = toMin(e.bed), w = toMin(e.wake);
  if (b == null || w == null) return null;
  const inBed = wrap(w - b) || 1440;
  const asleep = Math.max(0, inBed - num(e.lat) - num(e.waso));
  return { inBed, asleep, eff: asleep / inBed };
}
export function series(entries, n, end = new Date()) {
  return Array.from({ length: n }, (_, i) => {
    const k = dkey(addDays(end, i - n + 1)), e = entries[k] || null, d = derive(e);
    return { k, e: d ? e : null, d };
  });
}
export const logged = arr => arr.filter(x => x.e && x.d);

export function sleepDebt(entries, s, n) {
  const T = target(s), l = logged(series(entries, n));
  const net = l.reduce((sum, x) => sum + (T.target * 60 - x.d.asleep), 0);
  return { min: Math.max(0, net), net, n: l.length };
}

/** Mean absolute day-to-day change in mood: a simple measure of mood instability. */
export function moodSwing(list) {
  const m = list.filter(x => x.e?.mood != null);
  if (m.length < 4) return null;
  const diffs = [];
  for (let i = 1; i < m.length; i++) if ((fromKey(m[i].k) - fromKey(m[i - 1].k)) / 864e5 <= 2) diffs.push(Math.abs(m[i].e.mood - m[i - 1].e.mood));
  return diffs.length >= 3 ? avg(diffs) : null;
}

export function computeAlerts(entries, s) {
  const T = target(s), out = [];
  const r3 = logged(series(entries, 3)), r5 = logged(series(entries, 5)), r7 = logged(series(entries, 7));
  const recentKeys = new Set(r3.map(x => x.k));
  const base = logged(series(entries, 14)).filter(x => !recentKeys.has(x.k));
  const moodOf = a => a.filter(x => x.e.mood != null).map(x => x.e.mood);
  const enOf = a => a.filter(x => x.e.energy != null).map(x => x.e.energy);
  const short = r3.filter(x => x.d.asleep < 360).length;
  const activated = r3.some(x => (x.e.mood ?? 0) >= 2 || (x.e.energy ?? 0) >= 5 || (x.e.irrit ?? 0) >= 3)
    || ((avg(moodOf(r3)) ?? 0) >= 1 && (avg(enOf(r3)) ?? 0) >= 4);
  let high = false;
  if (short >= 2 && activated) {
    high = true;
    out.push({ id: 'short-high', level: 'warn', title: 'Short sleep with high mood or energy',
      body: `${short} of your last 3 nights were under 6 hours, and you logged raised mood, energy or irritability. Less sleep plus more energy can be an early sign of a high (hypomania or mania), and losing sleep can make it worse. Protect your sleep tonight: keep your usual bedtime, drop late plans, and skip caffeine.` });
  }
  if (!high && r3.length >= 2 && base.length >= 5) {
    const bAvg = avg(base.map(x => x.d.asleep)), rAvg = avg(r3.map(x => x.d.asleep));
    const q = avg(r3.filter(x => x.e.quality != null).map(x => x.e.quality)) ?? 3;
    if (bAvg - rAvg >= 90 && q >= 3 && ((avg(moodOf(r3)) ?? 0) >= 1 || (avg(enOf(r3)) ?? 0) >= 4)) {
      out.push({ id: 'less-need', level: 'warn', title: 'Needing less sleep but not feeling tired',
        body: `Over the last few nights you've slept about ${dur(bAvg - rAvg)} less than usual (${hrs(rAvg)} vs ${hrs(bAvg)}) but still feel good or energetic. For some people this is one of the first signs of a mood change. Keep an eye on it.` });
    }
  }
  const lowDays = r5.filter(x => x.e.mood != null && x.e.mood <= -2).length;
  const longN = r3.filter(x => x.d.asleep > (T.max + 1.5) * 60).length;
  if (lowDays >= 3 || (longN >= 2 && (avg(moodOf(r3)) ?? 0) <= -1)) {
    out.push({ id: 'low', level: 'warn', title: longN >= 2 ? 'Long sleep with low mood' : 'Several low days', crisis: r3.some(x => x.e.mood === -3),
      body: `${lowDays >= 3 ? `Your mood has been low on ${lowDays} of the last 5 days. ` : ''}${longN >= 2 ? `You've slept much longer than usual on ${longN} of the last 3 nights. ` : ''}Long sleep and low mood can go together in depression. Try to keep your wake time steady and get morning light, even when it's hard.` });
  }
  if (r7.length >= 5) {
    const ws = circStats(r7.map(x => toMin(x.e.wake))), bs = circStats(r7.map(x => toMin(x.e.bed)));
    if (ws.sd >= 90 || bs.sd >= 120) out.push({ id: 'irregular', level: 'info', title: 'Irregular schedule',
      body: `Your ${ws.sd >= 90 ? `wake time has varied by about ±${dur(ws.sd)}` : `bedtime has varied by about ±${dur(bs.sd)}`} this week. A steady rhythm (sleep, meals, daylight) is one of the best things you can do for both sleep and mood. Start with a fixed wake time.` });
  }
  return out;
}

export function factorRows(entries) {
  const all = Object.keys(entries).sort().slice(-90).map(k => ({ k, e: entries[k], d: derive(entries[k]) })).filter(x => x.d);
  const tests = [
    { name: 'Late caffeine (under 8 h before bed)', f: x => x.e.caffLast && x.e.caff > 0 && wrap(toMin(x.e.bed) - toMin(x.e.caffLast)) < 480 },
    { name: 'Any alcohol', f: x => num(x.e.alc) > 0 },
    { name: 'Exercise 20 min+', f: x => num(x.e.exer) >= 20 },
    { name: 'Napped 30 min+', f: x => num(x.e.nap) >= 30 },
    ...TAGS.map(t => ({ name: t, f: x => (x.e.tags || []).includes(t) }))
  ];
  const rows = [];
  for (const t of tests) {
    const yes = all.filter(t.f), no = all.filter(x => !t.f(x));
    if (yes.length < 3 || no.length < 3) continue;
    const q = a => avg(a.filter(x => x.e.quality != null).map(x => x.e.quality));
    const m = a => avg(a.filter(x => x.e.mood != null).map(x => x.e.mood));
    rows.push({ name: t.name, diff: avg(yes.map(x => x.d.asleep)) - avg(no.map(x => x.d.asleep)), qa: q(yes), qb: q(no), ma: m(yes), mb: m(no), ny: yes.length, nn: no.length });
  }
  return rows.sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff)).slice(0, 6);
}

export function remMin(r, plan) { return r.anchor === 'fixed' ? toMin(r.time) : wrap(toMin(r.anchor === 'bed' ? plan.bed : plan.wake) + r.offset); }
export function remDesc(r) {
  if (r.anchor === 'fixed') return 'Every day';
  if (r.offset === 0) return r.anchor === 'bed' ? 'At bedtime' : 'At wake time';
  return `${dur(r.offset)} ${r.offset < 0 ? 'before' : 'after'} ${r.anchor === 'bed' ? 'bedtime' : 'waking'}`;
}
export const habitDone = (habitLog, entries, id, k) => (id === 'log' ? !!entries[k] : (habitLog[k] || []).includes(id));
export function streak(habitLog, entries, id) {
  let d = new Date(), n = 0;
  if (!habitDone(habitLog, entries, id, dkey(d))) d = addDays(d, -1);
  while (habitDone(habitLog, entries, id, dkey(d)) && n < 3650) { n++; d = addDays(d, -1); }
  return n;
}
