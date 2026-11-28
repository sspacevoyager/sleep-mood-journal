import { useEffect, useRef, useState } from 'react';
import { useData, useToast } from '../store.jsx';
import { Scale } from './ui.jsx';
import { SCALES, newId } from '../lib/sleep.js';
import { dkey } from '../lib/time.js';

/** Two-tap "how are you right now?" sheet. Can be logged any number of times a day. */
export default function CheckInSheet({ onClose }) {
  const { saveCheckin } = useData();
  const toast = useToast();
  const [c, setC] = useState({ mood: null, energy: null, anxiety: null, irrit: null, note: '' });
  const [more, setMore] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    ref.current?.querySelector('button')?.focus();
    const onKey = e => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  async function save() {
    if (c.mood == null) { toast('Pick how you feel first.'); return; }
    const now = new Date();
    try {
      await saveCheckin({ id: newId(), ts: now.toISOString(), date: dkey(now), ...c, note: c.note.trim() });
      toast('Check-in saved.');
      onClose();
    } catch { /* store shows the error */ }
  }

  return (
    <div className="sheet-backdrop" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="checkin-title" ref={ref}>
        <div className="sheet-head">
          <h2 id="checkin-title">How are you right now?</h2>
          <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}>✕</button>
        </div>
        <Scale name="ci-mood" scale={{ ...SCALES.mood, label: 'Mood' }} value={c.mood} onChange={v => setC({ ...c, mood: v })} />
        <Scale name="ci-energy" scale={SCALES.energy} value={c.energy} onChange={v => setC({ ...c, energy: v })} />
        {more ? (
          <div className="grid2">
            <Scale name="ci-anxiety" scale={SCALES.anxiety} value={c.anxiety} onChange={v => setC({ ...c, anxiety: v })} />
            <Scale name="ci-irrit" scale={SCALES.irrit} value={c.irrit} onChange={v => setC({ ...c, irrit: v })} />
          </div>
        ) : <button type="button" className="link-btn" onClick={() => setMore(true)}>+ Anxiety and irritability</button>}
        <label className="field"><span className="lbl">Note (optional)</span>
          <input type="text" maxLength={1000} value={c.note} placeholder="What's going on?" onChange={e => setC({ ...c, note: e.target.value })} />
        </label>
        <div className="btn-row">
          <button type="button" className="btn primary grow" onClick={save}>Save check-in</button>
        </div>
      </div>
    </div>
  );
}
