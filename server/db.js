import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

const DATA_DIR = process.env.DATA_DIR || path.resolve('data');
fs.mkdirSync(DATA_DIR, { recursive: true });

export const DB_PATH = path.join(DATA_DIR, 'sleep.db');
export const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA busy_timeout = 5000;
  CREATE TABLE IF NOT EXISTS entries (
    date TEXT PRIMARY KEY,           -- YYYY-MM-DD, the morning the night ended
    data TEXT NOT NULL,              -- JSON: sleep, mood, habits, tags, notes
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS habit_log (
    date TEXT PRIMARY KEY,
    habits TEXT NOT NULL             -- JSON array of habit ids done that day
  );
  CREATE TABLE IF NOT EXISTS kv (
    key TEXT PRIMARY KEY,            -- settings | plan | habits | reminders
    value TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS meta (
    key TEXT PRIMARY KEY,            -- password_salt | password_hash
    value TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  );
`);

export function tx(fn) {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; }
  catch (e) { db.exec('ROLLBACK'); throw e; }
}
