import { useEffect, useState } from 'react';
import { useData, useToast } from '../store.jsx';
import { Card, Level, Icon } from '../components/ui.jsx';
import { habitDone, level, remDesc, remMin, streak } from '../lib/sleep.js';
import { addDays, dkey, download, dur, toMin, todayKey, wrap } from '../lib/time.js';
import { icsText } from '../lib/ics.js';
import { notify } from '../reminders.js';
import { api } from '../api.js';
import { currentSubscription, disablePush, enablePush, isIOS, isStandalone, pushSupported } from '../push.js';

export default function Habits() {
  const { data, fmt, setHabitDone, setKV } = useData();
  const toast = useToast();
  const { habits, habitLog, entries, plan, reminders, settings } = data;
  const k = todayKey();
  const [newHabit, setNewHabit] = useState('');
  const [rem, setRem] = useState({ label: '', anchor: 'fixed', time: '12:00', off: 30 });

  const sleepMin = wrap(toMin(plan.wake) - toMin(plan.bed)) - settings.latency;
  const cycles = sleepMin / settings.cycle;
  const sorted = [...reminders].sort((a, b) => wrap(remMin(a, plan) - 240) - wrap(remMin(b, plan) - 240));
  const done = habits.filter(h => h.on && habitDone(habitLog, entries, h.id, k)).length;
  const onCount = habits.filter(h => h.on).length;

  return (
    <>
      <Card title="Today's habits" action={onCount > 0 && <span className="pill">{done}/{onCount} done</span>}>
        {onCount ? habits.filter(h => h.on).map(h => {
          const isDone = habitDone(habitLog, entries, h.id, k), st = streak(habitLog, entries, h.id);
          return (
            <label className={`habit ${isDone ? 'done' : ''}`} key={h.id}>
              <input type="checkbox" checked={isDone} disabled={h.id === 'log'} onChange={e => setHabitDone(k, h.id, e.target.checked)} />
              <span><span className="hn">{h.name}</span>{h.why && <span className="hw">{h.why}</span>}</span>
              <span className="streak">{st ? `🔥 ${st} day${st > 1 ? 's' : ''}` : ''}</span>
              <span className="dots14" aria-hidden="true" title="Last 14 days">
                {Array.from({ length: 14 }, (_, i) => <span key={i} className={habitDone(habitLog, entries, h.id, dkey(addDays(new Date(), i - 13))) ? 'on' : ''} />)}
              </span>
            </label>
          );
        }) : <p className="hint">No habits chosen. Pick some below.</p>}
        <details className="more">
          <summary>Choose habits</summary>
          {habits.map(h => (
            <div className="row-line" key={h.id}>
              <label className="check grow"><input type="checkbox" checked={h.on} onChange={e => setKV('habits', habits.map(x => x.id === h.id ? { ...x, on: e.target.checked } : x))} /><span>{h.name}</span></label>
              {h.custom && <button type="button" className="icon-btn" aria-label={`Remove ${h.name}`} onClick={() => setKV('habits', habits.filter(x => x.id !== h.id))}><Icon.x /></button>}
            </div>
          ))}
          <form className="row" onSubmit={e => { e.preventDefault(); const name = newHabit.trim(); if (!name) return; setKV('habits', [...habits, { id: 'c' + Date.now(), name, why: '', on: true, custom: true }]); setNewHabit(''); }}>
            <input type="text" value={newHabit} onChange={e => setNewHabit(e.target.value)} placeholder="Add your own habit" aria-label="New habit name" className="grow" />
            <button className="btn" type="submit">Add</button>
          </form>
        </details>
      </Card>

      <Card title="My usual schedule">
        <p className="hint">Reminders and new diary entries use these times. You can also save a schedule from the Calculator.</p>
        <div className="grid2">
          <label className="field"><span className="lbl">Bedtime</span><input type="time" value={plan.bed} onChange={e => e.target.value && setKV('plan', { ...plan, bed: e.target.value })} /></label>
          <label className="field"><span className="lbl">Wake time</span><input type="time" value={plan.wake} onChange={e => e.target.value && setKV('plan', { ...plan, wake: e.target.value })} /></label>
        </div>
        <p className="summary-line">
          <Level lvl={level(sleepMin, settings)}>About {dur(sleepMin)} of sleep</Level>
          <span className="muted"> · {cycles.toFixed(1)} cycles{Math.abs(cycles - Math.round(cycles)) > 0.25 ? ' · you\'d wake mid-cycle; try the Calculator' : ''}</span>
        </p>
      </Card>

      <Card title="Reminders">
        {sorted.map(r => (
          <div className="rem" key={r.id}>
            <input type="checkbox" checked={r.on} aria-label={`Enable ${r.label}`} onChange={e => setKV('reminders', reminders.map(x => x.id === r.id ? { ...x, on: e.target.checked } : x))} />
            <span><span className="rt">{fmt.min(remMin(r, plan))}</span> <span className="rl">{r.label}</span><span className="rd">{remDesc(r)}</span></span>
            {r.custom ? <button type="button" className="icon-btn" aria-label={`Delete ${r.label}`} onClick={() => setKV('reminders', reminders.filter(x => x.id !== r.id))}><Icon.x /></button> : <span />}
          </div>
        ))}
        <details className="more">
          <summary>Add a reminder</summary>
          <form onSubmit={e => {
            e.preventDefault();
            const label = rem.label.trim(); if (!label) { toast('Give the reminder a label.'); return; }
            const r = { id: 'c' + Date.now(), label, anchor: rem.anchor, on: true, custom: true };
            if (rem.anchor === 'fixed') r.time = rem.time || '12:00'; else r.offset = (rem.anchor === 'bed' ? -1 : 1) * Math.abs(+rem.off || 0);
            setKV('reminders', [...reminders, r]); setRem({ ...rem, label: '' });
            toast('Reminder added. Re-download the calendar file to include it.');
          }}>
            <label className="field"><span className="lbl">Label</span><input type="text" value={rem.label} placeholder="e.g. Take a walk" onChange={e => setRem({ ...rem, label: e.target.value })} /></label>
            <div className="grid2">
              <label className="field"><span className="lbl">When</span>
                <select value={rem.anchor} onChange={e => setRem({ ...rem, anchor: e.target.value })}>
                  <option value="fixed">At a set time</option><option value="bed">Before bedtime</option><option value="wake">After waking</option>
                </select>
              </label>
              {rem.anchor === 'fixed'
                ? <label className="field"><span className="lbl">Time</span><input type="time" value={rem.time} onChange={e => setRem({ ...rem, time: e.target.value })} /></label>
                : <label className="field"><span className="lbl">Minutes</span><input type="number" min="0" max="720" step="5" value={rem.off} onChange={e => setRem({ ...rem, off: e.target.value })} /></label>}
            </div>
            <button className="btn" type="submit">Add reminder</button>
          </form>
        </details>
      </Card>

      <DeliveryCard />
    </>
  );
}

function DeliveryCard() {
  const { data } = useData();
  const toast = useToast();
  const { reminders, plan } = data;
  const [sub, setSub] = useState(undefined); // undefined = checking
  const [devices, setDevices] = useState(0);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    currentSubscription().then(s => setSub(s)).catch(() => setSub(null));
    api.get('/api/push').then(r => setDevices(r.devices)).catch(() => {});
  }, []);

  const run = fn => async () => {
    setBusy(true);
    try { await fn(); } catch (e) { toast(e.message, 7000); }
    setBusy(false);
  };
  const supported = pushSupported();
  const needsInstall = isIOS() && !isStandalone();

  return (
    <Card title="Deliver reminders">
      <h3 style={{ marginTop: 0 }}>Push notifications</h3>
      <p className="hint">Your server sends reminders to this device at the right time, even when the app is closed.
        {needsInstall && <> On iPhone and iPad this works once the app is on your Home Screen (Share → Add to Home Screen), opened from there.</>}</p>
      <div className="btn-row">
        {sub ? <>
          <button type="button" className="btn" disabled={busy} onClick={run(async () => { const r = await api.post('/api/push/test'); toast(r.sent ? `Test sent to ${r.sent} device${r.sent > 1 ? 's' : ''}.` : 'Couldn\'t deliver the test. Check that notifications are allowed.'); })}>Send test</button>
          <button type="button" className="btn ghost" disabled={busy} onClick={run(async () => { await disablePush(); setSub(null); setDevices(d => Math.max(0, d - 1)); toast('Push notifications turned off on this device.'); })}>Turn off on this device</button>
        </> : (
          <button type="button" className="btn primary" disabled={busy || !supported || sub === undefined} onClick={run(async () => { const r = await enablePush(); setSub(await currentSubscription()); setDevices(r.devices); toast('Push notifications are on for this device.'); })}>
            Enable on this device
          </button>
        )}
      </div>
      <p className="hint" style={{ marginTop: 10 }}>
        {!supported ? 'This browser doesn\'t support push notifications. Use the calendar file below.'
          : sub ? `On for this device.${devices > 1 ? ` ${devices} devices in total.` : ''}` : devices ? `Off on this device. On for ${devices} other device${devices > 1 ? 's' : ''}.` : 'Off.'}
      </p>

      <h3>Calendar file</h3>
      <p className="hint">Adds repeating events with alerts to your phone or computer calendar. Works without notifications, but re-download it after changing times.</p>
      <div className="btn-row">
        <button type="button" className="btn" onClick={() => {
          if (!reminders.some(r => r.on)) { toast('Turn on at least one reminder first.'); return; }
          download('sleep-reminders.ics', icsText(reminders, plan), 'text/calendar');
          toast('Open the downloaded file to add the reminders to your calendar. If you re-import after changes, delete the old events first.', 7000);
        }}>Download calendar file (.ics)</button>
        {!sub && <button type="button" className="btn ghost" onClick={() => notify({ id: 'test', label: 'Test reminder' }, 'In-app reminders appear while the app is open.', toast)}>Test in-app reminder</button>}
      </div>
    </Card>
  );
}
