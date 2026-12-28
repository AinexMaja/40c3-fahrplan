// Inhaltliche Nähe: ähnliche Veranstaltungen und Suche nach Bedeutung. Die Vektoren liefert der Dienst in modell/.
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const NEAR = 30;            // so viele Nachbarn je Veranstaltung bekommt die App
const MIN_NEAR = 0.25;      // darunter hat es nichts mehr miteinander zu tun
const MIN_HIT = 0.25;       // dasselbe für die Suche
const MIN_TEXT = 60;        // Termine fast ohne Beschreibung werden nicht vorgeschlagen
const FORMAL = /ceremony|rehearsal|\bprobe\b/i; // Eröffnung oder Chorprobe sagen nichts über Interessen
const DE = /\b(und|der|die|das|nicht|wir|ist|mit|für|ein|eine|zu|von)\b/gi, EN = /\b(and|the|of|to|is|we|with|for|you|in|how|a)\b/gi;
/** Übliche Suchbegriffe; ihr Mittelwert wird von jeder Suche abgezogen, sonst passen immer dieselben Termine. */
const COMMON = ['musik', 'politics', 'hardware hacking', 'kinder', 'datenschutz', 'games', 'kunst', 'workshop for beginners', 'netzpolitik', 'cryptography', 'treffen', 'reverse engineering', 'party', 'open source', 'gesundheit', 'linux', 'science', 'recht', '3d printing', 'community', 'film', 'web security', 'sport', 'bildung', 'elektronik', 'privacy', 'nachhaltigkeit', 'networking', 'literatur', 'programming'];

const strip = (s) => String(s || '').replace(/https?:\/\/\S+/g, '').replace(/[#*_`>[\]()]/g, ' ').replace(/\s+/g, ' ').trim();
/** „Tour 1" und „Tour 2" sind dieselbe Reihe. */
export const series = (title) => title.toLowerCase().replace(/\(?\b(day|tag|tour|teil|part|session)\s*\d+\)?|\(\d+ (von|of) \d+\)|[#\d]+/g, '').replace(/[^\p{L}]+/gu, ' ').trim() || title.toLowerCase().trim();
const hash = (s) => createHash('sha256').update(s).digest('hex');
const dot = (a, b) => { let d = 0; for (let i = 0; i < a.length; i++) d += a[i] * b[i]; return d; };
const unit = (v) => { const n = Math.sqrt(dot(v, v)) || 1; return v.map((x) => x / n); };
function mean(list) {
  const m = new Float32Array(list[0].length);
  for (const v of list) for (let i = 0; i < m.length; i++) m[i] += v[i] / list.length;
  return m;
}
const minus = (v, m) => unit(v.map((x, i) => x - m[i]));
const pause = () => new Promise((ok) => setImmediate(ok));

/** Fasst Wiederholungen und Reihen zusammen; der längste Text steht für alle. */
export function groupEvents(events) {
  const groups = new Map();
  for (const e of events) {
    const text = [`${e.title}.`, strip(e.abstract), Object.values(e.desc || {}).map(strip).sort((a, b) => b.length - a.length)[0]].filter(Boolean).join(' ').slice(0, 1800);
    const key = series(e.title), g = groups.get(key);
    if (!g) groups.set(key, { ids: [e.id], title: e.title, text });
    else { g.ids.push(e.id); if (text.length > g.text.length) g.text = text; }
  }
  return [...groups.values()].map((g) => ({ ...g, hash: hash(g.text), thin: g.text.length - g.title.length <= MIN_TEXT, formal: FORMAL.test(g.title) }));
}

/** Jede Sprache wird für sich zentriert. Sonst fände Deutsches fast nur Deutsches. */
function centered(groups) {
  const isDe = (g) => (g.text.match(DE) || []).length > (g.text.match(EN) || []).length;
  for (const want of [true, false]) {
    const part = groups.filter((g) => isDe(g) === want);
    if (part.length) { const m = mean(part.map((g) => g.raw)); for (const g of part) g.v = minus(g.raw, m); }
  }
  return groups;
}

export function createSemantic(dir, { url = process.env.MODEL_URL, embed } = {}) {
  embed ??= url && (async (kind, text, signal) => {
    const res = await fetch(url, { method: 'POST', body: JSON.stringify({ kind, text }), signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    checkModel(res.headers.get('x-modell'));
    return new Float32Array(await res.arrayBuffer());
  });
  if (!embed) return null;
  // Eigene Datei: lässt sich jederzeit neu berechnen und gehört nicht ins Backup
  mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(join(dir, 'semantik.db'));
  db.exec('PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; CREATE TABLE IF NOT EXISTS vectors (hash TEXT PRIMARY KEY, v BLOB NOT NULL) STRICT; CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT) STRICT;');
  const find = db.prepare('SELECT v FROM vectors WHERE hash = ?'), put = db.prepare('INSERT OR REPLACE INTO vectors VALUES (?, ?)');
  const stored = (h) => { const r = find.get(h); return r && new Float32Array(new Uint8Array(r.v).buffer); };
  /** Vektoren verschiedener Modelle sind nicht vergleichbar: Nach einem Wechsel alles neu berechnen. */
  function checkModel(id) {
    const known = db.prepare("SELECT v FROM kv WHERE k = 'modell'").get()?.v;
    if (!id || id === known) return;
    db.prepare("INSERT OR REPLACE INTO kv VALUES ('modell', ?)").run(id);
    if (!known) return; // Bestand aus der Zeit vor dieser Prüfung, das Modell ist dasselbe
    db.exec('DELETE FROM vectors');
    ready = null; key = '';
    throw new Error('neues Modell, die Vektoren werden neu berechnet');
  }
  async function vector(kind, text) {
    const h = hash(`${kind}:${text}`), known = stored(h);
    if (known) return known;
    const v = await embed(kind, text, AbortSignal.timeout(120e3));
    if (closed) throw new Error('beendet');
    put.run(h, new Uint8Array(v.buffer, v.byteOffset, v.byteLength));
    return v;
  }

  let ready = null, near = db.prepare("SELECT v FROM kv WHERE k = 'near'").get()?.v || null, key = '', running = false, next = null, closed = false;
  async function build(events) {
    const groups = groupEvents(events), now = hash(groups.map((g) => g.hash + g.ids).join());
    if (now === key) return;
    for (const g of groups) g.raw = await vector('text', g.text);
    const typical = mean(await COMMON.reduce(async (all, q) => [...await all, await vector('query', q)], []));
    centered(groups);
    const lists = [];
    for (const a of groups) {
      const list = [];
      groups.forEach((b, i) => { if (a !== b && !b.thin && !b.formal) { const s = dot(a.v, b.v); if (s >= MIN_NEAR) list.push([i, Math.round(s * 100)]); } });
      lists.push(list.sort((x, y) => y[1] - x[1]).slice(0, NEAR).flat());
      if (lists.length % 10 === 0) await pause(); // den Fahrplan dazwischen weiter ausliefern
    }
    if (closed) return;
    near = JSON.stringify({ groups: groups.map((g) => g.ids), near: lists, formal: groups.flatMap((g, i) => (g.formal ? [i] : [])) });
    db.prepare("INSERT OR REPLACE INTO kv VALUES ('near', ?)").run(near);
    ready = { groups, typical }; key = now;
    console.log(`Semantik: ${groups.length} Themen`);
  }
  /** Nach jedem Fahrplan-Abgleich aufrufen. Rechnet im Hintergrund nur, was neu ist. */
  async function update(events) {
    next = events;
    if (running) return;
    running = true;
    try { while (next && !closed) { const list = next; next = null; await build(list); } } catch (e) { if (!closed) console.error('Semantik pausiert:', e.message); } finally { running = false; }
  }

  let waiting = 0;
  /** Beste Treffer nach Bedeutung: [[ids, wert]]. Der Suchtext wird weder gespeichert noch protokolliert. */
  async function search(q) {
    if (!ready || waiting >= 8) throw new Error('nicht bereit');
    waiting++;
    try {
      const v = minus(await embed('query', q, AbortSignal.timeout(10e3)), ready.typical);
      return ready.groups.filter((g) => !g.thin).map((g) => [g.ids, dot(v, g.v)]).filter(([, s]) => s >= MIN_HIT).sort((a, b) => b[1] - a[1]).slice(0, 40).map(([ids, s]) => [ids, Math.round(s * 100)]);
    } finally { waiting--; }
  }
  return { update, search, near: () => near, close() { closed = true; db.close(); } };
}
