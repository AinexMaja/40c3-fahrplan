// Gerät per Kamera verbinden: Chromium bekommt ein Video mit dem echten QR-Code als Kamerabild.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { ROOT, SHOTS, startFeed, startServer } from './helpers.mjs';

const feed = await startFeed(), { env, dataDir, kill } = await startServer(feed);
const browsers = [], errs = [];
const step = (m) => console.log('ok:', m);

/** Kamerabild (640 × 480) mit QR-Code als y4m, leicht schräg gehalten und verrauscht. */
function camera(name, text) {
  const src = readFileSync(new URL('../public/vendor/qrcode.js', import.meta.url), 'utf8');
  const qr = new Function(`${src}; return qrcode;`)()(0, 'M'); qr.addData(text); qr.make();
  const W = 640, H = 480, n = qr.getModuleCount(), cell = 300 / n, [c, s] = [Math.cos(0.15), Math.sin(0.15)];
  const luma = Buffer.alloc(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const u = ((x - W / 2) * c + (y - H / 2) * s) / cell + n / 2, v = ((y - H / 2) * c - (x - W / 2) * s) / cell + n / 2;
    const paper = u > -4 && v > -4 && u < n + 4 && v < n + 4, dark = u >= 0 && v >= 0 && u < n && v < n && qr.isDark(Math.floor(v), Math.floor(u));
    luma[y * W + x] = (paper ? (dark ? 45 : 205) : 110) + ((x * 7 + y * 13) % 17);
  }
  const frame = Buffer.concat([Buffer.from('FRAME\n'), luma, Buffer.alloc(W * H / 2, 128)]), file = join(dataDir, `${name}.y4m`);
  writeFileSync(file, Buffer.concat([Buffer.from(`YUV4MPEG2 W${W} H${H} F10:1 Ip A1:1 C420\n`), ...Array(5).fill(frame)]));
  return file;
}
async function device(name, args = [], permissions = ['camera']) {
  const b = await chromium.launch({ args }); browsers.push(b);
  const c = await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'de-DE', colorScheme: 'dark', permissions }), p = await c.newPage();
  p.setDefaultTimeout(10000); p.on('pageerror', (e) => errs.push(`${name}: ${e.message}`));
  // Merkt sich die Kamera, um zu prüfen, dass sie wieder ausgeht
  await p.addInitScript(() => { const m = navigator.mediaDevices, get = m.getUserMedia.bind(m); m.getUserMedia = async (o) => (window.cam = await get(o)); });
  await p.goto('http://localhost:4000/#/konto'); await p.waitForSelector('[data-act=scan]');
  return p;
}
const withCamera = (file) => ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${file}`];
const off = (p) => p.waitForFunction(() => window.cam.getTracks().every((t) => t.readyState === 'ended'));

try {
  const a = await device('anna');
  await a.goto(execFileSync('node', ['server/admin.js', 'einladung'], { cwd: ROOT, env }).toString().trim());
  await a.fill('input[name=name]', 'anna'); await a.click('form[data-form=register] button');
  const code = await a.innerText('#modal p.code');

  const b = await device('zweites', withCamera(camera('konto', `http://localhost:4000/#verbinden=${code}`)));
  await b.screenshot({ path: `${SHOTS}/q1-konto.png` });
  await b.click('[data-act=scan]'); await b.waitForSelector('text=Mit diesem Konto verbinden?'); await off(b);
  assert.equal(await b.innerText('#modal .owner'), 'anna'); await b.screenshot({ path: `${SHOTS}/q3-konto-bestaetigen.png` });
  await b.click('[data-act=modal-close]'); assert.ok(await b.locator('form[data-form=connect]').isVisible()); step('Zeigt den Kontonamen, Abbrechen verbindet nicht');
  await b.click('[data-act=scan]'); await b.waitForSelector('#modal .owner');
  await b.click('[data-act=modal-ok]'); await b.waitForSelector('text=Hallo, anna'); step('Gescannt und verbunden, Kamera aus');

  const f = await device('fremd', withCamera(camera('fremd', 'https://example.org/')));
  await f.click('[data-act=scan]'); await f.waitForFunction(() => document.querySelector('.scan')?.currentTime > 1);
  await f.screenshot({ path: `${SHOTS}/q2-kamera.png` });
  assert.ok(await f.locator('.scan').isVisible()); await f.click('#modal [data-act=modal-close]'); await off(f);
  assert.equal(await f.locator('#modal[open]').count(), 0); step('Fremder QR-Code wird ignoriert, Schließen schaltet die Kamera aus');

  const o = await device('ohne', [], []);
  await o.click('[data-act=scan]'); await o.waitForSelector('#toast.on:has-text("Kein Zugriff auf die Kamera")');
  assert.equal(await o.locator('#modal[open]').count(), 0); 
  const other = '0000-0000-0000-0000-0000-0000-00VG'; // gültig, aber ohne Konto
  await o.fill('input[name=code]', other); await o.click('form[data-form=connect] button'); await o.waitForSelector('#toast.on:has-text("Zu diesem Code gibt es kein Konto")');
  await o.evaluate((c) => { location.hash = `#verbinden=${c}`; }, other); await o.waitForFunction(() => location.hash === '#/konto'); await o.waitForTimeout(500);
  assert.equal(await o.locator('#modal[open]').count(), 0); step('Code ohne Konto: Hinweis statt Rückfrage');
  await o.fill('input[name=code]', code); await o.click('form[data-form=connect] button');
  await o.click('[data-act=modal-ok]'); await o.waitForSelector('text=Hallo, anna'); step('Ohne Kamera geht der Code weiter von Hand');
  assert.deepEqual(errs, []);
} finally { for (const b of browsers) await b.close(); kill(); feed.close(); }
