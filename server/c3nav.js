// Ordnet Orte aus dem Fahrplan den Räumen auf der c3nav-Karte zu.
export const C3NAV = 'https://40c3.c3nav.de';
const GUID = /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/g;
const PLACES = ['space', 'area', 'poi'];

/** „Emacs assembly table" und „Emacs" meinen denselben Ort. */
const key = (s) => s.toLowerCase().replace(/^call for art:|^[ab]\d\/\d_/, '').replace(/\b(the|assembly|table|habitat)\b/g, '').replace(/[^\p{L}\p{N}]/gu, '');

/** Macht aus der großen Ortsliste von c3nav zwei kleine Verzeichnisse. c3nav hinterlegt bei vielen Orten die Hub-GUID im Suchtext. */
export function places(list) {
  if (!Array.isArray(list) || !list.length) throw new Error('Unerwartetes Format der c3nav-Orte');
  const guid = {}, name = {};
  for (const kind of PLACES) for (const p of list) {
    if (p.locationtype !== kind || !p.title || !/^[\w:-]+$/.test(p.effective_slug || '')) continue;
    const place = { slug: p.effective_slug, title: p.title };
    for (const g of (p.add_search || '').match(GUID) || []) guid[g] ??= place;
    const k = key(p.title);
    if (k && !/^(tbd|tba)$/.test(k)) name[k] ??= place;
  }
  return { guid, name };
}

/** Liefert { slug } für den genauen Ort, { slug, title } wenn nur die Assembly drumherum bekannt ist, sonst nichts. */
export const finder = ({ guid = {}, name = {} } = {}) => (room, where) => {
  const own = (o, k) => (k && Object.hasOwn(o, k) ? o[k] : null);
  const exact = own(guid, room?.guid) || own(name, key(where));
  if (exact) return { slug: exact.slug };
  return own(guid, room?.parent?.guid) || undefined;
};
