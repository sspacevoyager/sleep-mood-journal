import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { db, setMeta } from './db.js';

const NAME = /^sleep-\d{4}-\d{2}-\d{2}\.db$/;

/**
 * Daily SQLite snapshots via VACUUM INTO (a consistent copy, safe while the app is running),
 * keeping the newest `keep` files.
 */
export function initBackups({ dir, keep = 14, log = console }) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });

  const list = () => fs.readdirSync(dir).filter(f => NAME.test(f)).sort().map(name => {
    const st = fs.statSync(path.join(dir, name));
    return { name, size: st.size, created: st.mtime.toISOString() };
  });

  function run({ now = new Date(), force = false } = {}) {
    const name = `sleep-${now.toISOString().slice(0, 10)}.db`;
    const file = path.join(dir, name);
    if (fs.existsSync(file) && !force) return null;
    const tmp = `${file}.tmp`;
    fs.rmSync(tmp, { force: true });
    db.exec(`VACUUM INTO '${tmp.replace(/'/g, "''")}'`);
    fs.chmodSync(tmp, 0o600); // the diary is health data: owner-only
    const snap = new DatabaseSync(tmp); // login sessions don't belong in a backup
    try { snap.exec('DELETE FROM sessions; VACUUM;'); } finally { snap.close(); }
    fs.renameSync(tmp, file);
    const all = list();
    for (const old of all.slice(0, Math.max(0, all.length - keep))) fs.rmSync(path.join(dir, old.name));
    setMeta('last_backup', new Date().toISOString());
    return name;
  }

  const pathOf = name => (NAME.test(name) && fs.existsSync(path.join(dir, name)) ? path.join(dir, name) : null);

  function start() {
    const go = () => {
      try { const n = run(); if (n) log.log?.(`Backup written: ${n}`); }
      catch (e) { log.error?.(`Backup failed: ${e.message}`); }
    };
    go();
    return setInterval(go, 3600e3).unref();
  }

  return { dir, keep, list, run, pathOf, start };
}
