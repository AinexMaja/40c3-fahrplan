// Hält die App-Dateien offline bereit. Daten liegen in IndexedDB, nicht hier.
const CACHE = 'fahrplan-__VERSION__';
const FILES = '__FILES__';

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE && k !== 'daten').map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
// Eine neue Version wartet, bis die App sie anfordert oder ganz geschlossen war. So mischen sich nie alte und neue Dateien.
self.addEventListener('message', (e) => { if (e.data === 'aktivieren') self.skipWaiting(); });
/** Aus dem Teilen-Menü (Android): Text nur auf dem Gerät ablegen und in der App zur Auswahl anzeigen. */
async function receive(request) {
  const form = await request.formData();
  const text = (form.get('text') || [form.get('title'), form.get('url')].filter(Boolean).join('\n')).toString().slice(0, 5e6);
  const db = await new Promise((ok, no) => {
    const r = indexedDB.open('fahrplan', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
  });
  await new Promise((ok, no) => {
    const tx = db.transaction('kv', 'readwrite');
    tx.objectStore('kv').put(text, 'shared'); tx.oncomplete = ok; tx.onerror = () => no(tx.error);
  });
  db.close();
}

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method === 'POST' && url.origin === location.origin && url.pathname === '/teilen') {
    e.respondWith(receive(e.request).catch(console.error).then(() => Response.redirect('/#/import', 303)));
    return;
  }
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  // Das Manifest immer frisch: Sonst installiert Chrome die App mit einem veralteten Stand (z. B. ohne Teilen-Ziel)
  if (url.pathname === '/manifest.webmanifest') {
    e.respondWith(fetch(e.request).catch(() => caches.match(url.pathname)));
    return;
  }
  const key = e.request.mode === 'navigate' ? '/' : url.pathname;
  e.respondWith(caches.open(CACHE).then((c) => c.match(key)).then((hit) => hit || fetch(e.request)));
});
