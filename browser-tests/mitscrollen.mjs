// Lange Kacheln: Der Text bleibt beim Scrollen oben sichtbar, im Raumplan wie in „Mein Plan", und verlässt seine Kachel nie.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { SHOTS, startFeed, startServer } from './helpers.mjs';

const feed = await startFeed(), srv = await startServer(feed), browser = await chromium.launch();
try {
  for (const [name, width, height] of [['mobil', 390, 844], ['desktop', 1280, 800]]) {
    const p = await (await browser.newContext({ viewport: { width, height } })).newPage(); p.setDefaultTimeout(8000);
    /** Scrollt die längste Kachel bis zu einem Anteil ihrer Höhe unter die obere Kante und misst. */
    const at = (part, more) => p.evaluate(async ([part, more]) => {
      const grid = document.querySelector('.grid'), el = [...document.querySelectorAll('.tile')].sort((a, b) => b.offsetHeight - a.offsetHeight)[0], box = (x) => x.getBoundingClientRect();
      const edge = () => (grid ? box(document.querySelector('.grid .rh')).bottom : Math.max(box(document.querySelector('.planbar')).bottom, ...(innerWidth > 640 ? [...document.querySelectorAll('.dayhead')].map(box).filter((r) => r.top < 130).map((r) => r.bottom) : []))), by = box(el).top - edge() + el.offsetHeight * part;
      if (grid) { grid.style.scrollSnapType = 'none'; grid.scrollTo(grid.scrollLeft + box(el).left - box(grid).left - 60, grid.scrollTop + by); } else scrollBy(0, by);
      if (more) dispatchEvent(new Event('resize')); // neu einpassen, während gescrollt ist
      await new Promise((ok) => setTimeout(ok, 200));
      const T = box(el), I = box(el.querySelector('.in')), h = box(el.querySelector('h3 a'));
      return { tall: T.height, in: I.height, over: edge() - T.top, gap: h.top - edge(), ok: I.top >= T.top - 1 && I.bottom <= T.bottom + 1, star: box(el.querySelector('.fav')).top - I.top };
    }, [part, more]);
    const check = async (where) => {
      const rest = await at(-.05), mid = await at(.4), again = await at(.4, true), end = await at(.98);
      assert.ok(rest.tall > rest.in * 1.5, `${where}: keine lange Kachel`);
      for (const m of [mid, again]) { assert.ok(m.over > 50 && m.gap >= 0 && m.gap < 16, `${where} ${JSON.stringify(m)}`); assert.equal(m.in, rest.in); }
      for (const m of [rest, mid, again, end]) { assert.ok(m.ok, `${where} ${JSON.stringify(m)}`); assert.equal(Math.round(m.star), 0); }
      if (end.over > end.tall * .95) assert.ok(end.gap < 0); // am Ende schiebt die Kachel ihren Text hinaus (sofern die Seite so weit reicht)
      await at(.4); await p.screenshot({ path: `${SHOTS}/mitscrollen-${where}-${name}.png` });
    };
    await p.goto('http://localhost:4000/'); await p.waitForSelector('.tile'); await p.waitForTimeout(500);
    await check('raster');
    await p.evaluate(() => [...document.querySelectorAll('.tile')].sort((a, b) => b.offsetHeight - a.offsetHeight).slice(0, 2).forEach((t) => t.querySelector('.fav').click())); await p.waitForTimeout(500);
    await p.goto('http://localhost:4000/#/mein'); await p.waitForSelector('.cal .tile'); await p.waitForTimeout(500);
    await check('meinplan');
    // Die Leiste klebt beim Scrollen direkt unter der Kopfzeile und bleibt bedienbar, in jeder Ansicht; im Querformat scrollt sie mit
    const gap = (y) => p.evaluate(async (y) => { document.querySelector('#list').style.minHeight = '200vh'; scrollTo(0, y); await new Promise((ok) => setTimeout(ok, 150)); const b = document.querySelector('.planbar').getBoundingClientRect(), x = document.querySelector('.planbar button'), r = x.getBoundingClientRect(); return { by: b.top - document.querySelector('#top').getBoundingClientRect().bottom, y: scrollY, hit: document.elementFromPoint(r.left + 5, r.top + r.height / 2) === x }; }, y);
    for (const v of ['calendar', 'list']) { await p.evaluate(() => scrollTo(0, 0)); await p.click(`[data-v=${v}]`); await p.waitForTimeout(200); const m = await gap(200); assert.ok(m.y > 50 && m.by <= 0 && m.by > -4 && m.hit, `${v} ${JSON.stringify(m)}`); await p.screenshot({ path: `${SHOTS}/leiste-${v}-${name}.png` }); }
    // Umschalten mitten im Plan: derselbe Tag bleibt oben
    await p.evaluate(() => import('/store.js').then(async (m) => { const days = new Map(); for (const e of m.S.schedule.events) { const d = new Date(e.start).getDate(); if (e.track && (days.get(d) || 0) < 3) { days.set(d, (days.get(d) || 0) + 1); await m.setFav(e.id, 'public'); } } }));
    await p.evaluate(() => { document.querySelector('#list').style.paddingBottom = '100vh'; }); // Platz, um auch die letzten Tage nach oben zu holen
    await p.click('[data-v=calendar]'); await p.waitForTimeout(300);
    const third = await p.evaluate(() => { const h = [...document.querySelectorAll('.dayhead')][2]; scrollTo(0, h.getBoundingClientRect().top + scrollY - 60); return h.textContent; });
    const top = () => p.evaluate(() => { const b = document.querySelector('.planbar').getBoundingClientRect().bottom; return [...document.querySelectorAll('.dayhead')].findLast((h) => h.getBoundingClientRect().top < b + 45)?.textContent; });
    const seen = await p.evaluate(async () => { scrollBy(0, 150); await new Promise((ok) => setTimeout(ok, 200)); const b = document.querySelector('.planbar').getBoundingClientRect().bottom, stuck = [...document.querySelectorAll('.dayhead')].findLast((h) => Math.abs(h.getBoundingClientRect().top - b) < 4)?.textContent, title = document.querySelector('#top h1').textContent; scrollBy(0, -150); return { stuck, title }; });
    if (width < 640) assert.equal(seen.title, third); else { assert.equal(seen.stuck, third); assert.equal(seen.title, 'Mein Plan'); } // wo bin ich?
    for (const v of ['list', 'calendar']) { await p.click(`[data-v=${v}]`); await p.waitForTimeout(300); assert.equal(await top(), third, v); }
    await p.click('[data-v=calendar]'); await p.setViewportSize({ width: 844, height: 390 }); assert.ok((await gap(300)).by < -100); await p.setViewportSize({ width, height });
 await p.context().close();
  }
  console.log('Mitscrollen: ok');
} finally { await browser.close(); srv.kill(); feed.close(); }
