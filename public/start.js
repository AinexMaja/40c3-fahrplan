// Sicherheitsnetz: Läuft unabhängig von der App und hilft, wenn sie gar nicht erst startet (z. B. wegen beschädigter Dateien im Zwischenspeicher).
(() => {
  /** App-Dateien frisch holen. Favoriten, Notizen und Konto liegen woanders und bleiben unberührt. */
  async function repair() {
    try {
      if (navigator.onLine) {
        for (const r of await navigator.serviceWorker?.getRegistrations() || []) await r.unregister();
        for (const k of await caches.keys()) if (k !== 'daten') await caches.delete(k);
      }
    } catch { /* dann eben nur neu laden */ }
    location.reload();
  }
  addEventListener('error', (ev) => {
    if (window.appStarted || !navigator.onLine) return;
    if (ev.target !== window && ev.target.tagName !== 'SCRIPT') return;
    try { if (sessionStorage.repaired) return; sessionStorage.repaired = 1; } catch { return; }
    repair();
  }, true);
  setTimeout(() => {
    if (window.appStarted) return;
    const box = document.createElement('p'), b = document.createElement('button');
    box.className = 'empty'; box.textContent = 'Der Start dauert länger als sonst. / Starting takes longer than usual. ';
    b.className = 'btn'; b.textContent = 'Neu laden / Reload'; b.onclick = repair;
    box.append(b); document.querySelector('#list').replaceChildren(box);
  }, 8000);
})();
