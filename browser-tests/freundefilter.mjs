// Fahrplan nach Favoriten einzelner Freunde filtern: vom Plan des Freundes aus, per Mehrfachauswahl und nur ausgegraut.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { SHOTS, startFeed, startServer } from './helpers.mjs';

const feed = await startFeed(), srv = await startServer(feed), browser = await chromium.launch(), errors = [];
try {
  for (const [name, width, height] of [['desktop', 1280, 860], ['handy', 390, 844]]) {
    const page = await (await browser.newContext({ viewport: { width, height }, serviceWorkers: 'block' })).newPage();
    page.setDefaultTimeout(8000); page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('http://localhost:4000/#/plan'); await page.waitForSelector('.tile');
    // anna: zwei Termine am zweiten Tag, bo: einer davon und ein weiterer, cem: nichts
    // Freunde nur im Speicher nachstellen (kein echtes Konto); nach einem Neuladen erneut setzen.
    const inject = () => page.evaluate(async () => {
      const { S, save } = await import('/store.js'), { dayOf } = await import('/schedule.js');
      const days = [...new Set(S.schedule.events.map((e) => dayOf(e.start)))].sort();
      const ids = S.schedule.events.filter((e) => dayOf(e.start) === days[1] && e.main).slice(0, 3).map((e) => e.id);
      S.account = { name: 'dana', secret: 'x' };
      S.social = { friends: [['anna', [ids[0], ids[1]]], ['bo', [ids[1], ids[2]]], ['cem', []]].map(([n, favs]) => ({ name: n, favs })), incoming: [], outgoing: [], blocked: [] };
      await save(); return ids;
    });
    const [one, two, three] = await inject();
    const shown = (sel = '.tile') => page.locator(`#list ${sel} h3 a`).evaluateAll((l) => l.map((a) => a.hash.split('/')[2]).sort());
    const same = async (ids, sel) => assert.deepEqual(await shown(sel), [...ids].sort());
    const box = (v) => page.locator(`[data-multi=friends][value="${v}"]`);
    const openFilters = () => page.locator('[data-act=filters]:visible').click();

    // Vom Plan des Freundes in den Fahrplan, gleich am richtigen Tag
    await page.goto('http://localhost:4000/#/freunde/cem'); await page.waitForSelector('.empty');
    assert.equal(await page.locator('[data-act=inplan]').count(), 0);
    await page.goto('http://localhost:4000/#/freunde/anna'); await page.screenshot({ path: `${SHOTS}/freundefilter-${name}-freund.png` });
    await page.click('[data-act=inplan]'); await page.waitForSelector('.tile'); await same([one, two]);

    // Mehrere auswählen, die Liste bleibt dabei offen
    await openFilters(); await page.click('.multi summary');
    assert.ok(await box('anna').isChecked()); await box('bo').check(); await same([one, two, three]);
    assert.ok(await box('bo').isVisible()); await box('anna').uncheck(); await same([two, three]);
    await box('').check(); assert.ok(await box('cem').isChecked()); await same([one, two, three]);
    await box('').uncheck(); assert.ok((await shown()).length > 3);
    await box('anna').check(); await page.screenshot({ path: `${SHOTS}/freundefilter-${name}-auswahl.png` });
    await box('anna').press('Escape'); assert.ok(!await box('anna').isVisible());

    // Ausgrauen: alles da, nur Annas Favoriten kräftig; die anderen Filter blenden weiter aus
    await page.check('[data-setting=dim]'); await same([one, two], '.tile:not(.dim)'); assert.ok(await page.locator('.tile.dim').count() > 3);
    await page.screenshot({ path: `${SHOTS}/freundefilter-${name}-grau.png` });
    await page.goto('http://localhost:4000/#/freunde/bo'); await page.waitForSelector('.empty, .card'); assert.equal(await page.locator('.dim').count(), 0);

    // „Ausgrauen" ist eine Einstellung und bleibt nach dem Neuladen erhalten (die Auswahl dagegen nicht)
    await page.reload(); await page.goto('http://localhost:4000/#/plan'); await page.waitForSelector('.tile'); await inject();
    await openFilters(); await page.click('.multi summary'); await box('anna').check();
    assert.ok(await page.isChecked('[data-setting=dim]')); await page.waitForSelector('.tile.dim');
    await page.click('[data-act=clear]'); assert.equal(await page.locator('.dim').count(), 0);
    await page.context().close(); console.log('ok:', name);
  }
  assert.deepEqual(errors, []);
} finally { await browser.close(); srv.kill(); feed.close(); }
