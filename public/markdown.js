// Kleines, sicheres Markdown für Beschreibungen und Notizen: erst alles maskieren, dann nur eigene Tags einsetzen.
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const BOX = { ' ': '☐', x: '☑', X: '☑' };

function inline(s) {
  // Kursiv nur an Wortgrenzen: „Besucher*innen und Teilnehmer*innen" und snake_case bleiben, wie sie sind
  return s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/(?:(?!&#)\S|&#38;)+)|\*\*(.+?)\*\*|`([^`]+)`|~~(.+?)~~|(^|[\s(])([*_])(?!\s)([^*_]+?)\8(?![\p{L}\d*_])/gu, (m, label, href, bare, bold, code, del, pre, _, em) => {
    if (href) return `<a href="${href}" target="_blank" rel="noopener noreferrer">${label}</a>`;
    if (bare) { const u = bare.replace(/[.,;:!?)\]]+$/, ''); return `<a href="${u}" target="_blank" rel="noopener noreferrer">${u}</a>${bare.slice(u.length)}`; }
    if (bold) return `<b>${inline(bold)}</b>`;
    if (code) return `<code>${code}</code>`;
    return del ? `<s>${inline(del)}</s>` : `${pre}<em>${inline(em)}</em>`;
  });
}
const line = (s) => inline(esc(s));

export function markdown(src) {
  let res = '', open = '', rows = [], fence = null;
  const flush = () => {
    if (open === 'p') res += `<p>${rows.join('<br>')}</p>`;
    else if (open === 'quote') res += `<blockquote>${rows.join('<br>')}</blockquote>`;
    else if (open) res += `<${open}>${rows.join('')}</${open}>`;
    open = ''; rows = [];
  };
  const add = (kind, row) => { if (open !== kind) { flush(); open = kind; } rows.push(row); };
  for (const raw of src.split('\n')) {
    let m;
    if (/^\s*```/.test(raw)) { if (fence) { res += `<pre>${esc(fence.join('\n'))}</pre>`; fence = null; } else { flush(); fence = []; } continue; }
    if (fence) { fence.push(raw); continue; }
    if (!raw.trim()) flush();
    else if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(raw)) { flush(); res += '<hr>'; }
    else if ((m = /^\s*[-*+]\s+\[([ xX])\]\s+(.*)/.exec(raw))) add('ul', `<li class="todo">${BOX[m[1]]} ${line(m[2])}</li>`);
    else if ((m = /^\s*[-*+]\s+(.*)/.exec(raw))) add('ul', `<li>${line(m[1])}</li>`);
    else if ((m = /^\s*(\d{1,6})[.)]\s+(.*)/.exec(raw))) add('ol', `<li value="${Number(m[1])}">${line(m[2])}</li>`);
    else if ((m = /^#{1,6}\s+(.*)/.exec(raw))) { flush(); res += `<h4>${line(m[1])}</h4>`; }
    else if ((m = /^\s*>\s?(.*)/.exec(raw))) add('quote', line(m[1]));
    else add('p', line(raw.trim()));
  }
  if (fence) res += `<pre>${esc(fence.join('\n'))}</pre>`;
  flush();
  return res;
}
/** Ohne Formatzeichen, für die kurze Vorschau. */
export const plain = (src) => src.replace(/^\s*```.*$/gm, '').replace(/^\s*(?:#{1,6}|>)\s+/gm, '').replace(/^(\s*)[-*+]\s+\[([ xX])\]\s+/gm, (_, s, x) => `${s}${BOX[x]} `).replace(/^\s*[*+]\s+/gm, '- ')
  .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '$1').replace(/\*\*(.+?)\*\*|~~(.+?)~~|`([^`]+)`/g, (_, a, b, c) => a || b || c).replace(/\n{2,}/g, '\n').trim();
