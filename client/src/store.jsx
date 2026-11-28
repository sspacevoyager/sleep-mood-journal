import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { api, send } from './api.js';
import { createOutbox } from './lib/outbox.js';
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
    checkins: s.checkins || [],
    settings: { ...DEFAULT_SETTINGS, ...(s.settings || {}), warnPlan: { ...DEFAULT_SETTINGS.warnPlan, ...(s.settings?.warnPlan || {}) } },
    plan: { ...DEFAULT_PLAN, ...(s.plan || {}) },
    habits: s.habits || HABIT_PRESETS.map(h => ({ ...h })),
    reminders: s.reminders || REM_DEFAULTS.map(r => ({ ...r }))
  };
}

const CACHE_KEY = 'state.cache.v1';
const storage = (() => { try { localStorage.setItem('_t', '1'); localStorage.removeItem('_t'); return localStorage; } catch { return { getItem: () => null, setItem() {}, removeItem() {} }; } })();
const outbox = createOutbox(storage);
const readCache = () => { try { return JSON.parse(storage.getItem(CACHE_KEY)); } catch { return null; } };

const DataCtx = createContext(null);
export function DataProvider({ children }) {
  const toast = useToast();
  const [status, setStatus] = useState('loading'); // loading | login | ready | error
  const [data, setData] = useState(null);
  const [sync, setSync] = useState({ offline: false, pending: outbox.size() });
  const dataRef = useRef(null);
  dataRef.current = data;
  const warned = useRef(false);

  // Keep a copy on this device so the app opens and works without a connection.
  useEffect(() => { if (data) try { storage.setItem(CACHE_KEY, JSON.stringify(data)); } catch {} }, [data]);

  // The server rejected this device's session (logged out elsewhere, password changed, expired):
  // remove the on-device copy of the diary. Unsynced changes stay queued and sync after logging in again.
  const signedOut = useCallback(() => {
    try { storage.removeItem(CACHE_KEY); } catch {}
    setData(null);
    setStatus('login');
  }, []);

  const flush = useCallback(async () => {
    if (!outbox.size()) return true;
    const r = await outbox.flush(send);
    if (r.stopped?.status === 401) signedOut();
    if (r.dropped) toast(`${r.dropped} offline change${r.dropped > 1 ? 's were' : ' was'} rejected by the server and not saved.`, 7000);
    setSync({ offline: !!r.stopped?.network, pending: r.remaining });
    if (!r.remaining && r.sent) { warned.current = false; toast('Offline changes synced.'); }
    return !r.remaining;
  }, [toast, signedOut]);

  const load = useCallback(async () => {
    try {
      if (!(await flush())) throw Object.assign(new Error('offline'), { network: true });
      setData(normalize(await api.get('/api/state')));
      setSync({ offline: false, pending: outbox.size() });
      setStatus('ready');
    } catch (e) {
      if (e.status === 401) { signedOut(); return; }
      const cached = e.network && readCache();
      if (cached) { setData(d => d || normalize(cached)); setSync({ offline: true, pending: outbox.size() }); setStatus('ready'); }
      else if (!dataRef.current) setStatus('error');
    }
  }, [flush, signedOut]);
  useEffect(() => { load(); }, [load]);

  // Retry when the connection comes back, and every 30 s while changes are waiting.
  useEffect(() => {
    const online = () => load();
    window.addEventListener('online', online);
    const id = setInterval(() => { if (outbox.size() && navigator.onLine !== false) load(); }, 30e3);
    return () => { window.removeEventListener('online', online); clearInterval(id); };
  }, [load]);

  /**
   * Optimistic update: change the UI immediately, then send the write. Offline, the write is
   * queued on this device and sent later; a rejected write is reported and the state reloaded.
   */
  const persist = useCallback(async (patch, op) => {
    setData(d => ({ ...d, ...patch(d) }));
    if (outbox.size()) { outbox.add(op); setSync(s => ({ ...s, pending: outbox.size() })); flush(); return; } // keep order
    try { return await send(op); }
    catch (e) {
      if (e.network) {
        outbox.add(op);
        setSync({ offline: true, pending: outbox.size() });
        if (!warned.current) { warned.current = true; toast('You\'re offline. Changes are saved on this device and will sync automatically.', 6000); }
        return;
      }
      if (e.status === 401) { outbox.add(op); signedOut(); return; }
      toast(`Couldn't save: ${e.message}`, 6000);
      load();
      throw e;
    }
  }, [load, flush, toast, signedOut]);

  const actions = useMemo(() => ({
    login: async password => { await api.post('/api/login', { password }); await load(); },
    logout: async () => {
      try { await api.post('/api/logout'); } catch {}
      // Remove the on-device copy and anything still queued, so the next person on this device sees nothing.
      try { storage.removeItem(CACHE_KEY); } catch {}
      outbox.clear();
      setData(null); setSync({ offline: false, pending: 0 }); setStatus('login');
    },
    reload: load,
    saveEntry: (date, entry) => persist(d => ({ entries: { ...d.entries, [date]: entry } }), { method: 'PUT', url: `/api/entries/${date}`, body: entry }),
    deleteEntry: date => persist(d => { const e = { ...d.entries }; delete e[date]; return { entries: e }; }, { method: 'DELETE', url: `/api/entries/${date}` }),
    setHabitDone: (date, id, done) => {
      const cur = dataRef.current.habitLog[date] || [];
      const next = done ? [...new Set([...cur, id])] : cur.filter(x => x !== id);
      return persist(d => ({ habitLog: { ...d.habitLog, [date]: next } }), { method: 'PUT', url: `/api/habit-log/${date}`, body: { habits: next } });
    },
    saveCheckin: c => persist(d => ({ checkins: [...d.checkins.filter(x => x.id !== c.id), c].sort((a, b) => a.ts.localeCompare(b.ts)) }),
      { method: 'PUT', url: `/api/checkins/${c.id}`, body: c }),
    deleteCheckin: id => persist(d => ({ checkins: d.checkins.filter(x => x.id !== id) }), { method: 'DELETE', url: `/api/checkins/${id}` }),
    setKV: (key, value) => persist(() => ({ [key]: value }), { method: 'PUT', url: `/api/kv/${key}`, body: value }),
    updateSettings: patch => {
      const next = { ...dataRef.current.settings, ...patch };
      return persist(() => ({ settings: next }), { method: 'PUT', url: '/api/kv/settings', body: next });
    },
    importData: async obj => { const r = await api.post('/api/import', obj); await load(); return r; }
  }), [persist, load]);

  const fmt = useMemo(() => makeFmt(data?.settings.timeFormat), [data?.settings.timeFormat]);

  return <DataCtx.Provider value={{ status, data, fmt, sync, ...actions }}>{children}</DataCtx.Provider>;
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
