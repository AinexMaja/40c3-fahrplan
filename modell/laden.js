// Lädt das Modell beim ersten Start von Hugging Face und prüft es. Danach geht es ohne Internet.
import { createHash, randomUUID } from 'node:crypto';
import { createWriteStream, existsSync, mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

async function load(url, file, sha256) {
  const part = `${file}.${randomUUID()}.teil`, hash = createHash('sha256');
  mkdirSync(dirname(file), { recursive: true });
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(20 * 60e3) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    await pipeline(Readable.fromWeb(res.body), async function* (chunks) { for await (const c of chunks) { hash.update(c); yield c; } }, createWriteStream(part));
    const got = hash.digest('hex');
    if (got !== sha256) throw new Error(`Prüfsumme ist ${got}`);
    renameSync(part, file); // Erst jetzt gilt die Datei als vorhanden
  } finally { rmSync(part, { force: true }); }
}

/** Jede Fassung hat einen eigenen Ordner. So läuft beim Wechsel die vorige Version ungestört weiter. */
export async function fetchModel(dir, { name, revision, files }) {
  const root = join(dir, revision);
  for (const [path, sha256] of Object.entries(files)) {
    const file = join(root, name, path);
    if (existsSync(file)) continue;
    console.log(`Lade ${path}`);
    for (let left = 3; ; left--) {
      try { await load(`https://huggingface.co/${name}/resolve/${revision}/${path}`, file, sha256); break; } catch (e) {
        if (left <= 1) throw new Error(`${path} konnte nicht geladen werden: ${e.message}`);
        await new Promise((ok) => setTimeout(ok, 5e3));
      }
    }
  }
  return root;
}

/** Räumt Modelle früherer Versionen weg, sobald das aktuelle läuft. */
export function removeOthers(dir, revision) {
  for (const d of readdirSync(dir)) if (/^[0-9a-f]{40}$/.test(d) && d !== revision) rmSync(join(dir, d), { recursive: true, force: true });
}
