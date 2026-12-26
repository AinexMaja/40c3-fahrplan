import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';

export const ROOT = fileURLToPath(new URL('..', import.meta.url));
export const SHOTS = join(ROOT, 'browser-tests/shots');
mkdirSync(SHOTS, { recursive: true });
const load = (name) => JSON.parse(gunzipSync(readFileSync(new URL(`${name}.json.gz`, import.meta.url))));

/** Nachgestellter CCC-Server. `raw` darf im Test verändert werden, um Fahrplanänderungen zu simulieren. */
export async function startFeed() {
  const feed = { videos: [], places: [{ locationtype: 'area', title: 'access', effective_slug: 'access' }] }, raw = load('schedule.v2'), v1 = JSON.stringify(load('schedule.v1'));
  const server = createServer((q, r) => r.end(q.url === '/v1' ? v1 : q.url === '/c3nav' ? JSON.stringify(feed.places) : JSON.stringify(q.url === '/media' ? { events: feed.videos } : raw)));
  await new Promise((ok) => server.listen(4999, ok));
  return Object.assign(feed, { raw, close: () => server.close() });
}
export async function startServer(_feed, dataDir = mkdtempSync(join(tmpdir(), 'fahrplan-')), extra = {}) {
  const env = { ...process.env, DATA_DIR: dataDir, PORT: '4000', PUBLIC_URL: 'http://localhost:4000', SCHEDULE_URL: 'http://localhost:4999/', RECORDING_URL: 'http://localhost:4999/v1', MEDIA_URL: 'http://localhost:4999/media', C3NAV_URL: 'http://localhost:4999/c3nav', REFRESH_MINUTES: '0.04', ...extra };
  const child = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, env, stdio: ['ignore', 'ignore', 'inherit'] });
  for (let i = 0; i < 100; i++) {
    if (await fetch('http://localhost:4000/api/schedule').then((r) => r.ok, () => false)) return { env, dataDir, kill: () => child.kill() };
    await new Promise((ok) => setTimeout(ok, 100));
  }
  child.kill(); throw new Error('Server startet nicht');
}
