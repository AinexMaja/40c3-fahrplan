// Ungünstige Momente: verlorene Antworten, Abgleich während des Schlüsselwechsels, zwei Tabs, übergroße Notizen.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright';
import { ROOT, SHOTS, startFeed, startServer } from './helpers.mjs';

const feed = await startFeed(), { env, kill } = await startServer(feed), browser = await chromium.launch(), errs = [];
const HOME = 'http://localhost:4000/', step = (m) => console.log('ok:', m), sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const invite = execFileSync('node', ['server/admin.js', 'einladung'], { cwd: ROOT, env }).toString().trim();
const open = async (c, url = HOME) => { const p = await c.newPage(); p.setDefaultTimeout(10000); p.on('pageerror', (e) => errs.push(e.message)); await p.goto(url); return p; };
const context = () => browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'de-DE', serviceWorkers: 'block' });
async function person(name) {
  const c = await context(), p = await open(c, invite); await p.fill('input[name=name]', name); await p.click('form[data-form=register] button'); await p.waitForSelector('#modal p.code');
  const code = await p.innerText('#modal p.code'); await p.click('#modal [data-act=modal-close]'); return { c, p, code };
}
/** Das Modul der laufenden Seite: derselbe Zustand, den die App benutzt. */
const inApp = (p, fn, arg) => p.evaluate(`import('/store.js').then((m) => (${fn})(m, ${JSON.stringify(arg ?? null)}))`);
const startRotate = async (p) => { await p.goto(`${HOME}#/konto`); await p.click('[data-act=rotate]'); await p.click('[data-act=modal-ok]'); };
const settled = (p) => inApp(p, (m) => ({ secret: m.S.account?.secret, pending: m.S.pending, revoked: m.S.revoked }));
const ids = feed.raw.schedule.events.slice(0, 8).map((e) => e.guid);

try {
  // Schlüsselwechsel: Der Server hat ihn übernommen, die Antwort ist ein Fehler vom Proxy oder unlesbar
  for (const [name, answer] of [['anna', { status: 502, body: 'Bad Gateway' }], ['bert', { status: 200, body: '{"na' }], ['cleo', null]]) {
    const { c, p, code } = await person(name);
    await p.route('**/api/rotate', async (r) => { await r.fetch(); await (answer ? r.fulfill(answer) : r.abort()); });
    await startRotate(p); await p.waitForSelector('#modal p.code');
    const neu = await p.innerText('#modal p.code'); assert.notEqual(neu, code);
    const s = await settled(p); assert.deepEqual([s.secret, s.pending, s.revoked], [neu, null, false]);
    const other = await open(await context(), `${HOME}#verbinden=${neu}`); await other.waitForSelector('#modal .owner'); assert.equal(await other.innerText('#modal .owner'), name);
    await other.context().close(); await c.close();
  }
  step('Schlüsselwechsel mit verlorener Antwort: Konto bleibt erreichbar');

  { // Nichts kam an, und danach ist das Netz ganz weg: alter Code bleibt, der neue wird aufgehoben
    const { c, p, code } = await person('dora');
    await p.route('**/api/rotate', async (r) => { await r.fetch(); await p.route('**/api/sync', (x) => x.abort()); await r.abort(); });
    await startRotate(p); await p.waitForSelector('#toast.on'); let s = await settled(p); assert.equal(s.secret, code); assert.ok(s.pending);
    await p.unroute('**/api/sync'); await p.reload(); await p.waitForFunction(() => document.body.innerText.includes('Hallo, dora'));
    await p.waitForFunction((old) => import('/store.js').then((m) => m.S.account.secret !== old && !m.S.pending), code);
    s = await settled(p); assert.equal(s.revoked, false); step('Schlüsselwechsel ohne Netz danach: holt sich den neuen Code später');

    await p.unroute('**/api/rotate'); await p.route('**/api/rotate', (r) => r.fulfill({ status: 409, contentType: 'application/json', body: '{"error":"Gerade hat ein anderes Gerät synchronisiert. Bitte noch einmal versuchen."}' }));
    const before = (await settled(p)).secret; await startRotate(p); await p.waitForSelector('#toast.on:has-text("Gerade hat")');
    s = await settled(p); assert.deepEqual([s.secret, s.pending, s.revoked], [before, null, false]); await c.close(); step('Vom Server abgelehnt: alter Code gilt weiter');
  }

  { // Abgleich und Freundesaktionen, während der Wechsel läuft
    const { c, p } = await person('emil');
    await p.route('**/api/rotate', async (r) => { const res = await r.fetch(); await sleep(1200); await r.fulfill({ response: res }); });
    await startRotate(p); await sleep(400);
    await inApp(p, async (m, id) => { await m.setFav(id, 'private'); m.sync(); m.sync(); await m.call('/api/people', { q: 'an' }); }, ids[0]);
    await p.waitForSelector('#modal p.code'); await sleep(500);
    const s = await settled(p); assert.deepEqual([s.pending, s.revoked], [null, false]); assert.equal(s.secret, await p.innerText('#modal p.code'));
    const other = await open(await context(), `${HOME}#verbinden=${s.secret}`); await other.click('[data-act=modal-ok]'); await other.waitForSelector('text=Hallo, emil');
    assert.equal(await inApp(other, (m, id) => m.favOf(id), ids[0]), 'private'); await other.context().close(); await c.close(); step('Abgleich während des Schlüsselwechsels meldet das Gerät nicht ab');
  }

  { // Verbinden-Link, während ein anderes Fenster offen ist
    const { c, p: a, code } = await person('fritz'), c2 = await context(), b = await open(c2); await b.waitForSelector('.tile');
    await b.evaluate(() => { const d = document.querySelector('#modal'); d.innerHTML = '<p>Anderes Fenster</p>'; d.onclose = () => { d.onclose = null; window.alt = (window.alt || 0) + 1; }; d.showModal(); });
    await b.evaluate((x) => { location.hash = `#verbinden=${x}`; }, code); await b.waitForSelector('#modal .owner'); await sleep(200);
    assert.equal(await b.evaluate(() => window.alt), 1); await b.click('[data-act=modal-ok]'); await b.waitForSelector('text=Hallo, fritz'); step('Rückfrage wirkt auch, wenn schon ein Fenster offen war');

    // Zwei Tabs: Notiz und private Favoriten gehen nicht verloren
    const a2 = await open(c, HOME); await a2.waitForSelector('.tile');
    await inApp(a, (m, id) => { m.setNote(id, 'erste Worte und die letzten Worte'); }, ids[1]); // noch nicht gespeichert
    await inApp(a2, (m, id) => m.setFav(id, 'public'), ids[2]); await sleep(900);
    for (const p of [a, a2]) { assert.equal(await inApp(p, (m, id) => m.noteOf(id), ids[1]), 'erste Worte und die letzten Worte'); assert.equal(await inApp(p, (m, id) => m.favOf(id), ids[2]), 'public'); }
    await inApp(a, (m) => m.sync());
    let wait; const gate = new Promise((ok) => { wait = ok; });
    await a.route('**/api/sync', async (r) => { await gate; await r.continue(); }); // Tab 1 lädt gerade hoch …
    await inApp(a, (m, id) => m.setFav(id, 'private'), ids[3]); await a.evaluate(() => { import('/store.js').then((m) => { window.fertig = m.sync(); }); }); await sleep(300);
    await inApp(a2, (m, id) => m.setFav(id, 'private'), ids[4]); await sleep(300); wait(); // … da merkt Tab 2 etwas Privates
    await a.evaluate(() => window.fertig); await a.close(); await a2.close(); await inApp(b, (m) => m.sync());
    assert.deepEqual(await inApp(b, (m, x) => x.map(m.favOf), ids.slice(2, 5)), ['public', 'private', 'private']); step('Zwei Tabs verlieren nichts');

    // Öffentlich gemerkt und gleich auf privat gestellt: darf aus keinem Tab beim Server landen
    const sent = [], t1 = await open(c), t2 = await open(c); for (const p of [t1, t2]) { await p.waitForSelector('.tile'); p.on('request', (r) => { if (r.url().endsWith('/api/sync')) sent.push(r.postData()); }); }
    await inApp(t1, (m, id) => m.setFav(id, 'public'), ids[5]); await sleep(200); await inApp(t2, (m, id) => m.setFav(id, 'private'), ids[5]); await sleep(300);
    for (const p of [t1, t2]) { await inApp(p, (m) => m.sync()); assert.equal(await inApp(p, (m, id) => m.favOf(id), ids[5]), 'private'); }
    assert.ok(sent.length >= 2); assert.ok(!sent.some((x) => x.includes(ids[5]))); step('Privates bleibt auch mit zwei Tabs privat');

    // Abmelden in einem Tab räumt den anderen mit auf
    await inApp(t1, (m) => m.forget()); await sleep(300); assert.deepEqual(await inApp(t2, (m) => [m.S.account, m.S.pub, m.S.priv]), [null, {}, {}]); step('Abmelden gilt für alle Tabs'); await c.close(); await c2.close();
  }

  { // Viele lange Notizen: erst über der alten Grenze, dann über der neuen
    const { c, p, code } = await person('gerda'), c2 = await context(), b = await open(c2, `${HOME}#verbinden=${code}`); await b.click('[data-act=modal-ok]'); await b.waitForSelector('text=Hallo, gerda');
    const all = feed.raw.schedule.events.map((e) => e.guid);
    const write = (n) => inApp(p, async (m, list) => { for (const id of list) m.setNote(id, 'ü'.repeat(4000)); await m.saveNotes(); await m.sync(); return [m.status.syncError, m.status.tooBig]; }, all.slice(0, n));
    assert.deepEqual(await write(60), [null, false]); await inApp(b, (m) => m.sync()); assert.equal((await inApp(b, (m, id) => m.noteOf(id), all[59])).length, 4000); step('60 volle Notizen werden abgeglichen');
    await inApp(p, (m, id) => m.setFav(id, 'public'), all[200]); const [err, big] = await write(150); assert.ok(big); assert.match(err, /zu lang/);
    await inApp(b, (m) => m.sync()); assert.equal(await inApp(b, (m, id) => m.favOf(id), all[200]), 'public');
    await p.goto(`${HOME}#/konto`); await p.waitForSelector('.toobig'); await p.screenshot({ path: `${SHOTS}/r1-zu-lang.png` });
    await p.goto(`${HOME}#/talk/${all[0]}/notiz`); await p.waitForSelector('#notepage .toobig'); await p.screenshot({ path: `${SHOTS}/r2-notiz-zu-lang.png` });
    assert.deepEqual(await inApp(p, async (m, list) => { for (const id of list) m.setNote(id, ''); await m.saveNotes(); await m.sync(); return [m.status.syncError, m.status.tooBig]; }, all.slice(60, 150)), [null, false]);
    await p.waitForSelector('#notepage .toobig', { state: 'detached' }); await c.close(); await c2.close(); step('Zu viele Notizen: Favoriten laufen weiter, Hinweis erscheint und verschwindet wieder');
  }

  { // Registrierung, deren Antwort verloren ging, dann anderer Name
    const c = await context(), p = await open(c, invite); let first = true;
    await p.route('**/api/register', async (r) => { if (!first) return r.continue(); first = false; await r.fetch(); await r.abort(); });
    await p.fill('input[name=name]', 'hanna'); await p.click('form[data-form=register] button'); await p.waitForSelector('#toast.on');
    await p.fill('input[name=name]', 'hanna2'); await p.click('form[data-form=register] button'); await p.waitForSelector('#modal p.code'); await p.waitForSelector('#toast.on:has-text("Es heißt hanna.")');
    await p.screenshot({ path: `${SHOTS}/r3-schon-da.png` }); await c.close(); step('Registrierung nach verlorener Antwort mit anderem Namen');
  }

  { // Änderungen nur einmal, auch bei zwei Anfragen zugleich; schon Doppeltes räumt sich auf
    const c = await context(), p = await open(c); await p.waitForSelector('.tile'); await inApp(p, (m) => m.refresh());
    feed.raw.schedule.events[10].title = 'Ganz neuer Titel'; feed.raw.schedule.events[11].title = 'Noch ein neuer Titel';
    for (let i = 0; i < 60 && (await (await fetch(`${HOME}api/changes`)).json()).changes.length < 2; i++) await sleep(250);
    const seqs = () => inApp(p, (m) => m.S.changes.map((x) => x.seq));
    await inApp(p, (m) => Promise.all([m.refresh(), m.refresh(), m.refresh()])); assert.equal((await seqs()).length, 2);
    await inApp(p, (m) => { m.S.changes = [...m.S.changes, ...m.S.changes]; return m.save('changes'); }); await inApp(p, (m) => m.refresh()); assert.equal((await seqs()).length, 2); step('Änderungen stehen nur einmal da');

    // Server weg: Der frische CCC-Stand zählt nicht als Beweis für eine Verbindung
    await p.route('**/api/**', (r) => r.abort()); await inApp(p, (m) => { m.S.directAt = Date.now(); });
    let ccc = true; await p.route('https://fahrplan.events.ccc.de/**', (r) => (ccc ? r.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' } }) : r.abort()));
    const online = () => inApp(p, async (m) => { await m.refresh(); return m.status.online; }), tag = (state) => p.waitForSelector('.tag:has-text("Offline")', { state });
    assert.equal(await online(), true); ccc = false; assert.equal(await online(), false); await tag('visible'); // WLAN verbunden, aber ohne Internet
    await p.unroute('**/api/**'); assert.equal(await online(), true); await tag('detached'); step('Offline wird auch nach dem Notbetrieb erkannt');

    // Das Netz reißt ab, während noch eine Antwort unterwegs ist
    await p.route('**/api/schedule', async (r) => { const res = await r.fetch(); await sleep(800); await r.fulfill({ response: res }); });
    const late = inApp(p, (m) => m.refresh()); await sleep(300); await p.evaluate(() => dispatchEvent(new Event('offline'))); await late; await sleep(200); await tag('visible');
    await p.unroute('**/api/schedule'); await p.evaluate(() => dispatchEvent(new Event('online'))); await tag('detached'); await c.close(); step('Späte Antwort überdeckt „Offline“ nicht');
  }
  assert.deepEqual(errs, []);
} finally { await browser.close(); kill(); feed.close(); }
