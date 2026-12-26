import { DatabaseSync } from 'node:sqlite';
import { randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

export const DATA_DIR = process.env.DATA_DIR || './data';
export const PUBLIC_URL = (process.env.PUBLIC_URL || 'http://localhost:3000').replace(/\/$/, '');

export function openDb(dir = DATA_DIR) {
  mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(join(dir, 'fahrplan.db'));
  db.exec(`
    PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA secure_delete = ON;
    CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT) STRICT;
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, key TEXT NOT NULL UNIQUE, token_hash TEXT NOT NULL UNIQUE,
      admin INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL, seen INTEGER NOT NULL,
      priv TEXT, priv_ver INTEGER NOT NULL DEFAULT 0) STRICT;
    CREATE TABLE IF NOT EXISTS favs (
      user INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, event TEXT NOT NULL,
      is_on INTEGER NOT NULL, t INTEGER NOT NULL, PRIMARY KEY (user, event)) STRICT;
    -- Freundschaft: immer a < b
    CREATE TABLE IF NOT EXISTS friends (
      a INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, b INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      PRIMARY KEY (a, b)) STRICT;
    -- hidden: abgelehnt oder blockiert. Für die anfragende Person sieht das wie "offen" aus.
    CREATE TABLE IF NOT EXISTS requests (
      src INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, dst INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      hidden INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (src, dst)) STRICT;
    CREATE TABLE IF NOT EXISTS blocks (
      src INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, dst INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      PRIMARY KEY (src, dst)) STRICT;
    CREATE TABLE IF NOT EXISTS changes (seq INTEGER PRIMARY KEY AUTOINCREMENT, data TEXT NOT NULL) STRICT;
  `);
  const get = db.prepare('SELECT v FROM kv WHERE k = ?');
  const set = db.prepare('INSERT INTO kv VALUES (?, ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v');
  return Object.assign(db, {
    getKv: (k) => { const r = get.get(k); return r ? JSON.parse(r.v) : null; },
    setKv: (k, v) => set.run(k, JSON.stringify(v)),
    tx(fn) {
      db.exec('BEGIN IMMEDIATE');
      try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
    },
  });
}

export const nameKey = (n) => n.normalize('NFKC').toLowerCase();
export const newInvite = (db) => { const t = randomBytes(16).toString('base64url'); db.setKv('invite', t); return t; };
export const inviteUrl = (t) => (t ? `${PUBLIC_URL}/#einladung=${t}` : null);
