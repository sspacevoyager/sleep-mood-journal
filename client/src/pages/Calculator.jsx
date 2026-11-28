import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useData, useNow, useToast } from '../store.jsx';
import { Card, Seg, Level } from '../components/ui.jsx';
import { level, target, tempRange } from '../lib/sleep.js';
import { dateHM, dayLabel, dur, dkey, toMin, wrap } from '../lib/time.js';

const MODES = [{ v: 'wake', t: 'Wake up at…' }, { v: 'now', t: 'Sleep now' }, { v: 'nap', t: 'Nap' }];
const loadUI = () => { try { return JSON.parse(localStorage.getItem('calc.ui')) || {}; } catch { return {}; } };

export default function Calculator() {
  const { data, fmt, updateSettings } = useData();
  const now = useNow(30000);
  const [ui, setUIState] = useState(() => ({ mode: 'wake', wakeTime: data.plan.wake, sel: {}, ...loadUI() }));
  const setUI = patch => setUIState(u => { const n = { ...u, ...patch }; try { localStorage.setItem('calc.ui', JSON.stringify(n)); } catch {} return n; });
  const { settings } = data;

  const logged = !!data.entries[dkey(now)];
  const showBanner = !logged && now.getHours() >= 4 && now.getHours() < 20;

  return (
    <>
      {showBanner && (
        <div className="banner">
          <span>How did you sleep last night?</span>
          <Link className="btn sm primary" to="/diary">Log it</Link>
        </div>
      )}
      <Card>
        <Seg options={MODES} value={ui.mode} onChange={mode => setUI({ mode })} label="Calculator mode" />
        {ui.mode === 'wake' && (
          <div className="wake-field">
            <label htmlFor="wake-time" className="lbl">I want to wake up at</label>
            <input id="wake-time" type="time" className="big" value={ui.wakeTime}
              onChange={e => e.target.value && setUI({ wakeTime: e.target.value, sel: { ...ui.sel, wake: null } })} />
          </div>
        )}
        <div className="slider">
          <label htmlFor="latency">Time to fall asleep</label>
          <input id="latency" type="range" min="0" max="60" step="5" value={settings.latency}
            onChange={e => updateSettings({ latency: +e.target.value })} />
          <output htmlFor="latency">{settings.latency} min</output>
        </div>
      </Card>
      <div aria-live="polite">
        {ui.mode === 'wake' && <WakeMode now={now} ui={ui} setUI={setUI} />}
        {ui.mode === 'now' && <NowMode now={now} ui={ui} setUI={setUI} />}
        {ui.mode === 'nap' && <NapMode now={now} ui={ui} setUI={setUI} />}
      </div>
    </>
  );
}

function recommendedIdx(opts, settings) {
  const T = target(settings);
  let best = -1, bestD = Infinity;
  opts.forEach((o, i) => {
    if (o.missed) return;
    const h = o.sleep / 60, inRange = h >= T.min - 0.01 && h <= T.max + 0.01;
    const d = Math.abs(h - T.target) + (inRange ? 0 : 10);
    if (d < bestD) { bestD = d; best = i; }
  });
  return best;
}
function pickSel(opts, sel, rec) {
  if (sel == null || !opts[sel] || opts[sel].missed) sel = opts[rec] && !opts[rec].missed ? rec : opts.findIndex(o => !o.missed);
  return sel < 0 ? null : sel;
}

function Option({ o, rec, selected, time, sub, onClick }) {
  const { data, fmt } = useData();
  return (
    <button type="button" className={`opt ${o.missed ? 'missed' : ''}`} aria-pressed={selected} aria-disabled={o.missed || undefined}
      onClick={() => !o.missed && onClick()}>
      {rec && <span className="tag-rec">Best for you</span>}
      <span>
        <span className="opt-time">{fmt.t(time)}<small>{o.missed ? 'missed' : dayLabel(time)}</small></span>
        <span className="opt-sub">{sub}</span>
      </span>
      <span className="opt-meta">
        <Level lvl={level(o.sleep, data.settings)} />
        <span className="opt-sub">{dur(o.sleep)} sleep</span>
      </span>
    </button>
  );
}

function WakeMode({ now, ui, setUI }) {
  const { data, fmt } = useData();
  const C = data.settings.cycle, lat = data.settings.latency;
  const [h, m] = ui.wakeTime.split(':').map(Number);
  const wake = new Date(now); wake.setHours(h, m, 0, 0);
  if (wake <= now) wake.setDate(wake.getDate() + 1);
  const mk = c => { const sleep = c * C, bed = new Date(wake - (sleep + lat) * 6e4); return { c, sleep, bed, missed: bed < now }; };
  const opts = [6, 5, 4, 3].map(mk);
  const allMissed = opts.every(o => o.missed);
  const fit = Math.floor(((wake - now) / 6e4 - lat) / C);
  if (allMissed && fit >= 1) for (let c = fit; c >= Math.max(1, fit - 1); c--) opts.push(mk(c));
  const rec = recommendedIdx(opts, data.settings), sel = pickSel(opts, ui.sel.wake, rec);

  return (
    <>
      <Card title="Get into bed at">
        <p className="hint">To wake at {fmt.t(wake)} {dayLabel(wake)}. Each time includes {lat} min to fall asleep, so you wake between cycles.</p>
        {allMissed && (
          <div className="note warn"><strong>These bedtimes have passed.</strong>{' '}
            {fit >= 1 ? 'Going to bed at one of the times below means you\'ll still wake at the end of a cycle. ' : `There isn't time for a full cycle before ${fmt.t(wake)}. `}
            A single short night is OK. Keep your wake time the same and go to bed a bit earlier tomorrow, rather than sleeping in.
          </div>
        )}
        {opts.map((o, i) => (
          <Option key={o.c + '-' + i} o={o} rec={i === rec} selected={i === sel} time={o.bed}
            sub={`${o.c} cycle${o.c > 1 ? 's' : ''}${o.missed ? '' : ` · in ${dur((o.bed - now) / 6e4)}`}`}
            onClick={() => setUI({ sel: { ...ui.sel, wake: i } })} />
        ))}
      </Card>
      {sel != null && <Plan bed={opts[sel].bed} wake={wake} sleepMin={opts[sel].sleep} now={now} />}
    </>
  );
}

function NowMode({ now, ui, setUI }) {
  const { data, fmt } = useData();
  const C = data.settings.cycle, lat = data.settings.latency;
  const onset = new Date(now.getTime() + lat * 6e4);
  const opts = [6, 5, 4, 3].map(c => ({ c, sleep: c * C, wake: new Date(onset.getTime() + c * C * 6e4), missed: false }));
  const rec = recommendedIdx(opts, data.settings), sel = pickSel(opts, ui.sel.now, rec);
  return (
    <>
      <Card title="Set your alarm for">
        <p className="hint">If you're in bed now ({fmt.t(now)}) and asleep by about {fmt.t(onset)}. Updates automatically.</p>
        {opts.map((o, i) => <Option key={o.c} o={o} rec={i === rec} selected={i === sel} time={o.wake} sub={`${o.c} cycles`} onClick={() => setUI({ sel: { ...ui.sel, now: i } })} />)}
      </Card>
      {sel != null && <Plan bed={now} wake={opts[sel].wake} sleepMin={opts[sel].sleep} now={now} />}
    </>
  );
}

function NapMode({ now, ui, setUI }) {
  const { data, fmt } = useData();
  const lat = Math.min(data.settings.latency, 20);
  const naps = [
    { min: 10, label: 'Quick reset', desc: 'Short boost, very little grogginess.' },
    { min: 20, label: 'Power nap', desc: 'Best for alertness. Wakes you before deep sleep.' },
    { min: data.settings.cycle, label: 'Full cycle', desc: 'Includes deep sleep and REM. Good after a short night.' }
  ];
  const sel = ui.sel.nap ?? 1;
  const untilBed = wrap(toMin(data.plan.bed) - (now.getHours() * 60 + now.getMinutes()));
  const late = now.getHours() >= 15 || untilBed < 420;
  return (
    <Card title="Nap alarm">
      <p className="hint">Includes {lat} min to drift off. Avoid 40–60 min naps: waking from deep sleep leaves you groggy.</p>
      {naps.map((n, i) => {
        const t = new Date(now.getTime() + (lat + n.min) * 6e4);
        return (
          <button key={n.min} type="button" className="opt" aria-pressed={i === sel} onClick={() => setUI({ sel: { ...ui.sel, nap: i } })}>
            <span><span className="opt-time">{fmt.t(t)}</span><span className="opt-sub">{n.label} · {n.min} min</span></span>
            <span className="opt-meta opt-sub" style={{ maxWidth: '55%' }}>{n.desc}</span>
          </button>
        );
      })}
      {late && <div className="note warn">It's {dur(untilBed)} until your usual bedtime ({fmt.hm(data.plan.bed)}). A late nap can make it harder to fall asleep tonight, so keep it to 20 minutes or skip it.</div>}
      <div className="note">If you're tracking your mood, keep naps short and at a similar time each day. Long or irregular naps can throw off your sleep rhythm.</div>
    </Card>
  );
}

function Plan({ bed, wake, sleepMin, now }) {
  const { data, fmt, setKV } = useData();
  const toast = useToast();
  const at = (base, off) => new Date(base.getTime() + off * 6e4);
  const rows = [
    [at(bed, -480), 'Last caffeine', 'Coffee, tea, cola, energy drinks. Caffeine is still half active 5–6 hours later.'],
    [at(bed, -180), 'Last alcohol & big meal', 'Gives your body time to digest. Alcohol breaks up sleep later in the night.'],
    [at(bed, -120), 'Finish hard exercise', 'Gentle stretching after this is fine.'],
    [at(bed, -90), 'Dim the lights', 'Use warm, low lamps. Bright light delays melatonin.'],
    [at(bed, -60), 'Start winding down', 'Wash up, prepare tomorrow, read, stretch, journal.'],
    [at(bed, -30), 'Screens off', `Make the room cool (${tempRange(data.settings)}), dark and quiet.`],
    [bed, 'In bed, lights out', 'Still awake after ~20 min? Get up and do something calm in dim light until you feel sleepy.'],
    [wake, 'Wake up', 'Get up when the alarm goes off. Snoozing breaks up the last bit of sleep.'],
    [at(wake, 15), 'Get daylight', '10–30 minutes outside, or by a bright window. This sets your body clock for tonight.']
  ];
  const plan = { bed: dateHM(bed), wake: dateHM(wake) };
  const same = plan.bed === data.plan.bed && plan.wake === data.plan.wake;
  return (
    <Card title="Your plan">
      <p className="hint">{dur(sleepMin)} of sleep, {fmt.t(bed)} → {fmt.t(wake)}</p>
      <ul className="timeline">
        {rows.map(([t, l, d]) => (
          <li key={l} className={t < now ? 'past' : ''}><span className="t">{fmt.t(t)}</span><span><span className="l">{l}</span><span className="d">{d}</span></span></li>
        ))}
      </ul>
      <div className="btn-row">
        <button type="button" className={`btn ${same ? 'ghost' : 'primary'}`} disabled={same}
          onClick={async () => { await setKV('plan', plan); toast(`Saved: bed ${fmt.hm(plan.bed)}, wake ${fmt.hm(plan.wake)}. Reminders updated.`); }}>
          {same ? '✓ This is your usual schedule' : 'Save as my usual schedule'}
        </button>
      </div>
      <p className="hint" style={{ marginTop: 8 }}>Reminders on the Habits tab follow your saved schedule.</p>
    </Card>
  );
}
