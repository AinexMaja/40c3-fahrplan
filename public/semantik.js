// Ähnliche Veranstaltungen und Empfehlungen. Rechnet auf dem Gerät, damit private Favoriten dort bleiben.
// Daten von /api/aehnlich: { groups: [[ids einer Reihe]], near: [[gruppe, wert, gruppe, wert …]], formal: [gruppen] }

const SIMILAR = 35;   // ab diesem Wert (von 100) gilt etwas als ähnlich
const TWIN = 90;      // praktisch dieselbe Veranstaltung, etwa noch einmal auf Englisch
const PER_FAV = 2;    // so viele Empfehlungen höchstens wegen desselben Favoriten
let index = { of: null, map: new Map() };
function groupOf(data, id) {
  if (index.of !== data) index = { of: data, map: new Map(data.groups.flatMap((ids, g) => ids.map((x) => [x, g]))) };
  return index.map.get(id);
}
const pairs = (list) => Array.from({ length: list.length / 2 }, (_, i) => [list[2 * i], list[2 * i + 1]]);
const twinIn = (data, g, others) => pairs(data.near[g]).some(([n, s]) => s >= TWIN && others.has(n));
/** Der nächste Termin einer Reihe, der noch nicht begonnen hat. */
export const nextOf = (ids, byId, now) => ids.map((id) => byId.get(id)).filter((e) => e && e.start > now).sort((a, b) => a.start - b.start)[0];

/** Vorbei ist nur noch interessant, was es als Video gibt. */
export function similar(data, id, byId, { now = Date.now(), video = () => false, max = 4 } = {}) {
  const g = data && groupOf(data, id);
  if (g == null) return [];
  return pairs(data.near[g]).filter(([, s]) => s >= SIMILAR)
    .map(([n]) => nextOf(data.groups[n], byId, now) || data.groups[n].map((x) => byId.get(x)).find((e) => e && video(e.id))).filter(Boolean).slice(0, max);
}

/**
 * IDs der besten Vorschläge zuerst; `why` ist der Favorit, der am besten dazu passt, und zählt nur für PER_FAV.
 * `pick` wählt aus einer Reihe den Termin aus, normalerweise den nächsten. Ohne Ergebnis fällt die Reihe weg.
 */
export function recommend(data, favs, byId, { now = Date.now(), pick = (ids) => nextOf(ids, byId, now), max = 20 } = {}) {
  if (!data) return [];
  const mine = new Map(), formal = new Set(data.formal), found = new Map(), count = new Map(), basis = new Set(), taken = new Set(), out = [];
  for (const id of favs) { const g = groupOf(data, id); if (g != null && !mine.has(g)) mine.set(g, id); }
  for (const [g, why] of mine) {
    if (formal.has(g) || twinIn(data, g, basis)) continue;
    basis.add(g);
    for (const [n, s] of pairs(data.near[g])) if (!mine.has(n) && !twinIn(data, n, mine)) found.set(n, [...(found.get(n) || []), [s, why]]);
  }
  const ranked = [...found].map(([n, list]) => { // Der beste Treffer zählt, die nächsten zwei ein wenig mit
    list.sort((a, b) => b[0] - a[0]);
    return { n, why: list[0][1], score: list[0][0] + .3 * (list[1]?.[0] || 0) + .15 * (list[2]?.[0] || 0) };
  }).sort((a, b) => b.score - a.score);
  for (const { n, why } of ranked) {
    const e = pick(data.groups[n]), used = count.get(why) || 0;
    if (!e || used >= PER_FAV || twinIn(data, n, taken)) continue;
    taken.add(n); count.set(why, used + 1); out.push(e.id);
    if (out.length >= max) break;
  }
  return out;
}
