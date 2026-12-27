// Ein entfernter Favorit bleibt entfernt, auch wenn man schnell hin und her tippt oder gerade abgeglichen wird.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { chromium } from 'playwright';
import { ROOT, startFeed, startServer } from './helpers.mjs';

const feed = await startFeed(), srv = await startServer(feed), browser = await chromium.launch();
const bad = [], check = (ok, what) => { console.log(ok ? 'ok:' : 'FEHLER:', what); if (!ok) bad.push(what); };
try {
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' })).newPage(); page.setDefaultTimeout(15e3);
  await page.goto(execFileSync('node', ['server/admin.js', 'einladung'], { cwd: ROOT, env: srv.env }).toString().trim());
  await page.fill('input[name=name]', 'dana'); await page.click('form[data-form=register] button'); await page.click('#modal [data-act=modal-close]');
  await page.goto('http://localhost:4000/#/plan'); await page.waitForSelector('.card');
  const db = new DatabaseSync(`${srv.dataDir}/fahrplan.db`, { readOnly: true });
  const card = async (i) => { const c = page.locator('.card').nth(i); return { star: c.locator('.fav'), id: (await c.locator('h3 a').getAttribute('href')).split('/')[2] }; };
  const server = (id) => db.prepare('SELECT is_on FROM favs WHERE event = ?').get(id)?.is_on;
  const pressed = (c) => c.star.getAttribute('aria-pressed');
  const synced = () => page.waitForResponse((r) => r.url().endsWith('/api/sync') && r.ok()).then(() => page.waitForTimeout(400));

  // 1. Gespeichert und abgeglichen, dann schnell aus, an, aus
  const a = await card(0); await a.star.click(); await synced(); assert.equal(server(a.id), 1);
  for (let i = 0; i < 3; i++) { await a.star.click(); await page.waitForTimeout(150); }
  await synced(); await page.reload(); await page.waitForSelector('.card'); await page.waitForTimeout(1500);
  check(server(a.id) === 0 && await pressed(a) === 'false', 'schnell aus, an, aus');

  // 2. Entfernt, während der neue Stern gerade zum Server unterwegs ist
  const b = await card(1); let sent, go; const onWay = new Promise((ok) => { sent = ok; }), hold = new Promise((ok) => { go = ok; });
  await page.route('**/api/sync', async (r) => { const res = await r.fetch(); sent(); await hold; await r.fulfill({ response: res }); }, { times: 1 });
  await b.star.click(); await onWay; await b.star.click(); await page.waitForTimeout(200); go(); await page.waitForTimeout(8000);
  check(server(b.id) === 0 && await pressed(b) === 'false', 'während des Abgleichs entfernt');

  // 3. Beim Server angekommen, aber die Antwort ging verloren; danach neu gestartet und entfernt
  const c = await card(2); let lost; const gone = new Promise((ok) => { lost = ok; });
  await page.route('**/api/sync', async (r) => { if (lost) { await r.fetch(); lost(); lost = null; } await r.abort(); });
  await c.star.click(); await gone; await page.waitForTimeout(300); await page.reload(); await page.waitForSelector('.card'); await page.waitForTimeout(500);
  await c.star.click(); await page.waitForTimeout(300); await page.unroute('**/api/sync'); await synced(); await page.waitForTimeout(500);
  check(server(c.id) === 0 && await pressed(c) === 'false', 'Antwort verloren, dann entfernt');

  // 4. Nie abgeglichen: Der Server erfährt davon nichts
  const d = await card(3); await d.star.click(); await page.waitForTimeout(150); await d.star.click(); await synced();
  check(server(d.id) === undefined && await pressed(d) === 'false', 'gleich wieder entfernt, nichts verraten');
  assert.deepEqual(bad, []);
} finally { await browser.close(); srv.kill(); feed.close(); }
