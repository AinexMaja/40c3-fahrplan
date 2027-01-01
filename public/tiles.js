// Feinschliff nach dem Zeichnen, den CSS allein nicht kann.
import { $ } from './html.js';
import { small } from './screen.js';

export const minuteHeight = (grid) => parseFloat(getComputedStyle(grid).getPropertyValue('--m'));
/** Farbleiste auf dem Handy so umsortieren, dass möglichst wenige Reihen entstehen: breite zuerst, Lücken auffüllen. */
export function packLegend() {
  const box = $('.legend');
  if (!small.matches || !box?.clientWidth) return;
  const gap = parseFloat(getComputedStyle(box).columnGap) || 0, rows = [];
  const chips = [...box.children].map((el) => ({ el, w: el.getBoundingClientRect().width })).sort((a, b) => b.w - a.w);
  for (const c of chips) {
    const row = rows.find((r) => r.used + gap + c.w <= box.clientWidth);
    if (row) { row.els.push(c.el); row.used += gap + c.w; } else rows.push({ els: [c.el], used: c.w });
  }
  box.append(...rows.flatMap((r) => r.els));
}
/**
 * Feinschliff der Kacheln, den CSS allein nicht kann: Uhrzeit immer direkt unter dem Titel (freier Platz bleibt unten),
 * Text weicht Stern und Kamera aus, Personen bekommen so viele ganze Zeilen, wie noch hineinpassen.
 */
export function fitTiles(force) {
  const list = $('#list'); list.classList.add('fitting'); // Beim Messen darf der Inhalt nicht mitgescrollt sein
  try { fitAll(force); } finally { list.classList.remove('fitting'); }
}
function fitAll(force) {
  const grid = $('#list .grid, #list .cal');
  if (!grid || (grid.dataset.fit && !force)) return; // neu gezeichnete Raster tragen die Markierung noch nicht
  grid.dataset.fit = 1;
  if (grid.matches('.cal')) return document.querySelectorAll('.cal .tile').forEach(fillTile);
  const tiles = [...document.querySelectorAll('#list .tile')].map((el) => ({ el, h3: $('h3', el), a: $('h3 a', el), ps: [...el.querySelectorAll('.in > p')], icons: [...el.querySelectorAll('.fav svg, .rec svg')] }));
  for (const t of tiles) { t.h3.style.height = ''; for (const p of t.ps) p.style.paddingRight = ''; }
  // Erst alles messen, dann alles setzen – sonst rechnet der Browser für jede Kachel neu
  const heights = tiles.map((t) => {
    const line = parseFloat(getComputedStyle(t.h3).lineHeight), rects = t.a.getClientRects();
    return rects.length ? (Math.round((t.a.getBoundingClientRect().height - rects[0].height) / line) + 1) * line : 0;
  });
  tiles.forEach((t, i) => { if (heights[i]) t.h3.style.height = `${heights[i]}px`; });
  const todo = [];
  for (const t of tiles) {
    const box = t.el.getBoundingClientRect(), inner = box.right - parseFloat(getComputedStyle($('.in', t.el)).paddingRight);
    const icons = t.icons.map((x) => x.getBoundingClientRect()).filter((r) => r.width);
    for (const p of t.ps) {
      const r = p.getBoundingClientRect();
      if (!r.height) continue;
      const pad = Math.max(0, ...icons.filter((x) => x.bottom > r.top && x.top < r.bottom).map((x) => inner - x.left + 4));
      const lines = p.classList.contains('who') && Math.max(1, Math.floor((box.bottom - p.previousElementSibling.getBoundingClientRect().bottom - 7) / parseFloat(getComputedStyle(p).lineHeight)));
      todo.push([p, pad, lines]);
    }
  }
  for (const [p, pad, lines] of todo) { if (pad > 0) p.style.paddingRight = `${pad}px`; if (lines) p.style.setProperty('--lines', lines); }
}
/**
 * Kachel in „Mein Plan" füllen: Titel, Uhrzeit und Raum so vollständig wie möglich, der Rest geht an die Personen.
 * Was gar nicht passt, verschwindet ganz, statt halb abgeschnitten zu werden.
 */
function fillTile(el) {
  const h3 = $('h3', el), a = $('h3 a', el), css = getComputedStyle($('.in', el)), all = [...el.querySelectorAll('.in > p')];
  const [when, where, who] = ['when', 'where', 'who'].map((c) => all.find((p) => p.classList.contains(c)));
  h3.style.cssText = ''; h3.classList.remove('cut'); for (const p of all) { p.hidden = true; p.style.cssText = ''; }
  const box = el.getBoundingClientRect(), bottom = box.bottom - parseFloat(css.paddingBottom) + 1, right = box.right - parseFloat(css.paddingRight);
  const icons = [...el.querySelectorAll('.fav svg, .rec svg')].map((x) => x.getBoundingClientRect()).filter((r) => r.width);
  const pad = (top, end) => Math.max(0, ...icons.filter((x) => x.bottom > top && x.top < end).map((x) => right - x.left + 4)); // Text weicht Stern und Kamera aus
  const line = parseFloat(getComputedStyle(h3).lineHeight), rects = a.getClientRects();
  const full = rects.length ? Math.round((a.getBoundingClientRect().height - rects[0].height) / line) + 1 : 1;
  const left = (p) => bottom - p.getBoundingClientRect().top;
  const show = (p) => { p.hidden = false; const r = p.getBoundingClientRect(); p.style.paddingRight = `${pad(r.top, r.top + parseFloat(getComputedStyle(p).lineHeight))}px`; };
  where.style.setProperty('--lines', 1);
  const fits = (lines, list) => {
    h3.style.height = `${lines * line}px`;
    for (const p of [when, where]) p.hidden = true;
    for (const p of list) show(p);
    return (list.at(-1) || h3).getBoundingClientRect().bottom <= bottom;
  };
  let lines = 1;
  search: for (const [max, min] of [[full, Math.min(full, 2)], [1, 1]]) for (const list of [[when, where], [where], []]) for (lines = max; lines >= min; lines--) if (fits(lines, list)) break search;
  lines = Math.max(lines, 1);
  if (lines < full) { const { bottom: end } = h3.getBoundingClientRect(); h3.classList.add('cut'); h3.style.setProperty('--right', `${pad(end - line, end)}px`); }
  if (when.hidden || where.hidden) return;
  for (const p of [where, who]) {
    if (!p) continue;
    show(p);
    const n = Math.floor(left(p) / parseFloat(getComputedStyle(p).lineHeight));
    if (n < 1) { p.hidden = true; break; }
    p.style.setProperty('--lines', n);
  }
}
