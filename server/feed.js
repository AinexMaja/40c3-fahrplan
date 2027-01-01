import { FEED, FEED_V1, normalize, reconcile, recordings } from '../public/schedule.js';
import { C3NAV, finder, places } from './c3nav.js';
import { MEDIA, normalizeVideos } from '../public/videos.js';

const URL_ = process.env.SCHEDULE_URL || FEED;
const URL_REC = process.env.RECORDING_URL || FEED_V1;
const URL_MEDIA = process.env.MEDIA_URL || MEDIA;
const URL_NAV = process.env.C3NAV_URL || `${C3NAV}/api/v2/map/locations/`;
const get = async (url, headers = {}) => {
  const res = await fetch(url, { headers: { 'User-Agent': 'planlos-pwa/1.0', ...headers }, signal: AbortSignal.timeout(60e3) });
  if (!res.ok && res.status !== 304) throw new Error(`HTTP ${res.status}`);
  return res;
};
/** Eine Quelle, die nur bei Änderungen neu geladen wird. */
function source(url, headers) {
  let etag = null;
  return {
    /** null: unverändert. Sonst die Daten; erst nach `keep` gilt dieser Stand als bekannt. */
    async load() {
      const res = await get(url, { ...headers, ...(etag && { 'If-None-Match': etag }) });
      if (res.status === 304) return null;
      etag = null;
      return { data: await res.json(), keep() { etag = res.headers.get('etag'); } };
    },
    forget() { etag = null; },
  };
}
/** Fehler melden und weitermachen: Dann gilt der letzte bekannte Stand weiter. */
const guarded = (message, fn) => async () => {
  try { return await fn(); } catch (e) { console.error(message, e.message); }
};

const VIEWS_EVERY = 60 * 60e3;

/** Holt regelmäßig den Fahrplan, merkt sich den Stand und protokolliert Änderungen. */
export function createFeed(db, onSchedule = () => {}) {
  const schedule = source(URL_), media = source(URL_MEDIA), nav = source(URL_NAV, { 'X-API-Key': 'anonymous' });
  let viewsAt = 0;
  const insert = db.prepare('INSERT INTO changes (data) VALUES (?)');

  function ingest(raw, now = Date.now()) {
    const next = normalize(raw, db.getKv('rec') || {}, finder(db.getKv('places') || {}));
    return db.tx(() => {
      const r = reconcile(db.getKv('schedule'), next, db.getKv('missing') || {}, now);
      const text = JSON.stringify(r.schedule);
      if (text !== JSON.stringify(db.getKv('schedule'))) db.setKv('schedule', r.schedule);
      db.setKv('missing', r.missing);
      db.setKv('checked', now);
      for (const c of r.changes) insert.run(JSON.stringify(c));
      return r;
    });
  }

  /** true, wenn es geklappt hat */
  const updateRecordings = guarded('Aufzeichnungsdaten konnten nicht geladen werden:', async () => {
    db.setKv('rec', recordings(await (await get(URL_REC)).json()));
    return true;
  });

  const poll = guarded('Fahrplan konnte nicht geladen werden:', async () => {
    // Solange der Massen-Schutz wartet, immer neu abgleichen (kein 304)
    if (Object.keys(db.getKv('missing') || {}).length > 0) schedule.forget();
    const fresh = await schedule.load();
    if (!fresh) { db.setKv('checked', Date.now()); onSchedule(db.getKv('schedule')); return; }
    const complete = await updateRecordings(), r = ingest(fresh.data);
    onSchedule(r.schedule);
    if (complete) fresh.keep();
    console.log(`Fahrplan: ${r.schedule.events.length} Termine, ${r.changes.length} Änderungen, ${Object.keys(r.missing).length} zurückgehalten`);
  });

  const pollVideos = guarded('Videoliste konnte nicht geladen werden:', async () => {
    const fresh = await media.load();
    if (!fresh) return;
    const videos = normalizeVideos(fresh.data), known = db.getKv('videos');
    if (!videos.length && known?.length) throw new Error('Liste ist plötzlich leer'); // lieber den alten Stand behalten
    const text = JSON.stringify(videos), now = Date.now();
    // Aufrufe ändern sich ständig. Nur ihretwegen soll nicht jedes Handy alle paar Minuten die ganze Liste neu laden.
    const bare = (list) => JSON.stringify(list?.map((v) => ({ ...v, views: 0, updated: 0 })));
    if (bare(videos) === bare(known) && known.some((v) => v.views) && now - viewsAt < VIEWS_EVERY) return;
    if (text !== JSON.stringify(known)) {
      db.setKv('videos', videos); viewsAt = now;
      console.log(`Videos: ${videos.length} auf media.ccc.de`);
    }
    fresh.keep();
  });

  const pollPlaces = guarded('Orte von c3nav konnten nicht geladen werden:', async () => {
    const fresh = await nav.load();
    if (!fresh) return;
    const next = places(fresh.data);
    fresh.keep();
    if (JSON.stringify(next) === JSON.stringify(db.getKv('places'))) return;
    db.setKv('places', next);
    console.log(`c3nav: ${Object.keys(next.name).length} Orte`);
    schedule.forget(); await poll(); // Fahrplan mit den neuen Orten noch einmal einlesen
  });

  return { ingest, poll, pollVideos, pollPlaces };
}
