import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ResponsiveContainer, ComposedChart, LineChart, Bar, Line, Cell, ErrorBar, XAxis, YAxis, Tooltip, ReferenceLine, ReferenceArea, Brush, CartesianGrid } from 'recharts';
import { useData } from '../store.jsx';
import { Card, Seg, Tile } from '../components/ui.jsx';
import { baseline, rhythm, computeAlerts, dailyMood, factorRows, level, logged, mergeCheckins, moodColor, moodLabel, moodSwing, moodText, MOODS, series, sleepDebt, target, MOOD_COLORS } from '../lib/sleep.js';
import YearCalendar from '../components/YearCalendar.jsx';
import { addDays, avg, circStats, dkey, dur, fromKey, pearson, toMin } from '../lib/time.js';

const RANGES = [{ v: 14, t: '2W' }, { v: 30, t: '1M' }, { v: 90, t: '3M' }, { v: 180, t: '6M' }];
const VIEWS = [{ v: 'day', t: 'Daily' }, { v: 'week', t: 'Weekly' }];
const C = { primary: '#2563eb', grid: '#e8eef8', axis: '#7b8aa5', good: '#3b82f6', ok: '#f59e0b', bad: '#ef4444' };
const loadUI = () => { try { return JSON.parse(localStorage.getItem('insights.ui')) || {}; } catch { return {}; } };
const signed = v => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(1);

export default function Insights() {
  const { data, fmt } = useData();
  const { settings, plan, checkins } = data;
  const entries = useMemo(() => mergeCheckins(data.entries, checkins), [data.entries, checkins]);
  const moods = useMemo(() => dailyMood(data.entries, checkins), [data.entries, checkins]);
  const [ui, setUIState] = useState(() => ({ range: 30, view: 'day', sym: ['energy', 'anxiety'], ...loadUI() }));
  const setUI = p => setUIState(u => { const n = { ...u, ...p }; try { localStorage.setItem('insights.ui', JSON.stringify(n)); } catch {} return n; });
  const total = Object.keys(entries).length + checkins.length;

  const days = useMemo(() => {
    const s = series(entries, ui.range);
    // 7-day rolling averages use the days before the range too, so the line starts correctly.
    const look = series(entries, ui.range + 6);
    return s.map((x, i) => {
      const win = look.slice(i, i + 7);
      const winMoods = win.map(y => moods[y.k]?.mood).filter(v => v != null);
      const sleeps = win.filter(y => y.e).map(y => y.d.asleep / 60);
      const m = moods[x.k], mood = m ? m.mood : null;
      const bar = mood == null ? null : Math.abs(mood) < 0.12 ? 0.12 : mood;
      return {
        k: x.k, label: fmt.short(x.k), title: fmt.day(x.k), mood, bar,
        min: m?.min ?? null, max: m?.max ?? null, checkins: m?.checkins || 0,
        err: m && m.min !== m.max ? [bar - m.min, m.max - bar] : null,
        avg: winMoods.length >= 2 ? avg(winMoods) : null,
        sleep: x.d ? x.d.asleep : null, hrs: x.d ? +(x.d.asleep / 60).toFixed(2) : null,
        sleepAvg: sleeps.length >= 2 ? +avg(sleeps).toFixed(2) : null,
        energy: x.e?.energy ?? null, anxiety: x.e?.anxiety ?? null, irrit: x.e?.irrit ?? null
      };
    });
  }, [entries, moods, ui.range, fmt]);

  const weeks = useMemo(() => {
    const map = new Map();
    for (const d of days) {
      const date = fromKey(d.k), wk = dkey(addDays(date, -((date.getDay() + 6) % 7)));
      if (!map.has(wk)) map.set(wk, { k: wk, label: fmt.short(wk), title: `Week of ${fmt.day(wk)}`, moods: [], sleeps: [] });
      if (d.mood != null) map.get(wk).moods.push(d.mood);
      if (d.sleep != null) map.get(wk).sleeps.push(d.sleep);
    }
    return [...map.values()].map(w => {
      const a = w.moods.length ? avg(w.moods) : null;
      return { ...w, avg: a, bar: a == null ? null : Math.abs(a) < 0.12 ? 0.12 * (a < 0 ? -1 : 1) : a, mood: a,
        min: w.moods.length ? Math.min(...w.moods) : null, max: w.moods.length ? Math.max(...w.moods) : null,
        n: w.moods.length, sleep: w.sleeps.length ? avg(w.sleeps) : null };
    });
  }, [days, fmt]);

  if (!total) {
    return (
      <Card title="Insights">
        <p className="hint">Insights appear once you start logging in the Diary: your mood over time, sleep debt, how regular your schedule is, and what helps or hurts your sleep.</p>
        <div className="btn-row"><Link className="btn primary" to="/diary">Log last night</Link></div>
      </Card>
    );
  }

  const T = target(settings);
  const inRange = logged(series(entries, ui.range));
  const r7 = logged(series(entries, 7));
  const debt = sleepDebt(entries, settings, 7), debt14 = sleepDebt(entries, settings, 14);
  const rangeKeys = series(entries, ui.range).map(x => x.k).filter(k => moods[k]);
  const moodVals = rangeKeys.map(k => Math.round(moods[k].mood));
  const moodAvg = avg(rangeKeys.map(k => moods[k].mood));
  const swing = moodSwing(rangeKeys.map(k => ({ k, e: { mood: moods[k].mood } })));
  const bs = r7.length >= 3 ? circStats(r7.map(x => toMin(x.e.bed))) : null;
  const ws = r7.length >= 3 ? circStats(r7.map(x => toMin(x.e.wake))) : null;
  const reg = ws ? Math.max(ws.sd, bs.sd) : null;
  const q = avg(r7.filter(x => x.e.quality != null).map(x => x.e.quality));
  const eff = avg(r7.map(x => x.d.eff));
  const alerts = settings.alerts ? computeAlerts(entries, settings, moods) : [];
  const B = baseline(entries, moods);
  const corrSet = inRange.filter(x => x.e.mood != null);
  const corr = corrSet.length >= 10 ? pearson(corrSet.map(x => x.d.asleep), corrSet.map(x => x.e.mood)) : null;
  const chartData = ui.view === 'week' ? weeks : days;
  const rangeName = RANGES.find(r => r.v === ui.range).t;

  return (
    <>
      {alerts.length > 0 && <Alerts alerts={alerts} plan={settings.warnPlan} />}

      <div className="report-link">
        <span className="hint">Seeing a doctor or therapist? Bring a one-page summary.</span>
        <Link className="btn sm" to="/report">Appointment report</Link>
      </div>

      <div className="toolbar">
        <Seg options={RANGES} value={ui.range} onChange={range => setUI({ range })} label="Time range" small />
        <Seg options={VIEWS} value={ui.view} onChange={view => setUI({ view })} label="Group by" small />
      </div>

      <Card title="Mood over time" action={<span className="hint">{moodVals.length} days logged</span>}>
        <div className="chart-wrap">
          <ResponsiveContainer width="100%" height={240}>
            <ComposedChart data={chartData} margin={{ top: 8, right: 6, left: -18, bottom: 0 }}>
              <CartesianGrid stroke={C.grid} vertical={false} />
              <ReferenceArea y1={-0.5} y2={0.5} fill="#10b981" fillOpacity={0.07} />
              <XAxis dataKey="label" tick={{ fontSize: 11, fill: C.axis }} tickLine={false} axisLine={false} minTickGap={18} />
              <YAxis domain={[-3, 3]} ticks={[-3, -2, -1, 0, 1, 2, 3]} tick={{ fontSize: 11, fill: C.axis }} tickLine={false} axisLine={false} tickFormatter={v => (v > 0 ? '+' + v : v)} />
              <ReferenceLine y={0} stroke="#b8c4d9" />
              <Tooltip content={<MoodTip weekly={ui.view === 'week'} />} cursor={{ fill: 'rgba(37,99,235,0.06)' }} />
              <Bar dataKey="bar" maxBarSize={22} radius={3} isAnimationActive={false}>
                {chartData.map(d => <Cell key={d.k} fill={d.mood == null ? 'transparent' : moodColor(d.mood)} />)}
                {ui.view === 'day' && <ErrorBar dataKey="err" width={5} strokeWidth={1.5} stroke="#475569" direction="y" />}
              </Bar>
              {ui.view === 'day'
                ? <Line dataKey="avg" type="monotone" stroke={C.primary} strokeWidth={2.5} dot={false} connectNulls isAnimationActive={false} />
                : <>
                  <Line dataKey="max" type="monotone" stroke="#f59e0b" strokeDasharray="4 3" strokeWidth={1.5} dot={{ r: 2 }} connectNulls isAnimationActive={false} />
                  <Line dataKey="min" type="monotone" stroke="#4f46e5" strokeDasharray="4 3" strokeWidth={1.5} dot={{ r: 2 }} connectNulls isAnimationActive={false} />
                </>}
              {ui.view === 'day' && ui.range >= 90 && <Brush dataKey="label" height={22} stroke={C.primary} travellerWidth={8} />}
            </ComposedChart>
          </ResponsiveContainer>
        </div>
        <div className="legend">
          {ui.view === 'day'
            ? <><span><i style={{ background: C.primary, height: 3 }} />7-day trend</span><span><i style={{ background: '#10b981', opacity: 0.3 }} />Balanced zone</span><span><i style={{ background: '#475569', width: 2 }} />Range within the day</span></>
            : <><span><i style={{ background: '#f59e0b', height: 3 }} />Highest that week</span><span><i style={{ background: '#4f46e5', height: 3 }} />Lowest that week</span></>}
        </div>
        <MoodMix values={moodVals} />
        {corr != null && Math.abs(corr) >= 0.3 && (
          <div className="note">
            {corr < 0 ? <><strong>For you, shorter nights tend to come with higher mood.</strong> Worth watching: for some people, sleeping less is an early sign of a high.</>
              : <><strong>For you, better-slept nights tend to come with better mood.</strong> Protecting your sleep is likely to pay off.</>}
            <span className="faint"> (Based on {corrSet.length} days; a correlation, not proof of cause.)</span>
          </div>
        )}
      </Card>

      <YearCalendar moods={moods} />

      <Card title={`Summary · ${rangeName === '2W' ? 'last 2 weeks' : rangeName === '1M' ? 'last month' : rangeName === '3M' ? 'last 3 months' : 'last 6 months'}`}>
        <p className="hint" style={{ marginTop: -4, marginBottom: 10 }}>
          {B ? <>Your usual over the past month: <strong>{dur(B.sleep)}</strong> sleep{B.mood != null && <>, mood <strong>{signed(B.mood)}</strong></>}. Alerts compare recent days with this.</>
            : 'After about 2 weeks of logging, alerts start comparing recent days with your own usual sleep and mood.'}
        </p>
        <div className="tiles">
          <Tile k="Avg mood" v={moodAvg != null ? signed(moodAvg) : '—'} s={moodAvg == null ? '' : moodAvg >= 1.5 ? 'elevated' : moodAvg <= -1.5 ? 'low' : 'around balanced'} />
          <Tile k="Mood swings" v={swing == null ? '—' : swing < 0.7 ? 'Stable' : swing < 1.3 ? 'Moderate' : 'Large'} s={swing == null ? 'need more days' : `avg change ${swing.toFixed(1)} / day`} />
          <Tile k="Avg sleep" v={inRange.length ? dur(avg(inRange.map(x => x.d.asleep))) : '—'} s={`target ${T.min}–${T.max} h`} />
          <Tile k="Sleep debt (7 d)" v={dur(debt.min)} tone={debt.min > 300 ? 'bad' : debt.min > 90 ? 'ok' : 'good'} s={`${debt.n} night${debt.n === 1 ? '' : 's'} logged`} />
          <Tile k="Quality (7 d)" v={q != null ? <>{q.toFixed(1)}<small>/5</small></> : '—'} s={`efficiency ${eff != null ? Math.round(eff * 100) + '%' : '—'}`} />
          <Tile k="Regularity (7 d)" v={reg == null ? '—' : reg <= 30 ? 'Steady' : reg <= 60 ? 'Fair' : 'Irregular'} s={ws ? `bed ${fmt.min(bs.mean)} ±${dur(bs.sd)}` : 'need 3+ nights'} />
        </div>
      </Card>

      <RhythmCard entries={entries} />

      <Card title="Energy, anxiety & irritability">
        <div className="chips" role="group" aria-label="Show lines">
          {[['energy', 'Energy (1–5)'], ['anxiety', 'Anxiety (0–3)'], ['irrit', 'Irritability (0–3)']].map(([k, l]) => (
            <button key={k} type="button" className={`chip chip-${k}`} aria-pressed={ui.sym.includes(k)}
              onClick={() => setUI({ sym: ui.sym.includes(k) ? ui.sym.filter(x => x !== k) : [...ui.sym, k] })}>{l}</button>
          ))}
        </div>
        <div className="chart-wrap">
          <ResponsiveContainer width="100%" height={180}>
            <LineChart data={days} margin={{ top: 10, right: 6, left: -24, bottom: 0 }}>
              <CartesianGrid stroke={C.grid} vertical={false} />
              <XAxis dataKey="label" tick={{ fontSize: 11, fill: C.axis }} tickLine={false} axisLine={false} minTickGap={18} />
              <YAxis domain={[0, 5]} ticks={[0, 1, 2, 3, 4, 5]} tick={{ fontSize: 11, fill: C.axis }} tickLine={false} axisLine={false} />
              <Tooltip content={<SymTip />} />
              {ui.sym.includes('energy') && <Line dataKey="energy" stroke="#0ea5e9" strokeWidth={2} dot={{ r: 2.5 }} connectNulls isAnimationActive={false} />}
              {ui.sym.includes('anxiety') && <Line dataKey="anxiety" stroke="#8b5cf6" strokeWidth={2} dot={{ r: 2.5 }} connectNulls isAnimationActive={false} />}
              {ui.sym.includes('irrit') && <Line dataKey="irrit" stroke="#ef4444" strokeWidth={2} dot={{ r: 2.5 }} connectNulls isAnimationActive={false} />}
            </LineChart>
          </ResponsiveContainer>
        </div>
      </Card>

      <Card title="Sleep">
        <div className="chart-wrap">
          <ResponsiveContainer width="100%" height={200}>
            <ComposedChart data={days} margin={{ top: 8, right: 6, left: -24, bottom: 0 }}>
              <CartesianGrid stroke={C.grid} vertical={false} />
              <ReferenceArea y1={T.min} y2={T.max} fill="#10b981" fillOpacity={0.08} />
              <XAxis dataKey="label" tick={{ fontSize: 11, fill: C.axis }} tickLine={false} axisLine={false} minTickGap={18} />
              <YAxis domain={[0, 12]} ticks={[0, 3, 6, 9, 12]} tick={{ fontSize: 11, fill: C.axis }} tickLine={false} axisLine={false} unit="h" />
              <Tooltip content={<SleepTip />} cursor={{ fill: 'rgba(37,99,235,0.06)' }} />
              <Bar dataKey="hrs" maxBarSize={22} radius={[4, 4, 0, 0]} isAnimationActive={false}>
                {days.map(d => <Cell key={d.k} fill={d.sleep == null ? 'transparent' : ({ good: '#93b4f5', ok: C.ok, bad: C.bad })[level(d.sleep, settings).cls]} />)}
              </Bar>
              <Line dataKey="sleepAvg" type="monotone" stroke={C.primary} strokeWidth={2.5} dot={false} connectNulls isAnimationActive={false} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
        <div className="legend">
          <span><i style={{ background: '#93b4f5' }} />In range</span><span><i style={{ background: C.ok }} />A bit short</span>
          <span><i style={{ background: C.bad }} />Too short</span><span><i style={{ background: C.primary, height: 3 }} />7-day average</span>
          <span><i style={{ background: '#10b981', opacity: 0.3 }} />Target</span>
        </div>
      </Card>

      <Card title="Sleep debt">
        {debt.n < 3 ? <p className="hint">Log at least 3 nights this week to estimate your sleep debt.</p> : <>
          <p>Over the last {debt.n} logged nights you slept <strong>{dur(Math.abs(debt.net))} {debt.net >= 0 ? 'less' : 'more'}</strong> than your {T.target} h target. 14-day debt: {dur(debt14.min)}.</p>
          <div className="meter" aria-hidden="true"><div className={debt.min > 300 ? 'bad' : debt.min > 90 ? 'ok' : 'good'} style={{ width: `${Math.min(100, (debt.min / 600) * 100)}%` }} /></div>
          {debt.min > 30 ? <RecoveryPlan debt={debt.min} plan={plan} /> : debt.net < -420
            ? <div className="note">You're sleeping well above your target. That's fine after an illness or a hard week. If it lasts and comes with low mood or low energy, mention it to a health professional.</div>
            : <p className="hint" style={{ marginTop: 10 }}>You're on track. Nice.</p>}
        </>}
      </Card>

      <Factors />

      {!settings.alerts && (
        <Card>
          <p className="hint">Pattern alerts are off. Turn them on to watch for early warning signs such as less sleep with more energy, or long sleep with low mood.</p>
          <div className="btn-row"><Link className="btn sm" to="/settings">Turn on in Settings</Link></div>
        </Card>
      )}
    </>
  );
}

function Alerts({ alerts, plan }) {
  const warn = alerts.some(a => a.level === 'warn');
  const has = plan.signs || plan.helps || plan.contacts;
  return (
    <Card title="Pattern notices" className="card-alert">
      {alerts.map(a => (
        <div key={a.id} className={`alert ${a.level}`}>
          <h4>{a.title}</h4>
          <p>{a.body}{a.crisis && <strong> If you're having thoughts of harming yourself, contact your local emergency number or a crisis line now.</strong>}</p>
        </div>
      ))}
      {warn && (has ? (
        <div className="my-plan">
          <h3>My plan</h3>
          {plan.signs && <p><strong>Warning signs:</strong> {plan.signs}</p>}
          {plan.helps && <p><strong>What helps:</strong> {plan.helps}</p>}
          {plan.contacts && <p><strong>Contact:</strong> {plan.contacts}</p>}
        </div>
      ) : (
        <p className="hint" style={{ marginTop: 10 }}>If this pattern looks familiar, consider checking in with your care team or someone you trust.{' '}
          <Link to="/settings">Add your warning-signs plan</Link></p>
      ))}
    </Card>
  );
}

function MoodMix({ values }) {
  if (values.length < 3) return null;
  const counts = MOODS.map(m => values.filter(v => v === m.v).length);
  const pct = c => (c / values.length) * 100;
  const low = values.filter(v => v < 0).length, bal = values.filter(v => v === 0).length, high = values.filter(v => v > 0).length;
  return (
    <div className="mix">
      <div className="mix-bar" role="img" aria-label={`Mood mix: ${Math.round(pct(low))}% low, ${Math.round(pct(bal))}% balanced, ${Math.round(pct(high))}% elevated`}>
        {counts.map((c, i) => c > 0 && <span key={i} style={{ width: `${pct(c)}%`, background: MOOD_COLORS[i] }} title={`${MOODS[i].title}: ${c} day${c > 1 ? 's' : ''}`} />)}
      </div>
      <div className="mix-legend">
        <span><b>{Math.round(pct(low))}%</b> low</span><span><b>{Math.round(pct(bal))}%</b> balanced</span><span><b>{Math.round(pct(high))}%</b> elevated</span>
      </div>
    </div>
  );
}

function RecoveryPlan({ debt, plan }) {
  const { fmt } = useData();
  const extra = Math.min(60, Math.max(30, Math.ceil(debt / 7 / 15) * 15));
  const nights = Math.ceil(debt / extra);
  return (
    <>
      <h3>Recovery plan</h3>
      <ul className="timeline">
        <li><span className="t">{fmt.min(toMin(plan.bed) - extra)}</span><span><span className="l">Go to bed {extra} min earlier for about {nights} night{nights > 1 ? 's' : ''}</span>
          <span className="d">Instead of your usual {fmt.hm(plan.bed)}. Paying it back gradually works better than one long lie-in.</span></span></li>
        <li><span className="t">{fmt.hm(plan.wake)}</span><span><span className="l">Keep your wake time</span>
          <span className="d">Sleeping in more than an hour shifts your body clock and can unsettle your mood. If you need more, take a 20-min nap before {fmt.min(900)} instead.</span></span></li>
      </ul>
      {debt > 600 && <div className="note warn">That's a big debt. If you can't sleep even when you have the time, or this keeps happening, it's worth talking to a doctor.</div>}
    </>
  );
}

function Factors() {
  const { data } = useData();
  const rows = factorRows(data.entries);
  return (
    <Card title="What affects your sleep">
      {rows.length ? rows.map(f => (
        <div className="factor" key={f.name}>
          <b>{f.name}</b>
          <span className={f.diff < 0 ? 'neg' : 'pos'}>{f.diff < 0 ? '−' : '+'}{dur(f.diff)} sleep</span>
          <span className="muted">
            {f.qa != null && f.qb != null ? `Quality ${f.qa.toFixed(1)} vs ${f.qb.toFixed(1)} · ` : ''}
            {f.ma != null && f.mb != null ? `mood ${signed(f.ma)} vs ${signed(f.mb)} · ` : ''}{f.ny} vs {f.nn} days
          </span>
        </div>
      )) : <p className="hint">Keep logging habits and tags. Once you have at least 3 days with and 3 without something (late caffeine, alcohol, exercise, a tag), you'll see how it affects your sleep and mood.</p>}
    </Card>
  );
}

function MoodTip({ active, payload, weekly }) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  return (
    <div className="chart-tip">
      <b>{p.title}</b>
      {weekly ? (p.n ? <>
        <div>Average mood {signed(p.avg)} ({moodLabel(p.avg).toLowerCase()})</div>
        <div>Range {moodText(p.min)} to {moodText(p.max)} · {p.n} day{p.n > 1 ? 's' : ''}</div>
        {p.sleep != null && <div>Avg sleep {dur(p.sleep)}</div>}
      </> : <div className="muted">No mood logged</div>) : <>
        {p.mood != null ? <div><span className="sw" style={{ background: moodColor(p.mood) }} />Mood {Number.isInteger(p.mood) ? moodText(p.mood) : signed(p.mood)} · {moodLabel(p.mood)}</div> : <div className="muted">No mood logged</div>}
        {p.min != null && p.min !== p.max && <div>Range {moodText(p.min)} to {moodText(p.max)}</div>}
        {p.checkins > 0 && <div>{p.checkins} check-in{p.checkins > 1 ? 's' : ''}</div>}
        {p.avg != null && <div>7-day trend {signed(p.avg)}</div>}
        {p.sleep != null && <div>Sleep {dur(p.sleep)}</div>}
      </>}
    </div>
  );
}
function SymTip({ active, payload }) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  return <div className="chart-tip"><b>{p.title}</b>
    {p.energy != null && <div>Energy {p.energy}/5</div>}{p.anxiety != null && <div>Anxiety {p.anxiety}/3</div>}{p.irrit != null && <div>Irritability {p.irrit}/3</div>}
    {p.energy == null && p.anxiety == null && p.irrit == null && <div className="muted">Nothing logged</div>}</div>;
}
function SleepTip({ active, payload }) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  return <div className="chart-tip"><b>{p.title}</b>{p.sleep != null ? <div>{dur(p.sleep)} asleep</div> : <div className="muted">Not logged</div>}{p.sleepAvg != null && <div>7-day avg {p.sleepAvg.toFixed(1)} h</div>}</div>;
}

function RhythmCard({ entries }) {
  const { fmt } = useData();
  const r = useMemo(() => rhythm(entries), [entries]);
  const label = r.score == null ? null : r.score >= 4 ? 'Very regular' : r.score >= 3 ? 'Fairly regular' : 'Irregular';
  return (
    <Card title="Daily rhythm" action={r.score != null && <span className="pill">{r.score.toFixed(1)} / 5</span>}>
      {r.score == null ? (
        <p className="hint">Fill in "Yesterday's rhythm" in the diary (first contact, start of activity, dinner) for a few days. Together with your sleep times, it shows how regular your days are. Steady daily anchors are one of the most effective ways to keep sleep and mood stable.</p>
      ) : <>
        <p className="hint"><strong>{label}</strong> over the last {r.days} days: on average, {r.score.toFixed(1)} of your 5 daily anchors happened within 45 minutes of their usual time.</p>
        <div className="anchors">
          {r.anchors.map(a => {
            const pct = a.n ? Math.round((a.hits / a.n) * 100) : null;
            return (
              <div className="anchor" key={a.key}>
                <span className="an">{a.label}</span>
                <span className="at">{a.mean != null ? <>{fmt.min(a.mean)} <span className="faint">±{dur(a.sd)}</span></> : <span className="faint">not enough data</span>}</span>
                <div className="meter" aria-label={pct == null ? 'no data' : `${pct}% on time`}><div className={pct == null ? '' : pct >= 70 ? 'good' : pct >= 40 ? 'ok' : 'bad'} style={{ width: `${pct ?? 0}%` }} /></div>
              </div>
            );
          })}
        </div>
        {r.score < 3 && <div className="note">Pick the anchor that varies most and keep it within half an hour every day, weekends included. A fixed wake time is usually the easiest place to start.</div>}
      </>}
    </Card>
  );
}
