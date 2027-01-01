// Videos: leere Liste, Zuordnung zum Fahrplan, Filter, Player läuft beim Neuzeichnen weiter, offline.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { SHOTS, startFeed, startServer } from './helpers.mjs';

const feed = await startFeed(), browser = await chromium.launch(), errors = [];
let srv = await startServer(feed);
const talks = feed.raw.schedule.events.filter((e) => e.track);
const video = (e, i, more) => ({ guid: e.guid, title: e.title, persons: ['Testperson'], original_language: i % 2 ? 'eng' : 'deu', duration: 2400 + i * 600, view_count: (i * 37) % 100, date: e.start, release_date: `2036-12-2${7 + (i % 3)}T00:00:00Z`,
  thumb_url: `https://static.media.ccc.de/${i}.jpg`, frontend_link: `https://media.ccc.de/v/test-${i}`, ...more });
const clip = readFileSync(new URL('video.webm', import.meta.url));
async function open(viewport) {
  const page = await (await browser.newContext({ viewport, locale: 'de-DE' })).newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.context().route('https://static.media.ccc.de/**', (r) => r.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="90"><rect width="160" height="90" fill="#584744"/></svg>' }));
  await page.context().route('https://api.media.ccc.de/**', (r) => r.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: { recordings: [['deu', true, 'hd'], ['eng', true, 'en'], ['deu-eng', false, 'sd']].map(([language, high_quality, f]) => ({ mime_type: 'video/mp4', language, high_quality, size: 100, recording_url: `https://cdn.media.ccc.de/${f}.mp4` })) } }));
  await page.context().route('https://cdn.media.ccc.de/**', (r) => { // mit Teilabrufen wie der echte Server, sonst kann der Browser nicht springen
    const [, a = 0, b] = /bytes=(\d+)-(\d*)/.exec(r.request().headers().range || '') || [], start = Number(a), end = b ? Number(b) : clip.length - 1;
    return r.fulfill({ status: 206, contentType: 'video/webm', headers: { 'accept-ranges': 'bytes', 'content-range': `bytes ${start}-${end}/${clip.length}` }, body: clip.subarray(start, end + 1) });
  });
  return page;
}
try {
  const phone = await open({ width: 390, height: 844 });
  await phone.goto('http://localhost:4000/#/videos'); await phone.waitForSelector('text=Noch keine Videos');
  srv.kill(); feed.videos = [...talks.slice(0, 7).map((e, i) => video(e, i)), video({ guid: 'nicht-im-fahrplan', title: 'Überraschung', start: '2036-12-28T12:00:00+01:00' }, 1)];
  srv = await startServer(feed, srv.dataDir); await new Promise((r) => setTimeout(r, 800));
  await phone.reload(); await phone.waitForSelector('.vid'); assert.equal(await phone.locator('.vid').count(), 8);
  await phone.screenshot({ path: `${SHOTS}/videos-mobil.png` });
  for (const width of [320, 360, 390]) {
    await phone.setViewportSize({ width, height: 844 });
    assert.ok(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `ragt bei ${width}px über den Rand`);
  }

  // Meiste Aufrufe zuerst, umschaltbar auf neueste; die Wahl bleibt
  const order = () => phone.evaluate(async () => { const { S } = await import('/store.js'), by = new Map(S.videos.map((v) => [v.id, v])); return [...document.querySelectorAll('.vid h3 a')].map((x) => by.get(x.hash.split('/')[2])).map((v) => [v.views, v.released]); });
  const falls = (list, k) => list.every((x, i) => !i || x[k] <= list[i - 1][k]);
  assert.ok(falls(await order(), 0)); assert.ok(await phone.locator('#vfilter').isHidden()); await phone.click('#vfbtn'); await phone.screenshot({ path: `${SHOTS}/videos-filter.png` }); await phone.selectOption('[data-setting=videoSort]', { label: 'Neueste zuerst' }); await phone.waitForTimeout(300); assert.ok(falls(await order(), 1)); assert.ok(!falls(await order(), 0));
  await phone.reload(); await phone.waitForSelector('.vid'); assert.ok(falls(await order(), 1)); await phone.click('#vfbtn'); await phone.selectOption('[data-setting=videoSort]', 'views'); await phone.waitForTimeout(300);
  await phone.click('#vfbtn'); await phone.locator('.vid .fav').nth(2).click(); await phone.click('#vfbtn'); await phone.check('[data-filter=vfav]'); assert.equal(await phone.innerText('#vfbtn'), 'Filter (1)'); await phone.waitForFunction(() => document.querySelectorAll('.vid').length === 1);
  await phone.uncheck('[data-filter=vfav]'); await phone.click('#vfbtn'); await phone.fill('#vq', 'überrasch'); await phone.waitForFunction(() => document.querySelectorAll('.vid').length === 1);
  await phone.click('.vid h3 a'); await phone.waitForSelector('#player video'); await phone.click('#detail [data-act=close]'); await phone.fill('#vq', '');
  await phone.waitForFunction(() => document.querySelectorAll('.vid').length === 8);
  await phone.click('#vfbtn'); await phone.selectOption('[data-filter=vlang]', 'de'); await phone.waitForFunction(() => document.querySelectorAll('.vid').length === 4); await phone.selectOption('[data-filter=vlang]', ''); await phone.click('#vfbtn');

  await phone.locator('.vid h3 a').first().click(); await phone.waitForSelector('#player video');
  assert.match(await phone.getAttribute('#player video', 'src'), /sd\.mp4$/); // Handy startet datensparend
  assert.equal(await phone.evaluate(() => document.querySelector('#player video').paused), true); // nichts startet von selbst
  await phone.evaluate(async () => { const v = document.querySelector('#player video'); v.muted = true; await v.play(); });
  await phone.waitForFunction(() => document.querySelector('#player video').currentTime > 0.5);
  await phone.click('#detail [data-act=set][data-v=public]'); await phone.waitForSelector('#detail [data-v=public][aria-pressed=true]');
  await phone.waitForTimeout(300); assert.equal(await phone.evaluate(() => document.querySelector('#player video').paused), false);
  await phone.selectOption('#source', 'https://cdn.media.ccc.de/hd.mp4'); await phone.waitForFunction(() => { const v = document.querySelector('#player video'); return /hd\.mp4$/.test(v.src) && v.currentTime > 0.5 && !v.paused; });
  await phone.screenshot({ path: `${SHOTS}/video-player.png` });
  await phone.evaluate(() => { window.alt = document.querySelector('#player video'); }); await phone.click('#detail [data-act=close]');
  await phone.waitForFunction(() => window.alt.paused); // Schließen stoppt den Ton

  const desk = await open({ width: 1280, height: 860 });
  await desk.goto('http://localhost:4000/#/videos'); await desk.waitForSelector('.vid'); await desk.screenshot({ path: `${SHOTS}/videos-desktop.png` });
  assert.equal(await desk.locator('#nav a:visible').count(), 6); assert.equal(await phone.locator('#nav a:visible').count(), 5);
  await phone.waitForFunction(() => navigator.serviceWorker.controller); await phone.context().setOffline(true); await phone.context().route('https://api.media.ccc.de/**', (r) => r.abort()); await phone.reload(); await phone.waitForSelector('.vid');
  await phone.locator('.vid h3 a').first().click(); await phone.waitForSelector('#player >> text=/brauchst du Internet|nicht laden/');
  assert.deepEqual(errors, []); console.log('Videos: ok');
} finally { await browser.close(); srv.kill(); feed.close(); }
