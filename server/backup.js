import { mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const KEEP = 7;
const NAME = /^fahrplan-\d{4}-\d{2}-\d{2}\.db$/;

/** Legt eine vollständige Kopie der Datenbank an (eine pro Tag) und behält die letzten sieben. */
export function backup(db, dir, now = new Date()) {
  const target = join(dir, 'backups'), file = join(target, `fahrplan-${now.toISOString().slice(0, 10)}.db`), tmp = `${file}.neu`;
  mkdirSync(target, { recursive: true });
  rmSync(tmp, { force: true });
  db.prepare('VACUUM INTO ?').run(tmp);
  renameSync(tmp, file); // Erst tauschen, wenn die neue Kopie vollständig ist
  for (const old of readdirSync(target).filter((f) => NAME.test(f)).sort().slice(0, -KEEP)) rmSync(join(target, old));
  return file;
}
