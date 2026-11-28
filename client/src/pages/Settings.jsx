import { useEffect, useRef, useState } from 'react';
import { useData, useToast } from '../store.jsx';
import { Card } from '../components/ui.jsx';
import { api } from '../api.js';

const LEGACY_KEY = 'sleepcalc.v1'; // data saved by the original single-file version

export default function Settings() {
  const { data, updateSettings, importData, logout } = useData();
  const toast = useToast();
  const s = data.settings;
  const fileRef = useRef(null);
  const [plan, setPlan] = useState(s.warnPlan);
  const [legacy, setLegacy] = useState(null);

  useEffect(() => {
    try { const raw = localStorage.getItem(LEGACY_KEY); if (raw) { const d = JSON.parse(raw); if (d?.entries && Object.keys(d.entries).length) setLegacy(d); } } catch {}
  }, []);

  // Save the warning-signs plan shortly after typing stops.
  useEffect(() => {
    if (JSON.stringify(plan) === JSON.stringify(s.warnPlan)) return;
    const id = setTimeout(() => updateSettings({ warnPlan: plan }), 700);
    return () => clearTimeout(id);
  }, [plan]);

  async function doImport(obj, label) {
    const n = Object.keys(obj.entries || {}).length;
    if (!confirm(`Replace all current diary data with ${label} (${n} entries)?`)) return false;
    try { const r = await importData(obj); toast(`Imported ${r.imported} entries${r.skipped ? `, skipped ${r.skipped} invalid` : ''}.`); return true; }
    catch (e) { toast(`Import failed: ${e.message}`, 6000); return false; }
  }

  const n = Object.keys(data.entries).length;
  return (
    <>
      {legacy && (
        <div className="banner">
          <span>Found {Object.keys(legacy.entries).length} diary entries from the old version in this browser.</span>
          <button type="button" className="btn sm primary" onClick={async () => {
            if (await doImport(legacy, 'the old browser data')) { try { localStorage.removeItem(LEGACY_KEY); } catch {} setLegacy(null); }
          }}>Import</button>
        </div>
      )}
      <Card title="Sleep needs">
        <label className="field"><span className="lbl">Age group</span>
          <select value={s.ageGroup} onChange={e => updateSettings({ ageGroup: e.target.value })}>
            <option value="teen">Teen (13–17): 8–10 h</option><option value="adult">Adult (18–64): 7–9 h</option>
            <option value="older">65 and older: 7–8 h</option><option value="custom">Custom target</option>
          </select>
        </label>
        {s.ageGroup === 'custom' && (
          <label className="field"><span className="lbl">My sleep target (hours)</span>
            <input type="number" min="4" max="12" step="0.25" defaultValue={s.customHours} onBlur={e => updateSettings({ customHours: Math.min(12, Math.max(4, +e.target.value || 8)) })} />
          </label>
        )}
        <label className="field"><span className="lbl">Sleep cycle length (minutes)</span>
          <input type="number" min="70" max="120" step="5" defaultValue={s.cycle} onBlur={e => updateSettings({ cycle: Math.min(120, Math.max(70, Math.round(+e.target.value || 90))) })} />
        </label>
        <p className="hint">The usual figure is 90, but cycles vary from about 80 to 110 minutes. If you often wake up groggy at the "right" time, try 5 minutes more or less.</p>
      </Card>

      <Card title="Display">
        <div className="grid2">
          <label className="field"><span className="lbl">Time format</span>
            <select value={s.timeFormat} onChange={e => updateSettings({ timeFormat: e.target.value })}>
              <option value="auto">Automatic</option><option value="24">24-hour</option><option value="12">12-hour</option>
            </select>
          </label>
          <label className="field"><span className="lbl">Temperature</span>
            <select value={s.tempUnit} onChange={e => updateSettings({ tempUnit: e.target.value })}><option value="C">°C</option><option value="F">°F</option></select>
          </label>
        </div>
      </Card>

      <Card title="Pattern alerts">
        <label className="check">
          <input type="checkbox" checked={s.alerts} onChange={e => { updateSettings({ alerts: e.target.checked }); toast(e.target.checked ? 'Pattern alerts are on. Notices appear on the Insights tab.' : 'Pattern alerts are off.'); }} />
          <span><strong>Watch my diary for warning patterns</strong><br />
            <span className="hint">Flags patterns such as several short nights with rising mood or energy, or long sleep with low mood. These can be early signs of a mood episode, especially with bipolar disorder or depression. It's a nudge to pay attention, not a diagnosis.</span></span>
        </label>
        <h3>My warning-signs plan</h3>
        <p className="hint">Shown next to any alert. Many people write this with their care team.</p>
        <label className="field"><span className="lbl">My early warning signs</span>
          <textarea value={plan.signs} onChange={e => setPlan({ ...plan, signs: e.target.value })} placeholder="e.g. Needing less sleep but not tired, talking faster, spending more, withdrawing from friends…" /></label>
        <label className="field"><span className="lbl">What helps me</span>
          <textarea value={plan.helps} onChange={e => setPlan({ ...plan, helps: e.target.value })} placeholder="e.g. Protect my sleep window, cancel late plans, no caffeine, take medication on time…" /></label>
        <label className="field"><span className="lbl">Who I'll contact</span>
          <textarea value={plan.contacts} onChange={e => setPlan({ ...plan, contacts: e.target.value })} placeholder="e.g. My psychiatrist / GP, a trusted friend, crisis line number…" /></label>
      </Card>

      <Card title="Export & import">
        <p className="hint">Your diary is stored in the database on your own server ({n} entr{n === 1 ? 'y' : 'ies'}, {data.checkins.length} check-in{data.checkins.length === 1 ? '' : 's'}). Export a portable JSON copy, or restore one. Restoring replaces all current data.</p>
        <div className="btn-row">
          <a className="btn" href="/api/export" download>Export (JSON)</a>
          <button type="button" className="btn" onClick={() => fileRef.current.click()}>Restore from JSON</button>
          <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={e => {
            const f = e.target.files[0]; e.target.value = ''; if (!f) return;
            f.text().then(t => { let d; try { d = JSON.parse(t); } catch { toast('That file isn\'t valid JSON.'); return; } doImport(d, 'this backup'); });
          }} />
        </div>
      </Card>

      <BackupsCard />

      <Card title="Account">
        <p className="hint">You stay logged in on each device for 180 days. Lost a phone? Log out your other devices. Changing <code>APP_PASSWORD</code> on the server logs out every device.</p>
        <div className="btn-row">
          <button type="button" className="btn ghost" onClick={logout}>Log out</button>
          <button type="button" className="btn ghost" onClick={async () => {
            if (!confirm('Log out every other device that is signed in? This device stays logged in.')) return;
            try { const r = await api.post('/api/logout-others'); toast(r.ended ? `Logged out ${r.ended} other session${r.ended > 1 ? 's' : ''}.` : 'No other devices were logged in.'); }
            catch (e) { toast(`Couldn't log out other devices: ${e.message}`); }
          }}>Log out other devices</button>
        </div>
      </Card>
    </>
  );
}

function BackupsCard() {
  const toast = useToast();
  const [info, setInfo] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.get('/api/backups').then(setInfo).catch(() => setInfo({ enabled: false, backups: [], error: true })); }, []);
  const size = b => (b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1024 / 1024).toFixed(1)} MB`);

  return (
    <Card title="Automatic backups">
      {!info ? <p className="hint">Loading…</p> : !info.enabled ? (
        <p className="hint">{info.error ? 'Couldn\'t load backups.' : 'Automatic backups are turned off on the server (BACKUPS=0).'}</p>
      ) : <>
        <p className="hint">The server saves a full copy of the database every day and keeps the last {info.keep}. To protect against losing the server itself, also copy these somewhere else now and then.</p>
        <div className="backup-list">
          {info.backups.length ? info.backups.slice(0, 7).map(b => (
            <div className="row-line" key={b.name}>
              <span className="grow">{new Date(b.created).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })} <span className="faint">· {size(b.size)}</span></span>
              <a className="btn sm ghost" href={`/api/backups/${b.name}`} download>Download</a>
            </div>
          )) : <p className="hint">No backups yet.</p>}
          {info.backups.length > 7 && <p className="hint">+ {info.backups.length - 7} older</p>}
        </div>
        <div className="btn-row">
          <button type="button" className="btn" disabled={busy} onClick={async () => {
            setBusy(true);
            try { const r = await api.post('/api/backups'); setInfo(i => ({ ...i, backups: r.backups })); toast('Backup saved.'); }
            catch (e) { toast(`Backup failed: ${e.message}`); }
            setBusy(false);
          }}>{busy ? 'Backing up…' : 'Back up now'}</button>
        </div>
      </>}
    </Card>
  );
}
