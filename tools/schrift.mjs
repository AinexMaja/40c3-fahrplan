// Baut server/schrift.json: Jersey 10 als Pixelraster und das Logo als Maske, damit der Server Vorschaubilder ohne Abhängigkeiten zeichnen kann.
// Nur nötig, wenn sich Schrift oder Logo ändern: node tools/schrift.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';
import { chromium } from 'playwright';

const file = (p) => readFileSync(new URL(`../public/${p}`, import.meta.url)).toString('base64');
const face = (name, f) => `@font-face { font-family: ${name}; src: url(data:font/woff2;base64,${file(`fonts/${f}`)}); }`;
const CELL = 8, SIZE = CELL * 56 / 3; // Ein Pixel der Schrift ist 3/56 em groß
const ASCENT = 14, ROWS = 18, LOGO = 124;

const browser = await chromium.launch(), page = await browser.newPage();
await page.setContent(`<style>${face('Latin', 'jersey-10-latin-400-normal.woff2')}${face('Ext', 'jersey-10-latin-ext-400-normal.woff2')}</style>`);
const { glyphs, blurry, logo } = await page.evaluate(async ({ CELL, SIZE, ASCENT, ROWS, LOGO, svg }) => {
  await Promise.all(['Latin', 'Ext'].map((f) => document.fonts.load(`20px ${f}`, 'aā')));
  const c = document.createElement('canvas'); c.width = 40 * CELL; c.height = ROWS * CELL;
  const x = c.getContext('2d', { willReadFrequently: true }), glyphs = {}, blurry = [], PAD = 4;
  const codes = [[0x20, 0x7e], [0xa1, 0x24f], [0x1e00, 0x1eff], [0x2010, 0x2044], [0x20ac, 0x20ac], [0x2122, 0x2122]].flatMap(([a, b]) => Array.from({ length: b - a + 1 }, (_, i) => a + i));
  for (const code of codes) {
    const ch = String.fromCodePoint(code);
    const wide = (fallback) => { x.font = `${SIZE}px Latin, Ext, ${fallback}`; return x.measureText(ch).width; };
    const adv = wide('monospace');
    if (code === 0xad || Math.abs(adv - wide('serif')) > 0.01) continue; // fehlt in der Schrift
    if (Math.abs(adv / CELL - Math.round(adv / CELL)) > 0.02) continue;
    x.clearRect(0, 0, c.width, c.height); x.fillText(ch, PAD * CELL, ASCENT * CELL);
    const d = x.getImageData(0, 0, c.width, c.height).data, rows = []; let sharp = true;
    for (let r = 0; r < ROWS; r++) {
      let bits = 0;
      for (let k = 0; k < 24; k++) {
        const a = d[(((r + 0.5) * CELL | 0) * c.width + ((k + 0.5) * CELL | 0)) * 4 + 3];
        if (a > 20 && a < 235) sharp = false;
        if (a > 127) bits |= 1 << k;
      }
      rows.push(bits.toString(36));
    }
    if (!sharp) { blurry.push(ch); continue; }
    glyphs[ch] = [Math.round(adv / CELL), rows.join(' ').replace(/( 0)+$/, '')];
  }
  const img = new Image(); img.src = `data:image/svg+xml;base64,${svg}`; await img.decode();
  const w = Math.round(LOGO * 67.7 / 88.4); c.width = w; c.height = LOGO; x.drawImage(img, 0, 0, w, LOGO);
  const d = x.getImageData(0, 0, w, LOGO).data;
  return { glyphs, blurry, logo: { w, h: LOGO, alpha: Array.from({ length: w * LOGO }, (_, i) => d[i * 4 + 3]) } };
}, { CELL, SIZE, ASCENT, ROWS, LOGO, svg: file('img/logo.svg') });
await browser.close();
if (blurry.length) console.warn('Ausgelassen, nicht auf dem Raster:', blurry.join(' '));
const mask = deflateRawSync(Buffer.from(logo.alpha), { level: 9 }).toString('base64');
writeFileSync(new URL('../server/schrift.json', import.meta.url),
  `{\n"logo": ${JSON.stringify({ w: logo.w, h: logo.h, mask })},\n"glyphs": {\n${Object.entries(glyphs).map(([k, v]) => `${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n')}\n}\n}\n`);
console.log(Object.keys(glyphs).length, 'Zeichen');
