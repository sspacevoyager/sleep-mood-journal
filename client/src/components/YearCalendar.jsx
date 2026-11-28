import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useData } from '../store.jsx';
import { Card, Seg } from './ui.jsx';
import { derive, level, moodColor, moodLabel, moodText, MOOD_COLORS, MOODS } from '../lib/sleep.js';
import { addDays, dkey, dur, startOfDay } from '../lib/time.js';

const SLEEP_COLORS = { good: '#60a5fa', ok: '#f59e0b', bad: '#ef4444' };
const DAYS = ['Mon', '', 'Wed', '', 'Fri', '', 'Sun'];

/** Twelve months at a glance, one square per day, like the "life chart" used in mood care. */
export default function YearCalendar({ moods }) {
  const { data, fmt } = useData();
  const [mode, setMode] = useState('mood');
  const [sel, setSel] = useState(null);
  const scroller = useRef(null);

  const weeks = useMemo(() => {
    const today = startOfDay(new Date());
    const end = addDays(today, 6 - ((today.getDay() + 6) % 7)); // Sunday of this week
    const start = addDays(end, -7 * 53 + 1);
    const cols = [];
    for (let w = 0; w < 53; w++) {
      const col = [];
      for (let d = 0; d < 7; d++) {
        const date = addDays(start, w * 7 + d), k = dkey(date);
        col.push({ k, date, future: date > today });
      }
      cols.push(col);
    }
    return cols;
  }, []);

  useEffect(() => { if (scroller.current) scroller.current.scrollLeft = scroller.current.scrollWidth; }, []);

  const colorOf = k => {
    if (mode === 'mood') return moods[k] ? moodColor(moods[k].mood) : null;
    const d = derive(data.entries[k]);
    return d ? SLEEP_COLORS[level(d.asleep, data.settings).cls] : null;
  };
  const logged = weeks.flat().filter(c => !c.future && colorOf(c.k)).length;
  const s = sel && { k: sel, m: moods[sel], e: data.entries[sel], d: derive(data.entries[sel]) };

  return (
    <Card title="Year at a glance" action={<Seg small options={[{ v: 'mood', t: 'Mood' }, { v: 'sleep', t: 'Sleep' }]} value={mode} onChange={setMode} label="Colour by" />}>
      <p className="hint">{logged} of the last 365 days logged. Tap a day for details.</p>
      <div className="year-scroll" ref={scroller}>
        <div className="year-grid" role="grid" aria-label={`Daily ${mode} for the last 12 months`}>
          <div className="year-col year-labels" aria-hidden="true">{DAYS.map((d, i) => <span key={i}>{d}</span>)}</div>
          {weeks.map((col, wi) => (
            <div className="year-col" key={wi} role="row">
              <span className="year-month" aria-hidden="true">{col[0].date.getDate() <= 7 ? col[0].date.toLocaleDateString([], { month: 'short' }) : ''}</span>
              {col.map(c => {
                const color = c.future ? null : colorOf(c.k);
                return (
                  <button key={c.k} type="button" role="gridcell" disabled={c.future}
                    className={`year-cell ${sel === c.k ? 'sel' : ''} ${c.future ? 'future' : ''}`}
                    style={color ? { background: color } : undefined}
                    aria-label={`${fmt.day(c.k)}${color ? '' : ', not logged'}`}
                    onClick={() => setSel(sel === c.k ? null : c.k)} />
                );
              })}
            </div>
          ))}
        </div>
      </div>
      <div className="legend">
        {mode === 'mood'
          ? MOODS.map((m, i) => <span key={m.v}><i style={{ background: MOOD_COLORS[i] }} />{m.t}</span>)
          : <><span><i style={{ background: SLEEP_COLORS.good }} />In range</span><span><i style={{ background: SLEEP_COLORS.ok }} />A bit short</span><span><i style={{ background: SLEEP_COLORS.bad }} />Too short</span></>}
      </div>
      {s && (
        <div className="day-detail">
          <b>{fmt.day(s.k, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</b>
          <div className="muted">
            {s.m ? <>Mood {moodText(s.m.mood)} ({moodLabel(s.m.mood).toLowerCase()}){s.m.min !== s.m.max && `, range ${moodText(s.m.min)} to ${moodText(s.m.max)}`}{s.m.checkins ? ` · ${s.m.checkins} check-in${s.m.checkins > 1 ? 's' : ''}` : ''}</> : 'No mood logged'}
            {s.d && <> · {dur(s.d.asleep)} sleep</>}
          </div>
          {s.e?.notes && <p className="day-note">{s.e.notes}</p>}
          <Link className="btn sm" to={`/diary?date=${s.k}`}>Open in diary</Link>
        </div>
      )}
    </Card>
  );
}
