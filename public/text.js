// Texte in der gewählten Sprache, dazu Zeiten und Daten.
import { LANGUAGES, translate } from './i18n.js';
import { Html, esc, out } from './html.js';
import { S } from './store.js';

/** Text in der gewählten Sprache; {platzhalter} dürfen auch HTML sein. */
export function tr(text, params) {
  const s = translate(text, S.lang);
  if (!params) return s;
  const parts = s.split(/\{(\w+)\}/), rich = Object.values(params).some((v) => v instanceof Html);
  const res = parts.map((x, i) => (i % 2 ? (rich ? out(params[x]) : params[x]) : rich ? esc(x) : x)).join('');
  return rich ? new Html(res) : res;
}
export const plural = (n, one, many) => (n === 1 ? tr(one) : tr(many, { n }));

const TZ = 'Europe/Berlin';
export const locale = () => LANGUAGES[S.lang][1];
const fmt = (o) => { const f = {}; return (ms) => (f[S.lang] ??= new Intl.DateTimeFormat(locale(), { timeZone: TZ, ...o })).format(ms); };
export const langName = (code) => { // „Deutsch", „German", „Alemán"
  let name; try { name = new Intl.DisplayNames([locale()], { type: 'language' }).of(code); } catch { /* unbekannter Code */ }
  return name && name !== code ? name[0].toUpperCase() + name.slice(1) : code.toUpperCase();
};
export const time = fmt({ hour: '2-digit', minute: '2-digit' });
export const weekday = fmt({ weekday: 'short' });
export const date = fmt({ day: 'numeric', month: 'numeric' });
export const stamp = fmt({ weekday: 'short', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });
export const fullDate = fmt({ day: 'numeric', month: 'numeric', year: 'numeric' });
