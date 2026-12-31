// Art-Filter mit Mehrfachauswahl: einfacher Tipp wechselt eine Kategorie – von "alles ausgewählt" (Standard) hebt er sie ab;
// doppelter Tipp wählt nur sie – und hebt alles auf, wenn sie allein aktiv ist. Auch auf schmalen Bildschirmen.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { SHOTS, startFeed, startServer } from './helpers.mjs';
import { dayOf } from '../public/schedule.js';

const feed = await startFeed(), srv = await startServer(feed), browser = await chromium.launch();
try {
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage(); page.setDefaultTimeout(8000);
  await page.goto('http://localhost:4000/#/plan'); await page.waitForSelector('.tile');
  await page.click('[aria-label="Suche und Filter"]'); await page.waitForSelector('.legend button');
  const shown = async () => page.$$eval('.tile h3 a', (as) => as.map((a) => a.getAttribute('href')).sort());
  const pressed = async () => page.$$eval('.legend button[aria-pressed="true"]', (bs) => bs.map((b) => b.dataset.v).sort());
  const click = async (v) => { await page.waitForTimeout(350); await page.click(`[data-act=track][data-v="${v}"]`); };
  const dbl = async (v) => { await page.waitForTimeout(350); await page.dblclick(`[data-act=track][data-v="${v}"]`); };

  // Tag mit den meisten Terminen wählen, zwei Kategorien mit Terminen an diesem Tag
  const events = feed.raw.schedule.events;
  const byDay = {}; for (const e of events) { const d = dayOf(Date.parse(e.start)); byDay[d] = (byDay[d] || 0) + 1; }
  const day = Object.entries(byDay).sort((a, b) => b[1] - a[1])[0][0];
  const count = (k) => events.filter((e) => dayOf(Date.parse(e.start)) === day && (e.track?.slug || 'sos') === k).length;
  const keys = await page.$$eval('.legend button', (bs) => bs.map((b) => b.dataset.v));
  const [a, b] = keys.filter((k) => count(k) > 0);
  assert.ok(a && b && a !== b, 'Kategorien mit Terminen gefunden');
  await page.click(`[data-act=day][data-day="${day}"]`); await page.waitForSelector('.tile');

  const base = await shown(); assert.ok(base.length > 0);
  await click(a); // Standardmäßig alles ausgewählt: Tipp hebt Kategorie a aus
  assert.deepEqual(await pressed(), keys.filter((k) => k !== a).sort());
  const ohneA = await shown();
  assert.equal(ohneA.length, base.length - count(a), 'abgewählte Kategorie fehlt');
  assert.ok(ohneA.every((h) => base.includes(h)), 'Filter liefert eine Teilmenge');
  await click(a); // erneut: wieder an, zurück zum Standard
  assert.deepEqual(await pressed(), []); assert.deepEqual(await shown(), base);
  await dbl(a); // doppelter Tipp wählt nur diese
  assert.deepEqual(await pressed(), [a]);
  const onlyA = await shown(); assert.ok(onlyA.length > 0 && onlyA.length < base.length);
  assert.ok(onlyA.every((h) => base.includes(h)), 'Filter liefert eine Teilmenge');
  await click(b); // zweite Kategorie dazu
  assert.deepEqual(await pressed(), [a, b].sort());
  const both = await shown();
  await page.screenshot({ path: `${SHOTS}/filtern-mehrfach.png` });
  await click(a); // wieder abwählen
  assert.deepEqual(await pressed(), [b]);
  const onlyB = await shown();
  assert.deepEqual(both, [...new Set([...onlyA, ...onlyB])].sort()); // Vereinigung zweier Kategorien
  assert.equal(both.length, onlyA.length + onlyB.length, 'Kategorien sind disjunkt');
  await dbl(b); // doppelter Tipp auf die allein aktive Kategorie hebt alles auf
  assert.deepEqual(await pressed(), []); assert.deepEqual(await shown(), base);
  await click(a); await click(b); // von Standard aus: zwei Kategorien abgewählt
  assert.deepEqual(await pressed(), keys.filter((k) => k !== a && k !== b).sort());
  await dbl(a); // doppelter Tipp bei mehreren ausgewählten wählt nur diese
  assert.deepEqual(await pressed(), [a]); assert.deepEqual(await shown(), onlyA);
  await dbl(a); // …und hebt sie wieder auf
  assert.deepEqual(await pressed(), []); assert.deepEqual(await shown(), base);
  await click(a); await click(a); // zwei einfache Tipps: aus und wieder an (zurück zum Standard)
  assert.deepEqual(await pressed(), []); assert.deepEqual(await shown(), base);
  await page.waitForTimeout(350); await page.focus(`[data-act=track][data-v="${a}"]`); // Doppeltipp-Sperre überstehen, dann Tastenbedienung: Space schaltet
  await page.keyboard.press('Space');
  assert.deepEqual(await pressed(), keys.filter((k) => k !== a).sort());
  await page.waitForTimeout(350); await page.focus(`[data-act=track][data-v="${a}"]`);
  await page.keyboard.press('Space');
  assert.deepEqual(await pressed(), []);
  console.log('Filtern: ok');
} finally { await browser.close(); srv.kill(); feed.close(); }