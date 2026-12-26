// Notizen (verschlüsselt, zwei Geräte, offline), Teilen und Kartenlink in der Detailansicht.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { chromium } from 'playwright';
import { ROOT, SHOTS, startFeed, startServer } from './helpers.mjs';

const feed = await startFeed(), srv = await startServer(feed), browser = await chromium.launch(), errors = [];
const HOME = 'http://localhost:4000/', TEXT = 'Frage an Vortragende: Gibt es die Folien?\nZweite Zeile <b>x</b>';
const talk = feed.raw.schedule.events.find((e) => e.room?.name === 'access'), url = `${HOME}#/talk/${talk.guid}`;
const step = (m) => console.log('ok:', m);
async function device(opt = {}) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'de-DE', ...opt }), p = await ctx.newPage(); p.setDefaultTimeout(8000);
  p.on('pageerror', (e) => errors.push(e.message)); return p;
}
try {
  const link = execFileSync(process.execPath, ['server/admin.js', 'einladung'], { cwd: ROOT, env: srv.env }).toString().trim();
  const a = await device();
  await a.addInitScript(() => { navigator.share = async (d) => { window.shared = d; }; });
  await a.goto(link); await a.fill('input[name=name]', 'anna'); await a.click('form[data-form=register] button');
  const code = await a.innerText('#modal p.code'); await a.click('#modal [data-act=modal-close]');

  await a.goto(url); await a.waitForSelector('#detail[open]');
  const map = a.locator('#detail .acts a');
  assert.equal(await map.getAttribute('href'), 'https://40c3.c3nav.de/l/access/'); assert.equal((await map.innerText()).trim(), 'Karte');
  await a.click('[data-act=share]'); const shared = await a.evaluate(() => window.shared);
  assert.equal(shared.url, url); assert.ok(shared.text.startsWith(talk.title)); assert.ok(shared.text.endsWith('access')); step('Karte und Teilen');

  assert.ok(await a.locator('#note').isHidden());
  const right = await a.evaluate(() => { const r = [...document.querySelectorAll('#detail .acts .btn')].map((x) => x.getBoundingClientRect()); return [r[0].left, r.at(-1).right, new Set(r.map((x) => x.top)).size]; });
  assert.deepEqual(right.map(Math.round), [16, 374, 1]); // eine Reihe, volle Breite
  await a.mouse.move(5, 5); await a.waitForTimeout(250); await a.screenshot({ path: `${SHOTS}/n1-detail.png` });
  await a.click('[data-act=note]'); await a.locator('#note').pressSequentially('Frage', { delay: 150 }); // länger als eine Speicherpause
  await a.evaluate(() => { window.box = document.querySelector('#note'); });
  await a.waitForTimeout(700); assert.ok(await a.evaluate(() => window.box.isConnected && document.activeElement === window.box)); // Neuzeichnen stört nicht
  await a.fill('#note', TEXT); await a.screenshot({ path: `${SHOTS}/n2-notiz.png` });
  await a.click('#detail [data-act=set][data-v=public]'); await a.waitForTimeout(700); await a.reload(); await a.waitForSelector('#detail[open]');
  assert.equal(await a.inputValue('#note'), TEXT); step('Notiz bleibt nach Neustart');
  await a.goto(`${HOME}#/mein`); await a.waitForSelector('.card .note'); assert.equal(await a.locator('.card').count(), 1); assert.equal(await a.locator('.card .note b').count(), 0);
  assert.ok(await a.evaluate(() => { const [t, n] = ['.card', '.card .note'].map((x) => document.querySelector(x).getBoundingClientRect()); return n.bottom <= t.bottom && n.left < t.right; })); // wirklich sichtbar
  await a.screenshot({ path: `${SHOTS}/n3-mein.png` });
  await a.evaluate(() => dispatchEvent(new Event('online'))); await a.waitForTimeout(1000);

  const db = new DatabaseSync(`${srv.dataDir}/fahrplan.db`, { readOnly: true });
  assert.ok(db.prepare('SELECT priv FROM users').get().priv); assert.ok(!JSON.stringify(db.prepare('SELECT * FROM users').all()).includes('Folien'));
  assert.equal(db.prepare('SELECT count(*) n FROM favs').get().n, 1); step('Server kennt den Text nicht');

  const b = await device({ viewport: { width: 1280, height: 860 }, permissions: ['clipboard-read', 'clipboard-write'] });
  await b.addInitScript(() => { Object.defineProperty(navigator, 'share', { value: undefined }); });
  await b.goto(`${HOME}#verbinden=${code}`); await b.click('[data-act=modal-ok]'); await b.waitForSelector('text=Hallo, anna');
  await b.goto(url); await b.waitForSelector('#detail[open]'); assert.equal(await b.inputValue('#note'), TEXT);
  await b.click('[data-act=share]'); await b.waitForSelector('text=Kopiert.'); assert.equal(await b.evaluate(() => navigator.clipboard.readText()), url);
  await b.screenshot({ path: `${SHOTS}/n4-desktop.png` }); step('Zweites Gerät, Teilen ohne Teilen-Menü kopiert');

  await b.context().setOffline(true); await b.fill('#note', ''); await b.waitForTimeout(700); await b.context().setOffline(false);
  await b.evaluate(() => dispatchEvent(new Event('online'))); await b.waitForTimeout(1500);
  await a.reload(); await a.waitForTimeout(1500); assert.equal(await a.locator('.card').count(), 1); assert.equal(await a.locator('.card .note').count(), 0); step('Offline gelöscht, überall weg');

  const g = await device(); await g.goto(url); await g.waitForSelector('#detail[open] .acts'); assert.equal(await g.innerText('#detail h2'), talk.title); step('Link öffnet sich auch ohne Konto beim ersten Start');
  // Langer Name der Assembly darf nichts sprengen
  const sons = feed.raw.schedule.events.find((e) => /^(Quantum Computing|Elefant)$/.test(e.room?.name)), parent = feed.raw.schedule.conference.rooms.find((r) => r.guid === sons.room.guid).parent;
  assert.ok(parent.guid);
  await g.route('**/api/schedule', async (r) => { const res = await r.fetch(), j = await res.json(); j.events.find((e) => e.id === sons.guid).nav = { slug: 'x', title: 'Science on Stage – Quantum Computing in STEM Education' }; await r.fulfill({ json: j }); });
  await g.goto(`${HOME}#/talk/${sons.guid}`); await g.reload(); await g.waitForSelector('text=Karte: Science'); await g.waitForTimeout(300); await g.screenshot({ path: `${SHOTS}/n5-lang.png` });
  assert.ok(await g.evaluate(() => { const s = document.querySelector('#detail .scroll'); return s.scrollWidth <= s.clientWidth; }));
  assert.deepEqual(errors, []);
} finally { await browser.close(); srv.kill(); feed.close(); }
