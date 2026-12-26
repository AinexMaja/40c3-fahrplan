// Mein Plan als Kalender: Überschneidungen nebeneinander und markiert, Pausen zusammengeklappt, nichts Wichtiges abgeschnitten.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { SHOTS, startFeed, startServer } from './helpers.mjs';

const feed = await startFeed(), E = feed.raw.schedule.events, day = E[0].start.slice(0, 10);
const plan = [['11:00', '11:30'], ['11:40', '12:20'], ['12:10', '13:10'], ['12:35', '13:15'], ['17:00', '17:15'], ['17:05', '17:45'], ['17:10', '17:30'], ['17:45', '18:45'], ['23:30', '23:59'], ['20:30', '21:30'], ['20:35', '21:15'], ['20:40', '21:20'], ['20:45', '21:25'], ['21:20', '22:00']];
const talks = E.filter((e) => e.room?.name === 'access').slice(0, plan.length);
talks.forEach((e, i) => { [e.start, e.end] = plan[i].map((t) => `${day}T${t}:00+01:00`); });
talks[2].title = 'Ein wirklich außerordentlich langer Titel, der in einer schmalen Spalte niemals Platz finden kann, egal wie sehr man es versucht';
talks[3].room = null; talks[3].location = { name: 'Somewhere within the Bits & Bäume habitat, close to the entrance' };
talks[1].participants = Array.from({ length: 9 }, (_, i) => ({ name: `Person Nummer ${i + 1}` }));
const srv = await startServer(feed), browser = await chromium.launch(), errors = [];
try {
  for (const [name, width] of [['mobil', 390], ['schmal', 320], ['desktop', 1280]]) {
    const p = await (await browser.newContext({ viewport: { width, height: 844 }, locale: 'de-DE' })).newPage(); p.setDefaultTimeout(8000);
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto('http://localhost:4000/'); await p.waitForSelector('.tile');
    for (const e of talks) await p.evaluate((id) => document.querySelector(`.tile a[href="#/talk/${id}"]`).closest('.tile').querySelector('.fav').click(), e.guid);
    await p.waitForTimeout(500); await p.goto('http://localhost:4000/#/mein'); await p.waitForSelector('.cal .tile'); await p.waitForTimeout(300);
    const r = await p.evaluate(() => {
      const box = (el) => el.getBoundingClientRect(), tiles = [...document.querySelectorAll('.cal .tile')].map((t) => ({ t, b: box(t) })), full = box(document.querySelector('.cal .lane')).width;
      const hit = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
      return {
        n: tiles.length, width: tiles.map(({ b }) => Math.round(full / b.width)), covered: tiles.flatMap((x, i) => tiles.slice(i + 1).filter((y) => hit(x.b, y.b))).length,
        cut: tiles.filter(({ t, b }) => [...t.querySelectorAll('h3, p:not([hidden])')].some((p) => box(p).bottom > b.bottom)).map(({ t }) => t.innerText),
        // Gekürzt oder weggelassen, obwohl unten noch eine Zeile frei ist?
        wasted: tiles.filter(({ t, b }) => { const ps = [...t.querySelectorAll('p')], end = Math.max(...[...t.querySelectorAll('h3, p:not([hidden])')].map((x) => box(x).bottom)); return b.bottom - end > 21 && (t.querySelector('h3.cut') || ps.some((p) => p.hidden || p.scrollHeight > p.clientHeight + 2)); }).map(({ t }) => t.innerText),
        clash: [...document.querySelectorAll('.clash')].map((x) => x.title.slice(15)), pause: [...document.querySelectorAll('.pause')].map((x) => x.innerText), over: document.documentElement.scrollWidth - innerWidth,
      };
    });
    await p.locator('#toast').evaluate((x) => x.classList.remove('on')); await p.screenshot({ path: `${SHOTS}/m-${name}.png`, fullPage: true });
    assert.equal(r.n, name === 'desktop' ? 14 : 12); console.log(name, r.width.join()); assert.equal(r.covered, 0); assert.deepEqual(r.cut, []); assert.deepEqual(r.wasted, []); assert.ok(r.over <= 0);
    assert.deepEqual(r.clash, ['12:10–12:20', '12:35–13:10', '17:05–17:15', '17:10–17:30', '20:35–21:15', '20:40–21:20', '20:45–21:25', '21:20–21:30']); assert.deepEqual(r.pause, ['3:45 h frei', '1:45 h frei', '1:30 h frei']);
    if (name !== 'desktop') { // Vier gleichzeitig: Stapel antippen, Favorit entfernen und zurückholen, dann einen Talk öffnen
      assert.equal(await p.innerText('.stack'), '+2'); await p.click('.stack'); await p.waitForSelector('#modal[open] .card');
      assert.equal(await p.locator('#same .card').count(), 5); await p.screenshot({ path: `${SHOTS}/m-stapel-${name}.png` });
      const fav = p.locator('#same .fav').nth(2); await fav.click(); await p.waitForSelector('#same .fav[aria-pressed=false]'); await fav.click(); await p.waitForFunction(() => !document.querySelector('#same .fav[aria-pressed=false]'));
      await p.locator('#same .card .body').nth(2).click(); await p.waitForSelector('#detail[open]'); assert.equal(await p.locator('#modal[open]').count(), 0);
      await p.click('#detail [data-act=close]'); await p.waitForSelector('.stack'); assert.equal(await p.locator('.cal .tile').count(), 12);
    } else assert.equal(await p.locator('.stack').count(), 0);
    assert.equal(await p.evaluate(() => new Set([...document.querySelectorAll('.planbar button, .planbar a')].map((x) => Math.round(x.getBoundingClientRect().top))).size), 1); // eine Zeile
    await p.click('[data-act=planlayout][data-v=list]'); await p.waitForSelector('.slot .card'); assert.equal(await p.locator('.cal').count(), 0); assert.equal(await p.locator('#list .card').count(), 14);
    await p.waitForTimeout(200); await p.reload(); await p.waitForSelector('.slot .card'); await p.screenshot({ path: `${SHOTS}/m-liste-${name}.png` }); // Auswahl bleibt
    await p.click('[data-act=planlayout][data-v=calendar]'); await p.waitForSelector('.cal .tile'); assert.equal(await p.locator('.slot').count(), 0);
  }
  assert.deepEqual(errors, []); console.log('Mein Plan: ok');
} finally { await browser.close(); srv.kill(); feed.close(); }
