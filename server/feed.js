import { FEED, FEED_V1, normalize, reconcile, recordings } from '../public/schedule.js';
import { MEDIA, normalizeVideos } from '../public/videos.js';

const URL_ = process.env.SCHEDULE_URL || FEED;
const URL_REC = process.env.RECORDING_URL || FEED_V1;
const URL_MEDIA = process.env.MEDIA_URL || MEDIA;
const get = (url, headers = {}) => fetch(url, { headers: { 'User-Agent': 'fahrplan-pwa/1.0', ...headers }, signal: AbortSignal.timeout(60e3) });

/** Holt regelmäßig den Fahrplan, merkt sich den Stand und protokolliert Änderungen. */
export function createFeed(db) {
  let etag = null;
  const insert = db.prepare('INSERT INTO changes (data) VALUES (?)');

  function ingest(raw, now = Date.now()) {
    const next = normalize(raw, db.getKv('rec') || {});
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

  async function updateRecordings() {
    try {
      const res = await get(URL_REC);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      db.setKv('rec', recordings(await res.json()));
      return true;
    } catch (e) {
      console.error('Aufzeichnungsdaten konnten nicht geladen werden:', e.message);
      return false; // Dann gilt der letzte bekannte Stand weiter
    }
  }

  async function poll() {
    try {
      // Solange der Massen-Schutz wartet, immer neu abgleichen (kein 304)
      const waiting = Object.keys(db.getKv('missing') || {}).length > 0;
      const res = await get(URL_, etag && !waiting ? { 'If-None-Match': etag } : {});
      if (res.status === 304) { db.setKv('checked', Date.now()); return; }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const raw = await res.json(), complete = await updateRecordings();
      const r = ingest(raw);
      etag = complete ? res.headers.get('etag') : null;
      console.log(`Fahrplan: ${r.schedule.events.length} Termine, ${r.changes.length} Änderungen, ${Object.keys(r.missing).length} zurückgehalten`);
    } catch (e) {
      console.error('Fahrplan konnte nicht geladen werden:', e.message);
    }
  }
  let mediaEtag = null;
  async function pollVideos() {
    try {
      const res = await get(URL_MEDIA, mediaEtag ? { 'If-None-Match': mediaEtag } : {});
      if (res.status === 304) return;
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const videos = normalizeVideos(await res.json()), known = db.getKv('videos') || [];
      if (!videos.length && known.length) throw new Error('Liste ist plötzlich leer'); // lieber den alten Stand behalten
      if (JSON.stringify(videos) !== JSON.stringify(known)) {
        db.setKv('videos', videos);
        console.log(`Videos: ${videos.length} auf media.ccc.de`);
      }
      mediaEtag = res.headers.get('etag');
    } catch (e) {
      console.error('Videoliste konnte nicht geladen werden:', e.message);
    }
  }
  return { ingest, poll, pollVideos };
}
