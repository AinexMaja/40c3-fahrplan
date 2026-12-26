// Klickt alle Bereiche auf Englisch und Spanisch durch und sucht nach stehen gebliebenen deutschen Texten und Überläufen.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright';
import { TEXTS } from '../public/i18n.js';
import { ROOT, SHOTS, startFeed, startServer } from './helpers.mjs';

const feed = await startFeed(), srv = await startServer(feed), browser = await chromium.launch(), errors = [];
const cli = (...a) => execFileSync(process.execPath, ['server/admin.js', ...a], { cwd: ROOT, env: srv.env }).toString().trim();
const talk = feed.raw.schedule.events.find((e) => e.track);
const wait = (p, ms = 250) => p.waitForTimeout(ms);
try {
  const link = cli('einladung');
  for (const [i, lang] of ['en', 'es'].entries()) {
    // Deutsche Texte, die in dieser Sprache anders lauten müssten; Platzhalter werden zu .+
    const german = Object.entries(TEXTS).filter(([de, list]) => list[i] !== de).map(([de]) => `^${de.split(/\{\w+\}/).map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.+')}$`).filter((r) => !/^\^(\.\+)?\$?$/.test(r));
    const page = await (await browser.newContext({ viewport: { width: 360, height: 780 } })).newPage(); page.setDefaultTimeout(8000);
    page.on('pageerror', (e) => errors.push(e.message));
    const check = async (where) => {
      const res = await page.evaluate((list) => {
        const rules = list.map((r) => new RegExp(r)), texts = [];
        const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, (n) => (n.parentElement.closest('script, noscript, [data-act="language"], .card h3, .who, .md, .links li:not(:last-child)') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT));
        while (walk.nextNode()) if (walk.currentNode.data.trim()) texts.push(walk.currentNode.data.trim());
        for (const el of document.querySelectorAll('[aria-label], [title], [placeholder]')) if (!el.matches('.tile')) for (const a of ['aria-label', 'title', 'placeholder']) if (el.getAttribute(a)) texts.push(el.getAttribute(a));
        return { left: [...new Set(texts.filter((t) => rules.some((r) => r.test(t))))], wide: document.documentElement.scrollWidth - innerWidth, nav: [...document.querySelectorAll('#nav a')].some((a) => a.scrollWidth > a.clientWidth + 1) };
      }, german);
      assert.deepEqual(res.left, [], `${lang}: deutsche Reste in „${where}“`);
      assert.ok(res.wide <= 0 && !res.nav, `${lang}: „${where}“ ragt über den Rand`);
      await page.screenshot({ path: `${SHOTS}/${lang}-${where}.png` });
    };
    const go = async (hash) => { await page.goto(`http://localhost:4000/#/${hash}`); await wait(page); };
    await go('konto'); assert.equal(await page.getAttribute('html', 'lang'), 'de'); // Standard ist Deutsch
    await page.click(`[data-act=language][data-v=${lang}]`); await wait(page); await check('konto-ohne');
    await page.reload(); await wait(page, 600); assert.equal(await page.getAttribute('html', 'lang'), lang); // bleibt gespeichert
    for (const h of ['plan', 'mein', 'freunde', 'videos', 'aenderungen', 'import']) { await go(h); await check(`${h}-leer`); }
    await go('plan'); await page.click('.topbtn'); await wait(page); await check('filter'); await page.fill('#q', 'hack'); await wait(page, 400); await check('suche'); await page.fill('#q', 'qqqq'); await wait(page, 400); await check('suche-nichts');
    await go(`talk/${talk.guid}`); await check('talk'); await page.click('#detail [data-act=set][data-v=public]'); await wait(page); await check('favorit'); await page.click('#detail [data-act=set][data-v=private]'); await wait(page); await check('privat');
    await go('mein'); await check('mein');
    await go('freunde'); await page.fill('input[name=invite]', 'quatsch'); await page.fill('input[name=name]', `test-${lang}`); await page.click('form[data-form=register] button'); await wait(page); await check('einladung-falsch');
    await page.fill('input[name=invite]', link.replace(/.{22}$/, 'x'.repeat(22))); await page.click('form[data-form=register] button'); await wait(page, 500); await check('servermeldung');
    await page.fill('input[name=invite]', link); await page.click('form[data-form=register] button'); await page.waitForSelector('#modal p.code'); await check('code'); await page.click('#modal [data-act=modal-close]');
    cli('admin', `test-${lang}`); await page.reload(); await wait(page, 700); await go('freunde'); await check('freunde'); await page.fill('#pq', i ? 'test' : 'niemand'); await wait(page, 600); await check('personensuche'); await page.fill('#pq', '');
    await go('konto'); await check('konto'); for (const act of ['rotate', 'logout', 'delete']) { await page.click(`[data-act=${act}]`); await wait(page); await check(act); await page.click('#modal [data-act=modal-close]'); }
    await go('admin'); await page.waitForSelector('.people'); await check('admin'); await page.click('[data-do=renew]'); await wait(page); await check('link-erneuern'); await page.click('#modal [data-act=modal-close]');
  }
  assert.deepEqual(errors, []); console.log('Sprachen: ok');
} finally { await browser.close(); srv.kill(); feed.close(); }
