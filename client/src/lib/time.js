export const pad = n => String(n).padStart(2, '0');
export const toMin = hm => { if (!hm || !/^\d{1,2}:\d{2}/.test(hm)) return null; const [h, m] = hm.split(':').map(Number); return h * 60 + m; };
export const wrap = m => ((Math.round(m) % 1440) + 1440) % 1440;
export const toHM = min => { min = wrap(min); return pad(Math.floor(min / 60)) + ':' + pad(min % 60); };
export const dkey = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const fromKey = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
export const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
export const startOfDay = d => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
export const dateHM = d => toHM(d.getHours() * 60 + d.getMinutes());
export const num = v => (v === '' || v == null || isNaN(+v) ? 0 : +v);
export const avg = a => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);
export const todayKey = () => dkey(new Date());

export function dur(min) {
  min = Math.round(Math.abs(min));
  const h = Math.floor(min / 60), m = min % 60;
  return h ? (m ? `${h}h ${m}m` : `${h}h`) : `${m}m`;
}
export const hrs = min => (min / 60).toFixed(1) + ' h';

export function makeFmt(timeFormat) {
  const hour12 = timeFormat === '12' ? true : timeFormat === '24' ? false : undefined;
  const t = date => date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12 });
  return {
    hour12,
    t,
    min: m => { const d = startOfDay(new Date()); d.setMinutes(wrap(m)); return t(d); },
    hm: hm => { const m = toMin(hm); return m == null ? '—' : (() => { const d = startOfDay(new Date()); d.setMinutes(m); return t(d); })(); },
    day: (k, opts = { weekday: 'short', day: 'numeric', month: 'short' }) => fromKey(k).toLocaleDateString([], opts),
    short: k => fromKey(k).toLocaleDateString([], { day: 'numeric', month: 'short' })
  };
}

export function dayLabel(date, now = new Date()) {
  const diff = Math.round((startOfDay(date) - startOfDay(now)) / 864e5);
  if (diff === 0) return date.getHours() >= 18 ? 'tonight' : 'today';
  if (diff === 1) return 'tomorrow';
  if (diff === -1) return 'yesterday';
  return date.toLocaleDateString([], { weekday: 'short' });
}

/** Circular mean & SD for times of day (handles bedtimes either side of midnight). */
export function circStats(mins) {
  if (!mins.length) return null;
  const a = mins.map(m => (m / 1440) * 2 * Math.PI);
  const mean = Math.atan2(avg(a.map(Math.sin)), avg(a.map(Math.cos)));
  const meanMin = wrap((mean / (2 * Math.PI)) * 1440);
  const devs = mins.map(m => { let d = m - meanMin; if (d > 720) d -= 1440; if (d < -720) d += 1440; return d; });
  return { mean: meanMin, sd: Math.sqrt(avg(devs.map(d => d * d))) };
}

export function pearson(xs, ys) {
  const n = xs.length; if (n < 3) return null;
  const mx = avg(xs), my = avg(ys);
  let sxy = 0, sx = 0, sy = 0;
  for (let i = 0; i < n; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sx += (xs[i] - mx) ** 2; sy += (ys[i] - my) ** 2; }
  return sx && sy ? sxy / Math.sqrt(sx * sy) : null;
}

export function download(name, text, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
