import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { extname, join, relative } from 'node:path';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { PRIV_MAX } from '../public/limits.js';
import { DATA_DIR, openDb } from './db.js';
import { backup } from './backup.js';
import { ApiError, createApi } from './api.js';
import { createFeed } from './feed.js';
import { createSemantic } from './semantic.js';
import { createPreview } from './vorschau.js';

const BODY_MAX = PRIV_MAX + 500_000; // dazu kommen noch die öffentlichen Favoriten
const PUBLIC = fileURLToPath(new URL('../public', import.meta.url));
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json',
  '.txt': 'text/plain; charset=utf-8',
};
// media-src ist weit gefasst, weil cdn.media.ccc.de auf wechselnde Spiegelserver weiterleitet
const SECURITY = {
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://static.media.ccc.de; media-src https:; font-src 'self'; " +
    "connect-src 'self' https://fahrplan.events.ccc.de https://api.media.ccc.de; manifest-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
};
const etagOf = (buf) => `"${createHash('sha256').update(buf).digest('hex').slice(0, 20)}"`;

function pack(body, type) {
  const buf = Buffer.from(body);
  return { buf, gz: /font|png/.test(type) ? null : gzipSync(buf), type, etag: etagOf(buf) };
}

/** Alle Dateien in public/ einmal laden – andere Pfade gibt es nicht. */
function loadStatic() {
  const files = new Map();
  for (const d of readdirSync(PUBLIC, { recursive: true, withFileTypes: true })) {
    if (!d.isFile() || !TYPES[extname(d.name)]) continue;
    const full = join(d.parentPath, d.name);
    files.set('/' + relative(PUBLIC, full).replaceAll('\\', '/'), pack(readFileSync(full), TYPES[extname(d.name)]));
  }
  const shell = [...files.keys()].filter((p) => p !== '/sw.js' && p !== '/index.html' && !p.endsWith('.txt'));
  const version = etagOf([...files].map(([p, f]) => p + f.etag).join()).slice(1, 13);
  const sw = files.get('/sw.js').buf.toString().replace('__VERSION__', version).replace("'__FILES__'", JSON.stringify(['/', ...shell]));
  files.set('/sw.js', pack(sw, TYPES['.js']));
  return files;
}

export function createApp({ dir, semantic = createSemantic(dir || DATA_DIR) } = {}) {
  const db = openDb(dir);
  const api = createApi(db);
  const feed = createFeed(db, (schedule) => semantic?.update(schedule.events));
  const files = loadStatic();
  const preview = createPreview(files.get('/index.html').buf.toString());
  for (const p of ['/', '/index.html']) files.set(p, pack(preview.home(), TYPES['.html']));
  const cache = new Map();

  function publicData(name) {
    const text = db.prepare('SELECT v FROM kv WHERE k = ?').get(name)?.v;
    if (!text) throw new ApiError(503, 'Die Daten sind noch nicht geladen.');
    if (cache.get(name)?.text !== text) cache.set(name, { text, file: pack(text, 'application/json') });
    return cache.get(name).file;
  }

  const NONE = '{"groups":[],"near":[],"formal":[]}'; // ohne Modell zeigt die App die Vorschläge einfach nicht an
  let near = null;
  function nearData() {
    const text = semantic?.near() || NONE;
    if (near?.text !== text) near = { text, file: pack(text, 'application/json') };
    return near.file;
  }

  let known = { byId: new Map() };
  /** Termin samt Trackfarben. Der Fahrplan wird nur nach einer Änderung neu gelesen. */
  function lookup(id) {
    let file; try { file = publicData('schedule'); } catch { return null; } // noch nicht geladen
    if (known.file !== file) {
      const { events, tracks } = JSON.parse(file.buf);
      known = { file, tracks, byId: new Map(events.map((e) => [e.id, e])) };
    }
    const event = known.byId.get(id);
    return event && { event, tracks: known.tracks };
  }

  function sendFile(req, res, f) {
    const headers = { ...SECURITY, 'Content-Type': f.type, 'Cache-Control': 'no-cache', ETag: f.etag, Vary: 'Accept-Encoding' };
    const tags = (req.headers['if-none-match'] || '').split(',').map((t) => t.trim().replace(/^W\//, ''));
    if (tags.includes(f.etag)) return res.writeHead(304, headers).end();
    const gz = f.gz && /\bgzip\b/.test(req.headers['accept-encoding'] || '');
    if (gz) headers['Content-Encoding'] = 'gzip';
    const body = gz ? f.gz : f.buf;
    res.writeHead(200, { ...headers, 'Content-Length': body.length }).end(req.method === 'HEAD' ? undefined : body);
  }
  const sendJson = (res, status, data) =>
    res.writeHead(status, { ...SECURITY, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(data));

  async function readBody(req) {
    let size = 0; const parts = [];
    for await (const c of req) {
      size += c.length;
      if (size > BODY_MAX) throw new ApiError(413, 'Zu viele Daten.');
      parts.push(c);
    }
    if (!size) return {};
    try { return JSON.parse(Buffer.concat(parts)); } catch { throw new ApiError(400, 'Ungültiges JSON.'); }
  }

  const server = createServer(async (req, res) => {
    try {
      const { pathname, searchParams } = new URL(req.url, 'http://x');
      const reading = req.method === 'GET' || req.method === 'HEAD';
      if (pathname === '/healthz') return sendJson(res, 200, { ok: true });
      if (reading && pathname === '/api/schedule') return sendFile(req, res, publicData('schedule'));
      if (reading && pathname === '/api/videos') return sendFile(req, res, publicData('videos'));
      if (reading && pathname === '/api/aehnlich') return sendFile(req, res, nearData());
      // Geteilte Links: dieselbe App, aber mit Vorschau für Messenger. Unbekannte Termine kennt vielleicht noch die App
      const [, talk] = /^\/talk\/([\w-]{1,64})\/?$/.exec(pathname) || [];
      if (reading && talk) { const hit = lookup(talk); return sendFile(req, res, hit ? pack(preview.talk(hit), TYPES['.html']) : files.get('/')); }
      const [, picture] = /^\/vorschau\/([\w-]{1,64})\.png$/.exec(pathname) || [];
      if (reading && picture) {
        const hit = picture !== 'planlos' && lookup(picture);
        if (!hit && picture !== 'planlos') throw new ApiError(404, 'Nicht gefunden.');
        return sendFile(req, res, pack(await preview.image(hit), TYPES['.png']));
      }
      if (req.method === 'POST' && pathname === '/api/passend') { // POST, damit der Suchtext in keinem Protokoll landet
        const { q } = await readBody(req);
        if (typeof q !== 'string' || q.trim().length < 2 || q.length > 200) throw new ApiError(400, 'Ungültige Daten.');
        return sendJson(res, 200, { hits: await (semantic?.search(q.trim()).catch(() => []) ?? []) });
      }
      if (reading && pathname === '/api/changes') {
        const rows = db.prepare('SELECT seq, data FROM changes WHERE seq > ? ORDER BY seq').all(Number(searchParams.get('since')) || 0);
        return sendJson(res, 200, { checked: db.getKv('checked'), open: !!db.getKv('open'), changes: rows.map((r) => ({ seq: r.seq, ...JSON.parse(r.data) })) });
      }
      if (pathname.startsWith('/api/')) {
        const body = req.method === 'POST' ? await readBody(req) : {};
        const token = /^Bearer (.+)$/.exec(req.headers.authorization || '')?.[1];
        return sendJson(res, 200, api(req.method, pathname, token, body));
      }
      // Teilen-Menü ohne aktiven Service Worker: Inhalt nicht annehmen, nur zum Import führen
      if (req.method === 'POST' && pathname === '/teilen') { req.resume(); return res.writeHead(303, { ...SECURITY, Location: '/#/import' }).end(); }
      const file = reading && files.get(pathname);
      if (file) return sendFile(req, res, file);
      throw new ApiError(404, 'Nicht gefunden.');
    } catch (e) {
      if (!(e instanceof ApiError)) console.error(e);
      if (res.headersSent) return res.destroy();
      sendJson(res, e.status || 500, { error: e instanceof ApiError ? e.message : 'Da ist auf dem Server etwas schiefgelaufen.' });
    }
  });
  return { server, db, feed, semantic };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { server, db, feed, semantic } = createApp();
  const port = Number(process.env.PORT) || 3000;
  server.listen(port, () => console.log(`Planlos läuft auf Port ${port}`));
  const known = db.getKv('schedule');
  if (known) semantic?.update(known.events); // nicht erst auf den CCC warten
  feed.poll(); feed.pollVideos(); feed.pollPlaces();
  setInterval(feed.pollVideos, 10 * 60e3).unref();
  setInterval(feed.pollPlaces, 60 * 60e3).unref();
  const timer = setInterval(feed.poll, (Number(process.env.REFRESH_MINUTES) || 5) * 60e3);
  const save = () => { try { console.log('Backup:', backup(db, DATA_DIR)); } catch (e) { console.error('Backup fehlgeschlagen:', e.message); } };
  save(); // beim Start, also auch bei jedem Update, danach alle sechs Stunden
  setInterval(save, 6 * 3600e3).unref();
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => {
    clearInterval(timer); server.close(() => { semantic?.close(); db.close(); process.exit(0); }); server.closeAllConnections();
  });
}
