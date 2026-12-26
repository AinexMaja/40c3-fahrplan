// Notizen als vollständiges Markdown (CommonMark, dazu Tabellen, Durchgestrichenes und Aufgabenlisten wie auf GitHub).
import MarkdownIt from './vendor/markdown-it.js';

const md = new MarkdownIt({ html: false, linkify: true, breaks: true });
md.linkify.set({ fuzzyLink: false, fuzzyEmail: false }); // nur echte Adressen mit https://
md.validateLink = (url) => /^(https?:|mailto:|tel:)/i.test(url.trim());

// Gendersternchen: Ein einzelnes * mitten im Wort ist kein Kursiv, sonst würde aus „Besucher*innen und Teilnehmer*innen" Unsinn
const proto = md.inline.State.prototype, scan = proto.scanDelims;
proto.scanDelims = function scanDelims(start, split) {
  const r = scan.call(this, start, split);
  return split && r.length === 1 && this.src[start] === '*' ? scan.call(this, start, false) : r;
};

const attrs = (t) => { t.attrSet('target', '_blank'); t.attrSet('rel', 'noopener noreferrer'); };
md.renderer.rules.link_open = (tokens, i, options, env, self) => { attrs(tokens[i]); return self.renderToken(tokens, i, options); };
// Fremde Bilder lädt die App nicht (Datenschutz, offline): stattdessen ein Link
md.renderer.rules.image = (tokens, i) => {
  const e = md.utils.escapeHtml, src = tokens[i].attrGet('src');
  return `<a href="${e(src)}" target="_blank" rel="noopener noreferrer">${e(tokens[i].content || src)}</a>`;
};
md.renderer.rules.table_open = () => '<div class="table"><table>';
md.renderer.rules.table_close = () => '</table></div>';

const BOX = /^\[([ xX])\]\s+/;
md.core.ruler.after('inline', 'todo', ({ tokens }) => {
  for (let i = 2; i < tokens.length; i++) {
    const t = tokens[i], first = t.children?.[0], m = t.type === 'inline' && tokens[i - 2].type === 'list_item_open' && first?.type === 'text' && BOX.exec(first.content);
    if (!m) continue;
    tokens[i - 2].attrJoin('class', 'todo');
    first.content = first.content.slice(m[0].length);
    const box = new t.constructor('todo', 'input', 0);
    box.meta = { line: t.map[0], on: m[1] !== ' ' };
    t.children.unshift(box);
  }
});
md.renderer.rules.todo = (tokens, i) => `<input type="checkbox" data-line="${tokens[i].meta.line}"${tokens[i].meta.on ? ' checked' : ''}> `;

export const renderNote = (src) => md.render(src);
/** Hakt die Aufgabe in dieser Zeile ab oder wieder auf. */
export const toggleTodo = (src, line) => src.split('\n').map((l, i) => (i === line ? l.replace(/\[([ xX])\]/, (_, x) => (x === ' ' ? '[x]' : '[ ]')) : l)).join('\n');
