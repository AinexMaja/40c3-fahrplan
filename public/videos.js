// Aufzeichnungen von media.ccc.de: einlesen (Server) und passende Datei auswählen (App).
export const MEDIA = 'https://api.media.ccc.de/public/conferences/40c3';
export const MEDIA_EVENT = 'https://api.media.ccc.de/public/events/';

const LANGS = { deu: 'de', eng: 'en', fra: 'fr', spa: 'es', nld: 'nl', pol: 'pl', rus: 'ru', por: 'pt', ita: 'it' };
export const NAMES = { de: 'Deutsch', en: 'Englisch', fr: 'Französisch', es: 'Spanisch', nl: 'Niederländisch', pl: 'Polnisch', ru: 'Russisch', pt: 'Portugiesisch', it: 'Italienisch' };
const short = (l) => LANGS[l] || String(l || '').slice(0, 3);
const from = (url, host) => (typeof url === 'string' && url.startsWith(`https://${host}/`) ? url : '');

/** Kompakte Liste aller Aufzeichnungen, neueste zuerst. Die Kennung ist dieselbe wie im Fahrplan. */
export function normalizeVideos(raw) {
  if (!Array.isArray(raw?.events)) throw new Error('Unerwartetes Format von media.ccc.de');
  return raw.events.filter((e) => e?.guid && e.title).map((e) => ({
    id: String(e.guid), title: String(e.title), people: (e.persons || []).map(String), lang: short(e.original_language),
    secs: Number(e.duration || e.length) || 0, start: Date.parse(e.date) || 0, released: Date.parse(e.release_date) || 0,
    updated: Date.parse(e.updated_at) || 0,
    thumb: from(e.thumb_url, 'static.media.ccc.de'), link: from(e.frontend_link, 'media.ccc.de'),
  })).sort((a, b) => b.released - a.released || b.start - a.start || a.title.localeCompare(b.title));
}

/** Auswahlmöglichkeiten für den Player: jede Sprache in HD, dazu eine datensparende Fassung und nur Ton. */
export function sources(recordings, original) {
  const list = (recordings || []).map((r) => ({ ...r, langs: String(r.language || '').split('-').map(short), url: from(r.recording_url, 'cdn.media.ccc.de') })).filter((r) => r.url);
  // Bei Dateien mit mehreren Tonspuren spielt der Browser die erste: das Original
  const mp4 = list.filter((r) => r.mime_type === 'video/mp4'), video = mp4.length ? mp4 : list.filter((r) => /^video\//.test(r.mime_type));
  const out = [], add = (kind, r, label) => { if (r && !out.some((o) => o.url === r.url)) out.push({ kind, label, url: r.url, mb: Number(r.size) || 0 }); };
  const single = (r) => r.langs.length === 1, name = (l) => NAMES[l] || l.toUpperCase();
  const hd = video.filter((r) => r.high_quality), sd = video.filter((r) => !r.high_quality);
  add('hd', hd.find((r) => single(r) && r.langs[0] === original) || hd.find((r) => r.langs[0] === original) || hd[0], `${name(original)} (Original)`);
  for (const r of hd) if (single(r) && r.langs[0] !== original) add('hd', r, `${name(r.langs[0])} (Übersetzung)`);
  add('sd', sd.find((r) => r.langs[0] === original) || sd[0], 'Datensparend');
  const audio = list.filter((r) => r.mime_type === 'audio/mpeg');
  add('audio', audio.find((r) => r.langs[0] === original) || audio[0], 'Nur Ton');
  return out;
}
