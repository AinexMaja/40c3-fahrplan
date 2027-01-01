// Karten für Termine und Videos, Listen nach Uhrzeit.
import { data, friendsAt, kindOf, videoOf } from './data.js';
import { cx, html } from './html.js';
import { I } from './icons.js';
import { dayOf } from './schedule.js';
import { favOf } from './store.js';
import { date, locale, time, tr, weekday } from './text.js';

const COLORS = ['#75B54B', '#13AEA3', '#999FCD', '#B78FBF', '#EB5D9D', '#EB6F83', '#F28931', '#FAB93E'];
const colorOf = (name) => COLORS[[...name].reduce((h, c) => (h * 31 + c.codePointAt(0)) >>> 0, 7) % COLORS.length];
export const avatar = (name) => html`<span class="av" style="--c:${colorOf(name)}" title="${name}">${[...name].slice(0, 2).join('')}</span>`;

const palRow = (who) => who.length > 0 && html`<p class="pals">${who.slice(0, 5).map(avatar)} ${who.length > 5 && `+${who.length - 5}`}</p>`;

export function favButton(e) {
  const f = favOf(e.id);
  const label = f ? (f === 'private' ? tr('Privater Favorit – entfernen') : tr('Favorit entfernen')) : tr('Als Favorit markieren');
  return html`<button class="fav" data-act="fav" data-id="${e.id}" aria-pressed="${!!f}" aria-label="${label}: ${e.title}" title="${label}">${f === 'private' ? I.key : f ? I.star : I.starO}</button>`;
}
export function tags(e) {
  return html`<div class="tags">
    ${e.cancelled && html`<span class="tag">${tr('Gestrichen')}</span>`}
    ${isLive(e) && html`<span class="tag live">${tr('Läuft')}</span>`}
    ${!e.cancelled && html`<span class="tag line">${kindOf(e).name}</span>`}
    ${e.langs.map((l) => html`<span class="tag line">${l.toUpperCase()}</span>`)}
    ${recIcon(e)}
  </div>`;
}
const REC = ['Keine Aufzeichnung', 'Wird voraussichtlich aufgezeichnet'];
export const recIcon = (e) => (videoOf(e.id) ? html`<span class="rec" role="img" aria-label="${tr('Video verfügbar')}" title="${tr('Video verfügbar')}">${I.play}</span>` : e.rec != null && html`<span class="rec" role="img" aria-label="${tr(REC[e.rec])}" title="${tr(REC[e.rec])}">${e.rec ? I.rec : I.norec}</span>`);
const isLive = (e) => !e.cancelled && e.start <= Date.now() && e.end > Date.now();
export const cardClass = (e) => { const f = favOf(e.id); return cx('card', f && `is-${f}`, (e.cancelled || e.end <= Date.now()) && 'past', isLive(e) && 'live'); };
/** `day`: außerhalb der Tagesliste, also mit Wochentag. */
export function card(e, { day = false, except } = {}) {
  const who = friendsAt(e.id, except);
  return html`<article class="${cardClass(e)}" style="--c:${kindOf(e).color}">
    <header><h3><a href="#/talk/${e.id}">${e.title}</a></h3>${favButton(e)}</header>
    <div class="body">
      <p class="when"><b>${day && `${weekday(e.start)} `}${time(e.start)}–${time(e.end)}</b> ${e.room || tr('Ort offen')}</p>
      ${e.people.length > 0 && html`<p class="who">${e.people.join(', ')}</p>`}
      ${tags(e)}
      ${palRow(who)}
    </div></article>`;
}

export const length = (secs) => { const m = Math.round(secs / 60); return m < 60 ? `${m} min` : `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')} h`; };
export function videoCard(v, e) {
  const who = friendsAt(e.id), f = favOf(e.id);
  return html`<article class="${cx('card vid', f && `is-${f}`)}" style="--c:${kindOf(e).color}">
    <div class="thumb">${v.thumb && html`<img src="${v.thumb}" alt="" loading="lazy" decoding="async">`}<span class="len">${I.play} ${length(v.secs)}</span></div>
    <header><h3><a href="#/talk/${e.id}">${e.title}</a></h3>${favButton(e)}</header>
    <div class="body">${e.people.length > 0 && html`<p class="who">${e.people.join(', ')}</p>`}
      <div class="tags"><span class="tag line">${kindOf(e).name}</span>${v.lang && html`<span class="tag line">${v.lang.toUpperCase()}</span>`}
        ${v.views > 0 && html`<span class="views">${v.views === 1 ? tr('1 Aufruf') : tr('{n} Aufrufe', { n: v.views.toLocaleString(locale()) })}</span>`}</div>
      ${palRow(who)}
    </div></article>`;
}

export function timeline(events, { days = false, except } = {}) {
  let day = '', slot = 0; const groups = [];
  for (const e of events) {
    const d = dayOf(e.start);
    if (days && d !== day) groups.push({ day: d });
    if (e.start !== slot || d !== day) groups.push({ start: e.start, items: [] });
    day = d; slot = e.start; groups.at(-1).items.push(e);
  }
  return groups.map((g) => (g.day
    ? html`<h2 class="dayhead">${dayLabel(g.day)}</h2>`
    : html`<section class="slot" data-start="${g.start}"><h3 class="time">${time(g.start)}</h3><div class="cards">${g.items.map((e) => card(e, { except }))}</div></section>`));
}
export const noon = (d) => Date.parse(`${d}T12:00:00+01:00`);
/** `at`: nachts gilt noch der Kongresstag davor, das Datum ist aber schon das nächste. */
export const dayLabel = (d, at = noon(d)) => { const n = data().days.indexOf(d) + 1; return `${n ? `${tr('Tag {n}', { n })} · ` : ''}${weekday(at)} ${date(at)}`; };
