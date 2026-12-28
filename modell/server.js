// Rechnet Texte in Bedeutungsvektoren um. Eigener Dienst, damit Planlos auch ohne ihn läuft.
// Speichert und protokolliert keine Texte.
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { env, pipeline } from '@huggingface/transformers';
import { fetchModel, removeOthers } from './laden.js';

// Anderes Modell: hier Name, Fassung (Commit bei Hugging Face) und Prüfsummen ändern, dazu PREFIX und dtype
// prüfen. Der Dienst lädt es beim Start, und die App berechnet alle Vektoren neu.
const MODEL = {
  name: 'onnx-community/embeddinggemma-300m-ONNX',
  revision: '5090578d9565bb06545b4552f76e6bc2c93e4a66',
  files: {
    'config.json': '6e1f06404b7163e0325ed2ea3e6781cde50f4a50b31780a95ad0d30e8404d77b',
    'tokenizer.json': '4dda02faaf32bc91031dc8c88457ac272b00c1016cc679757d1c441b248b9c47',
    'tokenizer_config.json': '3ca953eea6c3c9fcda9cf3df22949ff18b216f7c74bd6459230f3f1013953f3a',
    'onnx/model_quantized.onnx': '172efde319fe1542dc41f31be6154910b05b78f7a861c265c4600eec906bd6d8',
    'onnx/model_quantized.onnx_data': '705626e28e4c23c82ade34566b4197d97f534c12275fa406dfb71e9937d388c0',
  },
};
const ID = `${MODEL.name}@${MODEL.revision}`;
const PREFIX = { query: 'task: search result | query: ', text: 'title: none | text: ' };
const dir = process.env.MODEL_DIR || fileURLToPath(new URL('models', import.meta.url));
env.localModelPath = await fetchModel(dir, MODEL);
env.allowRemoteModels = false;
env.useFSCache = false;
const threads = Number(process.env.THREADS) || 2;
const model = await pipeline('feature-extraction', MODEL.name, { dtype: 'q8', session_options: { intraOpNumThreads: threads, interOpNumThreads: 1 } });
removeOthers(dir, MODEL.revision);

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
    res.setHeader('X-Modell', ID); // daran merkt die App einen Wechsel
    res.end(await new Promise((ok, no) => { queue.push({ kind, text, ok, no, gone: () => res.destroyed }); work(); }));
  } catch (e) { console.error('Fehler:', e.name); if (!res.headersSent) res.writeHead(503); res.end(); }
}).listen(Number(process.env.PORT) || 3100, () => console.log('Modell bereit'));
