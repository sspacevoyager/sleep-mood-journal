import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { api } from './api.js';
import { DEFAULT_SETTINGS, DEFAULT_PLAN, HABIT_PRESETS, REM_DEFAULTS } from './lib/sleep.js';
import { makeFmt } from './lib/time.js';

/* ---------- toasts ---------- */
const ToastCtx = createContext(() => {});
export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const push = useCallback((text, ms = 3500) => {
    const id = Math.random().toString(36).slice(2);
    setToasts(t => [...t, { id, text }]);
    setTimeout(() => setToasts(t => t.filter(x => x.id !== id)), ms);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts" aria-live="polite">{toasts.map(t => <div className="toast" key={t.id}>{t.text}</div>)}</div>
    </ToastCtx.Provider>
  );
}
export const useToast = () => useContext(ToastCtx);

/* ---------- data ---------- */
function normalize(s) {
  return {
    entries: s.entries || {},
    habitLog: s.habitLog || {},
    settings: { ...DEFAULT_SETTINGS, ...(s.settings || {}), warnPlan: { ...DEFAULT_SETTINGS.warnPlan, ...(s.settings?.warnPlan || {}) } },
    plan: { ...DEFAULT_PLAN, ...(s.plan || {}) },
    habits: s.habits || HABIT_PRESETS.map(h => ({ ...h })),
    reminders: s.reminders || REM_DEFAULTS.map(r => ({ ...r }))
  };
}

const DataCtx = createContext(null);
export function DataProvider({ children }) {
  const toast = useToast();
  const [status, setStatus] = useState('loading'); // loading | login | ready | error
  const [data, setData] = useState(null);
  const dataRef = useRef(null);
  dataRef.current = data;

  const load = useCallback(async () => {
    try { setData(normalize(await api.get('/api/state'))); setStatus('ready'); }
    catch (e) { setStatus(e.status === 401 ? 'login' : 'error'); }
  }, []);
  useEffect(() => { load(); }, [load]);

  // Optimistic update: change the UI immediately, then save; on failure, tell the user and reload from the server.
  const persist = useCallback(async (patch, call) => {
    setData(d => ({ ...d, ...patch(d) }));
    try { return await call(); }
    catch (e) {
      if (e.status === 401) { setStatus('login'); return; }
      toast(`Couldn't save: ${e.message}`, 6000);
      load();
      throw e;
    }
  }, [load, toast]);

  const actions = useMemo(() => ({
    login: async password => { await api.post('/api/login', { password }); await load(); },
    logout: async () => { try { await api.post('/api/logout'); } finally { setData(null); setStatus('login'); } },
    reload: load,
    saveEntry: (date, entry) => persist(d => ({ entries: { ...d.entries, [date]: entry } }), () => api.put(`/api/entries/${date}`, entry)),
    deleteEntry: date => persist(d => { const e = { ...d.entries }; delete e[date]; return { entries: e }; }, () => api.del(`/api/entries/${date}`)),
    setHabitDone: (date, id, done) => {
      const cur = dataRef.current.habitLog[date] || [];
      const next = done ? [...new Set([...cur, id])] : cur.filter(x => x !== id);
      return persist(d => ({ habitLog: { ...d.habitLog, [date]: next } }), () => api.put(`/api/habit-log/${date}`, { habits: next }));
    },
    setKV: (key, value) => persist(() => ({ [key]: value }), () => api.put(`/api/kv/${key}`, value)),
    updateSettings: patch => {
      const next = { ...dataRef.current.settings, ...patch };
      return persist(() => ({ settings: next }), () => api.put('/api/kv/settings', next));
    },
    importData: async obj => { const r = await api.post('/api/import', obj); await load(); return r; }
  }), [persist, load]);

  const fmt = useMemo(() => makeFmt(data?.settings.timeFormat), [data?.settings.timeFormat]);

  return <DataCtx.Provider value={{ status, data, fmt, ...actions }}>{children}</DataCtx.Provider>;
}
export const useData = () => useContext(DataCtx);

/** Re-render every `ms` so live times (countdowns, "sleep now") stay current. */
export function useNow(ms = 30000) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), ms);
    const vis = () => !document.hidden && setNow(new Date());
    document.addEventListener('visibilitychange', vis);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', vis); };
  }, [ms]);
  return now;
}
