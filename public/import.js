// Favoriten aus EventFahrplan-JSON oder geteiltem Text erkennen; JSON kann zusätzlich ausgeblendete Termine enthalten.

const MAX_IMPORT_BYTES = 5 * 1024 * 1024;
const oversized = () => new Error('Der Import darf höchstens 5 MiB groß sein.');

export async function readImportInput({ text = '', file }) {
  if (file) {
    if (text.trim()) throw new Error('Wähle eine Datei aus oder füge Text ein.');
    if (file.size > MAX_IMPORT_BYTES) throw oversized();
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
    } catch {
      throw new Error('Die Datei konnte nicht als UTF-8-Text gelesen werden.');
    }
  }
  if (text.length > MAX_IMPORT_BYTES || new TextEncoder().encode(text).length > MAX_IMPORT_BYTES) throw oversized();
  if (/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/.test(text)) throw new Error('Der Import enthält ungültige Textzeichen.');
  if (!text.trim()) throw new Error('Füge Text ein oder wähle eine Datei aus.');
  return text;
}

const slugOf = (url) => { const m = /\/event\/(?:detail\/)?([^/?#\s]+)/.exec(url || ''); return m ? m[1].toLowerCase() : ''; };
const plain = (s) => String(s || '').normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();

/** @returns {{ ids: string[], hiddenIds: string[], unknown: string[] }} */
export function findImport(text, events) {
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
  const found = new Set(), hidden = new Set(), unknown = [];
  const add = (id, label, target = found) => { if (id) target.add(id); else if (label) unknown.push(label.slice(0, 200)); };
  function readLectures(lectures, target) {
    if (!Array.isArray(lectures)) return;
    for (const l of lectures) {
      const key = l?.lecture_id;
      const id = typeof key === 'string' || typeof key === 'number' ? String(key) : '';
      const title = typeof l?.title === 'string' ? l.title : '';
      const url = typeof l?.url === 'string' ? l.url : '';
      const start = typeof l?.starts_at === 'string' ? Date.parse(l.starts_at) : NaN;
      const lower = id.toLowerCase();
      const match = ids.has(id) ? id : lower;
      add(ids.has(match) ? match : bySlug.get(slugOf(url)) || titled(title, start), title || id || url, target);
    }
  }

  let json = null;
  try { json = JSON.parse(text); } catch { /* kein JSON, also Text */ }
  if (Array.isArray(json?.lectures) || Array.isArray(json?.hidden_lectures)) {
    readLectures(json.lectures, found);
    readLectures(json.hidden_lectures, hidden);
  } else {
    for (const block of String(text).split(/^[^\S\r\n\u2028\u2029]*-{3,}[^\S\r\n\u2028\u2029]*$/m)) {
      const hits = [...block.matchAll(/https?:\/\/\S+/g)].map((m) => bySlug.get(slugOf(m[0]))).filter(Boolean);
      if (hits.length) { hits.forEach((id) => add(id)); continue; }
      const [title, when] = block.trim().split(/\r?\n/, 2);
      if (title) add(titled(title), when && /\d{1,2}[:.]\d{2}/.test(when) ? title : null);
    }
  }
  return { ids: [...found], hiddenIds: [...hidden], unknown };
}
