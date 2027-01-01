// Nachschlagen im geladenen Stand: Termine, Freunde, Videos.
import { dayOf } from './schedule.js';
import { S } from './store.js';
import { locale } from './text.js';

let derived = {};
export function data() {
  if (!derived.events || derived.of !== S.schedule) {
    const events = S.schedule?.events || [];
    derived = {
      of: S.schedule, events, byId: new Map(events.map((e) => [e.id, e])),
      days: [...new Set(events.map((e) => dayOf(e.start)))].sort(),
      rooms: [...new Set(events.map((e) => e.room).filter(Boolean))].sort((a, b) => a.localeCompare(b, locale())),
      roomCount: events.reduce((m, e) => m.set(e.room, (m.get(e.room) || 0) + 1), new Map()),
      hay: new Map(),
    };
  }
  return derived;
}
export const fold = (s) => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
export function haystack(e) {
  const d = data();
  if (!d.hay.has(e.id)) d.hay.set(e.id, fold([e.title, e.people.join(' '), e.room, e.by, kindOf(e).name, e.abstract, ...Object.values(e.desc)].join('\n')));
  return d.hay.get(e.id);
}
let friendIndex = { of: null, map: new Map() };
/** Wer den Termin auch hat; `except` ist die Person, deren Plan man gerade ansieht. */
export function friendsAt(id, except) {
  if (friendIndex.of !== S.social) {
    const map = new Map();
    for (const f of S.social?.friends || []) for (const ev of f.favs) map.set(ev, [...(map.get(ev) || []), f.name]);
    friendIndex = { of: S.social, map };
  }
  const names = friendIndex.map.get(id) || [];
  return except ? names.filter((n) => n !== except) : names;
}
let videoIndex = { of: null, map: new Map() };
export function videoOf(id) {
  if (videoIndex.of !== S.videos) videoIndex = { of: S.videos, map: new Map(S.videos.map((v) => [v.id, v])) };
  return videoIndex.map.get(id);
}
/** Was die Ansicht erwartet, wenn wir nur Titel und Zeit kennen. */
const BARE = { room: '', people: [], langs: [], type: '', track: '', abstract: '', desc: {}, links: [], by: '', url: '' };
/** Auch Termine, die nicht mehr im Fahrplan stehen: Aufzeichnungen und gestrichene Favoriten. */
export function lookup(id) {
  const e = data().byId.get(id);
  if (e) return e;
  const v = videoOf(id);
  if (v) return { ...BARE, id, title: v.title, start: v.start, end: v.start + v.secs * 1e3, people: v.people, langs: [v.lang] };
  const c = S.changes.findLast((x) => x.id === id && x.kind === 'cancelled');
  return c && { ...BARE, id, title: c.title, start: c.start, end: c.end, room: c.room, cancelled: true };
}
export const byStart = (a, b) => a.start - b.start;
/** Hauptprogramm hat einen Track mit eigener Farbe, alles andere ist eine Self-Organized Session. */
export const SOS = { name: 'SoS', color: '#F28931' };
const GONE = { name: '', color: '#9CAE94' }; // Bei Gestrichenem kennen wir den Track nicht mehr
export const kindOf = (e) => (e.cancelled ? GONE : S.schedule?.tracks[e.track] || SOS);
export const today = () => { const d = dayOf(Date.now()); return data().days.includes(d) ? d : null; };
