// Während des Congress, mit gestellter Uhr: zum Jetzt springen, Laufendes markieren, Vergangenes grau.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { SHOTS, startFeed, startServer } from './helpers.mjs';

const feed = await startFeed();
// Mehrtägiges läuft seit dem ersten Tag und darf trotzdem nicht dorthin ziehen
const LONG = '33333333-3333-4333-8333-333333333333', raw = feed.raw.schedule.events, dates = [...new Set(raw.map((e) => e.start.slice(0, 10)))].sort();
raw.push({ ...raw.find((e) => e.room), guid: LONG, title: 'Ausstellung', room: null, start: `${dates[0]}T11:00:00+01:00`, end: `${dates[3]}T16:00:00+01:00` });
const srv = await startServer(feed), browser = await chromium.launch(), errors = [];
const HOME = 'http://localhost:4000/', day = [...new Set(feed.raw.schedule.events.map((e) => e.start.slice(0, 10)))].sort()[1], at = (t) => new Date(`${day}T${t}:00+01:00`);
try {
  for (const [name, width] of [['mobil', 390], ['desktop', 1280]]) {
    const p = await (await browser.newContext({ viewport: { width, height: 844 }, locale: 'de-DE' })).newPage(); p.setDefaultTimeout(8000);
    p.on('pageerror', (e) => errors.push(e.message));
    const shot = (n) => p.screenshot({ path: `${SHOTS}/j-${n}-${name}.png` });
    const visible = (sel) => p.evaluate((s) => { const r = document.querySelector(s)?.getBoundingClientRect(); return !!r && r.top > 60 && r.bottom < innerHeight - 60; }, sel);
    await p.clock.setFixedTime(at('15:20')); await p.goto(HOME); await p.waitForSelector('.tile'); await p.waitForTimeout(600);
    assert.equal(await p.locator('#days [aria-pressed=true]').getAttribute('data-day'), day); assert.ok(await visible('.nowtime')); assert.equal(await p.innerText('.nowtime'), '15:20');
    const { events } = await (await fetch(`${HOME}api/schedule`)).json(), now = at('15:20').getTime();
    const wrong = await p.evaluate(([list, now]) => { const m = new Map(list.map((e) => [e.id, e])); return [...document.querySelectorAll('.tile')].filter((t) => { const e = m.get(t.querySelector('a').hash.split('/')[2]); return t.matches('.live') !== (e.start <= now && e.end > now) || t.matches('.past') !== (e.end <= now); }).length; }, [events, now]);
    assert.equal(wrong, 0); assert.ok(await p.locator('.tile.live').count() > 5); await shot('raster');

    // Favoriten an allen Tagen, damit „Mein Plan" lang genug zum Scrollen ist
    const mains = events.filter((e) => ['access', 'fork'].includes(e.room)).map((e) => e.id);
    for (const d of await p.$$eval('#days [data-day]', (x) => x.map((y) => y.dataset.day))) { await p.click(`[data-day="${d}"]`); await p.evaluate((ids) => { for (const t of document.querySelectorAll('.tile')) if (ids.includes(t.querySelector('a').hash.split('/')[2])) t.querySelector('.fav').click(); }, mains); await p.waitForTimeout(400); }
    await p.goto(`${HOME}#/mein`); await p.waitForSelector('.cal'); await p.waitForTimeout(400); assert.ok(await visible('.cal .nowtime')); assert.ok(await p.evaluate(() => scrollY > 500)); await shot('kalender');
    await p.click('[data-act=planlayout][data-v=list]', { force: true }); await p.waitForSelector('.slot'); await p.goto(`${HOME}#/freunde`); await p.waitForTimeout(200); await p.goto(`${HOME}#/mein`); await p.waitForTimeout(400);
    assert.ok(await visible('.card.live header')); assert.ok(await p.locator('.card.live .tag.live').count() > 0); await shot('liste');

    // Tab noch einmal antippen und umschalten führen ebenfalls zum Jetzt, auch morgens vor dem ersten Termin
    const near = () => p.evaluate(() => { const t = document.querySelector('.cal .nowline') || document.querySelector('#list .card:not(.past)'), y = t.getBoundingClientRect().top; return y > 90 && y < innerHeight - 60; });
    for (const t of ['15:20', '08:30']) {
      await p.clock.setFixedTime(at(t)); await p.goto(`${HOME}#/freunde`); await p.waitForTimeout(200); await p.click('#nav .n-mein'); await p.waitForTimeout(300); assert.ok(await near(), `${t} geöffnet`);
      await p.evaluate(() => scrollTo(0, 0)); await p.click('#nav .n-mein'); await p.waitForTimeout(200); assert.ok(await near(), `${t} noch einmal`);
      for (const v of ['calendar', 'list']) { await p.click(`[data-act=planlayout][data-v=${v}]`); await p.waitForTimeout(300); assert.ok(await near(), `${t} ${v}`); }
    }
    await p.evaluate((id) => import('/store.js').then((m) => m.setFav(id, 'public')), LONG);
    const shown = () => p.evaluate(() => { const b = document.querySelector('.planbar').getBoundingClientRect().bottom; return [...document.querySelectorAll('#list .tile, #list .card')].filter((c) => { const r = c.getBoundingClientRect(); return r.bottom > b && r.top < innerHeight - 60; }).map((c) => c.querySelector('a').hash.split('/')[2]); });
    const byId = new Map(events.map((e) => [e.id, e])), again = async (t) => { await p.clock.setFixedTime(t); await p.goto(`${HOME}#/freunde`); await p.waitForTimeout(200); await p.click('#nav .n-mein'); await p.waitForTimeout(300); };
    for (const v of ['calendar', 'list']) {
      await again(at('15:20')); await p.click(`[data-act=planlayout][data-v=${v}]`); await p.waitForTimeout(200);
      for (const t of ['08:30', '15:20', '21:40']) { await again(at(t)); const ids = await shown(); assert.ok(ids.some((id) => id !== LONG && Math.abs(byId.get(id).start - at(t)) < 6 * 3600e3), `${v} ${t} mit Mehrtägigem`); }
      const end = new Date(Math.max(...events.map((e) => e.end)) - 60e3), last = Math.max(...await p.evaluate(() => import('/store.js').then((m) => m.myFavs())).then((l) => l.map((id) => byId.get(id)?.start || 0)));
      await again(end); if (await p.evaluate(() => !document.querySelector('#list .card:not(.past)'))) assert.ok((await shown()).some((id) => byId.get(id).start === last), `${v}: alles vorbei, also ans Ende`);
    }
    // In einer Pause: Pause und nächster Termin sind beide zu sehen, nichts davon unter Leiste oder Tag
    const noon = events.filter((e) => e.start < at('18:30') && e.end > at('13:00')).map((e) => e.id);
    await p.evaluate((ids) => import('/store.js').then(async (m) => { for (const id of ids) if (m.favOf(id)) await m.setFav(id, ''); }), noon);
    await again(at('15:20')); await p.click('[data-act=planlayout][data-v=calendar]'); await p.waitForTimeout(200);
    const gapEnd = await p.evaluate(() => { const c = document.querySelector('.pause + .cal'); return c && Number(c.dataset.to) - parseFloat(c.style.getPropertyValue('--mins')) * 60e3; }); assert.ok(gapEnd, 'keine Pause im Plan');
    await again(new Date(gapEnd - 35 * 60e3)); const rest = await p.evaluate(() => { const c = [...document.querySelectorAll('.pause + .cal')].find((x) => Number(x.dataset.to) > Date.now()), q = c.previousElementSibling.getBoundingClientRect(), cover = Math.max(...[...document.querySelectorAll('.planbar, .dayhead')].filter((x) => getComputedStyle(x).position === 'sticky').map((x) => x.getBoundingClientRect()).filter((r) => r.top < 130).map((r) => r.bottom)); return { top: q.top - cover, next: c.getBoundingClientRect().top, line: !!document.querySelector('.cal .nowline') }; });
    assert.ok(!rest.line && rest.top > 20 && rest.top < 120 && rest.next < 400, `Pause ${JSON.stringify(rest)}`);
    await p.evaluate((id) => import('/store.js').then((m) => m.setFav(id, '')), LONG); await p.clock.setFixedTime(at('15:20'));
    await p.goto(`${HOME}#/aenderungen`); await p.waitForTimeout(200); await p.evaluate(() => { document.querySelector('#list').style.minHeight = '300vh'; scrollTo(0, 500); }); await p.click('#nav .n-aenderungen'); assert.equal(await p.evaluate(() => scrollY), 0); await p.evaluate(() => { document.querySelector('#list').style.minHeight = ''; }); // andere Tabs: nach oben
    await p.clock.setFixedTime(at('15:20'));

    // Zurück in den Fahrplan, wegscrollen: Neuzeichnen lässt die Stelle in Ruhe, nach langer Pause geht es zum neuen Jetzt
    await p.goto(`${HOME}#/plan`); await p.waitForSelector('.grid'); await p.click('[data-act=now]'); await p.goto(`${HOME}#/freunde`); await p.waitForTimeout(200); await p.goto(`${HOME}#/plan`); await p.waitForTimeout(300); assert.ok(await visible('.nowtime'));
    await p.evaluate(() => { document.querySelector('.grid').scrollTop = 0; }); await p.clock.setFixedTime(at('15:25')); await p.evaluate(() => dispatchEvent(new Event('online'))); await p.waitForTimeout(600);
    assert.equal(await p.evaluate(() => document.querySelector('.grid').scrollTop), 0); assert.equal(await p.locator('.nowtime').innerText(), '15:25');
    const hide = (v) => p.evaluate((h) => { Object.defineProperty(document, 'hidden', { configurable: true, value: h }); document.dispatchEvent(new Event('visibilitychange')); }, v);
    await hide(true); await p.clock.setFixedTime(at('18:00')); await hide(false); await p.waitForTimeout(400); assert.equal(await p.locator('.nowtime').innerText(), '18:00'); assert.ok(await visible('.nowtime'));
  }
  assert.deepEqual(errors, []); console.log('Jetzt: ok');
} finally { await browser.close(); srv.kill(); feed.close(); }
