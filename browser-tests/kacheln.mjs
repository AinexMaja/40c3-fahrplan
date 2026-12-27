// Misst alle Kacheln des Raumplans: keine halben Zeilen, Freunde nie verdeckt, Uhrzeit immer direkt unter dem Titel.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { SHOTS, startFeed, startServer } from './helpers.mjs';

const feed = await startFeed(), srv = await startServer(feed), browser = await chromium.launch();
try {
  for (const [name, width, height] of [['desktop', 1440, 900], ['mobil', 390, 844], ['schmal', 360, 780]]) {
    for (const friends of [0, 3]) {
      const page = await (await browser.newContext({ viewport: { width, height } })).newPage();
      await page.goto('http://localhost:4000/'); await page.waitForSelector('.tile');
      if (friends) {
        await page.evaluate(async () => {
          const m = await import('/store.js'), ids = m.S.schedule.events.map((e) => e.id);
          m.S.social = { friends: ['anna', 'bo', 'cem'].map((n, i) => ({ name: n, favs: ids.filter((_, j) => j % (i + 1) === 0) })), incoming: [], outgoing: [], blocked: [] };
          await m.save('social');
        });
        await page.waitForSelector('.rail');
      }
      const sum = { kacheln: 0, halbeZeilen: 0, verdeckt: 0, abstaende: new Set() };
      for (let d = 0; d < 4; d++) {
        await page.locator('[data-act=day]').nth(d).click(); await page.waitForTimeout(300);
        for (const r of await page.evaluate(measure)) {
          sum.kacheln++; sum.halbeZeilen += r.half; sum.verdeckt += r.hit; if (r.gap !== null) sum.abstaende.add(r.gap);
        }
      }
      await page.screenshot({ path: `${SHOTS}/kacheln-${name}-${friends}.png` });
      console.log(name, `${friends} Freunde`, sum);
      assert.equal(sum.halbeZeilen, 0); assert.equal(sum.verdeckt, 0);
      assert.ok(Math.max(...sum.abstaende) - Math.min(...sum.abstaende) <= 1, 'Abstand Titel–Uhrzeit ist nicht überall gleich');
    }
  }
} finally { await browser.close(); srv.kill(); feed.close(); }

function measure() {
  return [...document.querySelectorAll('.tile')].map((t) => {
    const T = t.getBoundingClientRect(), a = t.querySelector('h3 a'), when = t.querySelector('.when').getBoundingClientRect();
    const icons = [...t.querySelectorAll('.fav svg, .visibility svg, .rec svg, .rail')].map((x) => x.getBoundingClientRect()).filter((x) => x.width);
    const range = document.createRange(); let half = false, hit = false;
    for (const e of t.querySelectorAll('h3 a, p')) {
      const box = e.closest('h3, p'), B = box.getBoundingClientRect(), bottom = Math.min(T.bottom, B.bottom);
      if (!B.height) continue;
      range.selectNodeContents(e);
      for (const q of range.getClientRects()) {
        if (q.left > T.right - 10 || q.top > bottom - 4) continue;
        if (q.bottom > bottom + 4) half = true;
        const right = Math.min(q.right, B.right - parseFloat(getComputedStyle(box).paddingRight));
        if (icons.some((x) => q.left < x.right - 1 && x.left < right - 1 && q.top + 3 < x.bottom && x.top < q.bottom - 3)) hit = true;
      }
    }
    const last = [...a.getClientRects()].at(-1), lineHeight = parseFloat(getComputedStyle(a).lineHeight);
    const visible = when.height && when.left < T.right - 20;
    return { half, hit, gap: visible ? Math.round(when.top - (last.top + last.bottom) / 2 - lineHeight / 2) : null };
  });
}
