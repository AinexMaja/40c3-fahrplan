// Start unter widrigen Umständen: blockierter Speicher, neue Version beim Öffnen, kaputte Dateien im Zwischenspeicher.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { ROOT, startFeed, startServer } from './helpers.mjs';

const HOME = 'http://localhost:4000/', feed = await startFeed(), browser = await chromium.launch(), step = (m) => console.log('ok:', m);
let srv = await startServer(feed);
const open = async (c) => { const p = await c.newPage(); p.setDefaultTimeout(12e3); await p.goto(HOME); await p.waitForSelector('.tile'); return p; };
const stars = (p) => p.locator('.tile.is-public').count();
try {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'de-DE' });
  const a = await open(c); await a.evaluate(() => document.querySelector('.tile .fav').click()); await a.waitForSelector('.tile.is-public');
  await a.waitForFunction(() => navigator.serviceWorker.controller); await a.waitForTimeout(500);

  // Unveränderter Fahrplan wird nicht noch einmal geschrieben
  const w = await c.newPage(); await w.addInitScript(() => { window.puts = []; const put = IDBObjectStore.prototype.put; IDBObjectStore.prototype.put = function (v, k) { window.puts.push(k); return put.call(this, v, k); }; });
  await w.goto(HOME); await w.waitForSelector('.tile'); await w.waitForTimeout(1500); const puts = await w.evaluate(() => window.puts); assert.ok(puts.includes('checked')); assert.ok(!puts.includes('schedule')); await w.close(); step('Kein unnötiges Schreiben');

  // Eine andere Instanz hält den Speicher fest: erst nur der Fahrplan, danach wieder alles
  for (const offline of [false, true]) {
    await a.evaluate(() => new Promise((ok) => { const r = indexedDB.open('fahrplan', 1); r.onsuccess = () => { window.held = true; const s = r.result.transaction('kv', 'readwrite').objectStore('kv'); const loop = () => { if (window.held) s.get('theme').onsuccess = loop; }; loop(); setTimeout(ok, 50); }; }));
    await c.setOffline(offline);
    const p = await open(c); await p.waitForSelector('text=Favoriten laden noch'); assert.equal(await stars(p), 0);
    await p.evaluate(() => document.querySelectorAll('.tile .fav')[3].click()); await p.waitForSelector('text=antwortet gerade nicht');
    await a.evaluate(() => { window.held = false; }); await p.waitForFunction(() => !document.querySelector('#top').textContent.includes('laden noch')); await p.waitForSelector('.tile.is-public'); assert.equal(await stars(p), 1);
    await c.setOffline(false); await p.close(); step(`Blockierter Speicher${offline ? ', offline' : ''}: startet trotzdem, nichts geht verloren`);
  }

  const h = await c.newPage(); h.setDefaultTimeout(20e3); await h.goto(`${HOME}?haenger`); await h.waitForSelector('text=Favoriten laden noch'); await h.waitForSelector('.tile'); await h.waitForSelector('.tile.is-public'); assert.equal(h.url().includes('haenger'), false);
  await h.goto(`${HOME}#/konto`); await h.waitForSelector('text=/^Version 1\\.\\d+\\.\\d+$/'); await h.close(); step('Nachgespielter Hänger, Versionsnummer');

  // Neue Version, während die App offen ist
  const next = mkdtempSync(join(tmpdir(), 'fp-neu-')), dataDir = srv.dataDir; cpSync(join(ROOT, 'server'), join(next, 'server'), { recursive: true }); cpSync(join(ROOT, 'public'), join(next, 'public'), { recursive: true }); writeFileSync(join(next, 'package.json'), '{"type":"module"}');
  const css = join(next, 'public/style.css'), release = async (n) => {
    writeFileSync(css, `${readFileSync(css)}\n:root { --test-version: ${n}; }`); srv.kill(); await new Promise((ok) => setTimeout(ok, 300));
    const child = spawn(process.execPath, ['server/index.js'], { cwd: next, env: srv.env, stdio: 'ignore' }), { env } = srv; srv = { env, dataDir, kill: () => child.kill() };
    for (let i = 0; i < 100 && !await fetch(`${HOME}api/schedule`).then((r) => r.ok, () => false); i++) await new Promise((ok) => setTimeout(ok, 100));
  };
  const version = (p) => p.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--test-version').trim());
  await release(1); const b = await open(c); await b.waitForSelector('text=Neue Version da'); assert.equal(await version(b), '');
  await b.click('[data-act=reload]'); await b.waitForFunction(() => getComputedStyle(document.documentElement).getPropertyValue('--test-version').trim() === '1'); await b.waitForSelector('.tile.is-public'); step('Hinweis auf neue Version, ein Tipp genügt');
  // Verpasster Hinweis: beim nächsten Öffnen kommt sie von selbst
  await release(2); await b.reload(); await b.waitForSelector('text=Neue Version da'); await b.reload(); await b.waitForFunction(() => getComputedStyle(document.documentElement).getPropertyValue('--test-version').trim() === '2'); await b.waitForSelector('.tile.is-public'); step('Beim nächsten Öffnen automatisch');

  // Datei im Zwischenspeicher passt nicht zur App: repariert sich selbst, Favoriten bleiben
  await b.evaluate(async () => { for (const k of await caches.keys()) if (k !== 'daten') await (await caches.open(k)).put('/videos.js', new Response('export const x = 1;', { headers: { 'Content-Type': 'text/javascript' } })); });
  await b.goto('about:blank'); await b.goto(HOME); await b.waitForSelector('.tile.is-public'); assert.equal(await stars(b), 1); step('Gemischte Dateien: repariert sich selbst');
  console.log('Start: ok');
} finally { await browser.close(); srv.kill(); feed.close(); }
