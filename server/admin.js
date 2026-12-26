// Verwaltung auf dem Server:  node server/admin.js einladung | admin <spitzname>
import { inviteUrl, nameKey, newInvite, openDb } from './db.js';

const [cmd, name] = process.argv.slice(2);
const db = openDb();
if (cmd === 'einladung') {
  console.log(inviteUrl(db.getKv('invite') || newInvite(db)));
} else if (cmd === 'admin' && name) {
  const r = db.prepare('UPDATE users SET admin = 1 WHERE key = ?').run(nameKey(name));
  console.log(r.changes ? `${name} ist jetzt Admin.` : `Es gibt kein Konto mit dem Spitznamen "${name}".`);
  process.exitCode = r.changes ? 0 : 1;
} else {
  console.log('Benutzung:\n  node server/admin.js einladung          Einladungslink anzeigen (oder erstellen)\n  node server/admin.js admin <spitzname>  Konto zum Admin machen');
  process.exitCode = 1;
}
db.close();
