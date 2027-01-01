import { createServer } from 'node:http';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createSemantic, groupEvents, series } from '../server/semantic.js';
import { createApp } from '../server/index.js';
import { recommend, similar } from '../public/semantik.js';

const NOW = Date.parse('2026-12-28T12:00:00Z'), H = 3600e3;
const TOPICS = ['löten', 'katzen', 'zug', 'krypto'];
const ev = (id, title, topic, start = NOW + H, extra = '') => ({ id, title, start, end: start + H, abstract: `${topic} `.repeat(15) + extra, desc: {} });
/** Ersatz für das Modell: zählt nur die Themenwörter. */
const embed = async (_kind, text) => Float32Array.from([...TOPICS.map((t) => text.split(t).length - 1), 0.5]);
const make = (t, o = { embed }) => { const s = createSemantic(mkdtempSync(join(tmpdir(), 'sem-')), o); t.after(() => s.close()); return s; };
const events = [ev('a1', 'Löten Tour 1', 'löten', NOW - 2 * H), ev('a2', 'Löten Tour 2', 'löten', NOW + 5 * H), ev('b', 'Platinen', 'löten', NOW + H, 'zug '.repeat(9)), ev('c', 'Miau', 'katzen'), ev('d', 'Kater', 'katzen', NOW - 3 * H, 'krypto '.repeat(9)), ev('e', 'Schiene', 'zug'), ev('f', 'Schlüssel', 'krypto'), ev('g', 'Opening Ceremony', 'löten'), { ...ev('h', 'Löten kurz', ''), abstract: '' }];

test('Reihen werden zusammengefasst, Titel aus Ziffern bleiben erhalten', () => {
  assert.equal(series('Löten (Day 1)'), series('Löten (Day 2)'));
  assert.equal(series('Azubi Tag (1 von 2)'), series('Azubi Tag (2 von 2)'));
  assert.equal(series('1337'), '1337');
  assert.deepEqual(groupEvents(events)[0].ids, ['a1', 'a2']);
});

test('Nachbarn, Empfehlungen und Suche', async (t) => {
  const s = make(t); await s.update(events);
  const near = JSON.parse(s.near()), byId = new Map(events.map((e) => [e.id, e]));
  assert.deepEqual(similar(near, 'b', byId, { now: NOW }).map((e) => e.id), ['a2']); // nur der kommende Termin, weder Eröffnung noch Termine ohne Text
  assert.deepEqual(similar(near, 'c', byId, { now: NOW }), []);
  assert.deepEqual(similar(near, 'c', byId, { now: NOW, video: (id) => id === 'd' }).map((e) => e.id), ['d']);
  assert.deepEqual(recommend(near, ['b', 'c'], byId, { now: NOW }), ['a2']);
  assert.deepEqual(recommend(near, ['a1', 'b'], byId, { now: NOW }), []); // Reihe schon gemerkt
  assert.deepEqual(recommend(near, ['g'], byId, { now: NOW }), []); // die Eröffnung sagt nichts aus
  const seen = (ids) => byId.get(ids.find((id) => ['a1', 'd'].includes(id))); // nach dem Congress: nur, was es als Video gibt
  assert.deepEqual(recommend(near, ['b', 'c'], byId, { now: NOW + 99 * H }), []);
  assert.deepEqual(recommend(near, ['b', 'c'], byId, { now: NOW + 99 * H, pick: seen }).sort(), ['a1', 'd']);
  assert.deepEqual(recommend(null, ['b'], byId), []); assert.deepEqual(similar(near, 'unbekannt', byId), []);
  assert.deepEqual((await s.search('katzen')).map(([ids]) => ids[0]).sort(), ['c', 'd']);
});

test('Fast Gleiches gilt als dieselbe Veranstaltung', () => {
  const e = ['alt', 'tour', 'x', 'y', 'z'].map((id) => ({ id, start: NOW + H, end: NOW + 2 * H })), byId = new Map(e.map((x) => [x.id, x]));
  // alt = tour auf Deutsch, x = y in zwei Fassungen
  const data = { groups: e.map((x) => [x.id]), formal: [], near: [[1, 95, 2, 60, 3, 60, 4, 50], [0, 95, 2, 60, 3, 60, 4, 50], [3, 95, 0, 60, 1, 60], [2, 95, 0, 60, 1, 60], [0, 50, 1, 50]] };
  assert.deepEqual(recommend(data, ['alt'], byId, { now: NOW }), ['x', 'z']);
  assert.deepEqual(recommend(data, ['alt', 'tour'], byId, { now: NOW }), ['x', 'z']);
});

test('Rechnet nur Neues und übersteht einen Ausfall des Modells', async (t) => {
  let calls = 0, down = false;
  const s = make(t, { embed: (...a) => { if (down) throw new Error('weg'); calls++; return embed(...a); } });
  await s.update(events); const first = calls;
  await s.update(events); assert.equal(calls, first);
  const more = [...events, ev('n', 'Neu', 'zug')], before = s.near(), log = console.error;
  down = true; console.error = () => {};
  await s.update(more); console.error = log; assert.equal(s.near(), before); await assert.rejects(s.search('zug'));
  down = false; await s.update(more); assert.equal(calls, first + 1); assert.notEqual(s.near(), before);
});

test('Schnittstelle: mit und ohne Modell', async (t) => {
  for (const on of [true, false]) {
    const semantic = on ? make(t) : null; await semantic?.update(events);
    const app = createApp({ dir: mkdtempSync(join(tmpdir(), 'fp-')), semantic });
    await new Promise((ok) => app.server.listen(0, ok)); t.after(() => { app.server.closeAllConnections(); app.server.close(); app.db.close(); });
    const base = `http://localhost:${app.server.address().port}`, ask = (q) => fetch(`${base}/api/passend`, { method: 'POST', body: JSON.stringify({ q }) });
    assert.equal((await (await fetch(`${base}/api/aehnlich`)).json()).groups.length > 0, on);
    assert.equal((await (await ask('katzen')).json()).hits.length, on ? 2 : 0);
    for (const bad of ['', 'x', 5, 'x'.repeat(201)]) assert.equal((await ask(bad)).status, 400);
  }
});

test('Modellwechsel: alte Vektoren verfallen, danach wird neu gerechnet', async (t) => {
  let id = 'a@1', asked = 0;
  const srv = createServer(async (req, res) => { for await (const _ of req); asked++; res.setHeader('X-Modell', id); res.end(Buffer.from(new Float32Array([1, asked % 7, 2]).buffer)); });
  await new Promise((ok) => srv.listen(0, ok)); t.after(() => { srv.close(); srv.closeAllConnections(); });
  const s = make(t, { url: `http://localhost:${srv.address().port}/` });
  const events = ['Funk', 'Kochen', 'Schlösser'].map((title, i) => ({ id: `e${i}`, title, abstract: `${title} `.repeat(30) }));
  await s.update(events); const first = asked;
  await s.update(events); assert.equal(asked, first, 'gleiches Modell: alles bekannt');
  id = 'b@1';
  await assert.rejects(s.search('Funk'), /neues Modell/);
  await assert.rejects(s.search('Funk'), /nicht bereit/);
  const before = asked; await s.update(events);
  assert.equal(asked - before, first, 'alles neu berechnet');
  await s.search('Funk');
});
