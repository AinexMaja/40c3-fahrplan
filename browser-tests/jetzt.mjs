// Während des Congress, mit gestellter Uhr: zum Jetzt springen, Laufendes markieren, Vergangenes grau.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { SHOTS, startFeed, startServer } from './helpers.mjs';

const feed = await startFeed(), srv = await startServer(feed), browser = await chromium.launch(), errors = [];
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

    // Zurück in den Fahrplan, wegscrollen: Neuzeichnen lässt die Stelle in Ruhe, nach langer Pause geht es zum neuen Jetzt
    await p.goto(`${HOME}#/plan`); await p.waitForSelector('.grid'); await p.click('[data-act=now]'); await p.goto(`${HOME}#/freunde`); await p.waitForTimeout(200); await p.goto(`${HOME}#/plan`); await p.waitForTimeout(300); assert.ok(await visible('.nowtime'));
    await p.evaluate(() => { document.querySelector('.grid').scrollTop = 0; }); await p.clock.setFixedTime(at('15:25')); await p.evaluate(() => dispatchEvent(new Event('online'))); await p.waitForTimeout(600);
    assert.equal(await p.evaluate(() => document.querySelector('.grid').scrollTop), 0); assert.equal(await p.locator('.nowtime').innerText(), '15:25');
    const hide = (v) => p.evaluate((h) => { Object.defineProperty(document, 'hidden', { configurable: true, value: h }); document.dispatchEvent(new Event('visibilitychange')); }, v);
    await hide(true); await p.clock.setFixedTime(at('18:00')); await hide(false); await p.waitForTimeout(400); assert.equal(await p.locator('.nowtime').innerText(), '18:00'); assert.ok(await visible('.nowtime'));
  }
  assert.deepEqual(errors, []); console.log('Jetzt: ok');
} finally { await browser.close(); srv.kill(); feed.close(); }
