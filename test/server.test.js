import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { createApp } from '../server/index.js';
import { backup } from '../server/backup.js';
import { findFavorites, readImportInput } from '../public/import.js';
import { finder, places } from '../server/c3nav.js';
import { markdown } from '../public/markdown.js';
import { renderNote, toggleTodo } from '../public/notes.js';
import { VERSION } from '../public/version.js';
import { mergeTabs } from '../public/merge.js';
import { newInvite } from '../server/db.js';
import { describe, drawable, fit, whenText } from '../server/vorschau.js';
import { byViews, normalizeVideos, sources } from '../public/videos.js';
import { collapse, dayOf, isTextOnly, normalize, reconcile, recordings } from '../public/schedule.js';

const T0 = Date.parse('2026-12-26T12:00:00Z');
const uid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ev = (n, o = {}) => ({ guid: uid(n), title: `Talk ${n}`, start: '2026-12-27T12:00:00+01:00', end: '2026-12-27T13:00:00+01:00', type: 'TALK', languages: ['de'], abstract: '', description: null, participants: [], links: [], room: { name: 'access', guid: 'r' }, ...o });
const feed = (events) => ({ schedule: { conference: { rooms: [{ guid: 'r', name: 'access', type: 'LECTURE_HALL' }], tracks: [] }, events } });
const many = (n) => Array.from({ length: n }, (_, i) => ev(i + 1));

async function setup(t) {
  const app = createApp({ dir: mkdtempSync(join(tmpdir(), 'fp-')) });
  await new Promise((r) => app.server.listen(0, r));
  t.after(() => { app.server.closeAllConnections(); app.server.close(); app.db.close(); });
  const base = `http://localhost:${app.server.address().port}`;
  const post = async (path, token, body) => {
    const r = await fetch(base + path, { method: body ? 'POST' : 'GET', body: body && JSON.stringify(body), headers: { Authorization: `Bearer ${token}` } });
    return { status: r.status, ...(await r.json()) };
  };
  const invite = newInvite(app.db);
  const join_ = async (name) => { const token = randomBytes(32).toString('base64url'); const r = await post('/api/register', '', { invite, name, token }); assert.equal(r.status, 200); return token; };
  return { ...app, base, post, join: join_, invite };
}

test('Änderungen: neu, geändert, gestrichen, Massen-Schutz', async (t) => {
  const { feed: f, base } = await setup(t);
  f.ingest(feed(many(30)), T0);
  const log = async () => (await (await fetch(`${base}/api/changes`)).json()).changes;
  assert.equal((await log()).length, 0);
  const next = many(30); next[0].start = '2026-12-27T14:00:00+01:00'; next.pop(); next.push(ev(99));
  f.ingest(feed(next), T0 + 1);
  assert.deepEqual((await log()).map((c) => c.kind).sort(), ['cancelled', 'changed', 'new']);
  // Halber Fahrplan weg → erst zurückhalten, nach 45 Minuten glauben
  f.ingest(feed(next.slice(0, 10)), T0 + 2);
  assert.equal((await log()).length, 3);
  assert.equal((await (await fetch(`${base}/api/schedule`)).json()).events.length, 30);
  f.ingest(feed(next), T0 + 3); // wieder da: keine Meldung
  assert.equal((await log()).length, 3);
  f.ingest(feed(next.slice(0, 10)), T0 + 4);
  f.ingest(feed(next.slice(0, 10)), T0 + 4 + 46 * 60e3);
  assert.equal((await log()).length, 23);
});

test('Kongresstag wechselt wie beim CCC um 6 Uhr', () => {
  assert.equal(dayOf(Date.parse('2026-12-28T00:15:00+01:00')), '2026-12-27');
  assert.equal(dayOf(Date.parse('2026-12-28T05:59:00+01:00')), '2026-12-27');
  assert.equal(dayOf(Date.parse('2026-12-28T06:00:00+01:00')), '2026-12-28');
});

test('collapse fasst zusammen', () => {
  const n = (e) => ({ tracks: {}, events: e });
  const e = (room) => ({ id: 'x', title: 'X', start: T0 + 1e7, end: T0 + 2e7, room, people: [], abstract: '', desc: {} });
  const step = (a, b) => reconcile(n(a), n(b), {}, T0).changes;
  const c1 = step([e('A')], [e('B')]), c2 = step([e('B')], [e('C')]), back = step([e('B')], [e('A')]);
  assert.deepEqual(collapse([...c1, ...c2])[0].fields, { room: ['A', 'C'] });
  assert.equal(collapse([...c1, ...back]).length, 0);
  assert.equal(collapse([...step([], [e('A')]), ...step([e('A')], [])]).length, 0);
  assert.equal(collapse([...step([e('A')], []), ...step([], [e('A')])]).length, 0);
  assert.equal(collapse([...step([], [e('A')]), ...c1])[0].kind, 'new');
  const again = collapse([...step([], [e('A')]), ...step([e('A')], []), ...step([], [e('B')])]); // neu, gestrichen, wieder da
  assert.equal(again.length, 1); assert.equal(again[0].kind, 'new'); assert.equal(again[0].fields, undefined); assert.equal(again[0].room, 'B');
});

test('Registrierung nur mit Einladung, Namen eindeutig', async (t) => {
  const { post, join, invite, db } = await setup(t);
  const token = randomBytes(32).toString('base64url');
  assert.equal((await post('/api/register', '', { invite: 'x', name: 'anna', token })).status, 403);
  await join('Anna');
  assert.equal((await post('/api/register', '', { invite, name: 'ANNA', token })).status, 409);
  assert.equal((await post('/api/register', '', { invite, name: '<b>', token })).status, 400);
  db.setKv('invite', null);
  assert.equal((await post('/api/register', '', { invite: null, name: 'bo', token })).status, 403);
  assert.equal((await post('/api/sync', token, {})).status, 401);
});

test('Registrierung: Fehlversuche sperren niemanden aus, ein verlorener erster Versuch lässt sich wiederholen', async (t) => {
  const { post, join, invite } = await setup(t), token = randomBytes(32).toString('base64url');
  for (let i = 0; i < 70; i++) assert.equal((await post('/api/register', '', {})).status, 403);
  await join('bo');
  for (let i = 0; i < 70; i++) assert.equal((await post('/api/register', '', { invite, name: 'bo', token })).status, 409);
  assert.equal((await post('/api/register', '', { invite, name: 'anna', token })).name, 'anna');
  const again = await post('/api/register', '', { invite, name: 'anna2', token }); // Antwort kam nie an, neuer Name
  assert.equal(again.status, 200); assert.equal(again.name, 'anna');
  for (let i = 0; i < 58; i++) await join(`gast${i}`);
  assert.equal((await post('/api/register', '', { invite, name: 'zuviel', token: randomBytes(32).toString('base64url') })).status, 429);
});

test('Freundschaft nur mit Zustimmung; Ablehnen und Blockieren bleiben unbemerkt', async (t) => {
  const { post, join } = await setup(t);
  const a = await join('anna'), b = await join('bo'), c = await join('cem');
  await post('/api/sync', a, { favs: [[uid(1), 1, 5], [uid(2), 0, 5]] });
  const act = (tok, action, name) => post('/api/friends', tok, { action, name });
  let r = await act(b, 'request', 'Anna');
  assert.deepEqual([r.outgoing, r.friends], [['anna'], []]);
  r = await act(a, 'decline', 'bo');
  assert.deepEqual([r.incoming, r.friends], [[], []]);
  r = await act(b, 'request', 'anna');
  assert.deepEqual([r.outgoing, r.friends], [['anna'], []]);
  assert.equal((await act(b, 'accept', 'anna')).status, 404); // nicht selbst annehmen
  r = await act(a, 'request', 'bo'); // überlegt es sich anders
  assert.equal(r.friends[0].name, 'bo');
  assert.deepEqual((await post('/api/sync', b, {})).friends, [{ name: 'anna', favs: [uid(1)] }]);
  r = await act(a, 'block', 'bo');
  assert.deepEqual([r.friends, r.blocked], [[], ['bo']]);
  r = await act(b, 'request', 'anna');
  assert.deepEqual([r.status, r.outgoing, r.friends], [200, ['anna'], []]);
  assert.deepEqual((await post('/api/sync', a, {})).incoming, []);
  assert.equal((await post('/api/sync', c, {})).friends.length, 0);
});

test('Sync: jüngste Änderung gewinnt, private Daten mit Konfliktschutz', async (t) => {
  const { post, join } = await setup(t);
  const a = await join('anna');
  await post('/api/sync', a, { favs: [[uid(1), 1, 10]] });
  assert.deepEqual((await post('/api/sync', a, { favs: [[uid(1), 0, 9]] })).favs, [[uid(1), 1, 10]]);
  assert.equal((await post('/api/sync', a, { priv: 'AAAA', privBase: 0 })).conflict, false);
  const r = await post('/api/sync', a, { priv: 'BBBB', privBase: 0 });
  assert.deepEqual([r.conflict, r.priv], [true, 'AAAA']);
  const next = randomBytes(32).toString('base64url');
  assert.equal((await post('/api/rotate', a, { token: next, priv: 'CCCC', privBase: 1 })).status, 200);
  assert.equal((await post('/api/sync', a, {})).status, 401);
  assert.equal((await post('/api/sync', next, {})).priv, 'CCCC');
});

test('Admin: nur Admins, Entfernen meldet ab und löscht alles', async (t) => {
  const { post, join, db } = await setup(t);
  const a = await join('anna'), b = await join('bo');
  assert.equal((await post('/api/admin', b)).status, 403);
  db.exec("UPDATE users SET admin = 1 WHERE key = 'anna'");
  await post('/api/friends', a, { action: 'request', name: 'bo' }); await post('/api/friends', b, { action: 'accept', name: 'anna' });
  const before = await post('/api/admin', a), bo = before.users.find((u) => u.name === 'bo');
  assert.deepEqual(Object.keys(bo).sort(), ['admin', 'created', 'id', 'name', 'seen']);
  assert.equal((await post('/api/admin/kick', b, { id: 1 })).status, 403);
  const after = await post('/api/admin/kick', a, { id: bo.id, renewInvite: true });
  assert.equal(after.users.length, 1); assert.notEqual(after.invite, before.invite);
  assert.equal((await post('/api/sync', b, {})).status, 401);
  assert.equal((await post('/api/sync', a, {})).friends.length, 0);
});

test('Registrierung öffnen: nur Admins, danach ohne Einladung', async (t) => {
  const { post, join, db } = await setup(t), a = await join('anna'), b = await join('bo');
  const neu = (name) => post('/api/register', '', { name, token: randomBytes(32).toString('base64url') });
  db.exec("UPDATE users SET admin = 1 WHERE key = 'anna'");
  assert.equal((await post('/api/admin/open', b, { open: true })).status, 403); assert.equal((await neu('cem')).status, 403);
  assert.equal((await post('/api/admin/open', a, { open: 'ja' })).status, 400);
  assert.equal((await post('/api/changes', '')).open, false);
  assert.equal((await post('/api/admin/open', a, { open: true })).open, true); assert.equal((await post('/api/changes', '')).open, true);
  assert.equal((await neu('cem')).status, 200); assert.equal((await neu('CEM')).status, 409);
  assert.equal((await post('/api/admin/open', a, { open: false })).open, false); assert.equal((await neu('dora')).status, 403);
});

test('Statische Dateien: nichts außerhalb von public', async (t) => {
  const { base } = await setup(t);
  assert.equal((await fetch(`${base}/`)).status, 200);
  assert.match(await (await fetch(`${base}/sw.js`)).text(), /"\/app\.js"/);
  for (const p of ['/../package.json', '/%2e%2e/package.json', '/server/db.js']) assert.equal((await fetch(base + p)).status, 404);
});

test('Aufzeichnung: Talk-Angabe schlägt Raum-Regel, Änderung wird gemeldet', () => {
  const v1 = (x) => recordings({ schedule: { conference: { days: [{ rooms: { access: [{ guid: uid(1), do_not_record: x }, { guid: uid(2), do_not_record: null }] } }] } } });
  const raw = feed(many(2)); raw.schedule.conference.rooms[0].features = { recording: 'RECORD_BY_DEFAULT' };
  const yes = normalize(raw, v1(false)), no = normalize(raw, v1(true));
  assert.deepEqual([yes, no].map((s) => s.events.map((e) => e.rec)), [[1, null], [0, null]]);
  raw.schedule.conference.rooms[0].features.recording = 'RECORDING_NOT_POSSIBLE';
  assert.deepEqual(normalize(raw).events.map((e) => e.rec), [0, 0]);
  const [c] = reconcile(yes, no, {}, T0).changes;
  assert.deepEqual(c.fields, { rec: [1, 0] }); assert.equal(isTextOnly(c), false);
  const old = { ...yes, events: yes.events.map(({ rec, ...e }) => e) }; // Stand vor dem Update
  assert.equal(reconcile(old, no, {}, T0).changes.length, 0);
  assert.throws(() => recordings({}));
});

test('Personensuche: Vorschläge nur für Angemeldete, ohne sich selbst', async (t) => {
  const { post, join } = await setup(t);
  const a = await join('Anna'); await join('Hanna'); await join('bo');
  assert.equal((await post('/api/people', '', { q: 'a' })).status, 401);
  assert.deepEqual((await post('/api/people', a, { q: 'AN' })).names, ['Hanna']);
  assert.deepEqual((await post('/api/people', a, { q: 'b' })).names, ['bo']);
  assert.deepEqual((await post('/api/people', a, { q: '%' })).names, []);
  assert.deepEqual((await post('/api/people', a, { q: ' ' })).names, []);
});

test('Import aus EventFahrplan: JSON, Text und Titel', () => {
  const hub = 'https://events.ccc.de/congress/2026/hub/event/', at = (h) => Date.parse(`2026-12-27T${h}:00+01:00`);
  const events = [[1, 'Eins', 'a-1', '12:00'], [2, 'Zwei & Drei', 'b-2', '13:00'], [3, 'Doppelt', 'c-3', '14:00'], [4, 'Doppelt', 'd-4', '15:00']]
    .map(([n, title, slug, h]) => ({ id: uid(n), title, url: `${hub}${slug}/`, start: at(h) }));
  const json = JSON.stringify({ lectures: [
    { lecture_id: uid(1).toUpperCase(), title: 'x' }, { lecture_id: 'alt', title: 'x', url: `${hub}b-2/` },
    { lecture_id: 'alt', title: 'Doppelt', starts_at: '2026-12-27T14:00:00Z' }, { lecture_id: 'weg', title: 'Gibt es nicht' }] });
  assert.deepEqual(findFavorites(json, events), { ids: [uid(1), uid(2), uid(4)], unknown: ['Gibt es nicht'] });
  const many_ = `Eins\nSonntag, 27. Dezember 2026, 12:00 GMT+01:00, access\n\n${hub}a-1/\n\n---\n\nZwei & Drei\nSonntag, 27. Dezember 2026, 13:00 GMT+01:00, fork\n\n---\n\nDoppelt\nSonntag, 27. Dezember 2026, 14:00 GMT+01:00`;
  assert.deepEqual(findFavorites(many_, events), { ids: [uid(1), uid(2)], unknown: ['Doppelt'] });
  assert.deepEqual(findFavorites(many_.replaceAll('\n', '\r\n'), events), findFavorites(many_, events));
  assert.deepEqual(findFavorites(`Zwei\n13:00\n\n${hub}b-2/\n📹 https://streaming.media.ccc.de/40c3/\n📼 https://media.ccc.de/c/40c3`, events).ids, [uid(2)]);
  for (const junk of ['', 'hallo', '{"lectures":[null,1]}', '[1]', 'null']) assert.deepEqual(findFavorites(junk, events), { ids: [], unknown: [] });
});

test('Import input validates bytes and text for both files and pasted content', async () => {
  const text = '{"lectures":[]}';
  const file = (data) => new File([data], 'export.json', { type: 'application/json' });
  assert.equal(await readImportInput({ text }), text);
  assert.equal(await readImportInput({ file: file('\uFEFF' + text) }), text);
  await assert.rejects(readImportInput({ text, file: file(text) }), /oder/);
  await assert.rejects(readImportInput({ file: file(new Uint8Array([0xff])) }), /UTF-8/);
  for (const value of ['\0', '\n\t']) {
    await assert.rejects(readImportInput({ text: value }));
    await assert.rejects(readImportInput({ file: file(value) }));
  }
  const tooLarge = 'é'.repeat(3 * 1024 * 1024);
  await assert.rejects(readImportInput({ text: tooLarge }), /5 MiB/);
  await assert.rejects(readImportInput({ file: file(tooLarge) }), /5 MiB/);
});

test('Backup: vollständige, lesbare Kopie; nur die letzten sieben bleiben', async (t) => {
  const { db, join: register } = await setup(t); await register('anna');
  const dir = mkdtempSync(join(tmpdir(), 'fp-b-'));
  for (let d = 1; d <= 9; d++) backup(db, dir, new Date(`2026-12-0${d}T12:00:00Z`));
  const file = backup(db, dir, new Date('2026-12-09T18:00:00Z')); // zweites am selben Tag ersetzt das erste
  assert.deepEqual(readdirSync(join(dir, 'backups')), [3, 4, 5, 6, 7, 8, 9].map((d) => `fahrplan-2026-12-0${d}.db`));
  const copy = new DatabaseSync(file, { readOnly: true });
  assert.equal(copy.prepare('SELECT name FROM users').get().name, 'anna'); copy.close();
});

test('Videos: Liste einlesen, passende Dateien auswählen, fremde Adressen verwerfen', () => {
  const v = normalizeVideos({ events: [
    { guid: 'a', title: 'Alt', original_language: 'deu', release_date: '2026-12-27T00:00:00Z', view_count: 7, thumb_url: 'https://boese.example/x.jpg', frontend_link: 'javascript:alert(1)' },
    { guid: 'b', title: 'Neu', original_language: 'eng', release_date: '2026-12-28T00:00:00Z', length: 90, thumb_url: 'https://static.media.ccc.de/x.jpg' }, null] });
  assert.deepEqual(v.map((x) => [x.id, x.lang, x.thumb, x.link]), [['b', 'en', 'https://static.media.ccc.de/x.jpg', ''], ['a', 'de', '', '']]);
  assert.deepEqual([...v].sort(byViews).map((x) => [x.id, x.views]), [['a', 7], ['b', 0]]); assert.deepEqual([{ id: 1 }, { id: 2 }].sort(byViews).map((x) => x.id), [1, 2]);
  assert.throws(() => normalizeVideos({}));
  const rec = (mime_type, language, high_quality, file, host = 'cdn.media.ccc.de') => ({ mime_type, language, high_quality, size: 5, recording_url: `https://${host}/${file}` });
  const list = sources([rec('video/mp4', 'eng', true, 'en'), rec('video/mp4', 'deu', true, 'de'), rec('video/mp4', 'deu-eng', false, 'sd'), rec('video/webm', 'deu', true, 'webm'),
    rec('audio/mpeg', 'eng', false, 'mp3en'), rec('audio/mpeg', 'deu', false, 'mp3'), rec('text/vtt', 'deu', true, 'vtt'), rec('video/mp4', 'fra', true, 'x', 'boese.example')], 'de');
  assert.deepEqual(list.map((x) => [x.kind, x.lang, x.url.split('/').at(-1)]), [['original', 'de', 'de'], ['translation', 'en', 'en'], ['sd', '', 'sd'], ['audio', '', 'mp3']]);
  assert.deepEqual(sources([rec('video/webm', 'eng', false, 'w')], 'en').map((x) => x.kind), ['sd']);
  assert.deepEqual(sources(null, 'de'), []);
});

test('c3nav: genauer Ort, sonst Assembly drumherum, sonst nichts', () => {
  const [room, orga] = [uid(7), uid(8)];
  const find = finder(places([
    { locationtype: 'area', title: 'Kidspace', effective_slug: 'c3kidspace', add_search: orga },
    { locationtype: 'space', title: 'SoS Petersburg', effective_slug: 'st-petersburg', add_search: `petersburg ${room}` },
    { locationtype: 'area', title: 'Emacs', effective_slug: 'emacs' }, { locationtype: 'poi', title: '[tbd]', effective_slug: 'tbd' },
    { locationtype: 'area', title: 'Böse', effective_slug: '../x"y' }, { locationtype: 'area', title: 'Assembly', effective_slug: 'assembly' },
  ]));
  assert.deepEqual(find({ guid: room }, 'Irgendwas'), { slug: 'st-petersburg' });
  assert.deepEqual(find({ guid: uid(9), parent: { guid: orga } }, 'Maus'), { slug: 'c3kidspace', title: 'Kidspace' });
  assert.deepEqual(find(undefined, 'Emacs assembly table'), { slug: 'emacs' });
  for (const x of ['t.b.d.', 'Assembly', 'Böse', 'near Emacs?', 'constructor']) assert.equal(find(undefined, x), undefined, x);
  assert.throws(() => places({ detail: 'Invalid API key.' }));
  // Ein neuer Kartenlink ist keine Fahrplanänderung
  const a = normalize(feed(many(2))), b = normalize(feed(many(2)), {}, () => ({ slug: 'access' }));
  assert.equal(b.events[0].nav.slug, 'access'); assert.deepEqual(reconcile(a, b).changes, []);
});

test('Markdown: Formate, keine fremden Tags, Gendersternchen bleiben', () => {
  assert.equal(markdown('# A\n**b** *c* ~~d~~ `e*f*`\n\n- x\n- [ ] y\n- [x] z\n3. drei\n> q\n---'), '<h4>A</h4><p><b>b</b> <em>c</em> <s>d</s> <code>e*f*</code></p><ul><li>x</li><li class="todo">☐ y</li><li class="todo">☑ z</li></ul><ol><li value="3">drei</li></ol><blockquote>q</blockquote><hr>');
  assert.equal(markdown('Besucher*innen und Teilnehmer*innen, snake_case_name'), '<p>Besucher*innen und Teilnehmer*innen, snake_case_name</p>');
  assert.equal(markdown('```\n<b>**x**\n```'), '<pre>&#60;b&#62;**x**</pre>');
  for (const evil of ['<img src=x onerror=alert(1)>', '[x](javascript:alert(1))', '[x](https://a.b/"onmouseover="alert(1))', '**<script>**', 'https://a.b/"><script>', '*_*<i>*_*']) {
    assert.doesNotMatch(markdown(evil), /<(?!\/?(p|b|a|em|br)\b)|href="(?!https?:)|"[^" >]*"onmouse/, evil);
  }
});

test('Notizen: volles Markdown, sicher und mit Gendersternchen', () => {
  const has = (src, ...parts) => { const h = renderNote(src); for (const p of parts) assert.ok(h.includes(p), `${p} fehlt in ${h}`); };
  has('# A\n### B', '<h1>A</h1>', '<h3>B</h3>'); has('- a\n  - b\n    1. c', '<ul>\n<li>a\n<ul>\n<li>b\n<ol>\n<li>c</li>');
  has('| a | b |\n|---|--:|\n| 1 | 2 |', '<table>', '<th>a</th>', '<td style="text-align:right">2</td>'); has('~~x~~ ***y*** `z`', '<s>x</s>', '<em><strong>y</strong></em>', '<code>z</code>');
  has('```js\na < b\n```', '<pre><code class="language-js">a &lt; b'); has('a\nb', 'a<br>\nb'); has('https://ccc.de.', 'href="https://ccc.de"'); has('[x][1]\n\n[1]: https://ccc.de', 'href="https://ccc.de"');
  assert.equal(renderNote('Besucher*innen und Teilnehmer*innen, *so* und **Wichtig**er'), '<p>Besucher*innen und Teilnehmer*innen, <em>so</em> und <strong>Wichtig</strong>er</p>\n');
  for (const evil of ['<img src=x onerror=alert(1)>', '[x](javascript:alert(1))', '[x](data:text/html,x)', '![a"onerror="x](https://a.b/x.png)', '<https://a.b/"onx=">', '[x](https://a.b "a"onx="b")']) assert.doesNotMatch(renderNote(evil), /<img|<script|href="(?!https:)|"\s*on\w+=/, evil);
  const todo = '# x\n\n- [ ] a\n- [x] b\n  - [ ] c [ ]';
  has(todo, 'data-line="2"> a', 'data-line="3" checked> b', 'data-line="4"> c [ ]'); assert.equal(toggleTodo(toggleTodo(todo, 2), 3), '# x\n\n- [x] a\n- [ ] b\n  - [ ] c [ ]');
});

test('Zwei Tabs: je Eintrag gilt der jüngere Stand, Privates bleibt privat', () => {
  const on = (t, o = {}) => ({ on: 1, t, ...o }), tab = (pub = {}, priv = {}) => ({ pub, priv, privDirty: false });
  const look = ({ pub, priv, privDirty, save, changed }) => ({ pub, priv, flags: [privDirty, save, changed] });
  assert.deepEqual(look(mergeTabs(tab({ a: on(1) }), tab({ a: on(1, { sent: 1 }) }))), { pub: { a: on(1, { sent: 1 }) }, priv: {}, flags: [false, false, false] }); // gleich alt: Gespeichertes gilt
  assert.deepEqual(look(mergeTabs(tab({}, { n: { text: 'neu', t: 5 } }), tab({}, { n: { text: 'alt', t: 4 } }))), { pub: {}, priv: { n: { text: 'neu', t: 5 } }, flags: [true, true, false] });
  assert.deepEqual(look(mergeTabs(tab({ a: on(1) }), tab({ a: on(1) }, { b: on(2) }))), { pub: { a: on(1) }, priv: { b: on(2) }, flags: [false, false, true] });
  const open = tab({ a: on(1) }), hidden = tab({}, { a: on(2) }); // öffentlich gemerkt, dann auf privat gestellt
  assert.deepEqual(look(mergeTabs(open, hidden)), { pub: {}, priv: { a: on(2) }, flags: [false, false, true] });
  assert.deepEqual(look(mergeTabs(hidden, open)), { pub: {}, priv: { a: on(2) }, flags: [true, true, false] });
  assert.ok(mergeTabs(hidden, tab({ a: on(1, { sent: 1 }) })).pub.a); // Der Server kennt ihn schon: behalten, damit der Abgleich ihn zurückzieht
  assert.deepEqual(open, tab({ a: on(1) })); // Eingaben bleiben unverändert
});

test('Versionsnummer in App und package.json ist gleich', () => {
  assert.equal(VERSION, JSON.parse(readFileSync(new URL('../package.json', import.meta.url))).version);
});

test('Vorschau für geteilte Links: Meta-Angaben und Bild', async (t) => {
  const { feed: f, base } = await setup(t);
  const get = async (path) => { const r = await fetch(base + path); return { status: r.status, type: r.headers.get('content-type'), body: Buffer.from(await r.arrayBuffer()) }; };
  const meta = (html, key) => new RegExp(`(?:property|name)="${key}" content="([^"]*)"`).exec(html)?.[1];
  assert.equal((await get(`/talk/${uid(1)}`)).status, 200); // Fahrplan noch nicht geladen
  const nasty = '"><script>$& $1</script>';
  f.ingest(feed([ev(1, { title: nasty, abstract: '**Fett** und [Link](https://example.org)', participants: [{ name: 'Ada' }] }), ev(2)]), T0);

  const page = (await get(`/talk/${uid(1)}`)).body.toString();
  assert.ok(!page.includes('<script>$&')); assert.ok(page.includes('src="/app.js"'));
  assert.equal(meta(page, 'og:title'), '&#34;&#62;&#60;script&#62;$&#38; $1&#60;/script&#62;');
  assert.equal(meta(page, 'og:description'), 'So 27.12., 12:00–13:00, access. Ada. Fett und Link');
  assert.equal(meta(page, 'og:url'), `http://localhost:3000/talk/${uid(1)}`);
  const image = meta(page, 'og:image'), png = await get(new URL(image).pathname);
  assert.equal(png.type, 'image/png'); assert.equal(png.body.toString('latin1', 1, 4), 'PNG'); assert.deepEqual([png.body.readUInt32BE(16), png.body.readUInt32BE(20)], [1200, 630]);

  f.ingest(feed([ev(1, { title: nasty, end: '2026-12-27T14:00:00+01:00' }), ev(2)]), T0 + 1); // verlegt: neue Bildadresse
  assert.notEqual(meta((await get(`/talk/${uid(1)}`)).body.toString(), 'og:image'), image);

  for (const path of ['/', `/talk/${uid(9)}`]) { // Startseite und unbekannter Termin
    const html = (await get(path)).body.toString();
    assert.equal(meta(html, 'og:title'), '40C3 Planlos'); assert.match(meta(html, 'og:image'), /\/vorschau\/planlos\.png/);
  }
  assert.equal((await get('/vorschau/planlos.png')).type, 'image/png');
  assert.equal((await get(`/vorschau/${uid(9)}.png`)).status, 404);
});

test('Vorschau: Zeiten, Zeichen und Umbruch', () => {
  const at = (s) => Date.parse(`2026-12-${s}:00+01:00`);
  assert.equal(whenText({ start: at('27T23:30'), end: at('28T00:30') }), 'So 27.12. 23:30–00:30');
  assert.equal(whenText({ start: at('27T19:00'), end: at('30T13:40') }), 'So 27.12. 19:00 – Mi 30.12. 13:40');
  assert.equal(describe({ start: at('27T12:00'), end: at('27T13:00'), room: '', people: ['A', 'B', 'C', 'D'], abstract: '', desc: {} }), 'So 27.12., 12:00–13:00, Ort noch offen. A, B +2.');
  assert.equal(drawable('Löten 🔥 für Žižek 山'), 'Löten für Žižek'); assert.equal(drawable('🚀'), '');
  assert.equal(fit('Kurz', 1088, 330).scale, 10);
  const long = fit('Wort '.repeat(200).trim(), 1088, 330); assert.equal(long.scale, 3); assert.ok(long.lines.at(-1).endsWith('…')); assert.ok(long.lines.length <= 6);
  assert.equal(fit('x'.repeat(100), 1088, 330).lines.join(''), 'x'.repeat(100)); // endloses Wort
});
