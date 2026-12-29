// Vorschau für geteilte Links: Meta-Angaben im HTML und ein PNG je Termin, gezeichnet ohne Abhängigkeiten.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { promisify } from 'node:util';
import { crc32, deflate, inflateRawSync } from 'node:zlib';
import { PUBLIC_URL } from './db.js';

const { glyphs, logo } = JSON.parse(readFileSync(new URL('schrift.json', import.meta.url))); // siehe tools/schrift.mjs
const mask = inflateRawSync(Buffer.from(logo.mask, 'base64'));
const LETTERS = new Map(Object.entries(glyphs).map(([ch, [adv, rows]]) => [ch, { adv, rows: rows.split(' ').map((r) => parseInt(r, 36) || 0) }]));

const W = 1200, H = 630, PAD = 56;
const INK = '#031202', FG = '#DFEED5', GREEN = '#75B54B', LINE = '#3B5831', SOS = '#F28931';
const CELL_LEFT = 4, CELL_BASE = 14, LEADING = 17; // Raster der Glyphen: linker Rand, Grundlinie, Zeilenabstand
const DESIGN = 1; // erhöhen, wenn sich die Gestaltung ändert: Messenger holen das Bild dann neu

/* ---------- Text ---------- */
/** Nur Zeichen, die die Schrift kennt: Unbekannte Akzente fallen weg, Emojis und andere Schriften ganz. */
export const drawable = (s) => [...s.normalize('NFC')].map((c) => (LETTERS.has(c) ? c : [...c.normalize('NFD')].filter((x) => LETTERS.has(x)).join('') || (/\s/.test(c) ? ' ' : '')))
  .join('').replace(/\s+/g, ' ').trim();
const gap = (scale) => Math.round(scale * 0.47); // Laufweite 0,025 em wie in der App
const widthOf = (s, scale) => [...s].reduce((n, c) => n + LETTERS.get(c).adv * scale + gap(scale), 0);
function clip(s, scale, max) {
  if (widthOf(s, scale) <= max) return s;
  let cut = [...s];
  while (cut.length && widthOf(`${cut.join('').trimEnd()}…`, scale) > max) cut.pop();
  return `${cut.join('').trimEnd()}…`;
}
function wrap(s, scale, max) {
  const lines = []; let line = '', broken = false;
  for (const word of s.split(/(?<= )|(?<=[-/–])(?=[^\s\d])/)) {
    if (widthOf((line + word).trimEnd(), scale) <= max) { line += word; continue; }
    if (line) lines.push(line.trimEnd());
    line = '';
    for (const c of word) {
      if (line && widthOf((line + c).trimEnd(), scale) > max) { lines.push(line); line = ''; broken = true; } // Wort ist allein zu lang
      line += c;
    }
  }
  if (line.trim()) lines.push(line.trimEnd());
  return { lines, broken };
}
/** Größte Schrift, bei der alles ohne zerteilte Wörter passt. Reicht auch die kleinste nicht, endet der Text mit „…“. */
export function fit(s, max, height, from = 10, to = 3) {
  for (let scale = from; ; scale--) {
    const { lines, broken } = wrap(s, scale, max), room = Math.floor(height / (LEADING * scale));
    if (lines.length <= room && (!broken || scale === to)) return { scale, lines };
    if (scale === to) return { scale, lines: [...lines.slice(0, room - 1), clip(lines.slice(room - 1).join(' '), scale, max)] };
  }
}

/* ---------- Zeichnen ---------- */
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
function canvas(background) {
  const px = Buffer.alloc(W * H * 3, Buffer.from(rgb(background)));
  const rect = (x, y, w, h, color) => {
    const x0 = Math.max(0, x), x1 = Math.min(W, x + w);
    if (x1 <= x0) return;
    const row = Buffer.alloc((x1 - x0) * 3, Buffer.from(rgb(color)));
    for (let r = Math.max(0, y); r < Math.min(H, y + h); r++) row.copy(px, (r * W + x0) * 3);
  };
  return {
    px, rect,
    /** y ist die Grundlinie */
    text(s, x, y, scale, color) {
      for (const c of s) {
        const { adv, rows } = LETTERS.get(c);
        rows.forEach((bits, r) => { for (let k = 0; bits >> k; k++) if (bits >> k & 1) rect(x + (k - CELL_LEFT) * scale, y + (r - CELL_BASE) * scale, scale, scale, color); });
        x += adv * scale + gap(scale);
      }
    },
    logo(x, y, color) {
      const c = rgb(color);
      for (let i = 0; i < mask.length; i++) {
        const at = ((y + Math.floor(i / logo.w)) * W + x + i % logo.w) * 3, a = mask[i] / 255;
        if (a) for (let k = 0; k < 3; k++) px[at + k] = Math.round(px[at + k] * (1 - a) + c[k] * a);
      }
    },
  };
}
const compress = promisify(deflate);
async function png(px) {
  const raw = Buffer.alloc(H * (W * 3 + 1));
  for (let y = 0; y < H; y++) px.copy(raw, y * (W * 3 + 1) + 1, y * W * 3, (y + 1) * W * 3);
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length); body.copy(out, 4); out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13); head.writeUInt32BE(W); head.writeUInt32BE(H, 4); head.set([8, 2, 0, 0, 0], 8); // 8 Bit, RGB
  return Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), chunk('IHDR', head), chunk('IDAT', await compress(raw)), chunk('IEND', Buffer.alloc(0))]);
}

function drawTalk({ title, people, when, room, color }) {
  const c = canvas(color), bar = 454, max = W - 2 * PAD;
  const t = fit(title, max, people ? 330 : 400);
  t.lines.forEach((l, i) => c.text(l, PAD, 40 + (11 + i * LEADING) * t.scale, t.scale, INK));
  if (people) c.text(clip(people, 3, max), PAD, bar - 28, 3, INK);
  c.rect(0, bar, W, H - bar, INK);
  const side = W - PAD - logo.w;
  c.text(when, PAD, bar + 72, 3, FG);
  c.text(clip(room, 3, side - PAD - 30), PAD, bar + 136, 3, color);
  c.logo(side, bar + (H - bar - logo.h) / 2, color);
  return png(c.px);
}

/** Startseite: Die Buchstaben sind Termine, die im Raster nicht einrasten. */
const TILES = [['P', 60, 250, '#9FA4E8'], ['L', 150, 200, SOS], ['A', 20, 290, '#15ADA3'], ['N', 190, 210, '#FFBC40'], ['L', 95, 260, '#C892D6'], ['O', 230, 190, '#4BF31C'], ['S', 45, 300, '#EA6F82']];
function drawHome() {
  const c = canvas(INK), scale = 11, wide = 148;
  for (let i = 0; i < 6; i++) c.rect(0, 20 + i * 94, W, 3, LINE);
  TILES.forEach(([ch, y, h, color], i) => {
    const x = Math.round(PAD + i * 156.6);
    c.rect(x, y, wide, h, color);
    c.text(ch, x + Math.round((wide - (LETTERS.get(ch).adv - 1) * scale) / 2), y + 13 * scale + 10, scale, INK);
  });
  c.text('Inoffizieller 40C3-Fahrplan', PAD, 578, 4, FG);
  c.logo(W - PAD - logo.w, 494, GREEN);
  return png(c.px);
}

/* ---------- Inhalt ---------- */
const part = (o) => new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', ...o });
const TIME = part({ hour: '2-digit', minute: '2-digit' }), WEEKDAY = part({ weekday: 'short' }), DATE = part({ day: '2-digit', month: '2-digit' });
const dayText = (ms) => `${WEEKDAY.format(ms).replace('.', '')} ${DATE.format(ms)}`;
/** Ab 24 Stunden steht auch der Endtag dabei, sonst wäre die Endzeit irreführend. */
export function whenText({ start, end }, comma = '') {
  const from = `${dayText(start)}${comma} ${TIME.format(start)}`;
  return end - start >= 24 * 3600e3 ? `${from} – ${dayText(end)}${comma} ${TIME.format(end)}` : `${from}–${TIME.format(end)}`;
}
const plain = (md) => md.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/<[^>]+>/g, '').replace(/^\s*(#+|>|[-*+])\s+/gm, '').replace(/[*`]|\b_|_\b/g, '').replace(/\s+/g, ' ').trim();
const shorten = (s, n) => (s.length > n ? `${s.slice(0, n).replace(/\s+\S*$/, '')} …` : s);
const names = (p) => (p.length > 3 ? `${p.slice(0, 2).join(', ')} +${p.length - 2}` : p.join(', '));

export function describe(e) {
  const about = plain(e.abstract || e.desc.de || e.desc.en || '');
  return shorten([`${whenText(e, ',')}, ${e.room || 'Ort noch offen'}.`, e.people.length && `${names(e.people)}.`, about].filter(Boolean).join(' '), 220);
}
const picture = ({ event: e, tracks }) => ({
  title: drawable(e.title) || 'Planlos', people: drawable(names(e.people)), when: whenText(e),
  room: drawable(e.room) || 'Ort noch offen', color: tracks[e.track]?.color || SOS,
});
const versionOf = (data) => createHash('sha256').update(JSON.stringify([DESIGN, data])).digest('hex').slice(0, 12);

const esc = (s) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const KEEP = 300; // so viele fertige Bilder bleiben im Speicher, je rund 15 KB

export function createPreview(html) {
  const text = /<meta name="description" content="([^"]*)">/.exec(html)[1], images = new Map();
  const page = ({ title, about, path, image, alt }) => {
    const tags = [['og:type', 'website'], ['og:site_name', '40C3 Planlos'], ['og:locale', 'de_DE'], ['og:title', title], ['og:description', about], ['og:url', PUBLIC_URL + path],
      ['og:image', PUBLIC_URL + image], ['og:image:type', 'image/png'], ['og:image:width', W], ['og:image:height', H], ['og:image:alt', alt]]
      .map(([k, v]) => `<meta property="${k}" content="${esc(String(v))}">`);
    return html.replace(/<title>.*?<\/title>/, () => `<title>${esc(title)}</title>`)
      .replace(/<meta name="description"[^>]*>/, () => `<meta name="description" content="${esc(about)}">`)
      .replace(/<!-- Vorschau.*?-->/, () => [...tags, '<meta name="twitter:card" content="summary_large_image">'].join('\n  '));
  };
  return {
    home: () => page({ title: '40C3 Planlos', about: text, path: '/', image: `/vorschau/planlos.png?v=${DESIGN}`, alt: 'Planlos, inoffizieller 40C3-Fahrplan' }),
    talk(hit) {
      const { event: e } = hit;
      return page({ title: e.title, about: describe(e), path: `/talk/${e.id}`, image: `/vorschau/${e.id}.png?v=${versionOf(picture(hit))}`, alt: `${e.title}, ${whenText(e, ',')}, ${e.room || 'Ort noch offen'}` });
    },
    /** Ohne Termin das Bild der Startseite */
    image(hit) {
      const data = hit ? picture(hit) : null, key = versionOf(data);
      if (!images.has(key)) {
        const made = hit ? drawTalk(data) : drawHome();
        made.catch(() => images.delete(key));
        images.set(key, made);
        if (images.size > KEEP) images.delete(images.keys().next().value);
      }
      return images.get(key);
    },
  };
}
