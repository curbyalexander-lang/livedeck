// Text formatting for body text. Stored as simple plain-text markers so it's safe to show anywhere:
//   blank line = new paragraph      - item  = bulleted list      1. item = numbered list
//   two more spaces before - or 1.  = a sub-point of the item above (any depth)
//   **bold**   *italic*   __underline__   ==highlight==   [link text](https://…)
// mdToHtml turns that into HTML (everything escaped first); htmlToMd turns edited HTML back.
import { esc } from './util.js?v=2.3';

const BUL = /^\s*[-•]\s+/, NUM = /^\s*(\d+)[.)]\s+/;

function inline(x) {
  let h = esc(x);
  h = h.replace(/\[([^\]]+)\]\((https:\/\/[^\s)]+)\)/g, (m, t, u) => `<a href="${u}" target="_blank" rel="noopener">${t}</a>`);
  h = h.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
       .replace(/__(.+?)__/g, '<u>$1</u>')
       .replace(/==(.+?)==/g, '<mark>$1</mark>')
       .replace(/(^|[^*\w])\*(?![\s*])(.+?)\*(?!\*)/g, '$1<em>$2</em>');
  return h;
}

const GAP = '<p class="gap"><br></p>';
const ITEM = /^([ \t]*)([-•]|\d+[.)])\s+(.*)$/;
const indentOf = l => l.match(/^[ \t]*/)[0].replace(/\t/g, '  ').length;
// One list (and its sub-lists) starting at lines[i]; returns [html, next i]
function list(lines, i) {
  const m0 = lines[i].match(ITEM), base = indentOf(lines[i]), ordered = /\d/.test(m0[2]);
  const start = ordered ? parseInt(m0[2], 10) : 1;
  let html = '';
  while (i < lines.length) {
    const m = lines[i].match(ITEM); if (!m) break;
    const ind = indentOf(lines[i]);
    if (ind < base) break;
    if (ind > base) { const [sub, j] = list(lines, i); html = html.replace(/<\/li>$/, sub + '</li>'); i = j; continue; } // a sub-point
    if (/\d/.test(m[2]) !== ordered) break; // switching between bullets and numbers starts a new list
    html += `<li>${inline(m[3])}</li>`; i++;
  }
  const tag = ordered ? 'ol' : 'ul';
  return [`<${tag}${ordered && start > 1 ? ` start="${start}"` : ''}>${html}</${tag}>`, i];
}

export function mdToHtml(text) {
  // Blocks are separated by a blank line; every extra blank line becomes an empty paragraph (a visible gap).
  let t = String(text || '').replace(/\r/g, '');
  const m = t.match(/^(?:[ \t]*\n)+/), lead = m ? m[0].split('\n').length - 1 : 0; // blank lines at the very top
  if (m) t = t.slice(m[0].length);
  const parts = t.split(/(\n(?:[ \t]*\n)+)/);
  return GAP.repeat(lead) + parts.map((block, k) => {
    if (k % 2) { const n = block.split('\n').length - 1; return GAP.repeat(Math.max(0, n - 2)); } // separator
    if (!block.trim()) return '';
    const lines = block.split('\n').filter(l => l.trim());
    let html = '', i = 0;
    while (i < lines.length) {
      if (ITEM.test(lines[i])) { const [h, j] = list(lines, i); html += h; i = j; }
      else {
        const ps = []; while (i < lines.length && !ITEM.test(lines[i])) ps.push(inline(lines[i++].trim()));
        html += `<p>${ps.join('<br>')}</p>`;
      }
    }
    return html;
  }).join('');
}

// ---- edited HTML (from the slide) back to markers ----
const wrap = (m, s) => { if (!s.trim()) return s; const a = s.match(/^\s*/)[0], b = s.match(/\s*$/)[0]; return a + m + s.trim() + m + b; };
const BLOCKS = new Set(['P', 'DIV', 'UL', 'OL', 'LI', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'BLOCKQUOTE', 'SECTION']);

function inl(node) {
  let out = '';
  for (const n of node.childNodes) {
    if (n.nodeType === 3) { out += n.nodeValue.replace(/ /g, ' '); continue; }
    if (n.nodeType !== 1) continue;
    const t = n.tagName, st = n.style || {}, inner = inl(n);
    if (t === 'BR') out += '\n';
    else if (BLOCKS.has(t)) out += '\n' + inner + '\n';
    else if (t === 'A') { const href = n.getAttribute('href') || ''; out += /^https:\/\//.test(href) && inner.trim() ? `[${inner.trim()}](${href})` : inner; }
    else {
      let s = inner;
      if (t === 'B' || t === 'STRONG' || /bold|[6-9]00/.test(st.fontWeight || '')) s = wrap('**', s);
      if (t === 'I' || t === 'EM' || st.fontStyle === 'italic') s = wrap('*', s);
      if (t === 'U' || /underline/.test(st.textDecoration || st.textDecorationLine || '')) s = wrap('__', s);
      if (t === 'MARK' || (st.backgroundColor && !/transparent|rgba\(0, 0, 0, 0\)/.test(st.backgroundColor))) s = wrap('==', s);
      out += s;
    }
  }
  return out;
}
function listLines(listEl, depth) {
  const out = [], ul = listEl.tagName === 'UL'; let k = parseInt(listEl.getAttribute('start') || '1', 10) || 1;
  for (const c of listEl.children) {
    if (c.tagName === 'UL' || c.tagName === 'OL') { out.push(...listLines(c, depth + 1)); continue; }
    if (c.tagName !== 'LI') continue;
    const own = { childNodes: [...c.childNodes].filter(x => !(x.nodeType === 1 && (x.tagName === 'UL' || x.tagName === 'OL'))) };
    const text = inl(own).replace(/\s*\n\s*/g, ' ').trim().replace(/^([-•]|\d+[.)])\s+/, '');
    if (text) out.push('  '.repeat(depth) + (ul ? '- ' : (k++) + '. ') + text);
    for (const x of c.children) if (x.tagName === 'UL' || x.tagName === 'OL') out.push(...listLines(x, depth + 1));
  }
  return out;
}
function blocks(root) {
  const out = []; let buf = '';
  const flush = () => { const t = buf.replace(/^\n+|\n+$/g, ''); if (t.trim()) out.push(t); buf = ''; };
  for (const n of root.childNodes) {
    const t = n.nodeType === 1 ? n.tagName : '';
    if (t === 'UL' || t === 'OL') {
      flush(); const lines = listLines(n, 0);
      if (lines.length) out.push(lines.join('\n'));
    } else if (t && BLOCKS.has(t)) {
      flush();
      if ([...n.children].some(c => BLOCKS.has(c.tagName))) out.push(...blocks(n));
      else { const s = inl(n).replace(/^\n+|\n+$/g, ''); out.push(s.trim() ? s : GAPM); }
    } else buf += n.nodeType === 3 ? n.nodeValue.replace(/ /g, ' ') : n.nodeType === 1 ? inl({ childNodes: [n] }) : '';
  }
  flush();
  return out;
}
const GAPM = '\u0000gap';
export const htmlToMd = el => {
  const b = blocks(el); while (b.length && b[b.length - 1] === GAPM) b.pop(); // drop trailing empty paragraphs
  let out = '', prev = false;
  for (const x of b) { if (x === GAPM) out += '\n'; else { out += (prev ? '\n\n' : '') + x; prev = true; } }
  return out.replace(/[ \t]+\n/g, '\n');
};
