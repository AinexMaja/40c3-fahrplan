// Notizen (verschlüsselt, zwei Geräte, offline), Teilen und Kartenlink in der Detailansicht.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { chromium } from 'playwright';
import { ROOT, SHOTS, startFeed, startServer } from './helpers.mjs';

const feed = await startFeed(), srv = await startServer(feed), browser = await chromium.launch(), errors = [];
const HOME = 'http://localhost:4000/', TEXT = '## Fragen\nGibt es die **Folien**? <b>x</b>\n\n- [ ] nach dem Talk hingehen\n- [x] Badge mitnehmen\n\n> Alles ist kaputt\n\n1. Erstens\n2. *Zweitens* mit https://media.ccc.de/\n   - eingerückt\n\n| Wer | Wo |\n|---|---|\n| Anna | fork |\n\n```\nnpm test\n```';
const talk = feed.raw.schedule.events.find((e) => e.room?.name === 'access'), url = `${HOME}#/talk/${talk.guid}`, shareUrl = `${HOME}talk/${talk.guid}`;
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
  assert.ok(await a.locator('#menu').isHidden()); await a.mouse.move(5, 5); await a.screenshot({ path: `${SHOTS}/n1-detail.png` });
  await a.click('#dots'); await a.waitForSelector('#menu', { state: 'visible' }); assert.ok(await a.evaluate(() => document.querySelector('#menu').getBoundingClientRect().top >= document.querySelector('#detail header').getBoundingClientRect().bottom - 1)); await a.screenshot({ path: `${SHOTS}/n1-menue.png` });
  const map = a.locator('#map');
  assert.equal(await map.getAttribute('href'), 'https://40c3.c3nav.de/l/access/'); assert.equal(await map.getAttribute('aria-label'), 'Karte'); assert.equal(await a.locator('#menu > *').count(), 2);
  await a.mouse.click(100, 700); assert.ok(await a.locator('#menu').isHidden()); assert.ok(await a.locator('#detail[open]').count());
  await a.click('#dots'); await a.keyboard.press('Escape'); assert.ok(await a.locator('#menu').isHidden()); assert.ok(await a.locator('#detail[open]').count());
  await a.click('#dots'); await a.click('[data-act=share]'); const shared = await a.evaluate(() => window.shared); assert.ok(await a.locator('#menu').isHidden());
  assert.equal(shared.url, shareUrl); assert.ok(shared.text.startsWith(talk.title)); assert.ok(shared.text.endsWith('access')); step('Menü, Karte und Teilen');
  // Geteilter Link: einmal frisch vom Server, einmal aus dem Zwischenspeicher
  { const p = await a.context().newPage(); for (let i = 0; i < 2; i++) { await p.goto(shareUrl); await p.waitForSelector('#detail[open] .when'); assert.equal(p.url(), url); assert.ok((await p.innerText('#detail h2')).includes(talk.title)); await p.waitForFunction(() => navigator.serviceWorker.controller); }
    await p.click('#detail [data-act=close]'); await p.waitForSelector('#detail', { state: 'hidden' }); assert.equal(new URL(p.url()).pathname, '/'); await p.close();
    const c = await browser.newContext(); const q = await c.newPage(); await q.goto(shareUrl); await q.waitForSelector('#detail[open] .when'); assert.equal(q.url(), url); assert.equal(await q.title(), '40C3 Planlos'); await c.close(); step('Geteilter Link öffnet den Termin'); }

  await a.click('#dots'); await a.click('#menu a[href$=notiz]'); await a.waitForSelector('#notepage', { state: 'visible' }); assert.ok(await a.locator('#talk').isHidden());
  await a.locator('#note').pressSequentially('Frage', { delay: 150 }); // länger als eine Speicherpause
  await a.evaluate(() => { window.box = document.querySelector('#note'); });
  await a.waitForTimeout(700); assert.ok(await a.evaluate(() => window.box.isConnected && document.activeElement === window.box)); // Neuzeichnen stört nicht
  await a.fill('#note', TEXT); await a.screenshot({ path: `${SHOTS}/n2-notiz.png` });
  await a.click('[data-act=edit]'); await a.waitForSelector('#noteview h2'); assert.equal(await a.locator('#noteview strong').innerText(), 'Folien'); assert.equal(await a.locator('#noteview td').count(), 2); assert.ok(await a.locator('#note').isHidden());
  await a.screenshot({ path: `${SHOTS}/n2-lesen.png` });
  await a.locator('#noteview .todo input').first().click(); await a.waitForFunction(() => document.querySelectorAll('#noteview .todo input:checked').length === 2); await a.waitForFunction(() => document.querySelector('#note').value.includes('- [x] nach dem Talk')); // direkt abhaken
  await a.locator('#noteview .todo input').first().click(); await a.waitForFunction(() => document.querySelectorAll('#noteview .todo input:checked').length === 1);
  await a.waitForFunction(() => document.querySelector('#note').value.includes('- [ ] nach dem Talk'));
  await a.click('[data-act=share][data-note]'); const mine = await a.evaluate(() => window.shared); assert.ok(mine.text.includes(TEXT) && mine.text.startsWith(talk.title)); assert.equal(mine.url, shareUrl);
  await a.click('#detail [data-act=close]'); await a.waitForSelector('#talk', { state: 'visible' }); assert.ok(!(await a.innerText('#talk')).includes('Folien')); assert.equal(await a.evaluate(() => location.hash), `#/talk/${talk.guid}`);
  await a.click('#dots'); await a.click('#menu a[href$=notiz]'); await a.waitForSelector('#notepage', { state: 'visible' }); await a.reload(); await a.waitForSelector('#notepage', { state: 'visible' }); assert.equal(await a.inputValue('#note'), TEXT);
  await a.click('#detail [data-act=close]'); await a.waitForSelector('#talk', { state: 'visible' }); step('Notiz auf eigener Seite, zurück zum Talk');
  await a.click('#detail [data-act=set][data-v=public]'); await a.waitForTimeout(700); await a.reload(); await a.waitForSelector('#talk', { state: 'visible' }); step('Notiz bleibt nach Neustart');
  await a.goto(`${HOME}#/mein`); await a.waitForSelector('.card'); assert.ok(!(await a.innerText('#list')).includes('Folien')); assert.equal(await a.locator('.card').count(), 1);
  await a.screenshot({ path: `${SHOTS}/n3-mein.png` });
  await a.evaluate(() => dispatchEvent(new Event('online'))); await a.waitForTimeout(1000);

  const db = new DatabaseSync(`${srv.dataDir}/fahrplan.db`, { readOnly: true });
  assert.ok(db.prepare('SELECT priv FROM users').get().priv); assert.ok(!JSON.stringify(db.prepare('SELECT * FROM users').all()).includes('Folien'));
  assert.equal(db.prepare('SELECT count(*) n FROM favs').get().n, 1); step('Server kennt den Text nicht');

  const b = await device({ viewport: { width: 1280, height: 860 }, permissions: ['clipboard-read', 'clipboard-write'] });
  await b.addInitScript(() => { Object.defineProperty(navigator, 'share', { value: undefined }); });
  await b.goto(`${HOME}#verbinden=${code}`); await b.click('[data-act=modal-ok]'); await b.waitForSelector('text=Hallo, anna');
  await b.goto(url); await b.waitForSelector('#detail[open]'); assert.equal(await b.inputValue('#note'), TEXT);
  await b.click('#dots'); await b.click('[data-act=share]'); await b.waitForSelector('text=Kopiert.'); assert.equal(await b.evaluate(() => navigator.clipboard.readText()), shareUrl);
  await b.screenshot({ path: `${SHOTS}/n4-desktop.png` }); step('Zweites Gerät, Teilen ohne Teilen-Menü kopiert');

  await b.click('#dots'); await b.click('#menu a[href$=notiz]'); await b.click('[data-act=share][data-note]'); await b.waitForFunction(async () => (await navigator.clipboard.readText()).includes('**Folien**')); await b.click('[data-act=edit]'); await b.context().setOffline(true); await b.fill('#note', ''); await b.waitForTimeout(700); await b.context().setOffline(false);
  await b.evaluate(() => dispatchEvent(new Event('online'))); await b.waitForTimeout(1500);
  await a.reload(); await a.waitForTimeout(1500); assert.equal(await a.locator('.card').count(), 1); await a.goto(url); await a.waitForSelector('#detail[open]'); assert.equal(await a.inputValue('#note'), ''); step('Offline gelöscht, überall weg');

  const g = await device(); await g.goto(url); await g.waitForSelector('#detail[open] #dots'); assert.equal(await g.innerText('#detail h2'), talk.title); step('Link öffnet sich auch ohne Konto beim ersten Start');
  // Langer Name der Assembly darf nichts sprengen
  const sons = feed.raw.schedule.events.find((e) => /^(Quantum Computing|Elefant)$/.test(e.room?.name)), parent = feed.raw.schedule.conference.rooms.find((r) => r.guid === sons.room.guid).parent;
  assert.ok(parent.guid);
  await g.route('**/api/schedule', async (r) => { const res = await r.fetch(), j = await res.json(); j.events.find((e) => e.id === sons.guid).nav = { slug: 'x', title: 'Science on Stage – Quantum Computing in STEM Education' }; await r.fulfill({ json: j }); });
  await g.goto(`${HOME}#/talk/${sons.guid}`); await g.reload(); await g.waitForSelector('#map[title^="Karte: Science"]'); await g.waitForTimeout(300); await g.screenshot({ path: `${SHOTS}/n5-lang.png` });
  assert.ok(await g.evaluate(() => { const s = document.querySelector('#detail .scroll'); return s.scrollWidth <= s.clientWidth; }));
  assert.deepEqual(errors, []);
} finally { await browser.close(); srv.kill(); feed.close(); }
