import { collapse, dayOf, isTextOnly } from './schedule.js';
import { findFavorites, readImportInput } from './import.js';
import { MEDIA_EVENT, sources } from './videos.js';
import { markdown as toHtml } from './markdown.js';
import { renderNote, toggleTodo } from './notes.js';
import { nextOf, recommend, similar } from './semantik.js';
import { VERSION } from './version.js';
import { LANGUAGES, translate } from './i18n.js';
import {
  S, status, load, loadScheduleOnly, save, onChange, refresh, sync, unseen, markSeen, takeUnviewed, favOf, myFavs, setFav, importFavs,
  noteOf, setNote, saveNotes, NOTE_MAX, register, connect, validCode, rotate, forget, friend, call, searchMeaning,
} from './store.js';

/* ---------- Kleine Helfer ---------- */
const $ = (sel, el = document) => el.querySelector(sel);
class Html { constructor(s) { this.s = s; } toString() { return this.s; } }
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const out = (v) => (v == null || v === false ? '' : Array.isArray(v) ? v.map(out).join('') : v instanceof Html ? v.s : esc(v));
/** Template mit automatischem Escaping. */
const html = (s, ...v) => new Html(s.reduce((a, x, i) => {
  const w = v[i - 1]; // attr="${true/false}" ausschreiben (aria-pressed & Co.), sonst heißt false "nichts"
  return a + (typeof w === 'boolean' && a.endsWith('="') ? w : out(w)) + x;
}));
const put = (el, h) => { el.innerHTML = out(h); };
/** Text in der gewählten Sprache; {platzhalter} dürfen auch HTML sein. */
function tr(text, params) {
  const s = translate(text, S.lang);
  if (!params) return s;
  const parts = s.split(/\{(\w+)\}/), rich = Object.values(params).some((v) => v instanceof Html);
  const res = parts.map((x, i) => (i % 2 ? (rich ? out(params[x]) : params[x]) : rich ? esc(x) : x)).join('');
  return rich ? new Html(res) : res;
}
const plural = (n, one, many) => (n === 1 ? tr(one) : tr(many, { n }));
const cx = (...c) => c.filter(Boolean).join(' ');

const TZ = 'Europe/Berlin';
const locale = () => LANGUAGES[S.lang][1];
const fmt = (o) => { const f = {}; return (ms) => (f[S.lang] ??= new Intl.DateTimeFormat(locale(), { timeZone: TZ, ...o })).format(ms); };
const langName = (code) => { // „Deutsch", „German", „Alemán"
  let name; try { name = new Intl.DisplayNames([locale()], { type: 'language' }).of(code); } catch { /* unbekannter Code */ }
  return name && name !== code ? name[0].toUpperCase() + name.slice(1) : code.toUpperCase();
};
const time = fmt({ hour: '2-digit', minute: '2-digit' });
const weekday = fmt({ weekday: 'short' });
const date = fmt({ day: 'numeric', month: 'numeric' });
const stamp = fmt({ weekday: 'short', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });
const fullDate = fmt({ day: 'numeric', month: 'numeric', year: 'numeric' });
const LANG = { de: 'DE', en: 'EN' };

const icon = (d) => new Html(`<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`);
const I = {
  plan: icon('<path d="M3 4h18v3H3zM3 10.5h12v3H3zM3 17h18v3H3z"/>'),
  star: icon('<path d="M12 1l3.2 7.8L23 12l-7.8 3.2L12 23l-3.2-7.8L1 12l7.8-3.2z"/>'),
  starO: icon('<path class="line" d="M12 3l2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5z"/>'),
  key: icon('<path d="M1 6h12v12H1zm3 3v6h6V9zM13 10.500h10V17h-3v-3.500h-2V16h-3v-2.500h-2z" fill-rule="evenodd"/>'),
  eyes: icon('<path fill-rule="evenodd" d="M6.500 6a6 6 0 100 12 6 6 0 000-12zm0 3a3 3 0 110 6 3 3 0 010-6zM17.500 6a6 6 0 100 12 6 6 0 000-12zm0 3a3 3 0 110 6 3 3 0 010-6z"/>'),
  delta: icon('<path d="M2 7h13V3l7 5.500-7 5.500v-4H2zM22 17.500H9V21l-7-5 7-4v2.500h13z"/>'),
  gear: icon('<path fill-rule="evenodd" d="M10 2h4v3h2l2-2 3 3-2 2v2h3v4h-3v2l2 2-3 3-2-2h-2v3h-4v-3H8l-2 2-3-3 2-2v-2H2v-4h3V8L3 6l3-3 2 2h2zM12 8.500a3.500 3.500 0 100 7 3.500 3.500 0 000-7z"/>'),
  rec: icon('<path d="M1 5h15v5l7-4v12l-7-4v5H1z"/>'),
  norec: icon('<path fill-rule="evenodd" d="M1 5h15v5l7-4v12l-7-4v5H1zm2.500 2.500v9h10v-9z"/><path class="line" d="M2 22L21 2"/>'),
  play: icon('<path d="M4 2l18 10L4 22z"/>'),
  find: icon('<path class="line" d="M4 4h11v11H4zM15 15l6 6"/>'),
  heart: icon('<path d="M3 4h6v2h2v2h2V6h2V4h6v2h2v7h-2v2h-2v2h-2v2h-2v2h-2v2h-2v-2H9v-2H7v-2H5v-2H3v-2H1V6h2z"/>'),
  dots: icon('<path d="M10 3h4v4h-4zM10 10h4v4h-4zM10 17h4v4h-4z"/>'),
  check: icon('<path class="line" d="M3 12l6 6L21 5"/>'),
  back: icon('<path class="line" d="M11 4l-8 8 8 8M3 12h19"/>'),
  pin: icon('<path fill-rule="evenodd" d="M8 1h8v2h3v3h2v7h-2v3h-2v3h-2v2h-2v2h-2v-2H9v-2H7v-3H5v-3H3V6h2V3h3zm1.500 6v5h5V7z"/>'),
  share: icon('<path class="line" d="M12 15V3M7 8l5-5 5 5M8 11H4v10h16V11h-4"/>'),
  note: icon('<path class="line" d="M4 20l1-5L16 4l4 4L9 19zM13 7l4 4"/>'),
  inbox: icon('<path class="line" d="M12 3v12M7 10l5 5 5-5M8 17H4v4h16v-4h-4"/>'),
  x: icon('<path class="line" d="M4 4l16 16M20 4L4 20"/>'),
};

/* ---------- Abgeleitete Daten ---------- */
let derived = {};
function data() {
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
const fold = (s) => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
function haystack(e) {
  const d = data();
  if (!d.hay.has(e.id)) d.hay.set(e.id, fold([e.title, e.people.join(' '), e.room, e.by, kindOf(e).name, e.abstract, ...Object.values(e.desc)].join('\n')));
  return d.hay.get(e.id);
}
let friendIndex = { of: null, map: new Map() };
function friendsAt(id) {
  if (friendIndex.of !== S.social) {
    const map = new Map();
    for (const f of S.social?.friends || []) for (const ev of f.favs) map.set(ev, [...(map.get(ev) || []), f.name]);
    friendIndex = { of: S.social, map };
  }
  return friendIndex.map.get(id) || [];
}
let videoIndex = { of: null, map: new Map() };
function videoOf(id) {
  if (videoIndex.of !== S.videos) videoIndex = { of: S.videos, map: new Map(S.videos.map((v) => [v.id, v])) };
  return videoIndex.map.get(id);
}
/** Gestrichene Favoriten sind nicht mehr im Fahrplan – aus dem Änderungsverlauf holen. */
function lookup(id) {
  const e = data().byId.get(id);
  if (e) return e;
  const v = videoOf(id); // Aufzeichnung ohne Fahrplaneintrag
  if (v) return { id, title: v.title, start: v.start, end: v.start + v.secs * 1e3, room: '', people: v.people, langs: [v.lang], type: '', track: '', abstract: '', desc: {}, links: [], by: '', url: '' };
  const c = S.changes.findLast((x) => x.id === id && x.kind === 'cancelled');
  return c && { id, title: c.title, start: c.start, end: c.end, room: c.room, cancelled: true, people: [], langs: [], type: '', track: '', abstract: '', desc: {}, links: [], by: '', url: '' };
}
const byStart = (a, b) => a.start - b.start;
/** Hauptprogramm hat einen Track mit eigener Farbe, alles andere ist eine Self-Organized Session. */
const SOS = { name: 'SoS', color: '#F28931' };
const GONE = { name: '', color: '#9CAE94' }; // Bei Gestrichenem kennen wir den Track nicht mehr
const kindOf = (e) => (e.cancelled ? GONE : S.schedule?.tracks[e.track] || SOS);

/* ---------- Ansicht ---------- */
const ui = { view: 'plan', arg: '', day: null, q: '', lang: '', track: '', room: '', rec: '', friends: [], more: false, allChanges: false, onlyMine: false, older: false, fresh: [], vq: '', vfav: false, vtrack: '', vlang: '', fits: null, recs: null };
const NAV = [['plan', 'Fahrplan', I.plan], ['mein', 'Mein Plan', I.star], ['freunde', 'Freunde', I.eyes], ['videos', 'Videos', I.play], ['aenderungen', 'Änderungen', I.delta], ['konto', 'Einstellungen', I.gear]];
const today = () => { const d = dayOf(Date.now()); return data().days.includes(d) ? d : null; };

const COLORS = ['#75B54B', '#13AEA3', '#999FCD', '#B78FBF', '#EB5D9D', '#EB6F83', '#F28931', '#FAB93E'];
/** Hauptfarben zur Auswahl: alle aus dem Styleguide, die auf Schwarz gut lesbar sind. Die erste ist der Standard. */
const MAIN = [['#75B54B', 'Grün'], ['#7EAE83', 'Salbei'], ['#13AEA3', 'Türkis'], ['#999FCD', 'Blau'], ['#B78FBF', 'Lila'], ['#EB5D9D', 'Pink'], ['#EB6F83', 'Rosa'], ['#F28931', 'Orange'], ['#FAB93E', 'Gelb'], ['#B69D93', 'Braun']];
const colorOf = (name) => COLORS[[...name].reduce((h, c) => (h * 31 + c.codePointAt(0)) >>> 0, 7) % COLORS.length];
const avatar = (name) => html`<span class="av" style="--c:${colorOf(name)}" title="${name}">${[...name].slice(0, 2).join('')}</span>`;

function favButton(e) {
  const f = favOf(e.id);
  const label = f ? (f === 'private' ? tr('Privater Favorit – entfernen') : tr('Favorit entfernen')) : tr('Als Favorit markieren');
  return html`<button class="fav" data-act="fav" data-id="${e.id}" aria-pressed="${!!f}" aria-label="${label}: ${e.title}" title="${label}">${f === 'private' ? I.key : f ? I.star : I.starO}</button>`;
}
function tags(e) {
  return html`<div class="tags">
    ${e.cancelled && html`<span class="tag">${tr('Gestrichen')}</span>`}
    ${isLive(e) && html`<span class="tag live">${tr('Läuft')}</span>`}
    ${!e.cancelled && html`<span class="tag line">${kindOf(e).name}</span>`}
    ${e.langs.map((l) => html`<span class="tag line">${LANG[l] || l.toUpperCase()}</span>`)}
    ${recIcon(e)}
  </div>`;
}
const REC = ['Keine Aufzeichnung', 'Wird voraussichtlich aufgezeichnet'];
const recIcon = (e) => (videoOf(e.id) ? html`<span class="rec" role="img" aria-label="${tr('Video verfügbar')}" title="${tr('Video verfügbar')}">${I.play}</span>` : e.rec != null && html`<span class="rec" role="img" aria-label="${tr(REC[e.rec])}" title="${tr(REC[e.rec])}">${e.rec ? I.rec : I.norec}</span>`);
const isLive = (e) => !e.cancelled && e.start <= Date.now() && e.end > Date.now();
const cardClass = (e) => { const f = favOf(e.id); return cx('card', f && `is-${f}`, (e.cancelled || e.end <= Date.now()) && 'past', isLive(e) && 'live', isDimmed(e) && 'dim'); };
/** `day`: außerhalb der Tagesliste, also mit Wochentag. */
function card(e, day = false) {
  const who = friendsAt(e.id);
  return html`<article class="${cardClass(e)}" style="--c:${kindOf(e).color}">
    <header><h3><a href="#/talk/${e.id}">${e.title}</a></h3>${favButton(e)}</header>
    <div class="body">
      <p class="when"><b>${day && `${weekday(e.start)} `}${time(e.start)}–${time(e.end)}</b> ${e.room || tr('Ort offen')}</p>
      ${e.people.length > 0 && html`<p class="who">${e.people.join(', ')}</p>`}
      ${tags(e)}
      ${who.length > 0 && html`<p class="pals">${who.slice(0, 5).map(avatar)} ${who.length > 5 && `+${who.length - 5}`}</p>`}
    </div></article>`;
}

const length = (secs) => { const m = Math.round(secs / 60); return m < 60 ? `${m} min` : `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')} h`; };
function videoCard(v, e) {
  const who = friendsAt(e.id), f = favOf(e.id);
  return html`<article class="${cx('card vid', f && `is-${f}`)}" style="--c:${kindOf(e).color}">
    <div class="thumb">${v.thumb && html`<img src="${v.thumb}" alt="" loading="lazy" decoding="async">`}<span class="len">${I.play} ${length(v.secs)}</span></div>
    <header><h3><a href="#/talk/${e.id}">${e.title}</a></h3>${favButton(e)}</header>
    <div class="body">${e.people.length > 0 && html`<p class="who">${e.people.join(', ')}</p>`}
      <div class="tags"><span class="tag line">${kindOf(e).name}</span>${v.lang && html`<span class="tag line">${LANG[v.lang] || v.lang.toUpperCase()}</span>`}</div>
      ${who.length > 0 && html`<p class="pals">${who.slice(0, 5).map(avatar)} ${who.length > 5 && `+${who.length - 5}`}</p>`}
    </div></article>`;
}

/* Raumplan: eine Spalte pro Raum, Zeit läuft nach unten */
const MIN = 60e3, HALF = 30 * MIN;
const ELSEWHERE = 'Andere Orte', OPEN = 'Ort offen';
/** Überlappendes in derselben Spalte nebeneinander legen. */
function lanes(events) {
  const ends = [];
  const placed = events.map((e) => {
    let i = ends.findIndex((t) => t <= e.start);
    if (i < 0) i = ends.length;
    ends[i] = e.end;
    return [e, i];
  });
  return { placed, width: ends.length };
}
/** Freunde am rechten Rand der Kachel: so viele Kreise, wie in die Höhe passen, der Rest als Zahl. */
const palSlots = (len) => (len < 40 ? 1 : Math.min(4, Math.floor((len * 2.8 - 60) / 25))); // 2.8 px pro Minute, siehe --m im CSS
function palRail(who, len) {
  const slots = palSlots(len), shown = who.length <= slots ? who : who.slice(0, slots - 1), rest = who.length - shown.length;
  const names = tr('Favorit von {names}', { names: who.join(', ') });
  return html`<div class="rail" role="img" aria-label="${names}" title="${names}">${shown.map(avatar)}${rest > 0 && html`<span class="av more">${shown.length ? '+' : ''}${rest}</span>`}</div>`;
}
/** Kachel in einem Zeitraster; Beginn und Dauer in Minuten. */
function tile(e, at, mins, style, room, inPlan) {
  const len = Math.max(mins, 10), who = friendsAt(e.id);
  return html`<article class="${cx(cardClass(e), 'tile', len < 25 && 'xs', len < 40 && 's', who.length > 0 && 'pal')}" style="--c:${kindOf(e).color};--at:${at};--len:${len};${who.length > 0 && len >= 25 && `--pals:${Math.min(who.length, palSlots(len))};`}${style}" title="${e.title}"><div class="in">
      <h3><a href="#/talk/${e.id}">${e.title}</a></h3>${favButton(e)}${recIcon(e)}
      <p class="when">${e.cancelled && `${tr('Gestrichen')} · `}${time(e.start)}–${time(e.end)}${!inPlan && e.langs.length > 0 && ` · ${e.langs.map((l) => LANG[l] || l.toUpperCase()).join('/')}`}</p>
      ${room && html`<p class="where">${e.room || tr('Ort offen')}</p>`}
      ${e.people.length > 0 && html`<p class="who">${e.people.join(', ')}</p>`}
      ${who.length > 0 && palRail(who, len)}</div></article>`;
}
/** Eigener Plan als Kalender: Gleichzeitiges steht nebeneinander, lange Pausen werden zusammengeklappt. */
const PAUSE = 90 * MIN;
const overlap = (a, b) => a.end > b.start && b.end > a.start;
/**
 * Verteilt zusammenhängende Überschneidungen auf Spalten. Was mehr Spalten bräuchte, als lesbar nebeneinander passen,
 * landet rechts in einem Stapel („+2"). Kacheln werden breiter, wenn rechts neben ihnen frei ist.
 */
function columns(group) {
  const { placed, width } = lanes(group), max = small.matches ? 3 : 6, items = placed.map(([x, lane]) => ({ x, lane })), clusters = [];
  if (width > max) for (const { x, lane } of items.filter((i) => i.lane >= max - 1)) {
    const c = clusters.at(-1);
    if (c && x.start < c.items[0].end) { c.items.push(x); c.end = Math.max(c.end, x.end); c.full ||= lane >= max; continue; }
    // Neuer Stapel, sobald der erste Termin des alten vorbei ist: Sonst wird aus einem vollen Tag ein einziger langer Streifen
    if (c) c.end = Math.min(c.end, x.start);
    clusters.push({ items: [x], start: x.start, end: x.end, full: lane >= max });
  }
  const stacks = clusters.filter((c) => c.full), stacked = new Set(stacks.flatMap((c) => c.items)), tiles = items.filter((i) => !stacked.has(i.x));
  // Steht in der letzten Spalte nie eine normale Kachel, reicht dort ein schmaler Streifen
  const cols = Math.min(width, max), slim = stacks.length > 0 && stacks.length === clusters.length;
  const edge = (i) => (!slim ? `${i * 100 / cols}%` : i === cols ? '100%' : `(100% - 2.6rem) * ${i / (cols - 1)}`);
  const box = (from, to) => `left:calc(${edge(from)} + 2px);width:calc(${edge(to)} - ${from ? `(${edge(from)})` : '0px'} - 4px)`;
  for (const t of tiles) {
    let to = t.lane + 1;
    while (to < cols && !tiles.some((o) => o.lane === to && overlap(o.x, t.x)) && !(to === cols - 1 && stacks.some((c) => overlap(c, t.x)))) to++;
    t.box = box(t.lane, to);
  }
  for (const c of stacks) { c.box = box(cols - 1, cols); c.all = group.filter((x) => overlap(x, c)); }
  return { tiles, stacks };
}
/** Alle Termine hinter einem „+2" untereinander. */
let sameIds = [];
const sameList = () => html`${sameIds.map(lookup).filter(Boolean).map((e) => card(e))}`;
function dayPlan(day, events) {
  const dayEnd = noon(day) + 18 * 60 * MIN, blocks = [], now = Date.now();
  const list = events.map((e) => ({ e, start: e.start, end: Math.max(e.start + 10 * MIN, Math.min(e.end, dayEnd)) }));
  for (const x of list) {
    const b = blocks.at(-1);
    if (!b || x.start - b.end >= PAUSE) blocks.push({ items: [x], start: x.start, end: x.end, pause: b && x.start - b.end });
    else { b.items.push(x); b.end = Math.max(b.end, x.end); }
  }
  return html`<h2 class="dayhead">${dayLabel(day)}</h2>${blocks.map((b) => {
    const from = Math.floor(b.start / HALF) * HALF, to = Math.ceil(b.end / HALF) * HALF, at = (ms) => Math.round((ms - from) / MIN);
    const groups = [], clashes = [], hours = []; let end = 0, busy = 0;
    for (const x of b.items) {
      if (x.start >= end) groups.push([]);
      groups.at(-1).push(x); end = Math.max(end, x.end);
      if (x.e.cancelled) continue; // Gestrichenes stört nicht
      if (busy > x.start) clashes.push([x.start, Math.min(busy, x.end)]);
      busy = Math.max(busy, x.end);
    }
    for (let t = from; t < to; t += HALF) hours.push(t);
    return html`${b.pause > 0 && html`<p class="pause">${tr('{time} frei', { time: length(b.pause / 1e3) })}</p>`}<div class="cal" style="--mins:${at(to)}">
      ${hours.map((t) => html`<span class="hour" style="--at:${at(t)}">${time(t)}</span>`)}
      <div class="lane">${groups.map((g) => { const { tiles, stacks } = columns(g); return html`${tiles.map(({ x, box }) => tile(x.e, at(x.start), at(x.end) - at(x.start), box, true, true))}
          ${stacks.map((c) => html`<button class="stack" data-act="same" data-ids="${c.all.map((x) => x.e.id).join()}" aria-label="${tr('{n} weitere gleichzeitig anzeigen', { n: c.items.length })}" style="--at:${at(c.start)};--len:${at(c.end) - at(c.start)};${c.box}"><span>+${c.items.length}</span></button>`)}`; })}
        ${clashes.map(([s, t]) => { const label = tr('Überschneidung {time}', { time: `${time(s)}–${time(t)}` }); return html`<i class="clash" role="img" aria-label="${label}" title="${label}" style="--at:${at(s)};--len:${at(t) - at(s)}"></i>`; })}
        ${now > from && now < to && html`<i class="nowline" style="--at:${at(now)}"></i><b class="nowtime" style="--at:${at(now)}">${time(now)}</b>`}</div></div>`;
  })}`;
}
function roomGrid(events) {
  const { roomCount } = data(), cols = new Map();
  for (const e of events) {
    const key = !e.room ? OPEN : roomCount.get(e.room) > 1 ? e.room : ELSEWHERE;
    if (!cols.has(key)) cols.set(key, []);
    cols.get(key).push(e);
  }
  // Hauptsäle zuerst, dann die meistgenutzten Räume, Sammelspalten ans Ende
  const rank = (k) => (k === OPEN ? 3 : k === ELSEWHERE ? 2 : cols.get(k)[0].main ? 0 : 1);
  const names = [...cols.keys()].sort((a, b) => rank(a) - rank(b) || (rank(a) === 1 && roomCount.get(b) - roomCount.get(a)) || a.localeCompare(b, locale()));
  const dayEnd = noon(ui.day) + 18 * 60 * MIN; // 6 Uhr am nächsten Morgen
  const from = Math.floor(Math.min(...events.map((e) => e.start)) / HALF) * HALF;
  const to = Math.min(dayEnd, Math.ceil(Math.max(...events.map((e) => e.end)) / HALF) * HALF);
  const at = (ms) => Math.round((ms - from) / MIN);
  const hours = []; for (let t = from; t < to; t += HALF) hours.push(t);
  const now = Date.now(), line = now > from && now < to && html`<i class="nowline" style="--at:${at(now)}"></i>`;
  const place = ([e, lane]) => tile(e, at(e.start), at(Math.min(e.end, to)) - at(e.start), `--lane:${lane}`, roomCount.get(e.room) === 1);
  return html`<div class="grid" tabindex="0" role="region" aria-label="${tr('Raumplan')}" data-day="${ui.day}" data-from="${from}" style="--mins:${at(to)}">
    <div class="axis"><div class="rh"></div><div class="lane">${hours.map((t) => html`<span style="--at:${at(t)}">${time(t)}</span>`)}${line && html`<b class="nowtime" style="--at:${at(now)}">${time(now)}</b>`}</div></div>
    ${names.map((name) => { const l = lanes(cols.get(name)); return html`<section class="room" style="--w:${l.width}" aria-label="${tr(name)}"><h2 class="rh"><span>${tr(name)}</span></h2><div class="lane">${l.placed.map(place)}${line}</div></section>`; })}</div>`;
}
function timeline(events, { days = false } = {}) {
  let day = '', slot = 0; const groups = [];
  for (const e of events) {
    const d = dayOf(e.start);
    if (days && d !== day) groups.push({ day: d });
    if (e.start !== slot || d !== day) groups.push({ start: e.start, items: [] });
    day = d; slot = e.start; groups.at(-1).items.push(e);
  }
  return groups.map((g) => (g.day
    ? html`<h2 class="dayhead">${dayLabel(g.day)}</h2>`
    : html`<section class="slot" data-start="${g.start}"><h3 class="time">${time(g.start)}</h3><div class="cards">${g.items.map((e) => card(e))}</div></section>`));
}
const noon = (d) => Date.parse(`${d}T12:00:00+01:00`);
/** `at`: nachts gilt noch der Kongresstag davor, das Datum ist aber schon das nächste. */
const dayLabel = (d, at = noon(d)) => { const n = data().days.indexOf(d) + 1; return `${n ? `${tr('Tag {n}', { n })} · ` : ''}${weekday(at)} ${date(at)}`; };

/* Fahrplan */
const NO_FILTER = { lang: '', track: '', room: '', rec: '', friends: [], q: '' };
/** Ausgewählte Freunde; wer nicht mehr befreundet ist, zählt nicht mit. */
const pickedFriends = () => (S.social?.friends || []).map((f) => f.name).filter((n) => ui.friends.includes(n));
const activeFilters = () => ['lang', 'track', 'room', 'rec'].filter((k) => ui[k]).length + (pickedFriends().length ? 1 : 0);
const friendsPass = (e) => { const picked = pickedFriends(); return !picked.length || friendsAt(e.id).some((n) => picked.includes(n)); };
/** Im Fahrplan auf Wunsch nur ausgegraut statt ausgeblendet: was keiner der ausgewählten Freunde markiert hat. */
const isDimmed = (e) => ui.view === 'plan' && S.dim && !friendsPass(e);
const passes = (e) =>
    (!ui.lang || e.langs.includes(ui.lang)) && (!ui.track || (e.track || 'sos') === ui.track) && (!ui.room || e.room === ui.room) &&
    (!ui.rec || String(e.rec) === ui.rec) &&
    (S.dim || friendsPass(e));
function filtered() {
  const words = fold(ui.q).split(/\s+/).filter(Boolean);
  return data().events.filter((e) => (words.length || dayOf(e.start) === ui.day) && passes(e) && words.every((w) => haystack(e).includes(w)));
}
/** Inhaltlich Passendes, das die Wortsuche nicht schon gefunden hat; von jeder Reihe nur der nächste Termin. */
const FITS = 5;
function fitting(hits) {
  if (!ui.fits?.hits || ui.fits.q !== ui.q.trim()) return [];
  const { byId } = data(), shown = new Set(hits.map((e) => e.id));
  return ui.fits.hits.filter(([ids]) => !ids.some((id) => shown.has(id))).map(([ids]) => {
    const ok = ids.filter((id) => byId.has(id) && passes(byId.get(id)));
    return nextOf(ok, byId, Date.now()) || byId.get(ok.at(-1));
  }).filter(Boolean).slice(0, FITS);
}
let fitTimer, fitAbort;
function findFits() {
  const q = ui.q.trim();
  clearTimeout(fitTimer);
  if (ui.fits?.q === q) return;
  fitAbort?.abort(); ui.fits = null;
  if (q.length < 2 || !S.near?.groups.length || status.online === false) return;
  ui.fits = { q, hits: null };
  fitTimer = setTimeout(async () => { // erst suchen, wenn eine Pause beim Tippen ist
    const { signal } = fitAbort = new AbortController(), hits = await searchMeaning(q, signal);
    if (!signal.aborted && ui.fits?.q === q) { ui.fits.hits = hits; render(); }
  }, 500);
}
/** Bleibt stehen, bis man die Ansicht neu öffnet: Sonst rutscht beim Markieren alles unter dem Finger weg. */
function recList() {
  const { byId } = data();
  if (ui.recs.near !== S.near || ui.recs.of !== S.schedule) ui.recs = { near: S.near, of: S.schedule, list: recommend(S.near, myFavs(), byId) };
  const list = ui.recs.list.map((id) => byId.get(id)).filter((e) => e?.end > Date.now()).sort(byStart);
  return list.length ? html`<div class="recs">${timeline(list, { days: true })}</div>` : html`<p class="empty">${tr('Zu deinen Favoriten gibt es gerade keine Empfehlungen.')}</p>`;
}
const select = (key, label, all, options) => html`<label class="sel"><span>${label}</span><select data-filter="${key}">
  <option value="">${all}</option>${options.map(([v, l]) => html`<option value="${v}" ${ui[key] === v && 'selected'}>${l}</option>`)}</select></label>`;
/** Auswahlliste für mehrere Werte; ui[key] ist ein Array, leer heißt: nicht filtern. */
function multi(key, label, none, all, options) {
  const picked = options.filter(([v]) => ui[key].includes(v)), full = picked.length === options.length;
  const text = !picked.length ? none : full && picked.length > 1 ? all : picked.map(([v]) => v).join(', ');
  const box = (v, on, content) => html`<label class="check"><input type="checkbox" data-multi="${key}" value="${v}" ${on && 'checked'}> ${content}</label>`;
  return html`<div class="sel"><span>${label}</span><details class="multi" ${$(`#filters [data-multi="${key}"]`)?.closest('details').open && 'open'}>
    <summary aria-label="${label}: ${text}"><b>${text}</b></summary><div class="opts" role="group" aria-label="${label}">
      ${options.length > 1 && box('', full, all)}${options.map(([v, content]) => box(v, ui[key].includes(v), content))}</div></details></div>`;
}
const importLink = () => html`<a class="btn imp" href="#/import" aria-label="${tr('Favoriten importieren')}">${I.inbox}<span>${tr('Favoriten importieren')}</span></a>`;
const VIEWS = {
  plan: {
    title: 'Fahrplan',
    bar: () => html`<div id="tools"><div class="search"><input id="q" type="search" placeholder="${tr('Suchen …')}" aria-label="${tr('Fahrplan durchsuchen')}" value="${ui.q}" autocomplete="off" enterkeyhint="search">
      <button class="btn" data-act="filters" id="fbtn"></button></div><div id="filters"></div></div><div id="days"></div>`,
    list() {
      const d = data();
      if (!d.events.length) return html`<p class="empty">${status.online === false ? tr('Noch kein Fahrplan gespeichert. Für den ersten Start brauchst du Internet.') : tr('Fahrplan wird geladen …')}</p>`;
      const n = activeFilters(), hits = filtered();
      put($('#fbtn'), html`${tr('Filter')}${n > 0 && ` (${n})`}`);
      $('#fbtn').setAttribute('aria-expanded', ui.more);
      put($('#filters'), html`<div class="legend" role="group" aria-label="${tr('Nach Art filtern')}">${[['sos', SOS], ...Object.entries(S.schedule.tracks)].map(([k, t]) => html`<button data-act="track" data-v="${k}" aria-pressed="${ui.track === k}" style="--c:${t.color}">${t.name}</button>`)}</div>
        ${ui.more && html`<div class="panel">
          <label class="sel"><span>${tr('Ansicht')}</span><select data-layout><option value="rooms" ${S.layout === 'rooms' && 'selected'}>${tr('Räume')}</option><option value="list" ${S.layout === 'list' && 'selected'}>${tr('Liste')}</option></select></label>
          ${select('lang', tr('Sprache'), tr('Alle'), [['de', langName('de')], ['en', langName('en')]])}
          ${select('room', tr('Raum'), tr('Alle'), d.rooms.map((r) => [r, r]))}
          ${select('rec', tr('Aufzeichnung'), tr('Egal'), [['1', tr('Wird aufgezeichnet')], ['0', tr('Keine Aufzeichnung')]])}
          ${S.social?.friends.length > 0 && multi('friends', tr('Favoriten von'), tr('Egal'), tr('Alle Freunde'), S.social.friends.map((f) => [f.name, html`${avatar(f.name)} ${f.name}`]))}
          ${pickedFriends().length > 0 && html`<label class="check"><input type="checkbox" data-setting="dim" ${S.dim && 'checked'}> ${tr('Andere nur ausgrauen')}</label>`}
          ${n > 0 && html`<button class="btn" data-act="clear">${tr('Filter zurücksetzen')}</button>`}
        </div>`}`);
      put($('#days'), html`${ui.q.trim()
          ? html`<p class="info">${plural(hits.length, tr('1 Treffer an allen Tagen'), '{n} Treffer an allen Tagen')} <button class="btn" data-act="unsearch">${tr('Suche beenden')}</button></p>`
          : html`<div class="days" role="group" aria-label="${tr('Tag')}">${d.days.map((x, i) => html`<button data-act="day" data-day="${x}" aria-pressed="${x === ui.day}"><b>${tr('Tag {n}', { n: i + 1 })}</b> <span>${weekday(noon(x))} ${date(noon(x))}</span></button>`)}
            ${today() && html`<button class="now" data-act="now">${tr('Jetzt')}</button>`}</div>`}`);
      if (hits.length && !ui.q.trim() && S.layout === 'rooms') return roomGrid(hits);
      const fits = ui.q.trim() ? fitting(hits) : [], searching = ui.fits && !ui.fits.hits;
      const extra = fits.length > 0 && html`<h2 class="dayhead">${tr('Inhaltlich passend')}</h2><div class="cards">${fits.map((e) => card(e, true))}</div>`;
      if (hits.length || fits.length) return html`${hits.length > 0 && timeline(hits, { days: !!ui.q.trim() })}${extra}`;
      return searching ? html`<p class="empty">${tr('Suche läuft …')}</p>` : html`<p class="empty">${tr('Hier ist nichts dabei. Vielleicht passt ein anderer Suchbegriff oder weniger Filter?')}</p>`;
    },
  },

  mein: {
    title: 'Mein Plan',
    list() {
      const mine = myFavs().map(lookup).filter(Boolean).sort(byStart);
      if (!mine.length) return html`<p class="empty">${tr('Noch keine Favoriten. Tippe im {link} auf den Stern {star}, um etwas hier zu sammeln.', { link: html`<a href="#/plan">${tr('Fahrplan')}</a>`, star: I.starO })}</p><p class="row">${importLink()}</p>`;
      const days = new Map();
      for (const e of mine) { const d = dayOf(e.start); days.set(d, [...(days.get(d) || []), e]); }
      const pick = (v, label) => html`<button data-act="planlayout" data-v="${v}" aria-pressed="${(ui.recs ? 'recs' : S.planLayout) === v}">${label}</button>`;
      return html`<div class="planbar"><div class="days" role="group" aria-label="${tr('Ansicht')}">${pick('calendar', tr('Kalender'))}${pick('list', tr('Liste'))}
          ${S.near?.groups.length > 0 && pick('recs', tr('Empfehlungen'))}</div>${importLink()}</div>
        ${ui.recs ? recList() : S.planLayout === 'list' ? timeline(mine, { days: true }) : [...days].map(([day, events]) => dayPlan(day, events))}`;
    },
  },

  videos: {
    title: 'Videos',
    bar: () => html`<div class="vbar"><input id="vq" type="search" placeholder="${tr('Videos suchen …')}" aria-label="${tr('Videos durchsuchen')}" value="${ui.vq}" autocomplete="off" enterkeyhint="search"><div id="vfilter"></div></div>`,
    list() {
      const langs = [...new Set(S.videos.map((v) => v.lang))].filter(Boolean).sort();
      put($('#vfilter'), S.videos.length > 0 && html`<button class="btn" data-act="vfav" aria-pressed="${ui.vfav}">${ui.vfav ? I.star : I.starO} ${tr('Favoriten')}</button>
        <select data-filter="vtrack" aria-label="${tr('Track')}"><option value="">${tr('Track')}</option>${[...Object.entries(S.schedule?.tracks || {}), ['sos', SOS]].map(([k, t]) => html`<option value="${k}" ${ui.vtrack === k && 'selected'}>${t.name}</option>`)}</select>
        <select data-filter="vlang" aria-label="${tr('Sprache')}"><option value="">${tr('Sprache')}</option>${langs.map((l) => html`<option value="${l}" ${ui.vlang === l && 'selected'}>${langName(l)}</option>`)}</select>`);
      if (!S.videos.length) return html`<p class="empty">${tr('Noch keine Videos. Sobald die ersten Talks auf {link} erscheinen, findest du sie hier.', { link: html`<a href="https://media.ccc.de/c/40c3" target="_blank" rel="noopener noreferrer">media.ccc.de</a>` })}</p>`;
      const words = fold(ui.vq).split(/\s+/).filter(Boolean);
      const hits = S.videos.map((v) => ({ v, e: lookup(v.id) })).filter(({ v, e }) =>
        (!ui.vfav || favOf(v.id)) && (!ui.vtrack || (e.track || 'sos') === ui.vtrack) && (!ui.vlang || v.lang === ui.vlang) &&
        words.every((w) => haystack(e).includes(w)));
      return hits.length ? html`<div class="cards videos">${hits.map(({ v, e }) => videoCard(v, e))}</div>`
        : html`<p class="empty">${ui.vfav && !ui.vq && !ui.vtrack && !ui.vlang ? tr('Von deinen Favoriten gibt es noch keine Videos.') : tr('Dazu gibt es keine Videos.')}</p>`;
    },
  },

  import: {
    title: 'Importieren',
    list() {
      if (!S.shared) return html`<section class="box"><h2>${tr('Aus der 40C3-Fahrplan-App')}</h2>
          <p>${tr('Teile deine Favoriten mit „Fahrplan“, füge den Export hier ein oder wähle eine Datei aus.')}</p>
          <form data-form="import">
            <textarea name="text" rows="6" aria-label="${tr('Geteilter Text')}" placeholder="${tr('Hier einfügen')}" spellcheck="false"></textarea>
            <label>${tr('Importdatei (JSON oder Text, bis 5 MiB)')}<input type="file" name="file" accept=".json,.txt,application/json,text/plain"></label>
            <button class="btn pri">${tr('Favoriten suchen')}</button>
          </form></section>`;
      if (!data().events.length) return html`<p class="empty">${tr('Fahrplan wird geladen …')}</p>`;
      const { ids, unknown } = findFavorites(S.shared, data().events), fresh = ids.filter((id) => !favOf(id));
      return html`<section class="box"><h2>${plural(ids.length, tr('1 Favorit gefunden'), '{n} Favoriten gefunden')}</h2>
          ${ids.length > fresh.length && html`<p>${tr('{n} davon hast du hier schon.', { n: ids.length - fresh.length })}</p>`}
          ${unknown.length > 0 && html`<p>${tr('Nicht im aktuellen Fahrplan: {titles}', { titles: unknown.slice(0, 20).join(', ') })}</p>`}
          ${unknown.length > 20 && html`<p>${tr('Weitere nicht gefundene Einträge: {n}', { n: unknown.length - 20 })}</p>`}
          <p class="row">${fresh.length > 0 && html`<button class="btn pri" data-act="import" data-v="public">${tr('{n} als Favoriten übernehmen', { n: fresh.length })}</button>
            <button class="btn" data-act="import" data-v="private">${tr('Als private Favoriten übernehmen')}</button>`}
            <button class="btn" data-act="import" data-v="">${fresh.length ? tr('Abbrechen') : tr('Zurück')}</button></p></section>
        ${timeline(fresh.map((id) => data().byId.get(id)).sort(byStart), { days: true })}`;
    },
  },

  freunde: {
    title: () => (ui.arg ? ui.arg : tr('Freunde')),
    list() {
      if (!S.account || S.revoked) return joinBox();
      const s = S.social || { friends: [], incoming: [], outgoing: [], blocked: [] };
      if (ui.arg) {
        const f = s.friends.find((x) => x.name === ui.arg);
        if (!f) return html`<p class="empty">${tr('Ihr seid nicht (mehr) befreundet.')} <a href="#/freunde">${tr('Zurück zu deinen Freunden')}</a></p>`;
        const list = f.favs.map((id) => data().byId.get(id)).filter(Boolean).sort(byStart);
        return html`<p class="row"><a class="btn" href="#/freunde">${tr('Alle Freunde')}</a>
            ${list.length > 0 && html`<button class="btn pri" data-act="inplan" data-name="${f.name}">${I.plan} ${tr('Im Fahrplan zeigen')}</button>`}
            <button class="btn" data-act="friend" data-do="remove" data-name="${f.name}">${tr('Freundschaft beenden')}</button>
            <button class="btn" data-act="friend" data-do="block" data-name="${f.name}">${tr('Blockieren')}</button></p>
          ${list.length ? timeline(list, { days: true }) : html`<p class="empty">${tr('{name} hat noch nichts Sichtbares markiert.', { name: f.name })}</p>`}`;
      }
      const row = (name, ...buttons) => html`<li>${avatar(name)}<b>${name}</b><span class="acts">${buttons}</span></li>`;
      const b = (act, name, label, cls = '') => html`<button class="btn ${cls}" data-act="friend" data-do="${act}" data-name="${name}">${label}</button>`;
      return html`
        ${s.incoming.length > 0 && html`<section class="box hot"><h2>${tr('Anfragen an dich')}</h2><ul class="people">${s.incoming.map((n) => row(n, b('accept', n, tr('Annehmen'), 'pri'), b('decline', n, tr('Ablehnen')), b('block', n, tr('Blockieren'))))}</ul></section>`}
        <section class="box"><h2>${tr('Freund*in hinzufügen')}</h2>
          <form data-form="request"><input id="pq" name="name" required maxlength="24" placeholder="${tr('Spitzname suchen')}" aria-label="${tr('Spitzname suchen')}" autocapitalize="off" autocomplete="off" spellcheck="false" enterkeyhint="search"></form>
          <ul class="people hits" id="hits" aria-live="polite"></ul></section>
        <section class="box"><h2>${tr('Deine Freunde')}</h2>${s.friends.length
          ? html`<ul class="people">${s.friends.map((f) => html`<li>${avatar(f.name)}<b>${f.name}</b><span class="acts"><a class="btn" href="#/freunde/${encodeURIComponent(f.name)}">${tr('Plan ansehen ({n})', { n: f.favs.length })}</a></span></li>`)}</ul>`
          : html`<p>${tr('Noch niemand hier. Dein Spitzname zum Weitergeben: {name}', { name: html`<b>${S.account.name}</b>` })}</p>`}</section>
        ${s.outgoing.length > 0 && html`<section class="box"><h2>${tr('Offene Anfragen von dir')}</h2><ul class="people">${s.outgoing.map((n) => row(n, b('withdraw', n, tr('Zurückziehen'))))}</ul></section>`}
        ${s.blocked.length > 0 && html`<section class="box"><h2>${tr('Blockiert')}</h2><ul class="people">${s.blocked.map((n) => row(n, b('unblock', n, tr('Aufheben'))))}</ul></section>`}`;
    },
  },

  aenderungen: {
    title: 'Änderungen',
    list() {
      ui.fresh.push(...takeUnviewed());
      const wanted = (c) => (ui.allChanges || !isTextOnly(c)) && (!ui.onlyMine || favOf(c.id));
      const fresh = collapse(ui.fresh).filter(wanted).sort((a, b) => !!favOf(b.id) - !!favOf(a.id) || byStart(a, b));
      const isFresh = new Set(ui.fresh.map((c) => c.seq || c)), older = S.changes.filter((c) => !isFresh.has(c.seq || c) && wanted(c)).reverse();
      return html`<div class="row">
          <label class="check"><input type="checkbox" data-filter="onlyMine" ${ui.onlyMine && 'checked'}> ${tr('Nur meine Favoriten')}</label>
          <label class="check"><input type="checkbox" data-filter="allChanges" ${ui.allChanges && 'checked'}> ${tr('Auch reine Textänderungen')}</label></div>
        ${fresh.length ? html`<ul class="changes">${fresh.map((c) => changeRow(c))}</ul>` : html`<p class="empty">${tr('Nichts Neues, seit du zuletzt hier warst.')}</p>`}
        ${older.length > 0 && (ui.older
          ? html`<h2 class="dayhead">${tr('Frühere Änderungen')}</h2><ul class="changes">${older.slice(0, 500).map((c) => changeRow(c, true))}</ul>`
          : html`<p class="row"><button class="btn" data-act="older">${tr('Frühere Änderungen anzeigen ({n})', { n: older.length })}</button></p>`)}`;
    },
  },

  konto: {
    title: 'Einstellungen',
    list: () => html`
      ${S.account && !S.revoked ? html`<section class="box"><h2>${tr('Hallo, {name}!', { name: S.account.name })}</h2>
          <p>${tr('Dein Wiederherstellungscode ist dein Schlüssel zum Konto. Bewahre ihn sicher auf, zum Beispiel im Passwortmanager, und gib ihn niemandem.')}</p>
          <p class="row"><button class="btn pri" data-act="code">${tr('Code anzeigen / Gerät verbinden')}</button></p>
          <p class="row"><button class="btn" data-act="rotate">${tr('Andere Geräte abmelden')}</button>
            <button class="btn" data-act="logout">${tr('Hier abmelden')}</button><button class="btn" data-act="delete">${tr('Konto löschen')}</button></p></section>
        ${S.account.admin && html`<section class="box"><h2>${tr('Admin')}</h2><p class="row"><a class="btn pri" href="#/admin">${tr('Konten und Registrierung verwalten')}</a></p></section>`}` : joinBox()}
      ${installBox()}
      <section class="box"><h2>${S.lang === 'de' ? 'Sprache / Language' : tr('Sprache')}</h2><div class="days" role="group" aria-label="${tr('Sprache')}">${Object.entries(LANGUAGES).map(([v, [name]]) => html`<button data-act="language" data-v="${v}" lang="${v}" aria-pressed="${S.lang === v}">${name}</button>`)}</div></section>
      <section class="box"><h2>${tr('Darstellung')}</h2><div class="days" role="group" aria-label="${tr('Farbschema')}">${[['dark', tr('Dunkel')], ['light', tr('Hell')], ['auto', tr('Wie im System')]].map(([v, l]) => html`<button data-act="theme" data-v="${v}" aria-pressed="${S.theme === v}">${l}</button>`)}</div>
        <div class="colors" role="group" aria-label="${tr('Farbe')}">${MAIN.map(([c, l]) => html`<button data-act="color" data-v="${c}" style="--c:${c}" aria-pressed="${S.color === c}" aria-label="${tr(l)}" title="${tr(l)}">${S.color === c && I.check}</button>`)}</div></section>
      <p class="info">${tr(S.checked > 0 ? 'Inoffizielle App, nicht vom CCC. Daten: {link} (Stand {time}). Gestaltung nach dem 40C3-Styleguide (CC0).' : 'Inoffizielle App, nicht vom CCC. Daten: {link}. Gestaltung nach dem 40C3-Styleguide (CC0).', { link: html`<a href="https://events.ccc.de/congress/2026/hub/en/wiki/schedule/" target="_blank" rel="noopener">${tr('offizieller 40C3-Fahrplan')}</a>`, time: stamp(S.checked || 0) })}</p>
      ${S.near?.groups.length > 0 && html`<p class="info">${tr('Empfehlungen und „Inhaltlich passend“ nutzen das Sprachmodell EmbeddingGemma auf dem Server dieser App. Dafür gelten {terms} und {rules}.', { terms: html`<a href="https://ai.google.dev/gemma/terms" target="_blank" rel="noopener noreferrer">${tr('Googles Nutzungsbedingungen')}</a>`, rules: html`<a href="https://ai.google.dev/gemma/prohibited_use_policy" target="_blank" rel="noopener noreferrer">${tr('Regeln')}</a>` })}</p>`}
      <p class="credit" lang="en">Built by <a href="https://github.com/AinexMaja" target="_blank" rel="noopener noreferrer">AinexMaja</a> with <span role="img" aria-label="love">${I.heart}</span><br><a class="src" href="https://github.com/AinexMaja/40c3-planlos" target="_blank" rel="noopener noreferrer">Source code on GitHub</a></p>
      <p class="info">${tr('Version {v}', { v: VERSION })}</p>`,
  },

  admin: {
    title: 'Admin',
    list() {
      if (!S.account?.admin) return html`<p class="empty">${tr('Dieser Bereich ist nur für Admins.')}</p>`;
      if (!admin) { loadAdmin(); return html`<p class="empty">${tr('Wird geladen …')}</p>`; }
      if (admin.error) return html`<p class="empty">${tr(admin.error)} <button class="btn" data-act="admin-reload">${tr('Noch einmal')}</button></p>`;
      return html`<section class="box"><button class="switch" role="switch" aria-checked="${admin.open}" data-act="open" data-v="${!admin.open}">${tr('Offene Registrierung')}<i></i></button></section>
        ${!admin.open && html`<section class="box"><h2>${tr('Einladungslink')}</h2>
          ${admin.invite ? html`<p>${tr('Wer diesen Link hat, kann ein Konto anlegen.')}</p><p class="code">${admin.invite}</p>` : html`<p>${tr('Zurzeit gesperrt: Niemand kann neue Konten anlegen.')}</p>`}
          <p class="row">${admin.invite && html`<button class="btn pri" data-act="copy" data-text="${admin.invite}">${tr('Kopieren')}</button>`}
            <button class="btn" data-act="invite" data-do="renew">${admin.invite ? tr('Erneuern') : tr('Neuen Link erstellen')}</button>
            ${admin.invite && html`<button class="btn" data-act="invite" data-do="disable">${tr('Sperren')}</button>`}</p></section>`}
        <section class="box"><h2>${plural(admin.users.length, tr('1 Konto'), '{n} Konten')}</h2><ul class="people">${admin.users.map((u) => html`<li>${avatar(u.name)}
          <span><b>${u.name}</b>${u.admin ? ' (Admin)' : ''}<br><small>${tr('Dabei seit {date}, zuletzt aktiv {time}', { date: fullDate(u.created), time: stamp(u.seen) })}</small></span>
          <span class="acts">${!u.admin && html`<button class="btn" data-act="kick" data-id="${u.id}" data-name="${u.name}">${tr('Entfernen')}</button>`}</span></li>`)}</ul></section>
        <p><a class="btn" href="#/konto">${tr('Zurück')}</a></p>`;
    },
  },
};
let admin = null;
async function loadAdmin() { try { admin = await call('/api/admin'); } catch (e) { admin = { error: e.message }; } render(); }

const isIos = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
let installEvent = null;
function installBox() {
  if (standalone() || (!isIos && !installEvent)) return '';
  return html`<section class="box"><h2>${tr('Als App installieren')}</h2>${isIos
    ? html`<p>${tr('Tippe in Safari auf „Teilen“ und dann auf „Zum Home-Bildschirm“.')}</p>`
    : html`<p>${tr('Dann startet Planlos wie jede andere App.')}</p><p class="row"><button class="btn pri" data-act="install">${tr('Installieren')}</button></p>`}</section>`;
}
let invite = '', draftName = '';
function joinBox() {
  const iosFirst = isIos && !standalone();
  return html`${S.revoked && html`<section class="box hot"><h2>${tr('Dieses Gerät ist abgemeldet')}</h2>
      <p>${tr('Entweder wurden die anderen Geräte abgemeldet oder das Konto wurde entfernt. Deine Favoriten sind auf diesem Gerät noch da. Mit dem aktuellen Code kannst du dich wieder verbinden.')}</p></section>`}
    ${iosFirst && html`<section class="box hot"><h2>${tr('iPhone oder iPad? Erst installieren')}</h2>
      <p>${tr('Die installierte App speichert getrennt von Safari. Deshalb erst „Teilen“ → „Zum Home-Bildschirm“, dann die App dort öffnen und das Konto anlegen.')}</p>
      ${invite && !S.open && html`<p class="row"><button class="btn" data-act="copy" data-text="${location.origin}/#einladung=${invite}">${tr('Einladungslink vorher kopieren')}</button></p>`}</section>`}
    <section class="box"><h2>${tr('Konto anlegen')}</h2>
      <p>${S.open ? tr('Ohne Konto funktionieren Fahrplan und Favoriten auf diesem Gerät. Mit Konto kommen Freunde und weitere Geräte dazu. Du brauchst nur einen Spitznamen.') : tr('Ohne Konto funktionieren Fahrplan und Favoriten auf diesem Gerät. Mit Konto kommen Freunde und weitere Geräte dazu. Du brauchst nur eine Einladung und einen Spitznamen.')}</p>
      <form data-form="register">
        ${!S.open && html`<label>${tr('Einladungslink')}<input name="invite" required value="${invite && `${location.origin}/#einladung=${invite}`}" placeholder="https://…/#einladung=…" autocomplete="off" spellcheck="false"></label>`}
        <label>${tr('Spitzname')}<input name="name" required minlength="2" maxlength="24" value="${draftName}" autocapitalize="off" autocomplete="nickname" spellcheck="false"></label>
        ${myFavs().some((id) => favOf(id) === 'public') && html`<p class="info">${tr('Deine bisherigen Favoriten können künftige Freunde sehen. Einzelne kannst du vorher auf privat stellen.')}</p>`}
        <button class="btn pri">${tr('Konto anlegen')}</button></form></section>
    <section class="box"><h2>${tr('Ich habe schon ein Konto')}</h2>
      <p>${tr('Öffne auf dem anderen Gerät „Einstellungen“ → „Gerät verbinden“ und scanne den QR-Code mit der Kamera, oder gib den Wiederherstellungscode ein.')}</p>
      <form data-form="connect" class="inline"><input name="code" required placeholder="XXXX-XXXX-…" aria-label="${tr('Wiederherstellungscode')}" autocapitalize="characters" autocomplete="off" spellcheck="false"><button class="btn">${tr('Verbinden')}</button></form></section>`;
}

/* Änderungen */
const KIND = { new: 'Neu', changed: 'Geändert', cancelled: 'Gestrichen' };
function changeRow(c, reported) {
  const f = c.fields || {}, fav = favOf(c.id);
  const when = ([a, b]) => (dayOf(a) === dayOf(b) ? [time(a), time(b)] : [stamp(a), stamp(b)]);
  const diff = (label, [a, b]) => html`<p><span class="lbl">${label}</span> <del>${a || '–'}</del> → <ins>${b || '–'}</ins></p>`;
  const link = data().byId.has(c.id);
  return html`<li class="${c.kind} ${fav && 'mine'}"><span class="tag ${c.kind}">${tr(KIND[c.kind])}</span>
    <div><p class="t">${fav && (fav === 'private' ? I.key : I.star)} ${link ? html`<a href="#/talk/${c.id}">${c.title}</a>` : c.title}</p>
    ${c.kind !== 'changed' || !(f.start || f.room) ? html`<p>${stamp(c.start)}, ${c.room || tr('Ort offen')}</p>` : ''}
    ${f.title && diff(tr('Titel'), f.title)}
    ${f.start ? diff(tr('Beginn'), when(f.start)) : f.end && diff(tr('Ende'), when(f.end))}
    ${f.room && diff(tr('Ort'), f.room)}
    ${f.rec && diff(tr('Aufzeichnung'), f.rec.map((x) => (x ? tr('ja') : tr('nein'))))}
    ${f.people && diff(tr('Personen'), f.people.map((p) => p.join(', ')))}
    ${f.text && html`<p>${tr('Beschreibung überarbeitet')}</p>`}
    ${reported && html`<p><small class="lbl">${tr('gemeldet {time}', { time: stamp(c.ts) })}</small></p>`}</div></li>`;
}
function showUnseen() {
  const all = collapse(unseen());
  const list = all.filter((c) => !isTextOnly(c) || favOf(c.id));
  if (!list.length) { if (all.length) markSeen(); return; }
  if ($('#modal').open || $('#detail').open || ui.view === 'aenderungen') return;
  const mine = list.filter((c) => favOf(c.id)), rest = list.filter((c) => !favOf(c.id)).sort(byStart);
  const texts = all.length - list.length;
  put($('#modal'), html`<div class="dlg"><header><h2>${tr('Seit deinem letzten Besuch')}</h2></header><div class="scroll">
      ${mine.length > 0 && html`<h3 class="sub">${tr('Deine Favoriten')}</h3><ul class="changes">${mine.sort(byStart).map((c) => changeRow(c))}</ul>`}
      ${rest.length > 0 && html`<h3 class="sub">${tr(mine.length ? 'Außerdem ({n})' : 'Im Fahrplan ({n})', { n: rest.length })}</h3><ul class="changes">${rest.slice(0, 80).map((c) => changeRow(c))}</ul>
        ${rest.length > 80 && html`<p class="info">${tr('… und {n} weitere unter „Änderungen“.', { n: rest.length - 80 })}</p>`}`}
      ${texts > 0 && html`<p class="info">${plural(texts, tr('Dazu 1 reine Textänderung.'), 'Dazu {n} reine Textänderungen.')}</p>`}
    </div><footer><button class="btn pri" data-act="seen" autofocus>${tr('Alles klar')}</button></footer></div>`);
  $('#modal').onclose = () => { $('#modal').onclose = null; markSeen(); };
  $('#modal').showModal();
}

/* Detailansicht */
const markdown = (src) => new Html(toHtml(src));
/**
 * Hub-Links im Browser öffnen: Die offizielle Android-App fängt Adressen ab, deren Pfad mit /congress/…/hub/…/event/ beginnt.
 * Mit "//" am Anfang zeigt der Hub dieselbe Seite, aber die App fühlt sich nicht zuständig.
 */
const hubLink = (url) => url.replace(/^(https:\/\/events\.ccc\.de)(\/congress\/\d+\/hub\/)(?:(de|en)\/)?(event\/)/,
  (_, host, hub, lang, rest) => `${host}/${hub}${lang || (S.lang === 'de' ? 'de' : 'en')}/${rest}`);
const SOURCE = {
  original: (x) => tr('{lang} (Original)', { lang: langName(x.lang) }), translation: (x) => tr('{lang} (Übersetzung)', { lang: langName(x.lang) }),
  sd: () => tr('Datensparend'), audio: () => tr('Nur Ton'),
};
/** Lädt die Dateiliste erst beim Öffnen und spielt nichts von selbst ab. */
async function showPlayer(v) {
  const box = $('#player');
  put(box, html`<p class="info">${tr('Video wird geladen …')}</p>`);
  const more = v.link && html`<a class="btn" href="${v.link}" target="_blank" rel="noopener noreferrer">${tr('Auf media.ccc.de')}</a>`;
  try {
    const res = await fetch(MEDIA_EVENT + encodeURIComponent(v.id), { signal: AbortSignal.timeout(20e3) });
    if (!res.ok) throw new Error();
    const list = sources((await res.json()).recordings, v.lang);
    if (!list.length) throw new Error();
    if (!box.isConnected) return;
    const first = Math.max(0, small.matches ? list.findIndex((x) => x.kind === 'sd') : 0); // Handy: erst einmal datensparend
    put(box, html`<video controls playsinline preload="none" src="${list[first].url}" ${v.thumb && html`poster="${v.thumb.replace(/\.jpg$/, '_preview.jpg')}"`}></video>
      <div class="row"><select id="source" aria-label="${tr('Fassung')}">${list.map((x, i) => html`<option value="${x.url}" ${i === first && 'selected'}>${SOURCE[x.kind](x)}${x.mb > 0 && `, ${x.mb} MB`}</option>`)}</select>${more}</div>`);
  } catch {
    if (box.isConnected) put(box, html`<p class="info">${navigator.onLine ? tr('Das Video lässt sich gerade nicht laden.') : tr('Für das Video brauchst du Internet.')}</p>${more && html`<p class="row">${more}</p>`}`);
  }
}
/** Wie put, aber nur bei echter Änderung: So springt beim Tippen einer Notiz nichts. */
const refill = (el, h) => { const s = out(h); if (el.filled !== s) { el.filled = s; el.innerHTML = s; } };
const NAV_URL = 'https://40c3.c3nav.de/l/';
let detailId = null, onNote = false, editing = false, descLang = null; // null: passend zur App-Sprache
function renderDetail() {
  const dlg = $('#detail'), e = detailId && lookup(detailId);
  if (!e) { if (dlg.open) dlg.close(); $('#player')?.replaceChildren(); return; } // stoppt auch das Video
  const f = favOf(e.id), who = friendsAt(e.id), langs = Object.keys(e.desc);
  const want = descLang || (S.lang === 'de' ? 'de' : 'en'), lang = langs.includes(want) ? want : langs[0];
  const near = similar(S.near, e.id, data().byId, { video: videoOf });
  const fresh = dlg.dataset.id !== e.id || !dlg.open;
  const pick = (v, ic, l) => html`<button data-act="set" data-id="${e.id}" data-v="${v}" aria-pressed="${f === v}">${ic} ${l}</button>`;
  if (fresh) {
    put(dlg, html`<div class="dlg" style="--c:${kindOf(e).color}"><header></header><div id="menu" hidden></div>
      <div class="scroll" id="talk"><div id="player"></div><div id="info"></div></div>
      <div class="scroll" id="notepage" hidden><p class="info"></p><textarea id="note" maxlength="${NOTE_MAX}" aria-label="${tr('Notiz')}" placeholder="${tr('Deine Notiz, gerne mit Markdown')}"></textarea><div class="md" id="noteview"></div></div></div>`);
    dlg.dataset.id = e.id;
  }
  // Der Player bleibt beim Neuzeichnen unangetastet, sonst würde das Video abbrechen
  if (videoOf(e.id) && !$('#player').hasChildNodes()) showPlayer(videoOf(e.id));
  const entering = onNote && $('#notepage').hidden, typing = () => onNote && editing;
  if (entering) editing = !noteOf(e.id); // Vorhandenes erst einmal lesen
  const mapLabel = e.nav?.title ? tr('Karte: {place}', { place: e.nav.title }) : tr('Karte');
  refill($('header', dlg), onNote
    ? html`<button class="fav" data-act="close" aria-label="${tr('Zurück')}">${I.back}</button><h2>${tr('Notiz')}</h2>
      ${noteOf(e.id) && html`<button class="fav" data-act="share" data-id="${e.id}" data-note="1" aria-label="${tr('Notiz teilen')}">${I.share}</button>`}
      ${editing ? html`<button class="fav" data-act="edit" aria-label="${tr('Fertig')}">${I.check}</button>` : html`<button class="fav" data-act="edit" aria-label="${tr('Bearbeiten')}">${I.note}</button>`}`
    : html`<h2>${e.title}</h2>${e.nav && html`<a class="fav" id="map" href="${NAV_URL}${e.nav.slug}/" target="_blank" rel="noopener noreferrer" aria-label="${mapLabel}" title="${mapLabel}">${I.pin}</a>`}<button class="fav" id="dots" data-act="menu" aria-label="${tr('Weitere Aktionen')}" aria-expanded="false">${I.dots}</button><button class="fav" data-act="close" aria-label="${tr('Schließen')}">${I.x}</button>`);
  refill($('#menu'), html`<button data-act="share" data-id="${e.id}">${I.share} ${tr('Teilen')}</button><a href="#/talk/${e.id}/notiz">${I.note} ${tr('Notiz')}</a>`);
  const note = $('#note'), start = typing() && (entering || note.hidden);
  if (document.activeElement !== note) note.value = noteOf(e.id);
  $('#notepage .info').textContent = e.title;
  $('#notepage').hidden = !onNote; $('#talk').hidden = onNote;
  note.hidden = !editing; $('#noteview').hidden = editing;
  if (onNote && !editing) refill($('#noteview'), new Html(renderNote(noteOf(e.id))));
  refill($('#info'), html`
      <p class="when"><b>${dayLabel(dayOf(e.start), e.start)}, ${time(e.start)}–${time(e.end)}</b><br>${e.room || tr('Ort noch offen')}${e.by && e.by !== e.room && ` · ${e.by}`}</p>
      ${e.people.length > 0 && html`<p class="who">${e.people.join(', ')}</p>`}
      ${tags(e)}
      <div class="days pick" role="group" aria-label="${tr('Favorit')}">${pick('public', I.star, tr('Favorit'))}${pick('private', I.key, tr('Privater Favorit'))}</div>
      ${who.length > 0 && html`<p class="pals">${who.map(avatar)} ${tr('Favorit von {names}', { names: who.join(', ') })}</p>`}
      ${e.abstract && html`<div class="md lead">${markdown(e.abstract)}</div>`}
      ${langs.length > 1 && html`<div class="days" role="group" aria-label="${tr('Sprache der Beschreibung')}">${langs.map((l) => html`<button data-act="lang" data-v="${l}" aria-pressed="${l === lang}">${l === 'de' ? 'Deutsch' : 'English'}</button>`)}</div>`}
      ${lang && e.desc[lang] !== e.abstract && html`<div class="md">${markdown(e.desc[lang])}</div>`}
      ${(e.links.length > 0 || e.url) && html`<h3 class="sub">${tr('Links')}</h3><ul class="links">${[...e.links, ...(e.url ? [{ url: e.url, title: tr('Im 40C3-Hub ansehen') }] : [])].map((l) => html`<li><a href="${hubLink(l.url)}" target="_blank" rel="noopener noreferrer">${l.title}</a></li>`)}</ul>`}
      ${near.length > 0 && html`<h3 class="sub">${tr('Ähnliche Veranstaltungen')}</h3><ul class="near">${near.map((x) => html`<li style="--c:${kindOf(x).color}"><a href="#/talk/${x.id}">${x.title}</a><small>${favOf(x.id) && html`${favOf(x.id) === 'private' ? I.key : I.star} `}${x.end < Date.now() ? tr('Video verfügbar') : `${weekday(x.start)} ${time(x.start)}`}${x.room && ` · ${x.room}`}</small></li>`)}</ul>`}
    `);
  if (!dlg.open) dlg.showModal();
  if (start) { note.focus(); note.setSelectionRange(note.value.length, note.value.length); }
}
function toggleMenu(open) { $('#menu').style.top = `${$('#detail header').offsetHeight}px`; $('#menu').hidden = !open; $('#dots')?.setAttribute('aria-expanded', open); }

/* Rahmen */
let drawn = '', drawnLang = '', listHtml = '';
const minuteHeight = (grid) => parseFloat(getComputedStyle(grid).getPropertyValue('--m'));
function render() {
  const v = VIEWS[ui.view], key = `${ui.view}/${ui.arg}`;
  const root = document.documentElement;
  root.dataset.theme = S.theme;
  if (S.color === MAIN[0][0]) { delete root.dataset.color; root.style.removeProperty('--main'); } else { root.dataset.color = S.color; root.style.setProperty('--main', S.color); }
  document.documentElement.lang = S.lang;
  $('#nav').setAttribute('aria-label', tr('Hauptmenü'));
  const news = collapse(unseen()).filter((c) => !isTextOnly(c)).length, asks = S.social?.incoming.length || 0;
  put($('#top'), html`<a href="#/plan" class="logo" aria-label="40C3"></a><h1>${typeof v.title === 'function' ? v.title() : tr(v.title)}</h1>
    ${!status.loaded && html`<span class="tag warn">${tr('Favoriten laden noch …')}</span>`}
    ${status.online === false && html`<span class="tag warn">${tr('Offline')}</span>`}
    ${status.source === 'ccc' && S.account && html`<span class="tag warn" title="${tr('Fahrplan kommt direkt vom CCC. Freunde werden später abgeglichen.')}">${tr('Ohne Freunde-Server')}</span>`}
    ${ui.view === 'plan' && html`<button class="btn topbtn" data-act="filters" aria-expanded="${ui.more}" aria-label="${tr('Suche und Filter')}">${ui.more ? I.x : I.find}${!ui.more && activeFilters() + !!ui.q.trim() > 0 && html`<b>${activeFilters() + !!ui.q.trim()}</b>`}</button>`}
    <a class="btn me" href="#/konto" aria-label="${tr('Einstellungen')}" ${['konto', 'admin'].includes(ui.view) && new Html('aria-current="page"')}>${I.gear}${S.revoked && html`<b class="badge">!</b>`}</a>`);
  document.body.classList.toggle('tools-open', ui.more);
  put($('#nav'), NAV.map(([id, label, ic]) => {
    const n = id === 'aenderungen' ? news : id === 'freunde' ? asks : id === 'konto' && S.revoked ? '!' : 0;
    return html`<a href="#/${id}" class="n-${id}" ${(ui.view === id || (id === 'konto' && ui.view === 'admin') || (id === 'mein' && ui.view === 'import')) && new Html('aria-current="page"')}>${ic}<span>${tr(label)}</span>${n ? html`<b class="badge">${n > 99 ? '99+' : n}</b>` : ''}</a>`;
  }));
  if (drawn !== key || drawnLang !== S.lang) { put($('#bar'), v.bar?.() || ''); drawnLang = S.lang; }
  // Eingaben in Formularen nicht wegwerfen, wenn im Hintergrund neue Daten kommen
  const typing = drawn === key && $('#list form') && !(ui.view === 'import' && S.shared) && ($('#list').contains(document.activeElement) && document.activeElement.matches('input, textarea') || [...$('#list').querySelectorAll('form input, form textarea')].some((i) => i.value !== i.defaultValue));
  if (!typing) {
    const old = $('#list .grid'), pos = old && [old.scrollLeft, old.scrollTop, old.dataset.day, old.dataset.from];
    const next = out(v.list());
    if (next !== listHtml || drawn !== key) { // Nur neu zeichnen, wenn sich etwas geändert hat
      listHtml = next; $('#list').innerHTML = next;
      const grid = $('#list .grid');
      if (grid && pos) { grid.scrollLeft = pos[0]; if (pos[2] === grid.dataset.day) grid.scrollTop = pos[1] + (pos[3] - grid.dataset.from) / MIN * minuteHeight(grid); }
    }
  }
  document.body.classList.toggle('has-grid', !!$('#list .grid'));
  packLegend(); fitTiles();
  if (drawn !== key) { drawn = key; scrollTo(0, 0); if (ui.view === 'mein' || (ui.view === 'plan' && ui.day === today() && !ui.q)) scrollToNow(); }
  if ($('#modal[open] #same')) refill($('#same'), sameList());
  renderDetail();
}
/** Farbleiste auf dem Handy so umsortieren, dass möglichst wenige Reihen entstehen: breite zuerst, Lücken auffüllen. */
function packLegend() {
  const box = $('.legend');
  if (!small.matches || !box?.clientWidth) return;
  const gap = parseFloat(getComputedStyle(box).columnGap) || 0, rows = [];
  const chips = [...box.children].map((el) => ({ el, w: el.getBoundingClientRect().width })).sort((a, b) => b.w - a.w);
  for (const c of chips) {
    const row = rows.find((r) => r.used + gap + c.w <= box.clientWidth);
    if (row) { row.els.push(c.el); row.used += gap + c.w; } else rows.push({ els: [c.el], used: c.w });
  }
  box.append(...rows.flatMap((r) => r.els));
}
/**
 * Feinschliff der Kacheln, den CSS allein nicht kann: Uhrzeit immer direkt unter dem Titel (freier Platz bleibt unten),
 * Text weicht Stern und Kamera aus, Personen bekommen so viele ganze Zeilen, wie noch hineinpassen.
 */
let fitted = '';
function fitTiles(force) { // Beim Messen darf der Inhalt nicht mitgescrollt sein
  const list = $('#list'); list.classList.add('fitting');
  try { fitAll(force); } finally { list.classList.remove('fitting'); }
}
function fitAll(force) {
  const grid = $('#list .grid, #list .cal'), key = grid && listHtml.length + ui.day + innerWidth;
  if (!grid) { fitted = ''; return; }
  if (!force && fitted === key && grid.dataset.fit) return;
  fitted = key; grid.dataset.fit = 1;
  if (grid.matches('.cal')) return document.querySelectorAll('.cal .tile').forEach(fillTile);
  const tiles = [...document.querySelectorAll('#list .tile')].map((el) => ({ el, h3: $('h3', el), a: $('h3 a', el), ps: [...el.querySelectorAll('.in > p')], icons: [...el.querySelectorAll('.fav svg, .rec svg')] }));
  for (const t of tiles) { t.h3.style.height = ''; for (const p of t.ps) p.style.paddingRight = ''; }
  // Erst alles messen, dann alles setzen – sonst rechnet der Browser für jede Kachel neu
  const heights = tiles.map((t) => {
    const line = parseFloat(getComputedStyle(t.h3).lineHeight), rects = t.a.getClientRects();
    return rects.length ? (Math.round((t.a.getBoundingClientRect().height - rects[0].height) / line) + 1) * line : 0;
  });
  tiles.forEach((t, i) => { if (heights[i]) t.h3.style.height = `${heights[i]}px`; });
  const todo = [];
  for (const t of tiles) {
    const box = t.el.getBoundingClientRect(), inner = box.right - parseFloat(getComputedStyle($('.in', t.el)).paddingRight);
    const icons = t.icons.map((x) => x.getBoundingClientRect()).filter((r) => r.width);
    for (const p of t.ps) {
      const r = p.getBoundingClientRect();
      if (!r.height) continue;
      const pad = Math.max(0, ...icons.filter((x) => x.bottom > r.top && x.top < r.bottom).map((x) => inner - x.left + 4));
      const lines = p.classList.contains('who') && Math.max(1, Math.floor((box.bottom - p.previousElementSibling.getBoundingClientRect().bottom - 7) / parseFloat(getComputedStyle(p).lineHeight)));
      todo.push([p, pad, lines]);
    }
  }
  for (const [p, pad, lines] of todo) { if (pad > 0) p.style.paddingRight = `${pad}px`; if (lines) p.style.setProperty('--lines', lines); }
}
/**
 * Kachel in „Mein Plan" füllen: Titel, Uhrzeit und Raum so vollständig wie möglich, der Rest geht an die Personen.
 * Was gar nicht passt, verschwindet ganz, statt halb abgeschnitten zu werden.
 */
function fillTile(el) {
  const h3 = $('h3', el), a = $('h3 a', el), css = getComputedStyle($('.in', el)), all = [...el.querySelectorAll('.in > p')];
  const [when, where, who] = ['when', 'where', 'who'].map((c) => all.find((p) => p.classList.contains(c)));
  h3.style.cssText = ''; h3.classList.remove('cut'); for (const p of all) { p.hidden = true; p.style.cssText = ''; }
  const box = el.getBoundingClientRect(), bottom = box.bottom - parseFloat(css.paddingBottom) + 1, right = box.right - parseFloat(css.paddingRight);
  const icons = [...el.querySelectorAll('.fav svg, .rec svg')].map((x) => x.getBoundingClientRect()).filter((r) => r.width);
  const pad = (top, end) => Math.max(0, ...icons.filter((x) => x.bottom > top && x.top < end).map((x) => right - x.left + 4)); // Text weicht Stern und Kamera aus
  const line = parseFloat(getComputedStyle(h3).lineHeight), rects = a.getClientRects();
  const full = rects.length ? Math.round((a.getBoundingClientRect().height - rects[0].height) / line) + 1 : 1;
  const left = (p) => bottom - p.getBoundingClientRect().top;
  const show = (p) => { p.hidden = false; const r = p.getBoundingClientRect(); p.style.paddingRight = `${pad(r.top, r.top + parseFloat(getComputedStyle(p).lineHeight))}px`; };
  where.style.setProperty('--lines', 1);
  const fits = (lines, list) => {
    h3.style.height = `${lines * line}px`;
    for (const p of [when, where]) p.hidden = true;
    for (const p of list) show(p);
    return (list.at(-1) || h3).getBoundingClientRect().bottom <= bottom;
  };
  let lines = 1;
  search: for (const [max, min] of [[full, Math.min(full, 2)], [1, 1]]) for (const list of [[when, where], [where], []]) for (lines = max; lines >= min; lines--) if (fits(lines, list)) break search;
  lines = Math.max(lines, 1);
  if (lines < full) { const { bottom: end } = h3.getBoundingClientRect(); h3.classList.add('cut'); h3.style.setProperty('--right', `${pad(end - line, end)}px`); }
  if (when.hidden || where.hidden) return;
  for (const p of [where, who]) {
    if (!p) continue;
    show(p);
    const n = Math.floor(left(p) / parseFloat(getComputedStyle(p).lineHeight));
    if (n < 1) { p.hidden = true; break; }
    p.style.setProperty('--lines', n);
  }
}
document.fonts?.ready.then(() => fitTiles(true));
addEventListener('resize', () => { packLegend(); fitTiles(true); });

let queued = false;
const schedule = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; if (!ui.day) ui.day = today() || data().days[0]; render(); }); } };

let navigated = false, trail = null;
function route() {
  const h = location.hash;
  let m;
  if ((m = /^#einladung=([\w-]+)$/.exec(h))) {
    invite = m[1]; history.replaceState(null, '', '#/freunde');
    if (S.account && !S.revoked) toast(tr('Du hast schon ein Konto auf diesem Gerät.'));
  } else if ((m = /^#verbinden=([\w-]+)$/.exec(h))) {
    history.replaceState(null, '', '#/konto'); connectWith(m[1]);
  }
  const [, view = 'plan', arg = '', sub] = location.hash.split('/');
  onNote = view === 'talk' && sub === 'notiz';
  if (view === 'talk') {
    detailId = arg;
    // Mitzählen, wie viele Talks man hintereinander geöffnet hat, damit „Schließen" alle auf einmal verlässt
    if (!history.state?.steps) history.replaceState({ steps: (trail?.steps || 0) + 1, root: trail ? trail.root : !navigated }, '');
    trail = history.state;
  }
  else {
    detailId = trail = null;
    if (view !== ui.view) Object.assign(ui, { fresh: [], older: false, more: false, recs: null });
    ui.view = Object.hasOwn(VIEWS, view) ? view : 'plan';
    try { ui.arg = decodeURIComponent(arg); } catch { ui.arg = ''; }
    if (ui.view === 'admin') admin = null;
  }
  if (S.schedule || view !== 'talk') render();
}
// Innerhalb der App geöffnet: wirklich zurück. Direkt per Link geöffnet: zur Übersicht.
const closeDetail = () => {
  if (onNote) { if (navigated) history.back(); else location.hash = `#/talk/${detailId}`; } else if (trail?.root) location.hash = `#/${ui.view}`; else history.go(-(trail?.steps || 1));
};

let toastTimer;
function toast(msg, action, ms = 5500) {
  put($('#toast'), html`<span>${msg}</span>${action}`);
  const el = $('#toast'); el.classList.add('on');
  if (el.showPopover) { if (el.matches(':popover-open')) el.hidePopover(); el.showPopover(); } // liegt so über Dialogen
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('on'), ms);
}

/** Rückfrage; liefert false oder { checked }. */
function ask({ title, body, ok, check }) {
  return new Promise((done) => {
    const d = $('#modal');
    if (d.open) d.close();
    put(d, html`<div class="dlg"><header><h2>${title}</h2></header><div class="scroll">${body}
      ${check && html`<label class="check"><input type="checkbox" id="askcheck" checked> ${check}</label>`}</div>
      <footer><button class="btn" data-act="modal-close">${tr('Abbrechen')}</button><button class="btn pri" data-act="modal-ok">${ok}</button></footer></div>`);
    d.returnValue = '';
    d.onclose = () => { d.onclose = null; done(d.returnValue === 'ok' && { checked: !!$('#askcheck')?.checked }); };
    d.showModal();
  });
}
async function connectWith(raw) {
  const code = await validCode(raw);
  if (!code) return toast(tr('Dieser Code stimmt nicht. Bitte noch einmal prüfen.'));
  if (S.account && !S.revoked) {
    if (S.account.secret === code) return toast(tr('Dieses Gerät ist schon mit dem Konto verbunden.'));
    return toast(tr('Hier ist schon ein Konto angemeldet. Melde es zuerst ab.'));
  }
  if (!await ask({ title: tr('Dieses Gerät verbinden?'), ok: tr('Verbinden'), body: html`<p>${tr('Mach das nur, wenn der Code von deinem eigenen Gerät stammt. Deine Favoriten von hier kommen in dieses Konto.')}</p>` })) return;
  await connect(code); toast(tr('Verbunden als {name}.', { name: S.account.name }));
}
async function copy(text) {
  try { await navigator.clipboard.writeText(text); toast(tr('Kopiert.')); } catch { toast(tr('Kopieren hat nicht geklappt. Bitte markiere den Text von Hand.')); }
}
function showCode() {
  const { secret } = S.account, qr = globalThis.qrcode(0, 'M');
  qr.addData(`${location.origin}/#verbinden=${secret}`); qr.make();
  put($('#modal'), html`<div class="dlg"><header><h2>${tr('Dein Code')}</h2><button class="fav" data-act="modal-close" aria-label="${tr('Schließen')}">${I.x}</button></header><div class="scroll">
    <p><b>${tr('Nur für dich.')}</b> ${tr('Wer diesen Code hat, hat dein Konto.')}</p>
    <img class="qr" alt="${tr('QR-Code zum Verbinden eines weiteren Geräts')}" src="${qr.createDataURL(6, 12)}">
    <p>${tr('Weiteres Gerät: QR-Code mit der Kamera scannen. In der installierten iPhone-App stattdessen den Code eintippen.')}</p>
    <p class="code">${secret}</p><p>${tr('Heb ihn gut auf: Ohne Code und ohne angemeldetes Gerät ist das Konto verloren.')}</p></div>
    <footer><button class="btn pri" data-act="copy" data-text="${secret}">${tr('Code kopieren')}</button></footer></div>`);
  $('#modal').showModal();
}
/** Rollt Fahrplan oder „Mein Plan" zur aktuellen Uhrzeit. Vor und nach dem Congress passiert nichts. */
function scrollToNow() {
  const now = Date.now(), grid = $('#list .grid'), slots = [...document.querySelectorAll('#list .slot')];
  if (!today()) return;
  if (grid) { grid.scrollTop = Math.max(0, (now - grid.dataset.from) / MIN - 30) * minuteHeight(grid); return; }
  const open = (el) => el.querySelector('.card:not(.past)');
  let target = ui.view === 'plan' ? slots.find((s) => Number(s.dataset.start) > now - 30 * MIN) || slots.at(-1) // erster Block, in dem noch etwas läuft oder kommt
    : $('.cal .nowline') || [...document.querySelectorAll('#list .cal, #list .slot')].find(open);
  if (!target) return;
  if (target.previousElementSibling?.matches('.dayhead')) target = target.previousElementSibling;
  const y = target.getBoundingClientRect().top + scrollY, room = target.matches('.nowline') ? innerHeight * .35 : small.matches ? 120 : 80;
  scrollTo(0, y < innerHeight * .6 ? 0 : y - room);
}
function jumpToNow() { if (ui.view === 'plan') ui.day = today() || ui.day; render(); scrollToNow(); }

/* ---------- Bedienung ---------- */
const ACTIONS = {
  async fav({ id }) {
    if (favOf(id)) { await setFav(id, ''); return toast(tr('Favorit entfernt.')); }
    await setFav(id, 'public');
    toast(S.account ? tr('Favorit gespeichert. Freunde sehen das.') : tr('Favorit gespeichert.'), html`<button class="btn" data-act="set" data-id="${id}" data-v="private">${tr('Privat machen')}</button>`);
  },
  async set({ id, v }) { // Nochmal auf das Aktive tippen entfernt den Favoriten
    const to = favOf(id) === v ? '' : v;
    await setFav(id, to);
    if (!to) toast(tr('Favorit entfernt.')); else if (to === 'private') toast(tr('Privat: Nur du siehst das.'));
  },
  day({ day }) { ui.day = day; render(); scrollTo(0, 0); },
  now: jumpToNow,
  vfav() { ui.vfav = !ui.vfav; render(); },
  unsearch() { ui.q = ''; findFits(); $('#q').value = ''; render(); },
  async import({ v }) {
    const ids = findFavorites(S.shared || '', data().events).ids.filter((id) => !favOf(id));
    if (v) await importFavs(ids, v);
    S.shared = null; await save('shared');
    location.hash = '#/mein';
    if (v) toast(plural(ids.length, tr('1 Favorit übernommen.'), '{n} Favoriten übernommen.'));
  },
  older() { ui.older = true; render(); },
  async ask({ name }) { await FORMS.request(new Map([['name', name]]), $('form[data-form=request]')); listHtml = ''; render(); },
  filters() { ui.more = !ui.more; render(); },
  track({ v }) { ui.track = ui.track === v ? '' : v; render(); },
  inplan({ name }) { // Fahrplan nur mit diesem Freund als Filter, an einem Tag, an dem auch etwas zu sehen ist
    const favs = S.social.friends.find((f) => f.name === name).favs.map((id) => data().byId.get(id)).filter(Boolean).sort(byStart);
    Object.assign(ui, NO_FILTER, { friends: [name] }); findFits();
    if (favs.length && !favs.some((e) => dayOf(e.start) === ui.day)) ui.day = dayOf((favs.find((e) => e.end > Date.now()) || favs[0]).start);
    location.hash = '#/plan';
  },
  clear() { Object.assign(ui, NO_FILTER); findFits(); if ($('#q')) $('#q').value = ''; render(); },
  close: closeDetail,
  async share({ id, note }) {
    const e = lookup(id), url = `${location.origin}/#/talk/${id}`;
    const text = note ? `${e.title}\n\n${noteOf(id)}\n` : [e.title, `${dayLabel(dayOf(e.start), e.start)}, ${time(e.start)}`, e.room].filter(Boolean).join(' · ');
    const link = note ? `${text}\n${url}` : url; // ohne Teilen-Menü in die Zwischenablage
    if (!navigator.share) return copy(link);
    try { await navigator.share({ title: e.title, text, url }); } catch (err) { if (err.name !== 'AbortError') await copy(link); }
  },
  edit() { editing = !editing; renderDetail(); saveNotes(); },
  async reload() { await saveNotes(); activate(); },
  menu: () => toggleMenu($('#menu').hidden),
  lang({ v }) { descLang = v; renderDetail(); },
  same({ ids }) {
    sameIds = ids.split(',');
    put($('#modal'), html`<div class="dlg"><header><h2>${tr('Gleichzeitig')}</h2><button class="fav" data-act="modal-close" aria-label="${tr('Schließen')}">${I.x}</button></header><div class="scroll" id="same">${sameList()}</div></div>`);
    $('#modal').showModal();
  },
  seen: () => $('#modal').close(),
  'modal-close': () => $('#modal').close(),
  'modal-ok': () => $('#modal').close('ok'),
  copy: ({ text }) => copy(text),
  code: showCode,
  async language({ v }) { S.lang = v; await save('lang'); },
  async planlayout({ v }) { ui.recs = v === 'recs' ? {} : null; if (ui.recs) return render(); S.planLayout = v; await save('planLayout'); },
  async color({ v }) { S.color = v; await save('color'); },
  async theme({ v }) { S.theme = v; await save('theme'); },
  async install() { await installEvent?.prompt(); installEvent = null; render(); },
  async friend({ do: action, name }) {
    if (action === 'remove' && !await ask({ title: tr('Freundschaft beenden?'), ok: tr('Beenden'), body: html`<p>${tr('Du und {name} seht dann eure Favoriten nicht mehr.', { name: html`<b>${name}</b>` })}</p>` })) return;
    if (action === 'block' && !await ask({ title: tr('Blockieren?'), ok: tr('Blockieren'), body: html`<p>${tr('{name} sieht deine Favoriten dann nicht mehr und kann dir keine Anfragen schicken. Die Person bekommt keine Meldung.', { name: html`<b>${name}</b>` })}</p>` })) return;
    await friend(action, name);
    if (action === 'accept') toast(tr('Du und {name} seid jetzt befreundet.', { name }));
  },
  async rotate() {
    if (!await ask({ title: tr('Andere Geräte abmelden?'), ok: tr('Abmelden'), body: html`<p>${tr('Dein Konto bekommt einen neuen Code, der alte gilt nicht mehr. Dieses Gerät bleibt angemeldet, die anderen musst du neu verbinden.')}</p>` })) return;
    await rotate(); showCode();
  },
  async logout() {
    if (!await ask({ title: tr('Hier abmelden?'), ok: tr('Abmelden'), body: html`<p>${tr('Favoriten und Kontodaten werden von diesem Gerät gelöscht. Ohne Wiederherstellungscode oder ein anderes angemeldetes Gerät kommst du nicht mehr in dein Konto.')}</p>` })) return;
    await sync();
    if (status.syncError && !await ask({ title: tr('Noch nicht alles gesichert'), ok: tr('Trotzdem abmelden'), body: html`<p>${tr('Der Abgleich hat nicht geklappt: {error} Neue Favoriten könnten verloren gehen.', { error: tr(status.syncError) })}</p>` })) return;
    await forget();
  },
  async delete() {
    if (!await ask({ title: tr('Konto löschen?'), ok: tr('Endgültig löschen'), body: html`<p>${tr('Spitzname, Freundschaften und Favoriten werden vom Server und von diesem Gerät gelöscht. Das lässt sich nicht rückgängig machen.')}</p>` })) return;
    await call('/api/account/delete', {}); await forget(); toast(tr('Dein Konto ist gelöscht.'));
  },
  'admin-reload'() { admin = null; render(); },
  async invite({ do: action }) {
    if (admin.invite && !await ask({ title: action === 'renew' ? tr('Link erneuern?') : tr('Link sperren?'), ok: action === 'renew' ? tr('Erneuern') : tr('Sperren'), body: html`<p>${tr('Der bisherige Link funktioniert dann nicht mehr. Bestehende Konten bleiben.')}</p>` })) return;
    admin = await call('/api/admin/invite', { action }); render();
  },
  async open({ v }) { admin = await call('/api/admin/open', { open: v === 'true' }); render(); },
  async kick({ id, name }) {
    const r = await ask({ title: tr('{name} entfernen?', { name }), ok: tr('Entfernen'), check: !admin.open && tr('Einladungslink gleich erneuern'), body: html`<p>${admin.open ? tr('Das Konto wird mit allen Freundschaften und Favoriten gelöscht.') : tr('Das Konto wird mit allen Freundschaften und Favoriten gelöscht. Mit dem alten Link könnte die Person sich sonst neu anmelden.')}</p>` });
    if (!r) return;
    admin = await call('/api/admin/kick', { id: Number(id), renewInvite: r.checked }); render(); toast(tr('{name} ist entfernt.', { name }));
  },
};
const FORMS = {
  async import(f) {
    const text = f.get('text'), file = f.get('file');
    S.shared = await readImportInput({ text, file: file?.name ? file : null });
    document.activeElement?.blur();
    await save('shared');
  },
  async request(f, form) {
    const name = f.get('name').trim(); await friend('request', name); form.reset(); $('#pq')?.blur(); if ($('#hits')) put($('#hits'), '');
    toast(S.social.friends.some((x) => x.name.toLowerCase() === name.toLowerCase()) ? tr('Du und {name} seid jetzt befreundet.', { name }) : tr('Anfrage gesendet.'));
  },
  async register(f, form) {
    const link = f.get('invite'), token = /(?:einladung=)?([\w-]{22})\s*$/.exec(link?.trim())?.[1]; // offen: kein Feld
    if (link !== null && !token) return toast(tr('Das sieht nicht nach einem Einladungslink aus.'));
    draftName = f.get('name').trim();
    await register(token, draftName); form.reset(); invite = draftName = ''; navigator.storage?.persist?.(); showCode();
  },
  async connect(f, form) { await connectWith(f.get('code')); if (S.account) form.reset(); },
};
const small = matchMedia('(max-width: 40rem)');
small.addEventListener('change', () => schedule());
const SLOW = new Set(['friend', 'ask', 'import', 'rotate', 'logout', 'delete', 'invite', 'open', 'kick']);
let busy = false;
async function guarded(fn) {
  if (busy) return;
  busy = true;
  try { await fn(); } catch (e) { console.error(e); toast(tr(e.message || tr('Das hat nicht geklappt.'))); } finally { busy = false; }
}
document.addEventListener('click', (ev) => {
  for (const d of document.querySelectorAll('.multi[open]')) if (!d.contains(ev.target)) d.open = false;
  const menu = $('#menu');
  if (menu && !menu.hidden && !ev.target.closest('#dots')) { // Auswahl oder Klick daneben schließt das Menü
    toggleMenu(false);
    if (!menu.contains(ev.target)) return ev.preventDefault();
  }
  if (ui.more && small.matches && $('#list').contains(ev.target)) { ev.preventDefault(); ui.more = false; return render(); }
  const b = ev.target.closest('[data-act]');
  if (b) {
    const run = () => ACTIONS[b.dataset.act](b.dataset);
    // Dialog-Knöpfe müssen auch gehen, während eine Aktion auf die Antwort wartet
    if (b.closest('#modal')) return void Promise.resolve(run()).catch((e) => toast(tr(e.message)));
    // Nur Aktionen mit Serverantwort gegen Doppeltippen sperren; alles andere soll sofort reagieren
    if (!SLOW.has(b.dataset.act)) return void Promise.resolve(run()).catch((e) => toast(tr(e.message)));
    return void guarded(run);
  }
  if (ev.target.id === 'detail') return closeDetail(); // Klick neben die Karte
  const c = ev.target.closest('.card');
  if (c && !ev.target.closest('a') && !getSelection().toString()) $('h3 a', c).click();
  if ($('#modal').contains(ev.target) && ev.target.closest('a[href^="#/"]')) $('#modal').close();
});
document.addEventListener('submit', (ev) => {
  ev.preventDefault();
  guarded(async () => { await FORMS[ev.target.dataset.form](new FormData(ev.target), ev.target); listHtml = ''; render(); });
});
let typingTimer, peopleTimer;
async function suggest(q) {
  const el = $('#hits');
  if (!el) return;
  if (!q.trim()) return put(el, '');
  try {
    const { names } = await call('/api/people', { q });
    if ($('#pq')?.value !== q) return; // schon weitergetippt
    const s = S.social, state = (n) => (s.friends.some((f) => f.name === n) ? tr('Befreundet') : s.outgoing.includes(n) ? tr('Angefragt') : s.blocked.includes(n) ? tr('Blockiert') : '');
    put(el, names.length ? names.map((n) => html`<li>${state(n) ? html`<span class="hit">${avatar(n)}<b>${n}</b><small>${state(n)}</small></span>` : html`<button class="hit" data-act="ask" data-name="${n}">${avatar(n)}<b>${n}</b><small>${tr('Anfrage senden')}</small></button>`}</li>`) : html`<li>${tr('Niemand gefunden.')}</li>`);
  } catch (e) { put(el, html`<li>${tr(e.message)}</li>`); }
}
document.addEventListener('keydown', (ev) => { const d = ev.key === 'Escape' && ev.target.closest('.multi[open]'); if (d) { d.open = false; $('summary', d).focus(); } });
document.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && ev.target.id === 'q') { ev.target.blur(); if (small.matches) { ui.more = false; render(); } } });
document.addEventListener('input', (ev) => {
  if (ev.target.id === 'note') setNote(detailId, ev.target.value);
  if (ev.target.id === 'pq') { const { value } = ev.target; clearTimeout(peopleTimer); peopleTimer = setTimeout(() => suggest(value), 180); }
  if (ev.target.id === 'vq') { ui.vq = ev.target.value; clearTimeout(typingTimer); typingTimer = setTimeout(render, 120); }
  if (ev.target.id === 'q') { ui.q = ev.target.value; findFits(); clearTimeout(typingTimer); typingTimer = setTimeout(() => { render(); scrollTo(0, 0); }, 120); }
});
document.addEventListener('change', (ev) => {
  if (ev.target.id === 'note') return void saveNotes();
  if (ev.target.closest('#noteview')) { setNote(detailId, toggleTodo(noteOf(detailId), Number(ev.target.dataset.line))); return void saveNotes(); }
  if ('layout' in ev.target.dataset) { S.layout = ev.target.value; return void save('layout'); }
  if (ev.target.id === 'source') { // Fassung wechseln, an derselben Stelle weiterschauen
    const video = $('#player video'), at = video.currentTime, playing = !video.paused;
    video.src = ev.target.value;
    if (at) video.addEventListener('loadedmetadata', () => { video.currentTime = at; }, { once: true });
    if (playing || at) video.play().catch(() => {});
    return;
  }
  const m = ev.target.dataset.multi;
  if (m) { // Der leere Wert steht für „alle"
    const { value, checked } = ev.target, all = [...document.querySelectorAll(`[data-multi="${m}"]`)].map((i) => i.value).filter(Boolean);
    ui[m] = value ? all.filter((v) => (v === value ? checked : ui[m].includes(v))) : checked ? all : [];
    render(); return void $(`[data-multi="${m}"][value="${CSS.escape(value)}"]`)?.focus();
  }
  const sk = ev.target.dataset.setting; // bleibt auf dem Gerät gespeichert, anders als die Filter
  if (sk) { S[sk] = ev.target.type === 'checkbox' ? ev.target.checked : ev.target.value; render(); save(sk); return void $(`[data-setting="${sk}"]`)?.focus(); }
  const k = ev.target.dataset.filter;
  if (k) { ui[k] = ev.target.type === 'checkbox' ? ev.target.checked : ev.target.value; render(); $(`[data-filter="${k}"]`)?.focus(); }
});
$('#detail').addEventListener('cancel', (ev) => { ev.preventDefault(); if ($('#menu').hidden) closeDetail(); else toggleMenu(false); });
addEventListener('hashchange', () => { navigated = true; route(); });
// Vorschaubilder, die nicht laden (z. B. offline), einfach weglassen
document.addEventListener('error', (ev) => { if (ev.target.matches?.('.thumb img')) ev.target.remove(); }, true);
addEventListener('beforeinstallprompt', (ev) => { ev.preventDefault(); installEvent = ev; schedule(); });

/* ---------- Start und Hintergrund ---------- */
async function update(opening) {
  await Promise.all([refresh(), sync()]);
  if (opening) showUnseen();
}
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hiddenAt = Date.now(); saveNotes(); sync(); } else {
    const away = Date.now() - hiddenAt > 10 * 60e3;
    if (away && today() && !ui.q && !detailId && !$('#modal').open && ['plan', 'mein'].includes(ui.view)) jumpToNow(); else schedule();
    update(away);
    if (away) { if (waiting && !onNote) activate(); else registration?.update().catch(() => {}); }
  }
});
addEventListener('online', () => update(false));
addEventListener('offline', () => { status.online = false; schedule(); });
setInterval(() => { if (!document.hidden) update(false); }, 3 * 60e3);
// Jede Minute Linie und Markierungen nachziehen, aber niemandem mitten im Scrollen dazwischenfunken
let scrolled = 0;
addEventListener('scroll', () => { scrolled = Date.now(); }, { capture: true, passive: true });
function tick() { if (document.hidden) return; if (Date.now() - scrolled < 2500) setTimeout(tick, 3000); else schedule(); }
setInterval(tick, 60e3);

onChange(schedule);

/* Neue Versionen: laden im Hintergrund und warten dann auf einen passenden Moment */
let registration = null, waiting = null, activating = false;
function activate() { activating = true; waiting.postMessage('aktivieren'); }
function newVersion(worker, atStart) {
  waiting = worker;
  if (atStart && performance.now() < 5000 && !onNote) activate(); // gerade erst geöffnet: gleich wechseln
  else toast(tr('Neue Version da.'), html`<button class="btn" data-act="reload">${tr('Neu laden')}</button>`, 20e3);
}
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (activating) location.reload(); });
  navigator.serviceWorker.register('/sw.js').then((r) => {
    registration = r;
    if (r.waiting && r.active) return newVersion(r.waiting, true);
    const watch = (w) => w?.addEventListener('statechange', () => { if (w.state === 'installed' && r.active && r.active !== w) newVersion(w); });
    watch(r.installing); r.addEventListener('updatefound', () => watch(r.installing));
  }).catch(console.error);
}

const loading = load();
await Promise.race([loading, new Promise((ok) => setTimeout(ok, 2500))]);
if (!status.loaded) { // Speicher hängt: wenigstens den Fahrplan zeigen, bis er antwortet
  await Promise.race([loading, loadScheduleOnly()]);
  window.appStarted = true;
  if (!status.loaded && S.schedule && !/^#(einladung|verbinden)/.test(location.hash)) { ui.day = today() || data().days[0]; route(); }
  await loading;
}
window.appStarted = true;
ui.day = today() || data().days[0] || null;
route();
const firstStart = !S.schedule;
await update(true);
if (firstStart && today() && ['plan', 'mein'].includes(ui.view)) jumpToNow();
