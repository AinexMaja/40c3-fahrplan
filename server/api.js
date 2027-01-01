import { createHash } from 'node:crypto';
import { PRIV_MAX } from '../public/limits.js';
import { inviteUrl, nameKey, newInvite } from './db.js';

export class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const fail = (status, message) => { throw new ApiError(status, message); };
const hash = (t) => createHash('sha256').update(t).digest('hex');
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const GUID = /^[0-9a-f-]{36}$/i;
const MAX_FAVS = 3000;

function limiter(max, windowMs) {
  const hits = new Map();
  return (key) => {
    const now = Date.now();
    const list = (hits.get(key) || []).filter((t) => now - t < windowMs);
    if (list.length >= max) fail(429, 'Zu viele Versuche. Bitte später noch einmal probieren.');
    list.push(now); hits.set(key, list);
  };
}

export function createApi(db) {
  const q = (sql) => db.prepare(sql);
  const byToken = q('SELECT * FROM users WHERE token_hash = ?');
  const byKey = q('SELECT * FROM users WHERE key = ?');
  const touch = q('UPDATE users SET seen = ? WHERE id = ?');
  const putFav = q(`INSERT INTO favs VALUES (?, ?, ?, ?) ON CONFLICT (user, event)
    DO UPDATE SET is_on = excluded.is_on, t = excluded.t WHERE excluded.t > favs.t`);
  const favCount = q('SELECT count(*) n FROM favs WHERE user = ?');
  const ownFavs = q('SELECT event, is_on, t FROM favs WHERE user = ?');
  const friendFavs = q('SELECT event FROM favs WHERE user = ? AND is_on = 1');
  const friendList = q(`SELECT u.id, u.name FROM friends f JOIN users u ON u.id = CASE WHEN f.a = ?1 THEN f.b ELSE f.a END
    WHERE f.a = ?1 OR f.b = ?1 ORDER BY u.key`);
  const incoming = q('SELECT u.name FROM requests r JOIN users u ON u.id = r.src WHERE r.dst = ? AND r.hidden = 0 ORDER BY u.key');
  const outgoing = q('SELECT u.name FROM requests r JOIN users u ON u.id = r.dst WHERE r.src = ? ORDER BY u.key');
  const blockList = q('SELECT u.name FROM blocks b JOIN users u ON u.id = b.dst WHERE b.src = ? ORDER BY u.key');
  const isFriend = q('SELECT 1 FROM friends WHERE a = ? AND b = ?');
  const addFriend = q('INSERT OR IGNORE INTO friends VALUES (?, ?)');
  const delFriend = q('DELETE FROM friends WHERE a = ? AND b = ?');
  const getReq = q('SELECT hidden FROM requests WHERE src = ? AND dst = ?');
  const addReq = q('INSERT OR IGNORE INTO requests VALUES (?, ?, ?)');
  const hideReq = q('UPDATE requests SET hidden = 1 WHERE src = ? AND dst = ?');
  const delReq = q('DELETE FROM requests WHERE src = ? AND dst = ?');
  const isBlocked = q('SELECT 1 FROM blocks WHERE src = ? AND dst = ?');

  const registerLimit = limiter(60, 3600e3), openLimit = limiter(1000, 3600e3); // gelten für alle zusammen
  const requestLimit = limiter(40, 3600e3);
  const searchLimit = limiter(600, 3600e3);
  const findPeople = q('SELECT name FROM users WHERE id != ? AND instr(key, ?) > 0 ORDER BY instr(key, ?), key LIMIT 8');
  const pair = (x, y) => (x < y ? [x, y] : [y, x]);
  const names = (rows) => rows.map((r) => r.name);

  function auth(token) {
    const user = token && TOKEN.test(token) && byToken.get(hash(token));
    if (!user) fail(401, 'Dieses Gerät ist nicht (mehr) angemeldet.');
    return user;
  }
  function person(name, me) {
    const u = typeof name === 'string' && byKey.get(nameKey(name.trim()));
    if (!u) fail(404, 'Diesen Spitznamen gibt es nicht.');
    if (u.id === me.id) fail(400, 'Das bist du selbst.');
    return u;
  }
  const checkBlob = (b) => {
    if (typeof b !== 'string' || b.length > PRIV_MAX || !/^[A-Za-z0-9_-]+$/.test(b)) fail(400, 'Ungültige Daten.');
    return b;
  };

  function state(user) {
    const me = q('SELECT name, admin, priv, priv_ver FROM users WHERE id = ?').get(user.id);
    return {
      name: me.name, admin: !!me.admin, priv: me.priv, privVer: me.priv_ver,
      favs: ownFavs.all(user.id).map((f) => [f.event, f.is_on, f.t]),
      friends: friendList.all(user.id).map((f) => ({ name: f.name, favs: friendFavs.all(f.id).map((x) => x.event) })),
      incoming: names(incoming.all(user.id)), outgoing: names(outgoing.all(user.id)), blocked: names(blockList.all(user.id)),
    };
  }
  const requireAdmin = (user) => user.admin || fail(403, 'Nur für Admins.');

  const routes = {
    'POST /api/register'({ body }) {
      // Ging die Antwort auf den ersten Versuch verloren, gibt es das Konto schon. Den Schlüssel kennt nur dieses Gerät.
      const mine = TOKEN.test(body.token || '') && byToken.get(hash(body.token));
      if (mine) return state(mine);
      const open = db.getKv('open'), invite = db.getKv('invite');
      if (!open && (!invite || body.invite !== invite)) fail(403, 'Dieser Einladungslink ist nicht mehr gültig.');
      const name = String(body.name || '').normalize('NFKC').trim();
      if (!/^[\p{L}\p{N}][\p{L}\p{N}\p{M}_.-]{1,23}$/u.test(name)) fail(400, 'Bitte 2–24 Zeichen: Buchstaben, Zahlen, Punkt, Binde- und Unterstrich.');
      if (!TOKEN.test(body.token || '')) fail(400, 'Ungültiger Schlüssel.');
      if (byKey.get(nameKey(name))) fail(409, 'Dieser Spitzname ist schon vergeben.');
      (open ? openLimit : registerLimit)('all'); // zählt nur gültige Anmeldungen, sonst könnten Fehlversuche alle aussperren
      const now = Date.now();
      const r = q('INSERT INTO users (name, key, token_hash, created, seen) VALUES (?, ?, ?, ?, ?)').run(name, nameKey(name), hash(body.token), now, now);
      return state({ id: Number(r.lastInsertRowid) });
    },

    // Ein Aufruf für alles: eigene Änderungen hochladen, Gesamtstand zurückbekommen.
    'POST /api/sync'({ user, body }) {
      const now = Date.now();
      const favs = Array.isArray(body.favs) ? body.favs : [];
      if (favs.length > MAX_FAVS) fail(400, 'Zu viele Favoriten.');
      let conflict = false;
      db.tx(() => {
        touch.run(now, user.id);
        for (const f of favs) {
          const [id, on, t] = Array.isArray(f) ? f : [];
          if (!GUID.test(id) || !Number.isSafeInteger(t) || t < 0) fail(400, 'Ungültige Daten.');
          putFav.run(user.id, id, on ? 1 : 0, Math.min(t, now + 300e3));
        }
        if (favCount.get(user.id).n > MAX_FAVS) fail(400, 'Zu viele Favoriten.');
        if (body.priv != null) {
          const r = q('UPDATE users SET priv = ?, priv_ver = priv_ver + 1 WHERE id = ? AND priv_ver = ?')
            .run(checkBlob(body.priv), user.id, Number(body.privBase) || 0);
          conflict = r.changes === 0;
        }
      });
      return { ...state(user), conflict };
    },

    // "Überall abmelden": neues Kontogeheimnis, alle anderen Geräte fliegen raus.
    'POST /api/rotate'({ user, body }) {
      if (!TOKEN.test(body.token || '')) fail(400, 'Ungültiger Schlüssel.');
      const r = q('UPDATE users SET token_hash = ?, priv = ?, priv_ver = priv_ver + 1 WHERE id = ? AND priv_ver = ?')
        .run(hash(body.token), checkBlob(body.priv), user.id, Number(body.privBase) || 0);
      if (!r.changes) fail(409, 'Gerade hat ein anderes Gerät synchronisiert. Bitte noch einmal versuchen.');
      return state(user);
    },
    'POST /api/account/delete'({ user }) {
      q('DELETE FROM users WHERE id = ?').run(user.id);
      return { ok: true };
    },

    // Vorschläge beim Hinzufügen von Freunden: nur Spitznamen, nur für angemeldete Konten.
    'POST /api/people'({ user, body }) {
      searchLimit(user.id);
      const key = nameKey(String(body.q || '').trim()).slice(0, 24);
      return { names: key ? names(findPeople.all(user.id, key, key)) : [] };
    },

    'POST /api/friends'({ user, body }) {
      const action = body.action;
      if (action === 'request') requestLimit(user.id);
      const other = person(body.name, user);
      const [a, b] = pair(user.id, other.id);
      db.tx(() => {
        if (action === 'request') {
          if (isFriend.get(a, b)) fail(409, 'Ihr seid schon befreundet.');
          if (isBlocked.get(user.id, other.id)) fail(409, 'Du hast diese Person blockiert. Hebe das zuerst auf.');
          const reverse = getReq.get(other.id, user.id);
          if (reverse) { // Die andere Person hatte schon gefragt: passt.
            addFriend.run(a, b); delReq.run(other.id, user.id); delReq.run(user.id, other.id);
          } else addReq.run(user.id, other.id, isBlocked.get(other.id, user.id) ? 1 : 0);
        } else if (action === 'accept') {
          if (!getReq.get(other.id, user.id)) fail(404, 'Diese Anfrage gibt es nicht mehr.');
          addFriend.run(a, b); delReq.run(other.id, user.id); delReq.run(user.id, other.id);
        } else if (action === 'decline') hideReq.run(other.id, user.id);
        else if (action === 'withdraw') delReq.run(user.id, other.id);
        else if (action === 'remove') delFriend.run(a, b);
        else if (action === 'block') {
          q('INSERT OR IGNORE INTO blocks VALUES (?, ?)').run(user.id, other.id);
          delFriend.run(a, b); delReq.run(user.id, other.id); hideReq.run(other.id, user.id);
        } else if (action === 'unblock') q('DELETE FROM blocks WHERE src = ? AND dst = ?').run(user.id, other.id);
        else fail(400, 'Unbekannte Aktion.');
      });
      return state(user);
    },

    'GET /api/admin'({ user }) {
      requireAdmin(user);
      return {
        invite: inviteUrl(db.getKv('invite')), open: !!db.getKv('open'),
        users: q('SELECT id, name, admin, created, seen FROM users ORDER BY key').all(),
      };
    },
    'POST /api/admin/invite'({ user, body }) {
      requireAdmin(user);
      if (body.action === 'renew') newInvite(db);
      else if (body.action === 'disable') db.setKv('invite', null);
      else fail(400, 'Unbekannte Aktion.');
      return routes['GET /api/admin']({ user });
    },
    // Offen: Jeder kann ohne Einladung ein Konto anlegen
    'POST /api/admin/open'({ user, body }) {
      requireAdmin(user);
      if (typeof body.open !== 'boolean') fail(400, 'Ungültige Daten.');
      db.setKv('open', body.open);
      return routes['GET /api/admin']({ user });
    },
    'POST /api/admin/kick'({ user, body }) {
      requireAdmin(user);
      const target = q('SELECT id, admin FROM users WHERE id = ?').get(Number(body.id) || 0);
      if (!target) fail(404, 'Dieses Konto gibt es nicht mehr.');
      if (target.admin) fail(400, 'Admins können nicht entfernt werden.');
      q('DELETE FROM users WHERE id = ?').run(target.id);
      if (body.renewInvite) newInvite(db);
      return routes['GET /api/admin']({ user });
    },
  };

  return (method, path, token, body) => {
    const route = Object.hasOwn(routes, `${method} ${path}`) && routes[`${method} ${path}`];
    if (!route) fail(404, 'Nicht gefunden.');
    const user = path === '/api/register' ? null : auth(token);
    return route({ user, body: body && typeof body === 'object' ? body : {} });
  };
}
