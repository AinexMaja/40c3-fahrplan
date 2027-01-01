import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TEXTS } from '../public/i18n.js';

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const UI = ['app', 'calendar', 'cards', 'data', 'dialog', 'text', 'tiles'].map((f) => read(`public/${f}.js`)).join('\n');
const holes = (s) => (s.match(/\{\w+\}/g) || []).sort().join();

test('Jeder Text ist vollständig übersetzt, mit denselben Platzhaltern', () => {
  for (const [de, list] of Object.entries(TEXTS)) {
    assert.equal(list.length, 2, de);
    for (const s of list) { assert.ok(s.trim(), de); assert.equal(holes(s), holes(de), de); }
  }
});

test('Alle im Code verwendeten Texte und Servermeldungen stehen in der Tabelle', () => {
  const app = UI, used = new Set();
  for (const m of app.matchAll(/\btr\([^()]*?(?=[,)])/g)) for (const q of m[0].matchAll(/'([^']+)'/g)) used.add(q[1]);
  for (const m of app.matchAll(/\bplural\([^,]+, '([^']+)', '([^']+)'/g)) { used.add(m[1]); used.add(m[2]); }
  for (const m of app.matchAll(/^    title: '([^']+)'/gm)) used.add(m[1]);
  for (const m of /const NAV = (.*)/.exec(app)[1].matchAll(/\['\w+', '([^']+)'/g)) used.add(m[1]);
  for (const f of ['server/api.js', 'server/index.js', 'public/store.js']) for (const m of read(f).matchAll(/(?:fail|Error)\((?:\d+, )?'([^']+)'/g)) used.add(m[1]);
  for (const m of app.matchAll(/^const (?:KIND|REC|ELSEWHERE) = (.*)$/gm)) for (const q of m[1].matchAll(/'([^']+)'/g)) used.add(q[1]);
  used.add(/TOO_BIG = '([^']+)'/.exec(read('public/store.js'))[1]);
  used.delete('Fahrplan nicht verfügbar'); // nur intern, wird nie angezeigt
  assert.ok(used.size > 150, `nur ${used.size} gefunden`);
  assert.deepEqual([...used].filter((k) => !Object.hasOwn(TEXTS, k)), []);
});

test('Keine deutschen Texte direkt in den Vorlagen', () => {
  const left = [];
  for (const line of UI.split('\n')) {
    if (/^\s*(\/\/|\*|\/\*)/.test(line)) continue;
    const code = line.replace(/\btr\((?:'[^']*'|[^()])*\)/g, '').replace(/\/\/ .*$/, '');
    for (const m of code.matchAll(/>([^<>$`{}]*[a-zäöüß]{3,}[^<>$`{}]*)</gi)) left.push(m[1].trim());
    if (!/^const (NAV|KIND|REC|MAIN|ELSEWHERE) =|^    title: '/.test(line)) for (const m of code.replace(/\bplural\([^)]*\)/g, '').matchAll(/'([A-ZÄÖÜ][^']{3,})'/g)) if (!m[1].includes('{') && Object.hasOwn(TEXTS, m[1])) left.push(m[1]);
    for (const m of code.matchAll(/(?:aria-label|placeholder|title|alt)="([^"$]*[a-zäöüß]{3,}[^"$]*)"/gi)) left.push(m[1]);
  }
  assert.deepEqual(left.filter((x) => !/[&+(]|^https:|^XXXX|^media\.ccc\.de$|^(Built by|AinexMaja|with|love|Source code on GitHub)$/.test(x)), []);
});
