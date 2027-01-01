// Favoriten aus der offiziellen App: über das Teilen-Menü (POST-Navigation wie bei Android) und per Einfügen.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { chromium } from 'playwright';
import { SHOTS, startFeed, startServer } from './helpers.mjs';

const feed = await startFeed(), srv = await startServer(feed), browser = await chromium.launch();
const { events } = await (await fetch('http://localhost:4000/api/schedule')).json();
const json = JSON.stringify({ lectures: events.slice(0, 150).map((e) => ({ lecture_id: e.id, title: e.title, url: e.url, abstract: e.abstract, description: '"\n--- https://x.y' })) });
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const other = createServer((q, r) => {
  r.setHeader('content-type', 'text/html; charset=utf-8');
  r.end(`<form method="post" action="http://localhost:4000/teilen" enctype="multipart/form-data"><textarea name="text">${esc(json)}</textarea><button>teilen</button></form>`);
}).listen(4998);
try {
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  await page.goto('http://localhost:4998/'); await page.click('button');
  await page.waitForSelector('form[data-form=import]'); // ohne Service Worker: nur die Importseite
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  await page.goto('http://localhost:4998/'); await page.click('button');
  await page.waitForSelector('text=150 Favoriten gefunden');
  await page.click('[data-act=import][data-v=private]'); await page.waitForSelector('.card.is-private');
  const stacks = await page.evaluate(() => { const b = [...document.querySelectorAll('.stack')].map((x) => x.getBoundingClientRect()); return { n: b.length, hit: b.some((x, i) => i && x.top < b[i - 1].bottom - 1), sum: [...document.querySelectorAll('.stack')].reduce((s, x) => s + Number(x.innerText), document.querySelectorAll('.cal .tile').length) }; });
  assert.ok(stacks.n > 3 && !stacks.hit, JSON.stringify(stacks)); assert.equal(stacks.sum, 150); // nichts geht verloren
  await page.screenshot({ path: `${SHOTS}/m-voll.png`, fullPage: true }); await page.click('[data-act=planlayout][data-v=list]'); await page.waitForSelector('.slot');
  assert.equal(await page.locator('.card.is-private').count(), 150);
  await page.click('#list a[href="#/import"]');
  const search = page.locator('form[data-form=import] .pri'); assert.ok(await search.isDisabled()); await page.screenshot({ path: `${SHOTS}/import-leer.png` }); // erst mit Inhalt
  await page.fill('textarea', '  '); assert.ok(await search.isDisabled()); await page.fill('textarea', 'x'); assert.ok(await search.isEnabled()); await page.fill('textarea', ''); assert.ok(await search.isDisabled());
  await page.fill('textarea', events.slice(200, 203).map((e) => `${e.title}\nSamstag, 27. Dezember 2036, 12:00 GMT+01:00\n\n${e.url}`).join('\n\n---\n\n'));
  await page.click('text=Favoriten suchen'); await page.waitForSelector('text=3 Favoriten gefunden');
  await page.click('[data-act=import][data-v=public]'); await page.waitForSelector('.card.is-public');
  assert.equal(await page.locator('.card').count(), 153);
  // Aus einer Datei: kaputte Dateien werden abgelehnt, große gelesen, fremdes HTML bleibt Text
  await page.click('#list a[href="#/import"]');
  const upload = page.locator('input[type="file"]');
  await upload.setInputFiles({ name: 'binary.json', mimeType: 'application/json', buffer: Buffer.from([255]) });
  await page.click('text=Favoriten suchen');
  await page.getByText('Die Datei konnte nicht als UTF-8-Text gelesen werden.').waitFor();
  await page.screenshot({ path: `${SHOTS}/import-datei.png` });
  const marker = '<b>Unbekannter Termin</b>';
  const exported = { lectures: [{ lecture_id: events[204].id }, { title: marker }], ignored: 'x'.repeat(1024 * 1024) };
  const long = 'Mein sehr langer Export aus der 40C3-Fahrplan-App vom 28. Dezember mit allen Favoriten.json';
  await upload.setInputFiles({ name: long, mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(exported)) });
  await page.setViewportSize({ width: 320, height: 844 }); assert.equal(await page.innerText('#filename'), long); // ganz zu lesen, nichts ragt hinaus
  assert.ok(await page.evaluate(() => { const f = document.querySelector('#filename'); return f.scrollWidth <= f.clientWidth && document.documentElement.scrollWidth <= innerWidth; }));
  await page.screenshot({ path: `${SHOTS}/import-dateiname.png` }); await page.setViewportSize({ width: 390, height: 844 });
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('.file .btn')]); assert.ok(chooser); // der Knopf öffnet die Auswahl
  await page.click('text=Favoriten suchen');
  await page.getByText(`Nicht im aktuellen Fahrplan: ${marker}`).waitFor();
  assert.equal(await page.locator('#list b', { hasText: 'Unbekannter Termin' }).count(), 0);
  await page.click('[data-act=import][data-v=public]');
  await page.locator(`#list .card.is-public [data-act="fav"][data-id="${events[204].id}"]`).waitFor();
  assert.equal(await page.locator('.card').count(), 154);
  console.log('Import: ok');
} finally { await browser.close(); srv.kill(); feed.close(); other.close(); }
