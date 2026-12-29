// QR-Codes mit der Kamera lesen. Die Bilder werden nur hier ausgewertet und verlassen das Gerät nicht.

export const canScan = () => !!navigator.mediaDevices?.getUserMedia;

/** Zeigt die Kamera in `video` und liefert, was `pick` aus einem gelesenen Text macht. Nach `signal` kommt null. */
export async function scan(video, pick, signal) {
  const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } } });
  try {
    await import('./vendor/jsqr.js');
    if (signal.aborted) return null;
    video.srcObject = stream;
    video.play().catch(() => {}); // bricht ab, wenn der Dialog vorher zugeht
    const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d', { willReadFrequently: true });
    while (!signal.aborted) {
      const scale = Math.min(1, 800 / Math.max(video.videoWidth, video.videoHeight));
      if (video.readyState >= 2 && video.videoWidth) {
        const w = canvas.width = Math.round(video.videoWidth * scale), h = canvas.height = Math.round(video.videoHeight * scale);
        ctx.drawImage(video, 0, 0, w, h);
        const hit = globalThis.jsQR(ctx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: 'dontInvert' });
        const found = hit && pick(hit.data);
        if (found) return found;
      }
      await new Promise((ok) => setTimeout(ok, 120));
    }
    return null;
  } finally {
    for (const t of stream.getTracks()) t.stop();
    video.srcObject = null;
  }
}
