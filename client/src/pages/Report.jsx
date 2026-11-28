import { useMemo, useState } from 'react';
import { ResponsiveContainer, ComposedChart, Bar, Cell, ErrorBar, XAxis, YAxis, ReferenceLine, ReferenceArea, CartesianGrid } from 'recharts';
import { useData } from '../store.jsx';
import { Card, Seg, Tile } from '../components/ui.jsx';
import { computeAlerts, dailyMood, level, logged, mergeCheckins, moodColor, moodSwing, moodText, rhythm, series, target, MOODS, MOOD_COLORS } from '../lib/sleep.js';
import { avg, dur, fromKey } from '../lib/time.js';

const signed = v => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(1);
const AXIS = { fontSize: 10, fill: '#55657f' };

/** One-page summary to print or save as PDF for an appointment. */
export default function Report() {
  const { data, fmt } = useData();
  const [range, setRange] = useState(30);
  const [notes, setNotes] = useState(true);
  const entries = useMemo(() => mergeCheckins(data.entries, data.checkins), [data.entries, data.checkins]);
  const moods = useMemo(() => dailyMood(data.entries, data.checkins), [data.entries, data.checkins]);
  const T = target(data.settings);

  const days = series(entries, range);
  const nights = logged(days);
  const moodDays = days.filter(x => moods[x.k]);
  const moodVals = moodDays.map(x => moods[x.k].mood);
  const rounded = moodVals.map(Math.round);
  const pct = f => (rounded.length ? Math.round((rounded.filter(f).length / rounded.length) * 100) : 0);
  const swing = moodSwing(moodDays.map(x => ({ k: x.k, e: { mood: moods[x.k].mood } })));
  const r = rhythm(entries, Math.min(range, 28));
  const q = avg(nights.filter(x => x.e.quality != null).map(x => x.e.quality));
  const short = nights.filter(x => x.d.asleep < T.min * 60).length;
  const checkins = data.checkins.filter(c => c.date >= days[0].k).length;
  const alerts = data.settings.alerts ? computeAlerts(entries, data.settings, moods) : [];

  const chart = days.map(x => {
    const m = moods[x.k], bar = m ? (Math.abs(m.mood) < 0.12 ? 0.12 : m.mood) : null;
    return { k: x.k, label: fmt.short(x.k), mood: m?.mood ?? null, bar, err: m && m.min !== m.max ? [bar - m.min, m.max - bar] : null, hrs: x.d ? +(x.d.asleep / 60).toFixed(2) : null, sleep: x.d?.asleep ?? null };
  });

  const notable = days.filter(x => {
    const m = moods[x.k]?.mood;
    return (m != null && Math.abs(m) >= 2) || (x.d && (x.d.asleep < 300 || x.d.asleep > 600)) || (notes && x.e?.notes);
  }).reverse();

  const tagCounts = {};
  for (const x of days) for (const t of x.e?.tags || []) (tagCounts[t] ||= []).push(moods[x.k]?.mood);
  const tags = Object.entries(tagCounts).sort((a, b) => b[1].length - a[1].length).slice(0, 8);

  const from = fmt.day(days[0].k, { day: 'numeric', month: 'long', year: 'numeric' });
  const to = fmt.day(days[days.length - 1].k, { day: 'numeric', month: 'long', year: 'numeric' });

  return (
    <div className="report">
      <div className="report-toolbar card">
        <Seg small options={[{ v: 30, t: '30 days' }, { v: 90, t: '90 days' }]} value={range} onChange={setRange} label="Report period" />
        <label className="check"><input type="checkbox" checked={notes} onChange={e => setNotes(e.target.checked)} /><span>Include diary notes</span></label>
        <button type="button" className="btn primary" onClick={() => window.print()}>Print or save as PDF</button>
      </div>

      <Card>
        <h2 className="report-title">Sleep & mood summary</h2>
        <p className="hint">{from} – {to} · generated {new Date().toLocaleDateString([], { dateStyle: 'medium' })} · self-reported diary data</p>
        <div className="tiles report-tiles">
          <Tile k="Nights logged" v={`${nights.length} / ${range}`} s={`${moodDays.length} days with mood · ${checkins} check-ins`} />
          <Tile k="Average sleep" v={nights.length ? dur(avg(nights.map(x => x.d.asleep))) : '—'} s={`${short} night${short === 1 ? '' : 's'} under ${T.min} h`} />
          <Tile k="Sleep quality" v={q != null ? <>{q.toFixed(1)}<small>/5</small></> : '—'} s={`efficiency ${nights.length ? Math.round(avg(nights.map(x => x.d.eff)) * 100) + '%' : '—'}`} />
          <Tile k="Average mood" v={moodVals.length ? signed(avg(moodVals)) : '—'} s={`scale −3 (low) to +3 (elevated)`} />
          <Tile k="Mood mix" v={`${pct(v => v < 0)} / ${pct(v => v === 0)} / ${pct(v => v > 0)}%`} s="low / balanced / elevated" />
          <Tile k="Mood swings" v={swing == null ? '—' : swing.toFixed(1)} s="avg change day to day" />
          <Tile k="Daily rhythm" v={r.score == null ? '—' : <>{r.score.toFixed(1)}<small>/5</small></>} s="anchors on time per day" />
          <Tile k="Lowest / highest" v={moodVals.length ? `${moodText(Math.min(...rounded))} / ${moodText(Math.max(...rounded))}` : '—'} s="mood" />
        </div>
      </Card>

      <Card title="Mood">
        <ResponsiveContainer width="100%" height={200}>
          <ComposedChart data={chart} margin={{ top: 6, right: 4, left: -20, bottom: 0 }}>
            <CartesianGrid stroke="#e8eef8" vertical={false} />
            <ReferenceArea y1={-0.5} y2={0.5} fill="#10b981" fillOpacity={0.07} />
            <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={false} minTickGap={16} />
            <YAxis domain={[-3, 3]} ticks={[-3, -2, -1, 0, 1, 2, 3]} tick={AXIS} tickLine={false} axisLine={false} tickFormatter={v => (v > 0 ? '+' + v : v)} />
            <ReferenceLine y={0} stroke="#b8c4d9" />
            <Bar dataKey="bar" maxBarSize={14} radius={2} isAnimationActive={false}>
              {chart.map(d => <Cell key={d.k} fill={d.mood == null ? 'transparent' : moodColor(d.mood)} />)}
              <ErrorBar dataKey="err" width={3} strokeWidth={1} stroke="#475569" direction="y" />
            </Bar>
          </ComposedChart>
        </ResponsiveContainer>
        <div className="legend">{MOODS.map((m, i) => <span key={m.v}><i style={{ background: MOOD_COLORS[i] }} />{m.t} {m.title.toLowerCase()}</span>)}</div>
      </Card>

      <Card title="Sleep">
        <ResponsiveContainer width="100%" height={170}>
          <ComposedChart data={chart} margin={{ top: 6, right: 4, left: -24, bottom: 0 }}>
            <CartesianGrid stroke="#e8eef8" vertical={false} />
            <ReferenceArea y1={T.min} y2={T.max} fill="#10b981" fillOpacity={0.08} />
            <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={false} minTickGap={16} />
            <YAxis domain={[0, 12]} ticks={[0, 3, 6, 9, 12]} tick={AXIS} tickLine={false} axisLine={false} unit="h" />
            <Bar dataKey="hrs" maxBarSize={14} radius={[3, 3, 0, 0]} isAnimationActive={false}>
              {chart.map(d => <Cell key={d.k} fill={d.sleep == null ? 'transparent' : ({ good: '#93b4f5', ok: '#f59e0b', bad: '#ef4444' })[level(d.sleep, data.settings).cls]} />)}
            </Bar>
          </ComposedChart>
        </ResponsiveContainer>
        <p className="hint">Target band {T.min}–{T.max} h. Bars show time asleep (time in bed minus time to fall asleep and time awake).</p>
      </Card>

      {alerts.length > 0 && (
        <Card title="Current pattern notices">
          {alerts.map(a => <p className="small" key={a.id}><strong>{a.title}.</strong> <span className="muted">{a.body}</span></p>)}
        </Card>
      )}

      <Card title="Notable days">
        {notable.length ? (
          <table className="report-table">
            <thead><tr><th>Date</th><th>Mood</th><th>Sleep</th><th>{notes ? 'Tags & notes' : 'Tags'}</th></tr></thead>
            <tbody>
              {notable.map(x => {
                const m = moods[x.k];
                return (
                  <tr key={x.k}>
                    <td>{fmt.day(x.k)}</td>
                    <td>{m ? <span className="mood-pill" style={{ '--mc': moodColor(m.mood) }}>{Number.isInteger(m.mood) ? moodText(m.mood) : signed(m.mood)}</span> : '—'}</td>
                    <td>{x.d ? dur(x.d.asleep) : '—'}</td>
                    <td>{[(x.e?.tags || []).join(', '), notes && x.e?.notes].filter(Boolean).join(' · ') || '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : <p className="hint">No days with very high or low mood, very short or long sleep{notes ? ', or notes' : ''} in this period.</p>}
      </Card>

      {tags.length > 0 && (
        <Card title="Most frequent tags">
          <table className="report-table">
            <thead><tr><th>Tag</th><th>Days</th><th>Avg mood on those days</th></tr></thead>
            <tbody>{tags.map(([t, ms]) => { const v = ms.filter(m => m != null); return <tr key={t}><td>{t}</td><td>{ms.length}</td><td>{v.length ? signed(avg(v)) : '—'}</td></tr>; })}</tbody>
          </table>
        </Card>
      )}

      <p className="hint report-foot">Self-reported data from a personal sleep and mood diary ({fromKey(days[0].k).getFullYear()}). Not a medical device or diagnosis.</p>
    </div>
  );
}
