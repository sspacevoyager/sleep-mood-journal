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
    caff: 0, caffLast: '', alc: 0, exer: 0, nap: 0, contact: '', activity: '', dinner: '', tags: [], notes: '' };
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

const median = a => { if (!a.length) return null; const b = [...a].sort((x, y) => x - y), m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; };
const sd = a => { const m = avg(a); return a.length > 1 ? Math.sqrt(avg(a.map(x => (x - m) ** 2))) : 0; };
const slope = ys => { // least-squares slope per step
  const n = ys.length, mx = (n - 1) / 2, my = avg(ys);
  let num = 0, den = 0;
  ys.forEach((y, x) => { num += (x - mx) * (y - my); den += (x - mx) ** 2; });
  return den ? num / den : 0;
};

/**
 * Your own normal: sleep and mood over the 4 weeks before the last 3 days.
 * Needs at least 10 logged nights; returns null otherwise.
 */
export function baseline(entries, moods = null, end = new Date()) {
  const days = series(entries, 31, end).slice(0, 28); // excludes the most recent 3 days
  const nights = logged(days).map(x => x.d.asleep);
  if (nights.length < 10) return null;
  const moodVals = days.map(x => (moods ? moods[x.k]?.mood : x.e?.mood)).filter(v => v != null);
  return {
    sleep: median(nights), sleepSd: Math.max(20, sd(nights)), nights: nights.length,
    mood: moodVals.length >= 7 ? avg(moodVals) : null, moodSd: moodVals.length >= 7 ? Math.max(0.5, sd(moodVals)) : null
  };
}

export function computeAlerts(entries, s, moods = null) {
  const T = target(s), out = [];
  const B = baseline(entries, moods);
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
  if (B && r3.length >= 2) {
    const rAvg = avg(r3.map(x => x.d.asleep));
    const drop = B.sleep - rAvg, limit = Math.max(60, 1.5 * B.sleepSd);
    const q = avg(r3.filter(x => x.e.quality != null).map(x => x.e.quality)) ?? 3;
    const upMood = (avg(moodOf(r3)) ?? 0) >= (B.mood ?? 0) + 1, upEnergy = (avg(enOf(r3)) ?? 0) >= 4;
    if (!high && drop >= limit && q >= 3 && (upMood || upEnergy)) {
      out.push({ id: 'less-need', level: 'warn', title: 'Needing less sleep but not feeling tired',
        body: `Your last few nights averaged ${dur(rAvg)}, about ${dur(drop)} less than your usual ${dur(B.sleep)}, yet you feel good or energetic. For some people this is one of the first signs of a mood change. Keep an eye on it.` });
    } else if (!high && drop >= limit) {
      out.push({ id: 'sleep-drop', level: 'info', title: 'Sleeping less than usual',
        body: `Your last few nights averaged ${dur(rAvg)}, about ${dur(drop)} below your usual ${dur(B.sleep)} (based on ${B.nights} nights over the past month).` });
    }
  } else if (!high && r3.length >= 2 && base.length >= 5) {
    const bAvg = avg(base.map(x => x.d.asleep)), rAvg = avg(r3.map(x => x.d.asleep));
    const q = avg(r3.filter(x => x.e.quality != null).map(x => x.e.quality)) ?? 3;
    if (bAvg - rAvg >= 90 && q >= 3 && ((avg(moodOf(r3)) ?? 0) >= 1 || (avg(enOf(r3)) ?? 0) >= 4)) {
      out.push({ id: 'less-need', level: 'warn', title: 'Needing less sleep but not feeling tired',
        body: `Over the last few nights you've slept about ${dur(bAvg - rAvg)} less than usual (${hrs(rAvg)} vs ${hrs(bAvg)}) but still feel good or energetic. For some people this is one of the first signs of a mood change. Keep an eye on it.` });
    }
  }
  // Sleep getting shorter night after night
  const last4 = series(entries, 4);
  if (!high && last4.every(x => x.d) && last4.slice(1).every((x, i) => x.d.asleep < last4[i].d.asleep - 10)) {
    const total = last4[0].d.asleep - last4[3].d.asleep;
    if (total >= 60 && (!B || last4[3].d.asleep < B.sleep - 30)) {
      out.push({ id: 'sleep-decline', level: 'info', title: 'Sleep getting shorter each night',
        body: `Your sleep has dropped three nights in a row, from ${dur(last4[0].d.asleep)} to ${dur(last4[3].d.asleep)}. Try to protect tonight's sleep window.` });
    }
  }
  // Mood trending up or down over several days
  const m5 = series(entries, 5).map(x => (moods ? moods[x.k]?.mood : x.e?.mood));
  const known = m5.filter(v => v != null);
  if (known.length >= 4 && m5[4] != null) {
    const k = slope(known), ref = B?.mood ?? 0, spread = B?.moodSd ?? 1;
    const latest = m5[4];
    if (k >= 0.3 && latest >= Math.max(1, ref + 1.5 * spread) && !out.some(a => a.id === 'short-high')) {
      out.push({ id: 'mood-rising', level: 'warn', title: 'Mood rising for several days',
        body: `Your mood has climbed steadily over the last ${known.length} days, to ${moodText(latest)}${B?.mood != null ? `, well above your usual (${(B.mood > 0 ? '+' : '') + B.mood.toFixed(1)})` : ''}. Keep your sleep and routine steady, and watch for needing less sleep.` });
    } else if (k <= -0.3 && latest <= Math.min(-1, ref - 1.5 * spread)) {
      out.push({ id: 'mood-falling', level: 'warn', title: 'Mood falling for several days',
        body: `Your mood has dropped steadily over the last ${known.length} days, to ${moodText(latest)}${B?.mood != null ? `, well below your usual (${(B.mood > 0 ? '+' : '') + B.mood.toFixed(1)})` : ''}. Keep your wake time steady, get daylight, and consider reaching out to someone.` });
    }
  }
  const lowDays = (moods ? series(entries, 5).map(x => moods[x.k]?.mood) : r5.map(x => x.e.mood)).filter(v => v != null && v <= -2).length;
  const longN = r3.filter(x => x.d.asleep > (T.max + 1.5) * 60).length;
  if (lowDays >= 3 || (longN >= 2 && (avg(moodOf(r3)) ?? 0) <= -1)) {
    if (out.some(a => a.id === 'mood-falling')) out.splice(out.findIndex(a => a.id === 'mood-falling'), 1);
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

/** Random id that works without a secure context (crypto.randomUUID needs HTTPS). */
export function newId() {
  const b = crypto.getRandomValues(new Uint8Array(12));
  return Array.from(b, x => x.toString(36).padStart(2, '0')).join('').slice(0, 20);
}

const mean = a => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);

/**
 * One mood value per day, plus that day's range. The diary rating wins when present;
 * otherwise the average of the day's check-ins is used.
 */
export function dailyMood(entries, checkins = []) {
  const map = {};
  for (const c of checkins) (map[c.date] ||= { vals: [], n: 0 }).vals.push(c.mood), map[c.date].n++;
  for (const [k, e] of Object.entries(entries)) if (e.mood != null) (map[k] ||= { vals: [], n: 0 }).diary = e.mood;
  const out = {};
  for (const [k, d] of Object.entries(map)) {
    const all = d.diary != null ? [...d.vals, d.diary] : d.vals;
    if (!all.length) continue;
    out[k] = { mood: d.diary ?? Math.round(mean(d.vals) * 10) / 10, min: Math.min(...all), max: Math.max(...all), checkins: d.n };
  }
  return out;
}

/** Diary entries with mood/energy/anxiety/irritability filled in from check-ins where the diary left them blank. */
export function mergeCheckins(entries, checkins = []) {
  if (!checkins.length) return entries;
  const by = {};
  for (const c of checkins) (by[c.date] ||= []).push(c);
  const out = { ...entries };
  for (const [k, list] of Object.entries(by)) {
    if (!out[k]) continue;
    const e = { ...out[k] };
    for (const f of ['mood', 'energy', 'anxiety', 'irrit']) {
      if (e[f] != null) continue;
      const v = mean(list.filter(c => c[f] != null).map(c => c[f]));
      if (v != null) e[f] = Math.round(v);
    }
    out[k] = e;
  }
  return out;
}

export const ANCHORS = [
  { key: 'wake', label: 'Got up' },
  { key: 'contact', label: 'First contact with someone' },
  { key: 'activity', label: 'Started work or main activity' },
  { key: 'dinner', label: 'Dinner' },
  { key: 'bed', label: 'Went to bed' }
];

/**
 * Anchor times for calendar day `k`. A morning diary entry records that morning's wake time,
 * and the previous day's contact/activity/dinner and bedtime, so day k spans two entries.
 */
function anchorsFor(entries, k) {
  const today = entries[k], next = entries[dkey(addDays(fromKey(k), 1))];
  return { wake: today?.wake || '', contact: next?.contact || '', activity: next?.activity || '', dinner: next?.dinner || '', bed: next?.bed || '' };
}

/**
 * Daily rhythm regularity, after the Social Rhythm Metric: an anchor counts as a "hit" when it
 * happens within 45 minutes of your habitual time (its average over the past 4 weeks).
 * The score is the average number of hits per day (0–5) over the last `days` complete days,
 * counting only days with at least 3 anchors recorded.
 */
export function rhythm(entries, days = 7, end = new Date()) {
  const keys = n => Array.from({ length: n }, (_, i) => dkey(addDays(end, -n + i))); // ends yesterday
  const habit = {};
  for (const a of ANCHORS) {
    const mins = keys(28).map(k => toMin(anchorsFor(entries, k)[a.key])).filter(m => m != null);
    habit[a.key] = mins.length >= 4 ? circStats(mins) : null;
  }
  const hitsPerAnchor = Object.fromEntries(ANCHORS.map(a => [a.key, { hits: 0, n: 0 }]));
  const scores = [];
  for (const k of keys(days)) {
    const day = anchorsFor(entries, k);
    let recorded = 0, hits = 0;
    for (const a of ANCHORS) {
      const m = toMin(day[a.key]);
      if (m == null || !habit[a.key]) continue;
      recorded++;
      hitsPerAnchor[a.key].n++;
      let d = Math.abs(m - habit[a.key].mean); if (d > 720) d = 1440 - d;
      if (d <= 45) { hits++; hitsPerAnchor[a.key].hits++; }
    }
    if (recorded >= 3) scores.push((hits / recorded) * 5);
  }
  return {
    score: scores.length >= 3 ? avg(scores) : null,
    days: scores.length,
    anchors: ANCHORS.map(a => ({ ...a, mean: habit[a.key]?.mean ?? null, sd: habit[a.key]?.sd ?? null, ...hitsPerAnchor[a.key] }))
  };
}
