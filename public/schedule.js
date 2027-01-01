// Gemeinsame Fahrplan-Logik für App und Server: einlesen, vergleichen, zusammenfassen.
export const FEED = 'https://fahrplan.events.ccc.de/congress/2026/schedules/schedule.v2.json';
// Das neue Format kennt Aufzeichnungen nur pro Raum. Ausnahmen einzelner Talks stehen nur im alten.
export const FEED_V1 = 'https://fahrplan.events.ccc.de/congress/2026/schedules/schedule.json';

const HUB = 'https://events.ccc.de';
const HOUR = 3600e3;
const TZ_OFFSET = HOUR;      // Congress ist immer im Winter: Hamburg = UTC+1
const DAY_CUTOFF = 6 * HOUR; // Was vor 6 Uhr beginnt, zählt wie beim CCC noch zum Vortag

export const dayOf = (ms) => new Date(ms + TZ_OFFSET - DAY_CUTOFF).toISOString().slice(0, 10);

const text = (v) => (typeof v === 'string' ? v.replace(/\r\n?/g, '\n').trim() : '');

function descriptions(d) {
  if (typeof d === 'string') return text(d) ? { de: text(d) } : {};
  const out = {};
  for (const lang of ['de', 'en']) if (text(d?.[lang]).length > 1) out[lang] = text(d[lang]);
  if (out.de && out.de === out.en) delete out.en;
  return out;
}

function link(l) {
  if (!l?.url || l.type === 'FEEDBACK') return null;
  try {
    const u = new URL(l.url, HUB);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    return { url: u.href, title: text(l.title) || u.hostname };
  } catch { return null; }
}

/** Aus dem alten Format: { id: 1 = wird aufgezeichnet, 0 = nicht }. Unbekanntes fehlt. */
export function recordings(v1) {
  const days = v1?.schedule?.conference?.days;
  if (!Array.isArray(days)) throw new Error('Unerwartetes Format der Aufzeichnungsdaten');
  const rec = {};
  for (const d of days) for (const list of Object.values(d.rooms || {})) for (const e of list) {
    if (typeof e.do_not_record === 'boolean') rec[e.guid] = e.do_not_record ? 0 : 1;
  }
  return rec;
}
const NO_REC = ['RECORDING_NOT_POSSIBLE', 'RECORDING_FORBIDDEN', 'NOT_RECORDED_BY_DEFAULT'];

/**
 * Macht aus dem offiziellen Schedule2-JSON unser kompaktes Format. Wirft bei unbrauchbaren Daten.
 * `findPlace(raum, ortstext)` liefert den Ort auf der Karte, siehe server/c3nav.js.
 */
export function normalize(raw, rec = {}, findPlace = () => undefined) {
  const s = raw?.schedule;
  if (!s?.conference || !Array.isArray(s.events) || !s.events.length) throw new Error('Unerwartetes Fahrplan-Format');
  const rooms = new Map((s.conference.rooms || []).map((r) => [r.guid, r]));
  const tracks = Object.fromEntries((s.conference.tracks || []).map((t) =>
    [t.slug, { name: t.name, color: /^#[0-9a-f]{6}$/i.test(t.colors?.dark) ? t.colors.dark : '#75B54B' }]));
  const events = [];
  for (const e of s.events) {
    const start = Date.parse(e.start), end = Date.parse(e.end);
    if (!e.guid || !text(e.title) || !start || !end) continue;
    const room = rooms.get(e.room?.guid);
    let where = text(e.room?.name) || text(e.location?.name || (typeof e.location === 'string' ? e.location : ''));
    if (/^(tba|tbd|n\/a|-|\?+)$/i.test(where)) where = '';
    const main = room?.type === 'LECTURE_HALL';
    events.push({
      id: e.guid, title: text(e.title), start, end, room: where, main,
      by: main ? '' : text(room?.parent?.name).replace(/^Orga$/, ''),
      type: ['TALK', 'WORKSHOP'].includes(e.type) ? e.type : 'OTHER',
      track: e.track?.slug || '', langs: (e.languages || []).map((l) => String(l).slice(0, 5)),
      people: (e.participants || []).map((p) => text(p.name)).filter(Boolean),
      abstract: text(e.abstract), desc: descriptions(e.description),
      rec: rec[e.guid] ?? (NO_REC.includes(room?.features?.recording) ? 0 : null),
      links: (e.links || []).map(link).filter(Boolean), url: link({ url: e.url })?.url || '',
      nav: where ? findPlace(room, where) : undefined,
    });
  }
  if (!events.length) throw new Error('Fahrplan enthält keine Veranstaltungen');
  events.sort((a, b) => a.start - b.start || b.main - a.main || a.room.localeCompare(b.room) || a.title.localeCompare(b.title));
  return { tracks, events };
}

const brief = (e) => ({ title: e.title, start: e.start, end: e.end, room: e.room });
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** Welche für Menschen relevanten Felder haben sich geändert? { feld: [alt, neu] } */
function changedFields(a, b) {
  const f = {};
  for (const k of ['title', 'start', 'end', 'room']) if (a[k] !== b[k]) f[k] = [a[k], b[k]];
  if (!same([...a.people].sort(), [...b.people].sort())) f.people = [a.people, b.people];
  if (a.rec !== b.rec && a.rec != null && b.rec != null) f.rec = [a.rec, b.rec];
  if (a.abstract !== b.abstract || !same(a.desc, b.desc)) f.text = true;
  return f;
}

const BULK = 10;            // Verschwinden mehr Termine auf einmal, ist womöglich nur ein Import kaputt …
const BULK_WAIT = 45 * 60e3; // … dann warten wir so lange, bevor sie als gestrichen gelten.

/**
 * Gleicht den bekannten Stand mit einem neuen ab.
 * `missing` merkt sich { id: seit wann verschwunden } für den Massen-Schutz.
 */
export function reconcile(old, next, missing = {}, now = Date.now()) {
  if (!old) return { schedule: next, changes: [], missing: {} };
  const before = new Map(old.events.map((e) => [e.id, e]));
  const after = new Set(next.events.map((e) => e.id));
  const changes = [], stillMissing = {}, keep = [];
  for (const e of next.events) {
    const o = before.get(e.id);
    if (!o) { changes.push({ ts: now, id: e.id, kind: 'new', ...brief(e) }); continue; }
    const fields = changedFields(o, e);
    if (Object.keys(fields).length) changes.push({ ts: now, id: e.id, kind: 'changed', ...brief(e), fields });
  }
  const gone = old.events.filter((e) => !after.has(e.id));
  const bulk = gone.filter((e) => e.end > now).length > BULK;
  for (const e of gone) {
    if (e.end <= now) { keep.push(e); continue; } // Vergangenes bleibt einfach stehen
    const since = missing[e.id] || now;
    if (bulk && now - since < BULK_WAIT) { stillMissing[e.id] = since; keep.push(e); continue; }
    changes.push({ ts: now, id: e.id, kind: 'cancelled', ...brief(e) });
  }
  const events = keep.length ? [...next.events, ...keep].sort((a, b) => a.start - b.start) : next.events;
  return { schedule: { ...next, events }, changes, missing: stillMissing };
}

/** Fasst mehrere Änderungen je Veranstaltung zu einer zusammen (älteste zuerst übergeben). */
export function collapse(changes) {
  const m = new Map();
  for (const c of changes) {
    const p = m.get(c.id);
    if (!p) { m.set(c.id, { ...c, first: c.kind }); continue; }
    const r = { ...c, first: p.first };
    if (c.kind === 'changed') {
      const fields = { ...(p.fields || {}) };
      for (const [k, v] of Object.entries(c.fields)) {
        if (k === 'text') { fields.text = true; continue; }
        fields[k] = [fields[k] ? fields[k][0] : v[0], v[1]];
        if (same(fields[k][0], fields[k][1])) delete fields[k];
      }
      r.fields = fields;
      if (p.kind === 'new') { r.kind = 'new'; delete r.fields; }
    } else if (c.kind === 'new' && p.kind === 'cancelled') {
      // Gestrichen und wieder da: mit dem Stand davor vergleichen
      // War er davor selbst noch neu, bleibt er neu.
      if (p.first !== 'new') {
        r.kind = 'changed'; r.fields = {};
        for (const k of ['title', 'start', 'end', 'room']) if (p[k] !== c[k]) r.fields[k] = [p[k], c[k]];
      }
    }
    m.set(c.id, r);
  }
  return [...m.values()].filter((c) =>
    !(c.kind === 'cancelled' && c.first === 'new') &&
    !(c.kind === 'changed' && !Object.keys(c.fields).length));
}

export const isTextOnly = (c) => c.kind === 'changed' && Object.keys(c.fields).every((k) => k === 'text');
