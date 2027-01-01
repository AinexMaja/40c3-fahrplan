// Zwei Tabs, ein Speicher: führt die Favoriten und Notizen beider Seiten zusammen.

const ids = (a, b) => new Set([...Object.keys(a), ...Object.keys(b)]);
const differs = (a, b) => [...ids(a, b)].some((id) => a[id]?.t !== b[id]?.t);
/** Je Eintrag der jüngere Stand, bei Gleichstand der von `b`. */
const newest = (a, b) => Object.fromEntries([...ids(a, b)].map((id) => [id, a[id]?.t > (b[id]?.t ?? -1) ? a[id] : b[id]]));

/**
 * `here` ist der Stand dieses Tabs, `disk` der gerade von einem anderen Tab gespeicherte. Verändert keinen von beiden.
 * `save`: Hier lag etwas Neueres, das noch gespeichert werden muss. `changed`: Für diesen Tab ist etwas dazugekommen.
 */
export function mergeTabs(here, disk) {
  const priv = newest(here.priv, disk.priv), pub = newest(here.pub, disk.pub);
  for (const [id, f] of Object.entries(pub)) {
    // Ein Tab hat den Favoriten auf privat gestellt, bevor der Server ihn kannte: Dann darf der öffentliche nicht zurückkommen
    const removed = !here.pub[id] || !disk.pub[id];
    if (removed && !f.sent && !f.known && priv[id]?.t > f.t) delete pub[id];
  }
  const newPriv = differs(priv, disk.priv);
  return {
    pub, priv, privDirty: disk.privDirty || newPriv,
    save: newPriv || differs(pub, disk.pub),
    changed: differs(priv, here.priv) || differs(pub, here.pub),
  };
}
