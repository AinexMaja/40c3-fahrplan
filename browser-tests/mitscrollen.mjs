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
      const edge = () => box(grid ? document.querySelector('.grid .rh') : document.querySelector('#top')).bottom, by = box(el).top - edge() + el.offsetHeight * part;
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
    await check('meinplan'); await p.context().close();
  }
  console.log('Mitscrollen: ok');
} finally { await browser.close(); srv.kill(); feed.close(); }
