import { useEffect, useState } from 'react';
import { BrowserRouter, NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useData, useNow, useToast } from './store.jsx';
import { useReminderRunner } from './reminders.js';
import { computeAlerts, dailyMood, mergeCheckins } from './lib/sleep.js';
import CheckInSheet from './components/CheckIn.jsx';
import { Icon } from './components/ui.jsx';
import Calculator from './pages/Calculator.jsx';
import Diary from './pages/Diary.jsx';
import Insights from './pages/Insights.jsx';
import Habits from './pages/Habits.jsx';
import Settings from './pages/Settings.jsx';
import Report from './pages/Report.jsx';

const NAV = [
  { to: '/', label: 'Sleep', icon: Icon.moon, title: 'Sleep calculator' },
  { to: '/diary', label: 'Diary', icon: Icon.book, title: 'Diary' },
  { to: '/insights', label: 'Insights', icon: Icon.chart, title: 'Insights' },
  { to: '/habits', label: 'Habits', icon: Icon.check, title: 'Habits & reminders' },
  { to: '/settings', label: 'Settings', icon: Icon.gear, title: 'Settings' }
];

export default function App() {
  const { status, reload } = useData();
  if (status === 'loading') return <div className="splash"><div className="logo-mark"><Icon.moon /></div></div>;
  if (status === 'login') return <Login />;
  if (status === 'error') return (
    <div className="splash"><div className="card center"><h2>Can't reach the server</h2><p className="hint">Check your connection and try again.</p>
      <div className="btn-row center"><button className="btn primary" onClick={reload}>Try again</button></div></div></div>
  );
  return <BrowserRouter><Shell /></BrowserRouter>;
}

function Shell() {
  const { data, updateSettings } = useData();
  const toast = useToast();
  const loc = useLocation();
  useReminderRunner(data, toast);
  // The server sends push reminders, so it needs to know this device's time zone.
  useEffect(() => {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (tz && data.settings.timeZone !== tz) updateSettings({ timeZone: tz }).catch(() => {});
  }, [data.settings.timeZone, updateSettings]);
  const [checkin, setCheckin] = useState(false);
  const page = NAV.find(n => n.to === loc.pathname) || (loc.pathname === '/report' ? { title: 'Appointment report' } : NAV[0]);
  const alert = data.settings.alerts && computeAlerts(mergeCheckins(data.entries, data.checkins), data.settings, dailyMood(data.entries, data.checkins)).some(a => a.level === 'warn');

  return (
    <div className="app">
      <header className="top">
        <div>
          <DateLine />
          <h1>{page.title}</h1>
        </div>
        <div className="top-actions">
          <Clock />
          <button type="button" className="btn sm primary" onClick={() => setCheckin(true)}>+ Check in</button>
        </div>
      </header>
      <SyncBar />
      {checkin && <CheckInSheet onClose={() => setCheckin(false)} />}
      <main className="content">
        <Routes>
          <Route path="/" element={<Calculator />} />
          <Route path="/diary" element={<Diary />} />
          <Route path="/insights" element={<Insights />} />
          <Route path="/habits" element={<Habits />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/report" element={<Report />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        <p className="footer">For general wellbeing, not medical advice. If you're worried about your sleep or mood, talk to a health professional.</p>
      </main>
      <nav className="tabbar" aria-label="Sections">
        {NAV.map(n => (
          <NavLink key={n.to} to={n.to} end className="tab">
            <span className="tab-icon"><n.icon />{n.to === '/insights' && alert && <span className="badge-dot" aria-label="new pattern notice" />}</span>
            <span>{n.label}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  );
}

function SyncBar() {
  const { sync, reload } = useData();
  if (!sync.offline && !sync.pending) return null;
  return (
    <div className={`syncbar ${sync.offline ? 'off' : ''}`} role="status">
      <span>{sync.offline ? 'Offline' : 'Syncing'}{sync.pending ? ` · ${sync.pending} change${sync.pending > 1 ? 's' : ''} waiting to sync` : ' · showing saved data'}</span>
      <button type="button" className="btn sm ghost" onClick={reload}>Retry</button>
    </div>
  );
}

function DateLine() {
  const now = useNow(60000);
  return <div className="date">{now.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })}</div>;
}
function Clock() {
  const { fmt } = useData();
  const now = useNow(1000);
  return <div className="clock" aria-hidden="true">{fmt.t(now)}</div>;
}

function Login() {
  const { login } = useData();
  const [pw, setPw] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <div className="splash">
      <form className="card login" onSubmit={async e => {
        e.preventDefault(); setBusy(true); setErr('');
        try { await login(pw); } catch (x) { setErr(x.message); setBusy(false); }
      }}>
        <div className="logo-mark"><Icon.moon /></div>
        <h1>Sleep Calculator</h1>
        <p className="hint">Your private sleep & mood diary.</p>
        <label className="field"><span className="lbl">Password</span>
          <input type="password" autoComplete="current-password" autoFocus value={pw} onChange={e => setPw(e.target.value)} />
        </label>
        {err && <p className="error" role="alert">{err}</p>}
        <button className="btn primary full" disabled={busy || !pw}>{busy ? 'Logging in…' : 'Log in'}</button>
      </form>
    </div>
  );
}
