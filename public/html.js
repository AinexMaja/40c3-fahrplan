// HTML erzeugen und einsetzen, mit automatischem Escaping.

export const $ = (sel, el = document) => el.querySelector(sel);
export class Html { constructor(s) { this.s = s; } toString() { return this.s; } }
export const esc = (v) => String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const out = (v) => (v == null || v === false ? '' : Array.isArray(v) ? v.map(out).join('') : v instanceof Html ? v.s : esc(v));
/** Template mit automatischem Escaping. */
export const html = (s, ...v) => new Html(s.reduce((a, x, i) => {
  const w = v[i - 1]; // attr="${true/false}" ausschreiben (aria-pressed & Co.), sonst heißt false "nichts"
  return a + (typeof w === 'boolean' && a.endsWith('="') ? w : out(w)) + x;
}));
export const put = (el, h) => { el.innerHTML = out(h); };
/** Wie put, aber nur bei echter Änderung: So springt beim Tippen einer Notiz nichts. */
export const refill = (el, h) => { const s = out(h); if (el.filled !== s) { el.filled = s; el.innerHTML = s; } };
export const cx = (...c) => c.filter(Boolean).join(' ');
