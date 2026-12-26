// Favoriten aus anderen Fahrplan-Apps erkennen: JSON- oder Text-Teilen von EventFahrplan ("40C3 Fahrplan"),
// aber auch jeder andere Text, in dem Hub-Links zu Veranstaltungen stehen.

const slugOf = (url) => { const m = /\/event\/(?:detail\/)?([^/?#\s]+)/.exec(url || ''); return m ? m[1].toLowerCase() : ''; };
const plain = (s) => String(s || '').normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();

/** @returns {{ ids: string[], unknown: string[] }} gefundene Veranstaltungen und Titel ohne Treffer */
export function findFavorites(text, events) {
  const ids = new Set(events.map((e) => e.id)), bySlug = new Map(), byTitle = new Map();
  for (const e of events) {
    const slug = slugOf(e.url), title = plain(e.title);
    if (slug) bySlug.set(slug, e.id);
    byTitle.set(title, [...(byTitle.get(title) || []), e]);
  }
  /** Titel nur nehmen, wenn er eindeutig ist (manche Workshops gibt es mehrmals). */
  const titled = (title, start) => {
    const list = byTitle.get(plain(title)) || [];
    return (list.find((e) => e.start === start) || (list.length === 1 ? list[0] : null))?.id;
  };
  const found = new Set(), unknown = [];
  const add = (id, label) => { if (id) found.add(id); else if (label) unknown.push(String(label).slice(0, 200)); };

  let json = null;
  try { json = JSON.parse(text); } catch { /* kein JSON, also Text */ }
  if (Array.isArray(json?.lectures)) {
    for (const l of json.lectures) {
      const id = String(l?.lecture_id || '').toLowerCase();
      add(ids.has(id) ? id : bySlug.get(slugOf(l?.url)) || titled(l?.title, Date.parse(l?.starts_at)), l?.title);
    }
  } else {
    for (const block of String(text).split(/^\s*-{3,}\s*$/m)) {
      const hits = [...block.matchAll(/https?:\/\/\S+/g)].map((m) => bySlug.get(slugOf(m[0]))).filter(Boolean);
      if (hits.length) { hits.forEach((id) => add(id)); continue; }
      const [title, when] = block.trim().split('\n');
      if (title) add(titled(title), when && /\d{1,2}[:.]\d{2}/.test(when) ? title : null);
    }
  }
  return { ids: [...found], unknown };
}
