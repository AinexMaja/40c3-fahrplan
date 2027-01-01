// Lokaler Speicher, Verschlüsselung und Abgleich mit dem Server.
import { PRIV_MAX } from './limits.js';
import { mergeTabs } from './merge.js';
import { FEED, normalize, reconcile } from './schedule.js';

/* ---------- Speicher (IndexedDB) ---------- */
const openDb = () => new Promise((ok, no) => {
  const r = indexedDB.open('fahrplan', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('kv');
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
});
let open = openDb();
open.catch(() => {});
async function idb(mode, fn) {
  const tx = (await open).transaction('kv', mode), req = fn(tx.objectStore('kv'));
  return new Promise((ok, no) => { tx.oncomplete = () => ok(req?.result); tx.onerror = tx.onabort = () => no(tx.error); });
}

const DEFAULTS = {
  // Fahrplan
  schedule: null, etag: null, changes: [], lastSeen: null, viewed: null, seenKeys: [], checked: 0, missing: {}, directAt: 0,
  videos: [], videosEtag: null, near: null, nearEtag: null,
  // Favoriten: pub ist für Freunde sichtbar, priv verlässt das Gerät nur verschlüsselt. { id: { on, t, sent, known } }
  // sent: dieser Stand ist beim Server; known: der Server kennt vielleicht einen früheren Stand
  pub: {}, priv: {}, privDirty: false, privVer: 0,
  // Konto
  open: false, // Konten ohne Einladung, entscheidet der Server
  account: null, pending: null, revoked: false, social: null, theme: 'dark', color: '#75B54B', lang: 'de', layout: 'rooms', planLayout: 'calendar', videoSort: 'views',
  shared: null, // Text aus dem Teilen-Menü, wartet auf den Import
};
export const S = { ...DEFAULTS };
export const status = { loaded: false, online: null, syncError: null, tooBig: false };

const listeners = new Set();
export const onChange = (fn) => listeners.add(fn);
const emit = () => listeners.forEach((fn) => fn());
const tabs = 'BroadcastChannel' in self ? new BroadcastChannel('fahrplan') : null;

async function readAll() {
  const found = {};
  await idb('readonly', (s) => { for (const k of Object.keys(DEFAULTS)) { const r = s.get(k); r.onsuccess = () => { found[k] = r.result ?? structuredClone(DEFAULTS[k]); }; } });
  return found;
}
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
/**
 * Liest alles vom Gerät. Der Speicher kann hängen, etwa wenn das Handy eine andere Instanz der App mitten im Schreiben
 * eingefroren hat. Dann mit neuer Verbindung weiter versuchen; der erste Versuch, der durchkommt, zählt.
 */
export async function load() {
  const tries = [];
  if (new URLSearchParams(location.search).has('haenger')) { // zum Ausprobieren: so tun, als hinge der Speicher zwölf Sekunden
    history.replaceState(null, '', `/${location.hash}`); await wait(12e3);
  }
  for (let pause = 2000; !status.loaded; pause = Math.min(pause * 1.5, 10e3)) {
    tries.push(readAll());
    const found = await Promise.race([Promise.any(tries).catch(() => wait(pause)), wait(pause)]);
    if (found) { Object.assign(S, found); status.loaded = true; } else { open = openDb(); open.catch(() => {}); }
  }
}
/** Notbetrieb, solange der Speicher hängt: nur der Fahrplan, ohne etwas zu speichern. */
export async function loadScheduleOnly() {
  const res = await fetch('/api/schedule', { cache: 'no-cache', signal: AbortSignal.timeout(8e3) }).then((r) => (r.ok ? r : null), () => null) || await caches.match('/api/schedule').catch(() => null);
  const schedule = await res?.json().catch(() => null);
  if (schedule && !status.loaded) S.schedule = schedule;
}
export async function save(...keys) {
  if (!status.loaded) throw new Error('Der Speicher auf deinem Gerät antwortet gerade nicht. Bitte gleich noch einmal versuchen.');
  await idb('readwrite', (s) => { for (const k of keys) s.put(S[k], k); });
  tabs?.postMessage(1);
  emit();
}
if (tabs) tabs.onmessage = async () => {
  if (!status.loaded) return;
  const disk = await readAll();
  // Im anderen Tab abgemeldet oder ein anderes Konto: Dann gilt nur, was gespeichert ist
  const replaced = S.account && S.account.name !== disk.account?.name;
  if (replaced) { Object.assign(S, disk); return emit(); }
  const { save: unsaved, changed, ...favs } = mergeTabs(S, disk);
  Object.assign(S, disk, favs);
  if (changed) revision++; // ein laufender Abgleich kennt das noch nicht
  if (unsaved) await save('pub', 'priv', 'privDirty'); else emit();
};

/* ---------- Kontogeheimnis und Schlüssel ---------- */
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const utf8 = new TextEncoder();
const b64 = (buf) => {
  let s = ''; for (const b of new Uint8Array(buf)) s += String.fromCharCode(b);
  return btoa(s).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
};
const unb64 = (s) => Uint8Array.from(atob(s.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));
const checksum = async (bytes) => new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))[0];

/** 16 zufällige Bytes + Prüfsumme als gut lesbarer Code: 7 Gruppen zu 4 Zeichen. */
async function encodeSecret(bytes) {
  let bits = ''; for (const b of [...bytes, await checksum(bytes)]) bits += b.toString(2).padStart(8, '0');
  return bits.padEnd(140, '0').match(/.{5}/g).map((x) => ALPHABET[parseInt(x, 2)]).join('').match(/.{4}/g).join('-');
}
async function decodeSecret(code) {
  const clean = code.toUpperCase().replace(/[^0-9A-Z]/g, '').replaceAll('O', '0').replace(/[IL]/g, '1');
  if (clean.length !== 28 || [...clean].some((c) => !ALPHABET.includes(c))) return null;
  const bits = [...clean].map((c) => ALPHABET.indexOf(c).toString(2).padStart(5, '0')).join('');
  const all = Uint8Array.from(bits.slice(0, 136).match(/.{8}/g), (x) => parseInt(x, 2));
  const bytes = all.slice(0, 16);
  return all[16] === await checksum(bytes) ? bytes : null;
}
const newSecret = () => encodeSecret(crypto.getRandomValues(new Uint8Array(16)));
export const validCode = async (code) => { const b = await decodeSecret(code); return b ? encodeSecret(b) : null; };

const keyCache = new Map();
async function keys(secret) {
  if (!keyCache.has(secret)) {
    const base = await crypto.subtle.importKey('raw', await decodeSecret(secret), 'HKDF', false, ['deriveBits', 'deriveKey']);
    const p = (info) => ({ name: 'HKDF', hash: 'SHA-256', salt: utf8.encode('fahrplan-v1'), info: utf8.encode(info) });
    keyCache.set(secret, {
      token: b64(await crypto.subtle.deriveBits(p('anmeldung'), base, 256)),
      aes: await crypto.subtle.deriveKey(p('privat'), base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']),
    });
  }
  return keyCache.get(secret);
}
async function encryptPriv(secret) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  // Auf feste Blöcke auffüllen, damit die Länge nicht die genaue Anzahl verrät
  const json = JSON.stringify(S.priv), plain = utf8.encode(json.padEnd(Math.ceil(json.length / 2048) * 2048));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, (await keys(secret)).aes, plain);
  const out = new Uint8Array(12 + data.byteLength); out.set(iv); out.set(new Uint8Array(data), 12);
  return b64(out);
}
async function decryptPriv(secret, blob) {
  const all = unb64(blob);
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: all.slice(0, 12) }, (await keys(secret)).aes, all.slice(12));
  return JSON.parse(new TextDecoder().decode(plain));
}

/* ---------- Server ---------- */
class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }

async function request(path, body, secret) {
  let res;
  try {
    res = await fetch(path, {
      method: body ? 'POST' : 'GET', cache: 'no-store', signal: AbortSignal.timeout(20e3),
      headers: { ...(body && { 'Content-Type': 'application/json' }), ...(secret && { Authorization: `Bearer ${(await keys(secret)).token}` }) },
      body: body && JSON.stringify(body),
    });
  } catch { throw new HttpError(0, 'Server nicht erreichbar. Bist du online?'); }
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) throw new HttpError(res.status, data?.error || 'Der Server hat unerwartet geantwortet.');
  return data;
}

/** Aufruf mit dem eigenen Konto. */
export async function call(path, body) {
  const { secret } = S.account;
  try { return await request(path, body, secret); } catch (e) {
    if (e.status !== 401 || !S.account) throw e;
    if (S.account.secret !== secret) return call(path, body); // der Code wurde währenddessen erneuert
    if (S.pending) { // Schlüsselwechsel kam an, aber die Antwort ging verloren
      const next = S.pending;
      try {
        const r = await request(path, body, next);
        if (S.account) { S.account = { ...S.account, secret: next }; S.pending = null; await save('account', 'pending'); }
        return r;
      } catch (e2) { if (e2.status !== 401) throw e2; }
    }
    S.revoked = true; S.social = null;
    await save('revoked', 'social');
    throw e;
  }
}

/* ---------- Favoriten ---------- */
/** '' | 'public' | 'private' – die jüngste Entscheidung gilt, im Zweifel privat. */
export function favOf(id) {
  const p = S.priv[id], q = S.pub[id];
  if (p?.on && (!q || p.t >= q.t)) return 'private';
  if (q?.on && (!p || q.t >= p.t)) return 'public';
  return '';
}
export const myFavs = () => [...new Set([...Object.keys(S.pub), ...Object.keys(S.priv)])].filter(favOf);

/** Mehrere auf einmal; schon Markiertes bleibt, wie es ist. */
export async function importFavs(ids, to) {
  for (const id of ids) if (!favOf(id)) await setFav(id, to);
}

let revision = 0, timer;
export async function setFav(id, to) {
  const p = S.priv[id], q = S.pub[id];
  const t = Math.max(Date.now(), (p?.t || 0) + 1, (q?.t || 0) + 1);
  const known = q && (q.sent || q.known || !q.on) ? { known: 1 } : {};
  if (to === 'public') S.pub[id] = { on: 1, t, ...known };
  else if (known.known) S.pub[id] = { on: 0, t, ...known }; // sonst käme der alte Stand beim nächsten Abgleich zurück
  else delete S.pub[id]; // War nie auf dem Server – also auch jetzt nichts davon verraten
  if (to === 'private') S.priv[id] = { on: 1, t };
  else if (p) S.priv[id] = { on: 0, t };
  if (to === 'private' || p) S.privDirty = true;
  revision++;
  // Kurz warten: So bleibt Zeit, einen neuen Favoriten noch auf privat zu stellen.
  clearTimeout(timer); timer = setTimeout(sync, 6000);
  await save('pub', 'priv', 'privDirty');
}

/* ---------- Notizen ---------- */
// Liegen mit im verschlüsselten Bereich der privaten Favoriten. Ohne `on` gelten sie nirgends als Favorit.
const NOTE = 'notiz:';
export const NOTE_MAX = 4000;
export const TOO_BIG = 'Deine Notizen sind zusammen zu lang. Notizen und private Favoriten werden erst wieder abgeglichen, wenn du einige kürzt.';
export const noteOf = (id) => S.priv[NOTE + id]?.text || '';
let noteTimer = null;
export function setNote(id, text) {
  const old = S.priv[NOTE + id];
  if ((old?.text || '') === text) return;
  S.priv[NOTE + id] = { text: text.slice(0, NOTE_MAX), t: Math.max(Date.now(), (old?.t || 0) + 1) };
  S.privDirty = true; revision++;
  clearTimeout(noteTimer); noteTimer = setTimeout(saveNotes, 500); // nicht bei jedem Buchstaben speichern
}
export async function saveNotes() {
  if (!noteTimer) return;
  clearTimeout(noteTimer); noteTimer = null;
  clearTimeout(timer); timer = setTimeout(sync, 6000);
  await save('priv', 'privDirty');
}

function mergeServer(st) {
  for (const [id, on, t] of st.favs) if (!S.pub[id] || t > S.pub[id].t) S.pub[id] = { on, t, sent: 1 };
}
function hideLeaks() { // Privat Markiertes darf nirgends mehr öffentlich stehen
  for (const [id, p] of Object.entries(S.priv)) {
    const q = S.pub[id];
    if (p.on && q?.on && p.t >= q.t) S.pub[id] = { on: 0, t: p.t + 1, known: 1 }, S.priv[id] = { on: 1, t: p.t + 1 }, S.privDirty = true;
  }
}
function applySocial(st) {
  S.account = { ...S.account, name: st.name, admin: st.admin };
  S.social = { friends: st.friends, incoming: st.incoming, outgoing: st.outgoing, blocked: st.blocked };
}

let running = null, again = false;
export function sync() {
  if (!S.account || S.revoked) return Promise.resolve();
  if (running) { again = true; return running; }
  clearTimeout(timer);
  running = (async () => {
    try {
      do { again = false; await syncOnce(); } while (again);
      status.syncError = null;
    } catch (e) { status.syncError = e.message; emit(); } finally { running = null; }
  })();
  return running;
}
async function syncOnce() {
  for (let round = 0; round < 5; round++) {
    const secret = S.account.secret, rev = revision;
    const send = Object.entries(S.pub).filter(([, f]) => !f.sent).map(([id, f]) => [id, f.on, f.t]);
    // Vor dem Senden merken: Auch wenn die Antwort ausbleibt, kann der Server den Favoriten schon haben.
    const fresh = send.filter(([id]) => !S.pub[id].known);
    if (fresh.length) { for (const [id] of fresh) S.pub[id].known = 1; await save('pub'); }
    const priv = S.privDirty && await encryptPriv(secret);
    status.tooBig = !!priv && priv.length > PRIV_MAX; // dann wenigstens alles andere abgleichen
    const pushPriv = !!priv && !status.tooBig;
    const st = await call('/api/sync', { favs: send, ...(pushPriv && { priv, privBase: S.privVer }) });
    if (!S.account) return; // zwischendurch abgemeldet
    for (const [id, , t] of send) if (S.pub[id]?.t === t) S.pub[id].sent = 1;
    mergeServer(st);
    if (pushPriv && !st.conflict && rev === revision) S.privDirty = false;
    if (st.priv && st.privVer !== S.privVer && (!pushPriv || st.conflict)) {
      const theirs = await decryptPriv(S.account.secret, st.priv);
      for (const [id, f] of Object.entries(theirs)) if (!S.priv[id] || f.t > S.priv[id].t) S.priv[id] = f;
    }
    S.privVer = st.privVer;
    hideLeaks(); applySocial(st);
    await save('pub', 'priv', 'privDirty', 'privVer', 'account', 'social');
    if ((!S.privDirty || status.tooBig) && Object.values(S.pub).every((f) => f.sent)) break;
  }
  if (status.tooBig) throw new Error(TOO_BIG);
}

/* ---------- Konto ---------- */
async function adopt(secret, st) {
  S.account = { secret, name: st.name, admin: st.admin };
  S.revoked = false; S.pending = null; S.privVer = 0;
  for (const f of Object.values(S.pub)) delete f.sent;
  S.privDirty = Object.keys(S.priv).length > 0;
  applySocial(st);
  await save('account', 'revoked', 'pending', 'privVer', 'privDirty', 'pub', 'social');
  await sync();
}
export async function register(invite, name) {
  if (!S.pending) { S.pending = await newSecret(); await save('pending'); }
  const secret = S.pending;
  let st;
  try { st = await request('/api/register', { invite, name, token: (await keys(secret)).token }); } catch (e) {
    if (e.status !== 409) throw e;
    // Vielleicht kam die Registrierung beim letzten Versuch doch an
    st = await request('/api/sync', {}, secret).catch(() => { throw e; });
  }
  await adopt(secret, st);
}
/** Zu wem gehört der Code? Verbindet noch nichts. */
export async function ownerOf(secret) {
  try { return (await request('/api/sync', {}, secret)).name; } catch (e) {
    throw e.status === 401 ? new HttpError(401, 'Zu diesem Code gibt es kein Konto. Vielleicht wurde er inzwischen erneuert.') : e;
  }
}
export async function connect(secret) { await adopt(secret, await request('/api/sync', {}, secret)); }

/** Neuer Code. Solange das läuft, wartet der Abgleich, sonst käme er mit dem alten Code an. */
export async function rotate() {
  while (running) await running;
  const work = rotateNow();
  running = work.catch(() => {}).then(() => { running = null; if (again) { again = false; sync(); } });
  return work;
}
async function rotateNow() {
  await syncOnce();
  const next = await newSecret(), priv = await encryptPriv(next);
  S.pending = next; await save('pending');
  try {
    const st = await request('/api/rotate', { token: (await keys(next)).token, priv, privBase: S.privVer }, S.account.secret);
    applySocial(st); S.privVer = st.privVer;
  } catch (e) {
    // Nur wenn der Server sicher abgelehnt hat, darf der neue Code weg. Sonst gilt er vielleicht schon und wäre verloren.
    const refused = e.status >= 400 && e.status < 500 && ![401, 408].includes(e.status);
    if (refused) { S.pending = null; await save('pending'); throw e; }
    await syncOnce().catch(() => {}); // probiert beide Codes
    if (S.account?.secret !== next) throw e;
    return;
  }
  S.account = { ...S.account, secret: next }; S.pending = null;
  await save('account', 'pending', 'privVer', 'social');
}
export async function forget() {
  clearTimeout(timer);
  for (const k of ['account', 'pending', 'revoked', 'social', 'pub', 'priv', 'privDirty', 'privVer']) S[k] = structuredClone(DEFAULTS[k]);
  await save('account', 'pending', 'revoked', 'social', 'pub', 'priv', 'privDirty', 'privVer');
}
export async function friend(action, name) {
  applySocial(await call('/api/friends', { action, name }));
  await save('account', 'social');
}

/* ---------- Fahrplan und Änderungen ---------- */
const changeKey = (c) => JSON.stringify([c.id, c.kind, c.fields || 0]);

/** Erst der eigene Server, sonst direkt beim CCC. Liefert, ob einer von beiden erreichbar war. */
async function fetchSchedule() {
  try { await fromServer(); return true; } catch { /* dann ohne Server */ }
  const fresh = S.schedule && Date.now() - S.directAt < 10 * 60e3;
  try { await (fresh ? pingCcc() : fromCcc()); return true; } catch { return false; }
}
let losses = 0; // wie oft das Netz schon abgerissen ist
export function wentOffline() { losses++; status.online = false; emit(); }
export async function refresh() {
  if (!status.loaded) return;
  refreshExtra('/api/videos', 'videos', 'videosEtag'); refreshExtra('/api/aehnlich', 'near', 'nearEtag');
  const before = losses;
  const online = await fetchSchedule();
  if (!online || before === losses) status.online = online; // riss das Netz währenddessen ab, sagt die Antwort nichts mehr
  emit();
}
async function fromServer() {
  const signal = AbortSignal.timeout(20e3);
  const since = S.changes.reduce((m, c) => Math.max(m, c.seq || 0), 0);
  const [res, log] = await Promise.all([fetch('/api/schedule', { cache: 'no-cache', signal }), request(`/api/changes?since=${since}`)]);
  if (!res.ok) throw new Error('Fahrplan nicht verfügbar');
  const etag = res.headers.get('etag');
  // Den großen Fahrplan nur bei echten Änderungen speichern: Jeder lange Schreibvorgang kann beim Einfrieren der App hängen bleiben
  const write = ['lastSeen', 'viewed', 'checked', 'missing'];
  if (!S.schedule || !etag || etag !== S.etag) {
    const copy = res.clone();
    S.schedule = await res.json(); S.etag = etag; write.push('schedule', 'etag');
    globalThis.caches?.open('daten').then((c) => c.put('/api/schedule', copy)).catch(() => {}); // für den Notbetrieb ohne Internet
  }
  // Ohne Server selbst gefundene Änderungen durch die offiziellen ersetzen
  const local = S.changes.filter((c) => !c.seq);
  if (local.length) S.seenKeys = [...S.seenKeys, ...local.filter((c) => c.seen).map(changeKey)].slice(-500);
  // Je Nummer nur einmal: Zwei Anfragen zugleich liefern dieselben Änderungen
  const numbered = [...S.changes.filter((c) => c.seq), ...log.changes];
  const all = [...new Map(numbered.map((c) => [c.seq, c])).values()].sort((a, b) => a.seq - b.seq);
  if (local.length || log.changes.length || all.length !== S.changes.length) { S.changes = all; write.push('changes', 'seenKeys'); }
  if (S.lastSeen === null) S.lastSeen = S.viewed = S.changes.at(-1)?.seq || 0;
  if (S.open !== !!log.open) { S.open = !!log.open; write.push('open'); }
  S.checked = log.checked; S.missing = {};
  await save(...write);
}
/** Sucht nach Bedeutung statt nach Wörtern: [[ids, wert]]. Klappt es nicht, gibt es eben keine zusätzlichen Treffer. */
export async function searchMeaning(q, signal) {
  try {
    const res = await fetch('/api/passend', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ q }), signal: AbortSignal.any([signal, AbortSignal.timeout(15e3)]) });
    return res.ok ? (await res.json()).hits : [];
  } catch { return []; }
}
async function refreshExtra(url, key, tag) {
  try {
    const res = await fetch(url, { cache: 'no-cache', signal: AbortSignal.timeout(20e3) }), etag = res.headers.get('etag');
    if (!res.ok || (etag && etag === S[tag])) return;
    S[key] = await res.json(); S[tag] = etag;
    await save(key, tag);
  } catch { /* offline: der letzte Stand bleibt */ }
}
const pingCcc = () => fetch(FEED, { method: 'HEAD', cache: 'no-store', signal: AbortSignal.timeout(10e3) });
async function fromCcc() {
  const res = await fetch(FEED, { cache: 'no-cache', signal: AbortSignal.timeout(45e3) });
  if (!res.ok) throw new Error('Fahrplan nicht verfügbar');
  // Aufzeichnungsdaten und Kartenorte kommen sonst vom Server; hier gilt der letzte bekannte Stand
  const rec = Object.fromEntries((S.schedule?.events || []).filter((e) => e.rec != null).map((e) => [e.id, e.rec]));
  const nav = new Map((S.schedule?.events || []).filter((e) => e.nav).map((e) => [e.room, e.nav]));
  const r = reconcile(S.schedule, normalize(await res.json(), rec, (_, where) => nav.get(where)), S.missing);
  S.schedule = r.schedule; S.missing = r.missing; S.etag = null; S.changes = [...S.changes, ...r.changes];
  S.checked = S.directAt = Date.now();
  await save('schedule', 'etag', 'changes', 'checked', 'missing', 'directAt');
}
export function unseen() {
  const keys = new Set(S.seenKeys);
  return S.changes.filter((c) => (c.seq ? c.seq > (S.lastSeen ?? Infinity) && !keys.has(changeKey(c)) : !c.seen));
}
/** Was seit dem letzten Blick auf die Änderungsseite dazukam; gilt danach als angeschaut. */
export function takeUnviewed() {
  const fresh = S.changes.filter((c) => (c.seq ? c.seq > (S.viewed ?? 0) : !c.viewed));
  if (fresh.length) {
    S.viewed = S.changes.reduce((m, c) => Math.max(m, c.seq || 0), S.viewed || 0);
    for (const c of fresh) if (!c.seq) c.viewed = true;
    save('viewed', 'changes');
  }
  if (unseen().length) markSeen();
  return fresh;
}
export async function markSeen() {
  S.lastSeen = S.changes.reduce((m, c) => Math.max(m, c.seq || 0), S.lastSeen || 0);
  for (const c of S.changes) if (!c.seq) c.seen = true;
  await save('lastSeen', 'changes');
}
