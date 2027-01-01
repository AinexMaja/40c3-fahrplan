// Zeitraster: Fahrplan nach Räumen und der eigene Plan als Kalender.
import { avatar, cardClass, dayLabel, favButton, length, noon, recIcon } from './cards.js';
import { data, friendsAt, kindOf } from './data.js';
import { cx, html } from './html.js';
import { small } from './screen.js';
import { locale, time, tr } from './text.js';

/* Raumplan: eine Spalte pro Raum, Zeit läuft nach unten */
export const MIN = 60e3, HALF = 30 * MIN;
const ELSEWHERE = 'Andere Orte', OPEN = 'Ort offen';
/** 6 Uhr am nächsten Morgen: Dann beginnt der nächste Kongresstag. */
const endOf = (day) => noon(day) + 18 * 60 * MIN;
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
function tile(e, at, mins, style, room, { inPlan, except } = {}) {
  const len = Math.max(mins, 10), who = friendsAt(e.id, except);
  return html`<article class="${cx(cardClass(e), 'tile', len < 25 && 'xs', len < 40 && 's', who.length > 0 && 'pal')}" style="--c:${kindOf(e).color};--at:${at};--len:${len};${who.length > 0 && len >= 25 && `--pals:${Math.min(who.length, palSlots(len))};`}${style}" title="${e.title}"><div class="in">
      <h3><a href="#/talk/${e.id}">${e.title}</a></h3>${favButton(e)}${recIcon(e)}
      <p class="when">${e.cancelled && `${tr('Gestrichen')} · `}${time(e.start)}–${time(e.end)}${!inPlan && e.langs.length > 0 && ` · ${e.langs.join('/').toUpperCase()}`}</p>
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
export function dayPlan(day, events, except) {
  const dayEnd = endOf(day), blocks = [], now = Date.now();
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
    return html`${b.pause > 0 && html`<p class="pause">${tr('{time} frei', { time: length(b.pause / 1e3) })}</p>`}<div class="cal" data-to="${to}" style="--mins:${at(to)}">
      ${hours.map((t) => html`<span class="hour" style="--at:${at(t)}">${time(t)}</span>`)}
      <div class="lane">${groups.map((g) => { const { tiles, stacks } = columns(g); return html`${tiles.map(({ x, box }) => tile(x.e, at(x.start), at(x.end) - at(x.start), box, true, { inPlan: true, except }))}
          ${stacks.map((c) => html`<button class="stack" data-act="same" data-ids="${c.all.map((x) => x.e.id).join()}" aria-label="${tr('{n} weitere gleichzeitig anzeigen', { n: c.items.length })}" style="--at:${at(c.start)};--len:${at(c.end) - at(c.start)};${c.box}"><span>+${c.items.length}</span></button>`)}`; })}
        ${clashes.map(([s, t]) => { const label = tr('Überschneidung {time}', { time: `${time(s)}–${time(t)}` }); return html`<i class="clash" role="img" aria-label="${label}" title="${label}" style="--at:${at(s)};--len:${at(t) - at(s)}"></i>`; })}
        ${now > from && now < to && html`<i class="nowline" style="--at:${at(now)}"></i><b class="nowtime" style="--at:${at(now)}">${time(now)}</b>`}</div></div>`;
  })}`;
}
export function roomGrid(day, events) {
  const { roomCount } = data(), cols = new Map();
  for (const e of events) {
    const key = !e.room ? OPEN : roomCount.get(e.room) > 1 ? e.room : ELSEWHERE;
    if (!cols.has(key)) cols.set(key, []);
    cols.get(key).push(e);
  }
  // Hauptsäle zuerst, dann die meistgenutzten Räume, Sammelspalten ans Ende
  const rank = (k) => (k === OPEN ? 3 : k === ELSEWHERE ? 2 : cols.get(k)[0].main ? 0 : 1);
  const names = [...cols.keys()].sort((a, b) => rank(a) - rank(b) || (rank(a) === 1 && roomCount.get(b) - roomCount.get(a)) || a.localeCompare(b, locale()));
  const dayEnd = endOf(day);
  const from = Math.floor(Math.min(...events.map((e) => e.start)) / HALF) * HALF;
  const to = Math.min(dayEnd, Math.ceil(Math.max(...events.map((e) => e.end)) / HALF) * HALF);
  const at = (ms) => Math.round((ms - from) / MIN);
  const hours = []; for (let t = from; t < to; t += HALF) hours.push(t);
  const now = Date.now(), line = now > from && now < to && html`<i class="nowline" style="--at:${at(now)}"></i>`;
  const place = ([e, lane]) => tile(e, at(e.start), at(Math.min(e.end, to)) - at(e.start), `--lane:${lane}`, roomCount.get(e.room) === 1);
  return html`<div class="grid" tabindex="0" role="region" aria-label="${tr('Raumplan')}" data-day="${day}" data-from="${from}" style="--mins:${at(to)}">
    <div class="axis"><div class="rh"></div><div class="lane">${hours.map((t) => html`<span style="--at:${at(t)}">${time(t)}</span>`)}${line && html`<b class="nowtime" style="--at:${at(now)}">${time(now)}</b>`}</div></div>
    ${names.map((name) => { const l = lanes(cols.get(name)); return html`<section class="room" style="--w:${l.width}" aria-label="${tr(name)}"><h2 class="rh"><span>${tr(name)}</span></h2><div class="lane">${l.placed.map(place)}${line}</div></section>`; })}</div>`;
}
