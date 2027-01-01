import { collapse, dayOf, isTextOnly } from './schedule.js';
import { findFavorites, readImportInput } from './import.js';
import { MEDIA_EVENT, byViews, sources } from './videos.js';
import { markdown as toHtml } from './markdown.js';
import { renderNote, toggleTodo } from './notes.js';
import { nextOf, recommend, similar } from './semantik.js';
import { canScan, scan } from './scan.js';
import { VERSION } from './version.js';
import { LANGUAGES } from './i18n.js';
import { $, Html, html, out, put, refill } from './html.js';
import { I } from './icons.js';
import { avatar, card, dayLabel, noon, tags, timeline, videoCard } from './cards.js';
import { MIN, dayPlan, roomGrid } from './calendar.js';
import { SOS, byStart, data, fold, friendsAt, haystack, kindOf, lookup, today, videoOf } from './data.js';
import { ask, openDialog, toast } from './dialog.js';
import { small } from './screen.js';
import { date, fullDate, langName, plural, stamp, time, tr, weekday } from './text.js';
import { fitTiles, minuteHeight, packLegend } from './tiles.js';
import {
  S, status, load, loadScheduleOnly, save, onChange, refresh, sync, unseen, markSeen, takeUnviewed, favOf, myFavs, setFav, importFavs,
  noteOf, setNote, saveNotes, NOTE_MAX, TOO_BIG, register, connect, ownerOf, validCode, rotate, forget, friend, call, searchMeaning, wentOffline,
} from './store.js';

/* ---------- Ansicht ---------- */
const ui = { view: 'plan', arg: '', day: null, q: '', lang: '', track: '', room: '', rec: '', friends: false, more: false, allChanges: false, onlyMine: false, older: false, fresh: [], vq: '', vfav: false, vtrack: '', vlang: '', fits: null, recs: null, legal: false };
const NAV = [['plan', 'Fahrplan', I.plan], ['mein', 'Mein Plan', I.star], ['freunde', 'Freunde', I.eyes], ['videos', 'Videos', I.play], ['aenderungen', 'Änderungen', I.delta], ['konto', 'Einstellungen', I.gear]];
/** Hauptfarben zur Auswahl: alle aus dem Styleguide, die auf Schwarz gut lesbar sind. Die erste ist der Standard. */
const MAIN = [['#75B54B', 'Grün'], ['#7EAE83', 'Salbei'], ['#13AEA3', 'Türkis'], ['#999FCD', 'Blau'], ['#B78FBF', 'Lila'], ['#EB5D9D', 'Pink'], ['#EB6F83', 'Rosa'], ['#F28931', 'Orange'], ['#FAB93E', 'Gelb'], ['#B69D93', 'Braun']];

/* Fahrplan */
const activeFilters = () => ['lang', 'track', 'room', 'rec'].filter((k) => ui[k]).length + (ui.friends ? 1 : 0);
const passes = (e) =>
    (!ui.lang || e.langs.includes(ui.lang)) && (!ui.track || (e.track || 'sos') === ui.track) && (!ui.room || e.room === ui.room) &&
    (!ui.rec || String(e.rec) === ui.rec) &&
    (!ui.friends || friendsAt(e.id).length);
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
let hits = []; // gerade angezeigte Termine im Fahrplan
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
  if (ui.recs.near !== S.near || ui.recs.of !== S.schedule || ui.recs.from !== S.videos) ui.recs = { near: S.near, of: S.schedule, from: S.videos, list: recommend(S.near, myFavs(), byId) };
  const list = ui.recs.list.map((id) => byId.get(id)).filter((e) => e?.end > Date.now()).sort(byStart);
  if (list.length) return html`<div class="recs">${timeline(list, { days: true })}</div>`;
  // Es kommt nichts Passendes mehr, etwa nach dem Congress: dann Aufzeichnungen, das Passendste zuerst
  const videos = ui.recs.videos ??= recommend(S.near, myFavs(), byId, { pick: (ids) => byId.get(ids.find(videoOf)) });
  return videos.length ? html`<div class="recs"><h2 class="dayhead">${tr('Zum Nachschauen')}</h2><div class="cards videos">${videos.map((id) => videoCard(videoOf(id), lookup(id)))}</div></div>`
    : html`<p class="empty">${tr('Zu deinen Favoriten gibt es gerade keine Empfehlungen.')}</p>`;
}
const select = (key, label, all, options) => html`<label class="sel"><span>${label}</span><select data-filter="${key}">
  <option value="">${all}</option>${options.map(([v, l]) => html`<option value="${v}" ${ui[key] === v && 'selected'}>${l}</option>`)}</select></label>`;
const importLink = () => html`<a class="btn imp" href="#/import" aria-label="${tr('Favoriten importieren')}">${I.inbox}<span>${tr('Favoriten importieren')}</span></a>`;
/** Eigener Plan und die von Freunden: umschaltbar zwischen Kalender und Liste, die Wahl gilt für alle. */
function planBar(extra, side) {
  const views = [['calendar', tr('Kalender')], ['list', tr('Liste')], extra].filter(Boolean), now = ui.recs ? 'recs' : S.planLayout;
  return html`<div class="planbar"><div class="days" role="group" aria-label="${tr('Ansicht')}">${views.map(([v, label]) => html`<button data-act="planlayout" data-v="${v}" aria-pressed="${now === v}">${label}</button>`)}</div>${side}</div>`;
}
/** `owner`: wem der Plan gehört. Diese Person steht dann nicht noch einmal an jedem Termin. */
function plan(events, owner) {
  if (S.planLayout === 'list') return timeline(events, { days: true, except: owner });
  const days = new Map();
  for (const e of events) { const d = dayOf(e.start); days.set(d, [...(days.get(d) || []), e]); }
  return [...days].map(([day, list]) => dayPlan(day, list, owner));
}
/**
 * bar: feste Leiste oben, wird nur beim Öffnen gezeichnet. prepare: holt Daten und füllt die Leiste, läuft vor jedem list().
 * list: liefert nur den Inhalt und verändert nichts.
 */
const VIEWS = {
  plan: {
    title: 'Fahrplan',
    bar: () => html`<div id="tools"><div class="search"><input id="q" type="search" placeholder="${tr('Suchen …')}" aria-label="${tr('Fahrplan durchsuchen')}" value="${ui.q}" autocomplete="off" enterkeyhint="search">
      <button class="btn" data-act="filters" id="fbtn"></button></div><div id="filters"></div></div><div id="days"></div>`,
    prepare() {
      const d = data(), n = activeFilters();
      hits = filtered();
      if (!d.events.length) return;
      put($('#fbtn'), html`${tr('Filter')}${n > 0 && ` (${n})`}`);
      $('#fbtn').setAttribute('aria-expanded', ui.more);
      put($('#filters'), html`<div class="legend" role="group" aria-label="${tr('Nach Art filtern')}">${[['sos', SOS], ...Object.entries(S.schedule.tracks)].map(([k, t]) => html`<button data-act="track" data-v="${k}" aria-pressed="${ui.track === k}" style="--c:${t.color}">${t.name}</button>`)}</div>
        ${ui.more && html`<div class="panel">
          <label class="sel"><span>${tr('Ansicht')}</span><select data-setting="layout"><option value="rooms" ${S.layout === 'rooms' && 'selected'}>${tr('Räume')}</option><option value="list" ${S.layout === 'list' && 'selected'}>${tr('Liste')}</option></select></label>
          ${select('lang', tr('Sprache'), tr('Alle'), [['de', langName('de')], ['en', langName('en')]])}
          ${select('room', tr('Raum'), tr('Alle'), d.rooms.map((r) => [r, r]))}
          ${select('rec', tr('Aufzeichnung'), tr('Egal'), [['1', tr('Wird aufgezeichnet')], ['0', tr('Keine Aufzeichnung')]])}
          ${S.social?.friends.length > 0 && html`<label class="check"><input type="checkbox" data-filter="friends" ${ui.friends && 'checked'}> ${tr('Nur Favoriten von Freunden')}</label>`}
          ${n > 0 && html`<button class="btn" data-act="clear">${tr('Filter zurücksetzen')}</button>`}
        </div>`}`);
      put($('#days'), html`${ui.q.trim()
          ? html`<p class="info">${plural(hits.length, tr('1 Treffer an allen Tagen'), '{n} Treffer an allen Tagen')} <button class="btn" data-act="unsearch">${tr('Suche beenden')}</button></p>`
          : html`<div class="days" role="group" aria-label="${tr('Tag')}">${d.days.map((x, i) => html`<button data-act="day" data-day="${x}" aria-pressed="${x === ui.day}"><b>${tr('Tag {n}', { n: i + 1 })}</b> <span>${weekday(noon(x))} ${date(noon(x))}</span></button>`)}
            ${today() && html`<button class="now" data-act="now">${tr('Jetzt')}</button>`}</div>`}`);
    },
    list() {
      if (!data().events.length) return html`<p class="empty">${status.online === false ? tr('Noch kein Fahrplan gespeichert. Für den ersten Start brauchst du Internet.') : tr('Fahrplan wird geladen …')}</p>`;
      if (hits.length && !ui.q.trim() && S.layout === 'rooms') return roomGrid(ui.day, hits);
      const fits = ui.q.trim() ? fitting(hits) : [], searching = ui.fits && !ui.fits.hits;
      const extra = fits.length > 0 && html`<h2 class="dayhead">${tr('Inhaltlich passend')}</h2><div class="cards">${fits.map((e) => card(e, { day: true }))}</div>`;
      if (hits.length || fits.length) return html`${hits.length > 0 && timeline(hits, { days: !!ui.q.trim() })}${extra}`;
      return searching ? html`<p class="empty">${tr('Suche läuft …')}</p>` : html`<p class="empty">${tr('Hier ist nichts dabei. Vielleicht passt ein anderer Suchbegriff oder weniger Filter?')}</p>`;
    },
  },

  mein: {
    title: 'Mein Plan',
    list() {
      const mine = myFavs().map(lookup).filter(Boolean).sort(byStart);
      if (!mine.length) return html`<p class="empty">${tr('Noch keine Favoriten. Tippe im {link} auf den Stern {star}, um etwas hier zu sammeln.', { link: html`<a href="#/plan">${tr('Fahrplan')}</a>`, star: I.starO })}</p><p class="row">${importLink()}</p>`;
      return html`${planBar(S.near?.groups.length > 0 && ['recs', tr('Empfehlungen')], importLink())}${ui.recs ? recList() : plan(mine)}`;
    },
  },

  videos: {
    title: 'Videos',
    bar: () => html`<div class="vbar"><div class="search"><input id="vq" type="search" placeholder="${tr('Videos suchen …')}" aria-label="${tr('Videos durchsuchen')}" value="${ui.vq}" autocomplete="off" enterkeyhint="search">
      <button class="btn" data-act="filters" id="vfbtn"></button></div><div id="vfilter"></div></div>`,
    prepare() {
      const langs = [...new Set(S.videos.map((v) => v.lang))].filter(Boolean).sort(), n = ['vfav', 'vtrack', 'vlang'].filter((k) => ui[k]).length;
      $('#vfbtn').hidden = !S.videos.length; // nur auf dem Handy, am Desktop sind die Filter immer zu sehen
      $('#vfbtn').setAttribute('aria-expanded', ui.more);
      put($('#vfbtn'), html`${tr('Filter')}${n > 0 && ` (${n})`}`);
      put($('#vfilter'), S.videos.length > 0 && html`<div class="panel">
        ${select('vtrack', tr('Track'), tr('Alle'), [...Object.entries(S.schedule?.tracks || {}), ['sos', SOS]].map(([k, t]) => [k, t.name]))}
        ${select('vlang', tr('Sprache'), tr('Alle'), langs.map((l) => [l, langName(l)]))}
        <label class="sel"><span>${tr('Sortieren')}</span><select data-setting="videoSort">${[['views', tr('Beliebteste zuerst')], ['new', tr('Neueste zuerst')]].map(([v, l]) => html`<option value="${v}" ${S.videoSort === v && 'selected'}>${l}</option>`)}</select></label>
        <label class="check"><input type="checkbox" data-filter="vfav" ${ui.vfav && 'checked'}> ${tr('Nur meine Favoriten')}</label></div>`);
    },
    list() {
      if (!S.videos.length) return html`<p class="empty">${tr('Noch keine Videos. Sobald die ersten Talks auf {link} erscheinen, findest du sie hier.', { link: html`<a href="https://media.ccc.de/c/40c3" target="_blank" rel="noopener noreferrer">media.ccc.de</a>` })}</p>`;
      const words = fold(ui.vq).split(/\s+/).filter(Boolean);
      const sorted = S.videoSort === 'views' ? [...S.videos].sort(byViews) : S.videos;
      const found = sorted.map((v) => ({ v, e: lookup(v.id) })).filter(({ v, e }) =>
        (!ui.vfav || favOf(v.id)) && (!ui.vtrack || (e.track || 'sos') === ui.vtrack) && (!ui.vlang || v.lang === ui.vlang) &&
        words.every((w) => haystack(e).includes(w)));
      return found.length ? html`<div class="cards videos">${found.map(({ v, e }) => videoCard(v, e))}</div>`
        : html`<p class="empty">${ui.vfav && !ui.vq && !ui.vtrack && !ui.vlang ? tr('Von deinen Favoriten gibt es noch keine Videos.') : tr('Dazu gibt es keine Videos.')}</p>`;
    },
  },

  import: {
    title: 'Importieren',
    list() {
      if (!S.shared) return html`<section class="box"><h2>${tr('Aus anderen Apps')}</h2>
          <p>${isAndroid && standalone() ? tr('Teile deine Favoriten in der Fahrplan-App mit „Planlos“, füge den Export hier ein oder wähle eine Datei.')
            : isIos ? tr('Füge einen Export hier ein oder wähle eine Datei.') // die Fahrplan-App kann dort nichts exportieren
            : tr('Füge den Export aus der Fahrplan-App hier ein oder wähle eine Datei.')}</p>
          <form data-form="import">
            <textarea name="text" rows="6" aria-label="${tr('Geteilter Text')}" placeholder="${tr('Hier einfügen')}" spellcheck="false"></textarea>
            <div class="file"><label class="btn">${tr('Datei auswählen')}<input type="file" name="file" aria-describedby="filename" accept=".json,.txt,application/json,text/plain"></label><p id="filename" role="status">${fileHint()}</p></div>
            <button class="btn pri" disabled>${tr('Favoriten suchen')}</button>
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
            <button class="btn" data-act="friend" data-do="remove" data-name="${f.name}">${tr('Freundschaft beenden')}</button>
            <button class="btn" data-act="friend" data-do="block" data-name="${f.name}">${tr('Blockieren')}</button></p>
          ${list.length ? html`${planBar()}${plan(list, f.name)}` : html`<p class="empty">${tr('{name} hat noch nichts Sichtbares markiert.', { name: f.name })}</p>`}`;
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
    prepare() { ui.fresh.push(...takeUnviewed()); }, // gilt damit als angesehen
    list() {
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
          ${status.tooBig && html`<p class="toobig">${tr(TOO_BIG)}</p>`}
          <p class="row"><button class="btn pri" data-act="code">${tr('Code anzeigen / Gerät verbinden')}</button></p>
          <p class="row"><button class="btn" data-act="rotate">${tr('Andere Geräte abmelden')}</button>
            <button class="btn" data-act="logout">${tr('Hier abmelden')}</button><button class="btn" data-act="delete">${tr('Konto löschen')}</button></p></section>
        ${S.account.admin && html`<section class="box"><h2>${tr('Admin')}</h2><p class="row"><a class="btn pri" href="#/admin">${tr('Konten und Registrierung verwalten')}</a></p></section>`}` : joinBox()}
      ${installBox()}
      <section class="box"><h2>${S.lang === 'de' ? 'Sprache / Language' : tr('Sprache')}</h2><div class="days" role="group" aria-label="${tr('Sprache')}">${Object.entries(LANGUAGES).map(([v, [name]]) => html`<button data-act="language" data-v="${v}" lang="${v}" aria-pressed="${S.lang === v}">${name}</button>`)}</div></section>
      <section class="box"><h2>${tr('Darstellung')}</h2><div class="days" role="group" aria-label="${tr('Farbschema')}">${[['dark', tr('Dunkel')], ['light', tr('Hell')], ['auto', tr('Wie im System')]].map(([v, l]) => html`<button data-act="theme" data-v="${v}" aria-pressed="${S.theme === v}">${l}</button>`)}</div>
        <div class="colors" role="group" aria-label="${tr('Farbe')}">${MAIN.map(([c, l]) => html`<button data-act="color" data-v="${c}" style="--c:${c}" aria-pressed="${S.color === c}" aria-label="${tr(l)}" title="${tr(l)}">${S.color === c && I.check}</button>`)}</div></section>
      ${infoBox()}`,
  },

  admin: {
    title: 'Admin',
    prepare() { if (S.account?.admin && !admin) loadAdmin(); },
    list() {
      if (!S.account?.admin) return html`<p class="empty">${tr('Dieser Bereich ist nur für Admins.')}</p>`;
      if (!admin || admin.loading) return html`<p class="empty">${tr('Wird geladen …')}</p>`;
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
const REPO = 'https://github.com/AinexMaja/40c3-planlos';
const HUB_SCHEDULE = 'https://events.ccc.de/congress/2026/hub/en/wiki/schedule/';
/** Neues Issue auf GitHub, in dem Art und Version schon stehen. */
const report = (kind) => `${REPO}/issues/new?${new URLSearchParams({ title: `${kind}: `, body: `\n\n---\nVersion ${VERSION}` })}`;
let admin = null;
async function loadAdmin() {
  admin = { loading: true };
  try { admin = await call('/api/admin'); } catch (e) { admin = { error: e.message }; }
  render();
}

const isAndroid = /Android/.test(navigator.userAgent);
/** „Favoriten suchen“ geht erst, wenn Text oder Datei da ist. */
const readyToImport = ({ elements: { text, file }, lastElementChild: button }) => { button.disabled = !text.value.trim() && !file.files.length; };
const fileHint = () => html`<small>${tr('JSON oder Text, bis 5 MiB')}</small>`;
const isIos = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
let installEvent = null;
function installBox() {
  if (standalone() || (!isIos && !installEvent)) return '';
  return html`<section class="box"><h2>${tr('Als App installieren')}</h2>${isIos
    ? html`<p>${tr('Tippe in Safari auf „Teilen“ und dann auf „Zum Home-Bildschirm“.')}</p>`
    : html`<p>${tr('Dann startet Planlos wie jede andere App.')}</p><p class="row"><button class="btn pri" data-act="install">${tr('Installieren')}</button></p>`}</section>`;
}
function infoBox() {
  const link = (url, label) => html`<a href="${url}" target="_blank" rel="noopener noreferrer">${label}</a>`;
  return html`<section class="box about"><h2>${tr('Info')}</h2>
      <p class="credit" lang="en">Built by ${link('https://github.com/AinexMaja', 'AinexMaja')} with <span role="img" aria-label="love">${I.heart}</span></p>
      <p class="info">${tr('Version {v}', { v: VERSION })} · ${link(REPO, tr('Quellcode'))}<br>${tr('Inoffizielle App, nicht vom CCC')}</p>
      <p class="row">${[['bug', tr('Report a bug')], ['feat', tr('Request a feature')]].map(([kind, label]) => html`<a class="btn" href="${report(kind)}" target="_blank" rel="noopener noreferrer">${label}</a>`)}</p>
      <details ${ui.legal && 'open'}><summary>${tr('Daten und Lizenzen')}</summary>
        <p>${S.checked > 0 ? tr('Fahrplan: {link} (Stand {time})', { link: link(HUB_SCHEDULE, tr('offizieller 40C3-Fahrplan')), time: stamp(S.checked) }) : tr('Fahrplan: {link}', { link: link(HUB_SCHEDULE, tr('offizieller 40C3-Fahrplan')) })}</p>
        <p>${tr('Gestaltung: nach dem 40C3-Styleguide (CC0)')}</p>
        ${S.near?.groups.length > 0 && html`<p>${tr('Empfehlungen und „Inhaltlich passend“ nutzen das Sprachmodell EmbeddingGemma auf dem Server dieser App. Dafür gelten {terms} und {rules}.', { terms: link('https://ai.google.dev/gemma/terms', tr('Googles Nutzungsbedingungen')), rules: link('https://ai.google.dev/gemma/prohibited_use_policy', tr('Regeln')) })}</p>`}
      </details></section>`;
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
      <p>${tr('Den Code zeigt dein anderes Gerät unter „Einstellungen“ → „Gerät verbinden“.')}</p>
      ${canScan() && html`<p class="row"><button class="btn pri" data-act="scan">${tr('QR-Code scannen')}</button></p>`}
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
async function showUnseen() {
  const all = collapse(unseen());
  const list = all.filter((c) => !isTextOnly(c) || favOf(c.id));
  if (!list.length) { if (all.length) markSeen(); return; }
  if ($('#modal').open || $('#detail').open || ui.view === 'aenderungen') return;
  const mine = list.filter((c) => favOf(c.id)), rest = list.filter((c) => !favOf(c.id)).sort(byStart);
  const texts = all.length - list.length;
  const { closed } = await openDialog({
    title: tr('Seit deinem letzten Besuch'),
    body: html`${mine.length > 0 && html`<h3 class="sub">${tr('Deine Favoriten')}</h3><ul class="changes">${mine.sort(byStart).map((c) => changeRow(c))}</ul>`}
      ${rest.length > 0 && html`<h3 class="sub">${tr(mine.length ? 'Außerdem ({n})' : 'Im Fahrplan ({n})', { n: rest.length })}</h3><ul class="changes">${rest.slice(0, 80).map((c) => changeRow(c))}</ul>
        ${rest.length > 80 && html`<p class="info">${tr('… und {n} weitere unter „Änderungen“.', { n: rest.length - 80 })}</p>`}`}
      ${texts > 0 && html`<p class="info">${plural(texts, tr('Dazu 1 reine Textänderung.'), 'Dazu {n} reine Textänderungen.')}</p>`}`,
    footer: html`<button class="btn pri" data-act="modal-close" autofocus>${tr('Alles klar')}</button>`,
  });
  await closed;
  await markSeen();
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
  refill($('#notepage .info'), html`${e.title}${status.tooBig && html`<br><span class="toobig">${tr(TOO_BIG)}</span>`}`);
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
const titleOf = (v) => (typeof v.title === 'function' ? v.title() : tr(v.title));
let drawn = '', drawnLang = '', listHtml = '';
function render() {
  const v = VIEWS[ui.view], key = `${ui.view}/${ui.arg}`;
  const root = document.documentElement;
  root.dataset.theme = S.theme;
  if (S.color === MAIN[0][0]) { delete root.dataset.color; root.style.removeProperty('--main'); } else { root.dataset.color = S.color; root.style.setProperty('--main', S.color); }
  document.documentElement.lang = S.lang;
  $('#nav').setAttribute('aria-label', tr('Hauptmenü'));
  const news = collapse(unseen()).filter((c) => !isTextOnly(c)).length, asks = S.social?.incoming.length || 0;
  put($('#top'), html`<a href="#/plan" class="logo" aria-label="40C3"></a><h1>${titleOf(v)}</h1>
    ${!status.loaded && html`<span class="tag warn">${tr('Favoriten laden noch …')}</span>`}
    ${status.online === false && html`<span class="tag warn">${tr('Offline')}</span>`}
    ${ui.view === 'plan' && html`<button class="btn topbtn" data-act="filters" aria-expanded="${ui.more}" aria-label="${tr('Suche und Filter')}">${ui.more ? I.x : I.find}${!ui.more && activeFilters() + !!ui.q.trim() > 0 && html`<b>${activeFilters() + !!ui.q.trim()}</b>`}</button>`}
    ${inSettings(ui.view)
      ? html`<button class="btn me open" data-act="close-settings" aria-label="${tr('Einstellungen schließen')}">${I.x}</button>`
      : html`<a class="btn me" href="#/konto" aria-label="${tr('Einstellungen')}">${I.gear}${S.revoked && html`<b class="badge">!</b>`}</a>`}`);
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
    v.prepare?.();
    const next = out(v.list());
    if (next !== listHtml || drawn !== key) { // Nur neu zeichnen, wenn sich etwas geändert hat
      listHtml = next; $('#list').innerHTML = next;
      const grid = $('#list .grid');
      if (grid && pos) { grid.scrollLeft = pos[0]; if (pos[2] === grid.dataset.day) grid.scrollTop = pos[1] + (pos[3] - grid.dataset.from) / MIN * minuteHeight(grid); }
    }
  }
  document.body.classList.toggle('has-grid', !!$('#list .grid'));
  packLegend(); fitTiles();
  if (drawn !== key) { drawn = key; scrollTo(0, 0); if (ui.view === 'mein' || (ui.view === 'freunde' && ui.arg) || (ui.view === 'plan' && ui.day === today() && !ui.q)) scrollToNow(); }
  titleDay();
  if ($('#modal[open] #same')) refill($('#same'), sameList());
  renderDetail();
}
document.fonts?.ready.then(() => fitTiles(true));
addEventListener('resize', () => { packLegend(); fitTiles(true); });

let queued = false;
const schedule = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; if (!ui.day) ui.day = today() || data().days[0]; render(); }); } };

history.scrollRestoration = 'manual'; // Wohin gescrollt wird, entscheidet die App, sonst landet man je nach Browser oben statt beim Jetzt
let navigated = false, trail = null;
const inSettings = (view) => ['konto', 'admin'].includes(view);
let beforeSettings = '#/plan'; // dorthin führt das X in den Einstellungen
function route() {
  let m;
  // Geteilte Links haben einen echten Pfad, damit der Server eine Vorschau liefern kann. Die App selbst arbeitet mit #
  if ((m = /^\/talk\/([\w-]+)\/?$/.exec(location.pathname))) { history.replaceState(null, '', location.hash ? `/${location.hash}` : `/#/talk/${m[1]}`); document.title = '40C3 Planlos'; }
  const h = location.hash;
  if ((m = /^#einladung=([\w-]+)$/.exec(h))) {
    invite = m[1]; history.replaceState(null, '', '#/freunde');
    if (S.account && !S.revoked) toast(tr('Du hast schon ein Konto auf diesem Gerät.'));
  } else if ((m = /^#verbinden=([\w-]+)$/.exec(h))) {
    history.replaceState(null, '', '#/konto'); connectWith(m[1]).catch((e) => toast(tr(e.message)));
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
    // Aus der App heraus geöffnet: Dann geht das X im Verlauf wirklich zurück
    if (inSettings(view) && navigated && !inSettings(ui.view) && !history.state) history.replaceState({ settings: true }, '');
    if (view !== ui.view) Object.assign(ui, { fresh: [], older: false, more: false, recs: null });
    ui.view = Object.hasOwn(VIEWS, view) ? view : 'plan';
    try { ui.arg = decodeURIComponent(arg); } catch { ui.arg = ''; }
    if (!inSettings(ui.view)) beforeSettings = location.hash || '#/plan';
    if (ui.view === 'admin') admin = null;
  }
  if (S.schedule || view !== 'talk') render();
}
// Innerhalb der App geöffnet: wirklich zurück. Direkt per Link geöffnet: zur Übersicht.
const closeDetail = () => {
  if (onNote) { if (navigated) history.back(); else location.hash = `#/talk/${detailId}`; } else if (trail?.root) location.hash = `#/${ui.view}`; else history.go(-(trail?.steps || 1));
};

/** Alle Termine hinter einem „+2" untereinander. */
let sameIds = [];
const sameList = () => html`${sameIds.map(lookup).filter(Boolean).map((e) => card(e, { except: ui.view === 'freunde' && ui.arg }))}`;
async function connectWith(raw) {
  const code = await validCode(raw);
  if (!code) return toast(tr('Dieser Code stimmt nicht. Bitte noch einmal prüfen.'));
  if (S.account && !S.revoked) {
    if (S.account.secret === code) return toast(tr('Dieses Gerät ist schon mit dem Konto verbunden.'));
    return toast(tr('Hier ist schon ein Konto angemeldet. Melde es zuerst ab.'));
  }
  const name = await ownerOf(code);
  if (!await ask({ title: tr('Mit diesem Konto verbinden?'), ok: tr('Verbinden'), body: html`<p class="owner">${name}</p><p>${tr('Bitte verbinde nur dein eigenes Konto.')}</p>` })) return;
  await connect(code); toast(tr('Verbunden als {name}.', { name: S.account.name }));
}
async function copy(text) {
  try { await navigator.clipboard.writeText(text); toast(tr('Kopiert.')); } catch { toast(tr('Kopieren hat nicht geklappt. Bitte markiere den Text von Hand.')); }
}
async function scanCode() {
  const stop = new AbortController();
  const { closed } = await openDialog({ title: tr('QR-Code scannen'), body: html`<video class="scan" muted playsinline></video>`, x: true, plain: true });
  closed.then(() => stop.abort());
  let code = null, failed = false;
  try { code = await scan($('#modal video'), (text) => /#verbinden=([\w-]+)$/.exec(text)?.[1], stop.signal); } catch (e) { console.warn(e); failed = !stop.signal.aborted; }
  if (!stop.signal.aborted) $('#modal').close();
  if (failed) toast(tr('Kein Zugriff auf die Kamera. Erlaube ihn in den Einstellungen deines Browsers oder gib den Code ein.'));
  if (code) await connectWith(code);
}
function showCode() {
  const { secret } = S.account, qr = globalThis.qrcode(0, 'M');
  qr.addData(`${location.origin}/#verbinden=${secret}`); qr.make();
  return openDialog({
    title: tr('Dein Code'), x: true,
    body: html`<p><b>${tr('Nur für dich.')}</b> ${tr('Wer diesen Code hat, hat dein Konto.')}</p>
      <img class="qr" alt="${tr('QR-Code zum Verbinden eines weiteren Geräts')}" src="${qr.createDataURL(6, 12)}">
      <p>${tr('Auf dem anderen Gerät: „Einstellungen“ → „QR-Code scannen“.')}</p>
      <p class="code">${secret}</p><p>${tr('Heb ihn gut auf: Ohne Code und ohne angemeldetes Gerät ist das Konto verloren.')}</p>`,
    footer: html`<button class="btn pri" data-act="copy" data-text="${secret}">${tr('Code kopieren')}</button>`,
  });
}
/** Wo in einer Liste oder im Kalender gerade „jetzt" ist: bei der Linie, sonst beim Nächsten, das noch läuft oder kommt, sonst am Ende. */
function nowTarget() {
  const now = Date.now(), slots = [...document.querySelectorAll('#list .slot')], cals = [...document.querySelectorAll('#list .cal')], since = (ms) => (s) => Number(s.dataset.start) > now - ms;
  if (ui.view === 'plan') return slots.find(since(30 * MIN)) || slots.at(-1);
  // Mehrtägiges „läuft" seit dem ersten Tag und zählt deshalb nicht: Es würde immer ganz nach oben führen
  const open = slots.filter((s) => $('.card:not(.past)', s));
  return $('.cal .nowline') || cals.find((c) => Number(c.dataset.to) > now) || open.find(since(90 * MIN)) || slots.at(-1) || cals.at(-1); // alles vorbei: ans Ende
}
/** Rollt Fahrplan oder Plan zur aktuellen Uhrzeit. Vor und nach dem Congress passiert nichts. */
function scrollToNow() {
  const now = Date.now(), grid = $('#list .grid');
  if (!today()) return;
  if (grid) { grid.scrollTop = Math.max(0, (now - grid.dataset.from) / MIN - 30) * minuteHeight(grid); return; }
  const target = nowTarget();
  if (!target) return;
  const sticky = (el) => (el && getComputedStyle(el).position === 'sticky' ? el.offsetHeight : 0), stuck = sticky($('.planbar')), before = target.previousElementSibling;
  if (before?.matches('.pause')) { // mitten in einer Pause: sie ganz zeigen, dazu das Ende des Termins davor
    const covered = $('#top').offsetHeight + stuck + sticky($('#list .dayhead'));
    return scrollTo(0, before.getBoundingClientRect().top + scrollY - covered - 70);
  }
  const head = before?.matches('.dayhead') ? before.offsetHeight + 20 : 0; // mit Tagesüberschrift; die selbst klebt und taugt nicht zum Messen
  const y = target.getBoundingClientRect().top + scrollY - head, room = target.matches('.nowline') ? innerHeight * .35 : (small.matches ? 120 : 80) + stuck;
  scrollTo(0, y < innerHeight * .6 ? 0 : y - room);
}
/** Steht das Jetzt gerade auf dem Bildschirm? */
function nowInView() {
  const top = today() && nowTarget()?.getBoundingClientRect().top;
  return Number.isFinite(top) && top > 0 && top < innerHeight;
}
/** Beim Umschalten zwischen Kalender und Liste denselben Tag zeigen statt einer zufälligen Stelle. Ganz oben bleibt man oben. */
const dayHeads = () => [...document.querySelectorAll('#list .dayhead')];
const barEnd = () => Math.max($('.planbar').getBoundingClientRect().bottom, $('#top').getBoundingClientRect().bottom);
const dayInView = () => scrollY > 0 && dayHeads().findLast((h) => h.getBoundingClientRect().top < barEnd() + 40)?.textContent;
/** Auf dem Handy steht beim Scrollen der Tag in der Kopfzeile, sonst sähe man mitten im Plan nicht, wo man ist. */
function titleDay() {
  if (!small.matches || !$('.planbar')) return;
  const end = barEnd(), day = dayHeads().findLast((h) => h.getBoundingClientRect().bottom < end)?.textContent, title = day || titleOf(VIEWS[ui.view]);
  if ($('#top h1').textContent !== title) $('#top h1').textContent = title;
}
function scrollToDay(day) {
  const head = day && dayHeads().find((h) => h.textContent === day);
  scrollTo(0, 0);
  if (head) scrollBy(0, head.getBoundingClientRect().top - barEnd() - 8);
}
/** Den Tab, auf dem man schon ist, noch einmal antippen: zum Jetzt, sonst nach oben. */
function tabAgain() {
  if (today() && !ui.q.trim() && !ui.recs && ['plan', 'mein'].includes(ui.view)) return jumpToNow();
  scrollTo(0, 0);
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
  clear() { Object.assign(ui, { lang: '', track: '', room: '', rec: '', friends: false, q: '' }); findFits(); if ($('#q')) $('#q').value = ''; render(); },
  close: closeDetail,
  'close-settings'() { if (history.state?.settings) history.back(); else location.hash = beforeSettings; },
  async share({ id, note }) {
    const e = lookup(id), url = `${location.origin}/talk/${id}`;
    const text = note ? `${e.title}\n\n${noteOf(id)}\n` : [e.title, `${dayLabel(dayOf(e.start), e.start)}, ${time(e.start)}`, e.room].filter(Boolean).join(' · ');
    const link = note ? `${text}\n${url}` : url; // ohne Teilen-Menü in die Zwischenablage
    if (!navigator.share) return copy(link);
    try { await navigator.share({ title: e.title, text, url }); } catch (err) { if (err.name !== 'AbortError') await copy(link); }
  },
  edit() { editing = !editing; renderDetail(); saveNotes(); },
  async reload() { await saveNotes(); activate(); },
  menu: () => toggleMenu($('#menu').hidden),
  lang({ v }) { descLang = v; renderDetail(); },
  async same({ ids }) {
    sameIds = ids.split(',');
    await openDialog({ title: tr('Gleichzeitig'), body: html`<div id="same">${sameList()}</div>`, x: true });
  },
  'modal-close': () => $('#modal').close(),
  'modal-ok': () => $('#modal').close('ok'),
  copy: ({ text }) => copy(text),
  code: showCode,
  scan: scanCode,
  async language({ v }) { S.lang = v; await save('lang'); },
  async planlayout({ v }) {
    const day = dayInView(), atNow = nowInView();
    ui.recs = v === 'recs' ? {} : null;
    if (!ui.recs) S.planLayout = v;
    render();
    if (atNow || (day && today() && day === dayLabel(today()))) scrollToNow(); else scrollToDay(day);
    if (!ui.recs) await save('planLayout');
  },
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
    await rotate(); await showCode();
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
    const name = draftName = f.get('name').trim(); // bleibt im Feld stehen, falls es nicht klappt
    await register(token, name);
    form.reset(); invite = draftName = ''; navigator.storage?.persist?.(); await showCode();
    if (S.account.name !== name) toast(tr('Dein Konto gab es schon vom letzten Versuch. Es heißt {name}.', { name: S.account.name }), '', 9000);
  },
  async connect(f, form) { await connectWith(f.get('code')); if (S.account) form.reset(); },
};
small.addEventListener('change', () => schedule());
const SLOW = new Set(['friend', 'ask', 'import', 'rotate', 'logout', 'delete', 'invite', 'open', 'kick']);
let busy = false;
async function guarded(fn) {
  if (busy) return;
  busy = true;
  try { await fn(); } catch (e) { console.error(e); toast(tr(e.message || tr('Das hat nicht geklappt.'))); } finally { busy = false; }
}
document.addEventListener('click', (ev) => {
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
  if (ev.target.closest('#nav a')?.hash === location.hash) return tabAgain();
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
document.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && ev.target.id === 'q') { ev.target.blur(); if (small.matches) { ui.more = false; render(); } } });
document.addEventListener('input', (ev) => {
  if (ev.target.id === 'note') setNote(detailId, ev.target.value);
  if (ev.target.form?.dataset.form === 'import') readyToImport(ev.target.form);
  if (ev.target.id === 'pq') { const { value } = ev.target; clearTimeout(peopleTimer); peopleTimer = setTimeout(() => suggest(value), 180); }
  if (ev.target.id === 'vq') { ui.vq = ev.target.value; clearTimeout(typingTimer); typingTimer = setTimeout(render, 120); }
  if (ev.target.id === 'q') { ui.q = ev.target.value; findFits(); clearTimeout(typingTimer); typingTimer = setTimeout(() => { render(); scrollTo(0, 0); }, 120); }
});
document.addEventListener('change', (ev) => {
  if (ev.target.id === 'note') return void saveNotes();
  if (ev.target.closest('#noteview')) { setNote(detailId, toggleTodo(noteOf(detailId), Number(ev.target.dataset.line))); return void saveNotes(); }
  const { setting } = ev.target.dataset; // Auswahl, die sich die App merkt
  if (setting) { S[setting] = ev.target.value; return void save(setting); }
  if (ev.target.id === 'source') { // Fassung wechseln, an derselben Stelle weiterschauen
    const video = $('#player video'), at = video.currentTime, playing = !video.paused;
    video.src = ev.target.value;
    if (at) video.addEventListener('loadedmetadata', () => { video.currentTime = at; }, { once: true });
    if (playing || at) video.play().catch(() => {});
    return;
  }
  if (ev.target.type === 'file') { put($('#filename'), ev.target.files[0]?.name || fileHint()); return readyToImport(ev.target.form); }
  const k = ev.target.dataset.filter;
  if (k) { ui[k] = ev.target.type === 'checkbox' ? ev.target.checked : ev.target.value; render(); $(`[data-filter="${k}"]`)?.focus(); }
});
document.addEventListener('toggle', (ev) => { if (ev.target.matches?.('.about details')) ui.legal = ev.target.open; }, true); // bleibt beim Neuzeichnen offen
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
addEventListener('offline', wentOffline);
setInterval(() => { if (!document.hidden) update(false); }, 3 * 60e3);
// Jede Minute Linie und Markierungen nachziehen, aber niemandem mitten im Scrollen dazwischenfunken
let scrolled = 0;
addEventListener('scroll', () => { scrolled = Date.now(); titleDay(); }, { capture: true, passive: true });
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
