// Rechnet Texte in Bedeutungsvektoren um. Eigener Dienst, damit der Fahrplan auch ohne ihn läuft.
// Speichert und protokolliert keine Texte.
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { env, pipeline } from '@huggingface/transformers';

const MODEL = 'onnx-community/embeddinggemma-300m-ONNX';
const PREFIX = { query: 'task: search result | query: ', text: 'title: none | text: ' };
env.cacheDir = process.env.MODEL_DIR || fileURLToPath(new URL('models', import.meta.url));
env.allowRemoteModels = process.env.MODEL_DOWNLOAD === '1';
const threads = Number(process.env.THREADS) || 2;
const model = await pipeline('feature-extraction', MODEL, { dtype: 'q8', session_options: { intraOpNumThreads: threads, interOpNumThreads: 1 } });

const queue = []; let busy = false;
/** Immer nur eine Berechnung auf einmal; Suchen kommen vor neuen Veranstaltungen dran. */
async function work() {
  if (busy) return;
  busy = true;
  while (queue.length) {
    const job = queue.splice(Math.max(0, queue.findIndex((j) => j.kind === 'query')), 1)[0];
    if (job.gone()) continue; // niemand wartet mehr
    try { job.ok(Buffer.from(new Float32Array((await model(PREFIX[job.kind] + job.text, { pooling: 'mean', normalize: true })).data).buffer)); } catch (e) { job.no(e); }
  }
  busy = false;
}

createServer(async (req, res) => {
  if (req.method === 'GET') return res.end('ok');
  try {
    let size = 0; const parts = [];
    for await (const c of req) { size += c.length; if (size > 20_000) throw new Error('Zu lang'); parts.push(c); }
    const { kind, text } = JSON.parse(Buffer.concat(parts));
    if (!Object.hasOwn(PREFIX, kind) || typeof text !== 'string' || queue.length >= 20) throw new Error('Abgelehnt');
    res.end(await new Promise((ok, no) => { queue.push({ kind, text, ok, no, gone: () => res.destroyed }); work(); }));
  } catch (e) { console.error('Fehler:', e.name); if (!res.headersSent) res.writeHead(503); res.end(); }
}).listen(Number(process.env.PORT) || 3100, () => console.log('Modell bereit'));
