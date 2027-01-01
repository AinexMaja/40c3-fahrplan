// Hauptfarbe: jede Farbe färbt alles bisher Grüne um, bleibt nach dem Neuladen und ist hell wie dunkel lesbar.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { SHOTS, startFeed, startServer } from './helpers.mjs';

const feed = await startFeed(), srv = await startServer(feed), browser = await chromium.launch();
try {
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage(); page.setDefaultTimeout(8000);
  /** Kontrast von Schrift zu Grund und alle sichtbaren Farben, in denen Grün deutlich überwiegt. */
  const look = () => page.evaluate(() => {
    const cx = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
    const rgb = (c) => { cx.clearRect(0, 0, 1, 1); cx.fillStyle = c; cx.fillRect(0, 0, 1, 1); return [...cx.getImageData(0, 0, 1, 1).data]; };
    const lum = (c) => rgb(c).slice(0, 3).map((x) => (x /= 255) <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4).reduce((s, x, i) => s + x * [.2126, .7152, .0722][i], 0);
    const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + .05) / (y + .05); };
    const probe = document.body.appendChild(document.createElement('i')), v = (name) => { probe.style.color = `var(--${name})`; return getComputedStyle(probe).color; };
    const pairs = [['accent', 'bg'], ['muted', 'bg'], ['muted', 'gone'], ['ink', 'main'], ['ink', 'mid']].map(([a, b]) => [`${a}/${b}`, ratio(v(a), v(b))]);
    const main = v('main'); probe.remove();
    const green = [];
    for (const el of document.querySelectorAll('#top, #top *, #nav, #nav *, #main, #main *')) {
      if (el.closest('.colors')) continue;
      const s = getComputedStyle(el);
      for (const p of ['color', 'backgroundColor', 'borderTopColor', 'borderBottomColor']) { const [r, g, b, a] = rgb(s[p]); if (a && g > r + 25 && g > b + 25) green.push(`${el.tagName}.${el.className?.baseVal ?? el.className} ${p} ${s[p]}`); }
    }
    return { pairs, green: [...new Set(green)], main };
  });
  const base = 'http://localhost:4000/#/konto';
  await page.goto(base); await page.waitForSelector('.colors button');
  assert.equal((await look()).main, 'rgb(117, 181, 75)'); assert.ok((await look()).green.length > 3); // die Prüfung sieht Grün
  const colors = await page.locator('.colors button').evaluateAll((l) => l.map((x) => x.dataset.v));
  for (const theme of ['light', 'dark']) {
    await page.click(`[data-act=theme][data-v=${theme}]`);
    for (const c of colors) {
      await page.click(`[data-act=color][data-v="${c}"]`); await page.waitForSelector(`[data-act=color][data-v="${c}"][aria-pressed=true]`); await page.waitForTimeout(150);
      const { pairs, green } = await look();
      for (const [name, x] of pairs) assert.ok(x >= 4.5, `${theme} ${c}: ${name} nur ${x.toFixed(1)}`);
      if (c !== colors[0] && c !== '#7EAE83') assert.deepEqual(green, [], `${theme} ${c}`);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
    await page.click('[data-act=color][data-v="#EB5D9D"]'); await page.waitForTimeout(150); await page.locator('.colors').scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${SHOTS}/farben-konto-${theme}.png` });
    const reports = (await page.locator('.about .btn').evaluateAll((l) => l.map((a) => a.href))).map((x) => new URL(x)); assert.deepEqual(reports.map((u) => u.searchParams.get('title')), ['bug: ', 'feat: ']);
    for (const u of reports) { assert.equal(u.origin + u.pathname, 'https://github.com/AinexMaja/40c3-planlos/issues/new'); assert.match(u.searchParams.get('body'), /Version \d+\.\d+\.\d+$/); }
    if (!await page.locator('.about details[open]').count()) await page.click('.about summary'); await page.click('[data-act=color] >> nth=1'); await page.waitForTimeout(200); assert.ok(await page.locator('.about details[open]').count()); await page.click('[data-act=color][data-v="#EB5D9D"]'); // bleibt beim Neuzeichnen offen
    await page.goto('http://localhost:4000/#/plan'); await page.waitForSelector('#nav'); await page.waitForTimeout(400); await page.screenshot({ path: `${SHOTS}/farben-plan-${theme}.png` }); await page.goto(base); await page.waitForSelector('.colors');
  }
  await page.reload(); await page.waitForSelector('.colors [data-v="#EB5D9D"][aria-pressed=true]'); assert.equal((await look()).main, 'rgb(235, 93, 157)');
  await page.click(`[data-act=color][data-v="${colors[0]}"]`); await page.waitForFunction(() => !document.documentElement.dataset.color); assert.equal((await look()).main, 'rgb(117, 181, 75)');

  // Einstellungen schließen: zurück dorthin, wo man war, auch über den Adminbereich; direkt geöffnet zum Fahrplan
  const shut = '[data-act=close-settings]', at = (h) => page.waitForFunction((x) => location.hash === x, h);
  await page.goto('http://localhost:4000/#/plan'); await page.waitForSelector('a.me'); await page.click('#nav .n-videos'); await at('#/videos');
  await page.click('a.me'); await at('#/konto'); await page.waitForSelector(shut); assert.equal(await page.locator('a.me').count(), 0); await page.screenshot({ path: `${SHOTS}/einstellungen-offen.png` });
  const steps = await page.evaluate(() => history.length); await page.click(shut); await at('#/videos'); await page.waitForSelector('a.me'); assert.equal(await page.evaluate(() => history.length), steps);
  await page.goBack(); await at('#/plan'); // der Verlauf bleibt sauber
  await page.click('#nav .n-freunde'); await at('#/freunde'); await page.click('a.me'); await page.waitForSelector(shut); await page.evaluate(() => { location.hash = '#/admin'; }); await page.waitForSelector('h1:text("Admin")'); await page.click(shut); await at('#/freunde');
  const direct = await page.context().newPage(); await direct.goto(base); await direct.click(shut); await direct.waitForFunction(() => location.hash === '#/plan'); await direct.waitForSelector('#days button'); await direct.close();
  console.log('Farben: ok');
} finally { await browser.close(); srv.kill(); feed.close(); }
