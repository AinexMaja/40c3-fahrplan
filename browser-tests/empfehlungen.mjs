// Ähnliche Veranstaltungen, Empfehlungen und Suche nach Bedeutung, mit einem Ersatz für das Modell, der nur Themenwörter zählt.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { chromium } from 'playwright';
import { SHOTS, startFeed, startServer } from './helpers.mjs';

const TOPICS = [/solder|löt|basteln/gi, /privacy|datenschutz|privatsphäre/gi, /music|musik|synth/gi, /quantum|quanten/gi, /radio|funk/gi, /polizei|police|überwach|surveil/gi, /kochen|kitchen|vegan/gi];
const noise = (kind, text) => [...createHash('sha256').update(text).digest()].slice(0, 16).map((b) => (kind === 'query' ? 0 : (b / 255 - 0.5) * 0.5)); // damit nicht alles zum selben Thema gleich ist
let up = true; const asked = [];
const model = createServer(async (q, r) => {
  let s = ''; for await (const c of q) s += c;
  if (!up) return r.writeHead(503).end();
  const { kind, text } = JSON.parse(s); if (kind === 'query') asked.push(text);
  r.end(Buffer.from(Float32Array.from([...TOPICS.map((t) => (t.test(text) ? (t.lastIndex = 0, 1) : 0)), ...noise(kind, text)]).buffer));
}).listen(4997);
const feed = await startFeed();
feed.videos = feed.raw.schedule.events.filter((e) => e.track).map((e, i) => ({ guid: e.guid, title: e.title, persons: [], original_language: 'deu', duration: 2400, date: e.start, release_date: e.start, thumb_url: '', frontend_link: `https://media.ccc.de/v/test-${i}` }));
const srv = await startServer(feed, undefined, { MODEL_URL: 'http://localhost:4997/' }), browser = await chromium.launch(), errors = [];
const until = async (fn, what) => { for (let i = 0; i < 100; i++) { if (await fn()) return; await new Promise((ok) => setTimeout(ok, 200)); } throw new Error(`Zeit abgelaufen: ${what}`); };
try {
  await until(async () => (await (await fetch('http://localhost:4000/api/aehnlich')).json()).groups.length, 'Nachbarn');
  const { events } = await (await fetch('http://localhost:4000/api/schedule')).json(), now = events[0].start - 3600e3;
  const near = await (await fetch('http://localhost:4000/api/aehnlich')).json(), full = near.near.findIndex((l, i) => !near.formal.includes(i) && l.length > 8 && l[1] > 60 && l[7] > 60), id = near.groups[full][0], talk = events.find((e) => e.id === id);
  for (const [name, width] of [['mobil', 390], ['schmal', 320], ['desktop', 1280]]) {
    const ctx = await browser.newContext({ viewport: { width, height: 844 }, locale: 'de-DE' }), p = await ctx.newPage(); p.setDefaultTimeout(8000);
    p.on('pageerror', (e) => errors.push(e.message)); await p.clock.setFixedTime(now);
    const sideways = async () => assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await p.goto('http://localhost:4000/'); await p.waitForSelector('.tile'); await p.waitForTimeout(400);

    // Von Talk zu Talk springen; Zurück geht einen Schritt, Schließen verlässt alle
    await p.evaluate((x) => { location.hash = `#/talk/${x}`; }, id); await p.waitForSelector('#detail .near li');
    const title = () => p.innerText('#detail h2'), first = await title();
    assert.ok(await p.locator('.near li').count() <= 4); await p.locator('.near').scrollIntoViewIfNeeded(); await p.screenshot({ path: `${SHOTS}/e-aehnlich-${name}.png` });
    await p.locator('.near a').first().click(); await p.waitForFunction((t) => document.querySelector('#detail h2').innerText !== t, first);
    const second = await title(); await p.locator('.near a').nth(1).click(); await p.waitForFunction((t) => document.querySelector('#detail h2').innerText !== t, second);
    await p.goBack(); await p.waitForFunction((t) => document.querySelector('#detail h2').innerText === t, second);
    await p.click('#detail [data-act=close]'); await p.waitForFunction(() => !document.querySelector('#detail').open); assert.ok(!(await p.url()).includes('talk'));

    // Empfehlungen: erst nach dem Umschalten; Markiertes bleibt stehen, bis man die Ansicht neu öffnet
    await p.evaluate((x) => { location.hash = `#/talk/${x}`; }, id); await p.waitForSelector('#detail[open]'); await p.click('#detail [data-v=private]'); await p.waitForSelector('#detail [data-v=private][aria-pressed=true]');
    await p.click('#detail [data-act=close]'); await p.waitForFunction(() => !document.querySelector('#detail').open);
    await p.goto('http://localhost:4000/#/mein'); await p.waitForSelector('.cal .tile'); await sideways();
    assert.equal(await p.evaluate(() => new Set([...document.querySelectorAll('.planbar button, .planbar a')].map((x) => Math.round(x.getBoundingClientRect().top))).size), 1); // eine Zeile
    await p.click('[data-v=recs]'); await p.waitForSelector('.recs .card'); await sideways();
    assert.equal(await p.locator('.recs .card').count(), 2);
    assert.ok(await p.evaluate(() => { const t = [...document.querySelectorAll('.recs .slot')].map((x) => Number(x.dataset.start)); return t.length > 0 && document.querySelector('.recs .dayhead') && t.every((x, j) => !j || x > t[j - 1]); })); // nach Zeit
    await p.locator('#toast').evaluate((x) => x.classList.remove('on')); await p.screenshot({ path: `${SHOTS}/e-empfehlungen-${name}.png` });
    await p.locator('.recs .fav').first().click(); await p.waitForSelector('.recs .card.is-public'); assert.equal(await p.locator('.recs .card').count(), 2);
    await p.click('[data-v=calendar]'); await p.waitForSelector('.cal'); await p.click('[data-v=recs]'); await p.waitForSelector('.recs .card'); assert.equal(await p.locator('.recs .card.is-public').count(), 0);

    // Nach dem Congress: passende Aufzeichnungen statt leerer Liste
    await p.clock.setFixedTime(Math.max(...events.map((e) => e.end)) + 3600e3); await p.goto('http://localhost:4000/#/plan'); await p.goto('http://localhost:4000/#/mein'); await p.click('[data-v=recs]');
    await p.waitForSelector('.recs h2:text("Zum Nachschauen")'); const watch = await p.locator('.recs .vid').count(); assert.ok(watch > 0 && watch <= 4, `${watch} Videos`); assert.equal(await p.locator('.recs .slot').count(), 0); await sideways();
    await p.screenshot({ path: `${SHOTS}/e-nachschauen-${name}.png` }); await p.click('.recs .vid h3 a'); await p.waitForSelector('#detail[open] #player > *'); await p.click('#detail [data-act=close]'); await p.waitForFunction(() => !document.querySelector('#detail').open);
    await p.click('[data-v=calendar]'); await p.clock.setFixedTime(now);

    // Suche: genaue Treffer zuerst, darunter inhaltlich Passendes; Filter gelten für beides
    await p.goto('http://localhost:4000/#/plan'); if (width < 640) await p.click('.topbtn'); asked.length = 0;
    await p.locator('#q').pressSequentially('synth', { delay: 30 }); await p.waitForSelector('h2:text("Inhaltlich passend")');
    assert.deepEqual(asked, ['synth']); // nicht bei jedem Buchstaben
    const ids = await p.evaluate(() => [...document.querySelectorAll('#list .card h3 a')].map((a) => a.hash)); assert.equal(new Set(ids).size, ids.length);
    const extra = p.locator('h2:text("Inhaltlich passend") + .cards .card'); assert.ok(await extra.count() <= 5); await extra.first().scrollIntoViewIfNeeded(); await p.screenshot({ path: `${SHOTS}/e-suche-${name}.png` });
    await p.fill('#q', 'privatsphäre überwachungskamera'); await p.waitForSelector('#list > .dayhead:first-child:text("Inhaltlich passend")');
    up = false; await p.fill('#q', 'vegan löten funk'); await p.waitForSelector('.empty:text("Hier ist nichts dabei")'); up = true; // Ausfall: nur die Wortsuche
    await p.click('[data-act=unsearch]'); await p.waitForSelector('.tile'); await ctx.close();
  }
  assert.deepEqual(errors, []); console.log('Empfehlungen: ok');
} finally { await browser.close(); srv.kill(); feed.close(); model.close(); }
