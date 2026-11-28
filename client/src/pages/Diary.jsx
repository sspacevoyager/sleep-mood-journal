import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useData, useToast } from '../store.jsx';
import { Card, Scale, Level } from '../components/ui.jsx';
import { SCALES, TAGS, blankEntry, derive, level, moodColor, moodText, computeAlerts, series, mergeCheckins, dailyMood } from '../lib/sleep.js';
import { dkey, dur, todayKey } from '../lib/time.js';

export default function Diary() {
  const { data, fmt, saveEntry, deleteEntry, deleteCheckin } = useData();
  const toast = useToast();
  const [params] = useSearchParams();
  const [date, setDate] = useState(() => { const d = params.get('date'); return d && /^\d{4}-\d{2}-\d{2}$/.test(d) && d <= todayKey() ? d : todayKey(); });
  const dayCheckins = data.checkins.filter(c => c.date === date);
  const existing = data.entries[date];
  const [draft, setDraft] = useState(() => existing ? { ...blankEntry(data.settings, data.plan), ...existing } : blankEntry(data.settings, data.plan));
  const [support, setSupport] = useState(false);
  const [saving, setSaving] = useState(false);

  // Load the entry when the date changes (not on every data change, so edits in progress aren't lost).
  useEffect(() => {
    const e = data.entries[date];
    setDraft(e ? { ...blankEntry(data.settings, data.plan), ...e, tags: [...(e.tags || [])] } : blankEntry(data.settings, data.plan));
    setSupport(false);
  }, [date]);

  const set = patch => setDraft(d => ({ ...d, ...patch }));
  const numField = f => e => set({ [f]: e.target.value === '' ? '' : +e.target.value });
  const r = derive(draft);

  async function save() {
    if (!r) { toast('Please enter when you went to bed and woke up.'); return; }
    const clean = { ...draft };
    for (const f of ['lat', 'waso', 'wakings', 'caff', 'alc', 'exer', 'nap']) clean[f] = clean[f] === '' ? 0 : +clean[f];
    const alertsFor = entries => computeAlerts(mergeCheckins(entries, data.checkins), data.settings, dailyMood(entries, data.checkins));
    const before = new Set(data.settings.alerts ? alertsFor(data.entries).map(a => a.id) : []);
    setSaving(true);
    try {
      await saveEntry(date, clean);
      const after = data.settings.alerts ? alertsFor({ ...data.entries, [date]: clean }) : [];
      toast(after.some(a => a.level === 'warn' && !before.has(a.id)) ? 'Saved. There\'s a new pattern notice on the Insights tab.' : 'Saved.');
      const lowDays = series({ ...data.entries, [date]: clean }, 5).filter(x => x.e?.mood != null && x.e.mood <= -2).length;
      setSupport(clean.mood === -3 || (clean.mood != null && clean.mood <= -2 && lowDays >= 3));
    } catch { /* toast shown by store */ }
    setSaving(false);
  }

  const recent = Object.keys(data.entries).sort().reverse().slice(0, 14);

  return (
    <>
      <Card title="Sleep & mood diary">
        <label className="field">
          <span className="lbl">Morning of</span>
          <input type="date" value={date} max={todayKey()} onChange={e => e.target.value && setDate(e.target.value > todayKey() ? todayKey() : e.target.value)} />
        </label>
        {existing && <p className="hint">Editing a saved entry.</p>}

        <h3>Last night</h3>
        <div className="grid2">
          <label className="field"><span className="lbl">Went to bed</span><input type="time" value={draft.bed} onChange={e => set({ bed: e.target.value })} /></label>
          <label className="field"><span className="lbl">Woke up</span><input type="time" value={draft.wake} onChange={e => set({ wake: e.target.value })} /></label>
        </div>
        <div className="grid3">
          <label className="field"><span className="lbl">Min to fall asleep</span><input type="number" inputMode="numeric" min="0" max="300" value={draft.lat} onChange={numField('lat')} /></label>
          <label className="field"><span className="lbl">Min awake in night</span><input type="number" inputMode="numeric" min="0" max="600" value={draft.waso} onChange={numField('waso')} /></label>
          <label className="field"><span className="lbl">Times woke up</span><input type="number" inputMode="numeric" min="0" max="30" value={draft.wakings} onChange={numField('wakings')} /></label>
        </div>
        <div className="summary-line">
          {r ? <><Level lvl={level(r.asleep, data.settings)}>About {dur(r.asleep)} asleep</Level><span className="muted"> · {dur(r.inBed)} in bed · {Math.round(r.eff * 100)}% sleep efficiency</span></>
            : 'Enter bed and wake times.'}
        </div>
        <Scale name="quality" scale={SCALES.quality} value={draft.quality} onChange={v => set({ quality: v })} />

        <h3>Today</h3>
        {dayCheckins.length > 0 && (
          <div className="checkins">
            <span className="lbl">Check-ins</span>
            {dayCheckins.map(c => (
              <div className="checkin-row" key={c.id}>
                <span className="ct">{fmt.t(new Date(c.ts))}</span>
                <span className="mood-pill" style={{ '--mc': moodColor(c.mood) }}>{moodText(c.mood)}</span>
                <span className="cn">{[c.energy != null && `energy ${c.energy}/5`, c.note].filter(Boolean).join(' · ')}</span>
                <button type="button" className="icon-btn" aria-label="Delete check-in" onClick={() => confirm('Delete this check-in?') && deleteCheckin(c.id)}>✕</button>
              </div>
            ))}
          </div>
        )}
        <Scale name="mood" scale={SCALES.mood} value={draft.mood} onChange={v => set({ mood: v })} />
        <Scale name="energy" scale={SCALES.energy} value={draft.energy} onChange={v => set({ energy: v })} />
        <div className="grid2">
          <Scale name="anxiety" scale={SCALES.anxiety} value={draft.anxiety} onChange={v => set({ anxiety: v })} />
          <Scale name="irrit" scale={SCALES.irrit} value={draft.irrit} onChange={v => set({ irrit: v })} />
        </div>

        <h3>Yesterday's habits</h3>
        <div className="grid2">
          <label className="field"><span className="lbl">Caffeine drinks</span><input type="number" inputMode="numeric" min="0" max="20" value={draft.caff} onChange={numField('caff')} /></label>
          <label className="field"><span className="lbl">Last caffeine at</span><input type="time" value={draft.caffLast} onChange={e => set({ caffLast: e.target.value })} /></label>
          <label className="field"><span className="lbl">Alcoholic drinks</span><input type="number" inputMode="numeric" min="0" max="30" value={draft.alc} onChange={numField('alc')} /></label>
          <label className="field"><span className="lbl">Exercise (min)</span><input type="number" inputMode="numeric" min="0" max="600" step="5" value={draft.exer} onChange={numField('exer')} /></label>
          <label className="field"><span className="lbl">Naps (min)</span><input type="number" inputMode="numeric" min="0" max="600" step="5" value={draft.nap} onChange={numField('nap')} /></label>
        </div>
        <h3>Yesterday's rhythm</h3>
        <p className="hint">Regular daily anchors help keep sleep and mood steady. Skip any you don't remember.</p>
        <div className="grid3">
          <label className="field"><span className="lbl">First contact with someone</span><input type="time" value={draft.contact} onChange={e => set({ contact: e.target.value })} /></label>
          <label className="field"><span className="lbl">Started work or main activity</span><input type="time" value={draft.activity} onChange={e => set({ activity: e.target.value })} /></label>
          <label className="field"><span className="lbl">Dinner</span><input type="time" value={draft.dinner} onChange={e => set({ dinner: e.target.value })} /></label>
        </div>
        <div className="field">
          <span className="lbl" id="lbl-tags">Tags</span>
          <div className="chips" role="group" aria-labelledby="lbl-tags">
            {TAGS.map(t => {
              const on = draft.tags.includes(t);
              return <button type="button" key={t} className="chip" aria-pressed={on} onClick={() => set({ tags: on ? draft.tags.filter(x => x !== t) : [...draft.tags, t] })}>{t}</button>;
            })}
          </div>
        </div>
        <label className="field"><span className="lbl">Notes</span>
          <textarea value={draft.notes} placeholder="Dreams, events, how you feel, anything notable…" onChange={e => set({ notes: e.target.value })} />
        </label>
        <div className="btn-row">
          <button type="button" className="btn primary grow" onClick={save} disabled={saving}>{saving ? 'Saving…' : existing ? 'Update entry' : 'Save entry'}</button>
          {existing && <button type="button" className="btn danger" onClick={async () => {
            if (confirm(`Delete the entry for ${fmt.day(date)}?`)) { await deleteEntry(date); setDraft(blankEntry(data.settings, data.plan)); toast('Entry deleted.'); }
          }}>Delete</button>}
        </div>
        {support && (
          <div className="note warn"><strong>Low days are hard.</strong> If you can, tell someone you trust how you're feeling today.
            If you're having thoughts of harming yourself, contact your local emergency number or a crisis line now. You don't have to wait until it gets worse.</div>
        )}
      </Card>

      <Card title="Recent entries">
        {recent.length ? recent.map(k => {
          const e = data.entries[k], d = derive(e);
          return (
            <button type="button" key={k} className={`entry ${k === date ? 'active' : ''}`} onClick={() => { setDate(k); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>
              <span className="ed">{fmt.day(k)}</span>
              <span className="es">{d ? dur(d.asleep) : '—'}{e.quality ? ` · quality ${e.quality}/5` : ''}{e.tags?.length ? ` · ${e.tags.slice(0, 2).join(', ')}` : ''}</span>
              {e.mood != null && <span className="mood-pill" style={{ '--mc': moodColor(e.mood) }}>{moodText(e.mood)}</span>}
            </button>
          );
        }) : <p className="hint">No entries yet. Log each morning; it takes about 30 seconds. After a week you'll start to see patterns on the Insights tab.</p>}
      </Card>
    </>
  );
}
