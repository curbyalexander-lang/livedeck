// Helpers shared by the display (big screen) and the presenter remote.
import { TYPES, describe, cardList, cardName, copyCards } from './types.js?v=2.3';
import { normalize, loadFonts } from './themes.js?v=2.3';

// Slides as they run live: custom widget slides carry their code; phones get a copy without notes.
export async function prepare(store, deck) {
  const theme = normalize(deck.theme); loadFonts(theme);
  let lib = {}; try { (await store.listItems('widgets')).forEach(w => lib[w.id] = w); } catch (e) { }
  const slides = withWildShows((deck.slides || []).map(s => s.type === 'custom' && lib[s.widgetId] ? { ...s, widgetCode: lib[s.widgetId].code, widgetName: lib[s.widgetId].name } : s));
  return { theme, slides, pub: slides.map(({ notes, ...s }) => s) };
}

export function valuesFor(responses, s) {
  const T = TYPES[s.type]; if (!T || !T.valid) return [];
  return responses.map(x => x.r && x.r[s.id]).filter(v => v != null && T.valid(s, v));
}

export function downloadCsv(title, code, slides, responses) {
  const q = v => `"${String(v).replace(/"/g, '""')}"`;
  const out = [['session', 'participant', 'slide', 'type', 'prompt', 'response'].join(',')];
  responses.forEach((p, n) => slides.forEach((s, i) => {
    const T = TYPES[s.type], v = p.r && p.r[s.id];
    if (T && T.valid && v != null && T.valid(s, v)) out.push([code, 'P' + (n + 1), i + 1, s.type, s.prompt || s.title || '', describe(s, v)].map(q).join(','));
  }));
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([out.join('\n')], { type: 'text/csv' }));
  a.download = `${(title || 'session').replace(/[^\w-]+/g, '_')}_${code}.csv`; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export function qrSvg(text) {
  if (!window.qrcode) return '';
  try { const q = window.qrcode(0, 'M'); q.addData(text); q.make(); return q.createSvgTag({ cellSize: 6, margin: 0, scalable: true }); } catch (e) { return ''; }
}

// Drawing sync: ink lives in the session's presenter-only "stage" document.
// `by` names this device so it ignores its own echoes.
export function inkSync(store, code, by) {
  const applied = {};
  return {
    onCommit(sid, strokes) { const j = JSON.stringify(strokes); applied[sid] = j; store.setStage(code, { ink: { [sid]: j }, pen: { by, slide: sid, cur: null, laser: null } }).catch(() => { }); store.setPublic && store.setPublic(code, { ink: { [sid]: j } }).catch(() => { }); },
    onLive(o) { store.setStage(code, { pen: { by, slide: o.slide, cur: o.cur ? JSON.stringify(o.cur) : null, laser: o.laser || null, t: Date.now() } }).catch(() => { }); },
    apply(stage, ink) { // call with each stage snapshot
      for (const [sid, j] of Object.entries(stage.ink || {})) {
        if (applied[sid] === j) continue; applied[sid] = j;
        try { ink.setStrokes(sid, JSON.parse(j)); } catch (e) { }
      }
      const p = stage.pen;
      if (p && p.by !== by) { let cur = null; try { cur = p.cur ? JSON.parse(p.cur) : null; } catch (e) { } ink.setRemote({ slide: p.slide, cur, laser: p.laser }); }
    }
  };
}

export const fmtTime = ms => { const s = Math.floor(Math.max(0, ms) / 1000), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s % 60).padStart(2, '0'); };

// ---- open response / word cloud answers -> a new spinner or ranking slide ----
const escH = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export function answerList(responses, s) {
  const T = TYPES[s.type], m = new Map();
  responses.forEach(r => {
    const v = r.r && r.r[s.id]; if (typeof v !== 'string' || !T || !T.valid(s, v)) return;
    const t = v.trim(), k = t.toLowerCase(), e = m.get(k); if (e) e.n++; else m.set(k, { text: t, n: 1 });
  });
  return [...m.values()].sort((a, b) => b.n - a.n);
}
export function makeAnswerSlide(src, kind, items) {
  const id = 'g' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), heading = src.prompt || 'Your answers';
  return kind === 'spinner' ? { id, type: 'spinner', title: heading, items, notes: '' } : { id, type: 'rank', prompt: `Rank these: ${heading}`, items, notes: '' };
}
// A dialog to pick answers and a slide type. onCreate(kind, items) is called with 2-12 (spinner) or 2-8 (ranking) answers.
export function openAnswerPicker({ answers, onCreate }) {
  const prev = document.activeElement, wrap = document.createElement('div'); wrap.className = 'modal upick';
  let kind = 'spinner'; const max = () => kind === 'spinner' ? 12 : 8;
  const sel = new Set(answers.slice(0, max()).map((_, i) => i));
  function render() {
    wrap.innerHTML = `<div class="mbox ubox" role="dialog" aria-label="Use these answers">
      <div class="mhead"><h2>Use these answers</h2><button class="btn ghost" data-a="close">Close</button></div>
      <p class="muted small">Pick answers for a new slide right after this one. Everyone moves to it.</p>
      <fieldset class="exfmt"><legend>Make a</legend>
        <label class="exopt"><input type="radio" name="uk" value="spinner"${kind === 'spinner' ? ' checked' : ''}><span><b>Spinner</b><small>Spin to pick one at random (up to 12 answers)</small></span></label>
        <label class="exopt"><input type="radio" name="uk" value="rank"${kind === 'rank' ? ' checked' : ''}><span><b>Ranking</b><small>Everyone puts them in order on their phones (up to 8 answers)</small></span></label></fieldset>
      <div class="ulist">${answers.length ? answers.map((a, i) => `<label class="urow"><input type="checkbox" data-i="${i}"${sel.has(i) ? ' checked' : ''}><span>${escH(a.text)}</span>${a.n > 1 ? `<small class="muted">×${a.n}</small>` : ''}</label>`).join('') : '<p class="muted">No answers yet.</p>'}</div>
      <div class="exgo"><button class="btn primary" data-a="go">Create slide</button><span class="muted small" id="umsg" aria-live="polite"></span></div></div>`;
    sync();
  }
  function sync() {
    const n = sel.size, ok = n >= 2 && n <= max();
    wrap.querySelector('#umsg').textContent = answers.length < 2 ? 'You need at least 2 different answers.' : `${n} selected (choose 2 to ${max()})`;
    wrap.querySelector('[data-a="go"]').disabled = !ok;
    wrap.querySelectorAll('.urow input').forEach(c => { c.disabled = !c.checked && n >= max(); });
  }
  wrap.addEventListener('change', e => {
    if (e.target.name === 'uk') { kind = e.target.value; [...sel].slice(max()).forEach(i => sel.delete(i)); render(); return; }
    const i = e.target.dataset.i; if (i == null) return;
    if (e.target.checked) sel.add(+i); else sel.delete(+i); sync();
  });
  wrap.addEventListener('click', e => {
    if (e.target === wrap) return close();
    const b = e.target.closest('[data-a]'); if (!b) return;
    if (b.dataset.a === 'close') return close();
    if (b.dataset.a === 'go' && !b.disabled) { const items = [...sel].sort((a, b2) => a - b2).map(i => answers[i].text); close(); onCreate(kind, items); }
  });
  const onKey = e => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  function close() { document.removeEventListener('keydown', onKey); wrap.remove(); prev && prev.focus && prev.focus(); }
  document.body.appendChild(wrap); render(); wrap.querySelector('[data-a="close"]').focus();
}

// ---- questions and links sent by the audience ----
export const linkify = t => escH(t).replace(/\bhttps?:\/\/[^\s<]+[^\s<.,;:!?)\]'"]/g, u => `<a href="${u}" target="_blank" rel="noopener noreferrer">${u}</a>`);
// A panel listing questions, newest first. Returns { update(list), close() }.
export function openQuestions({ list, allowed, onShow, onDone, onDelete, onAllow, onClose, title }) {
  const prev = document.activeElement, wrap = document.createElement('div'); wrap.className = 'modal qpanel';
  let items = list || [], allow = allowed !== false;
  function render() {
    const open = items.filter(q => !q.done).length;
    wrap.innerHTML = `<div class="mbox qbox" role="dialog" aria-label="Questions from the audience">
      <div class="mhead"><h2>${escH(title || 'Questions')} <span class="muted small">${items.length ? `${open} new · ${items.length} total` : ''}</span></h2><button class="btn ghost" data-a="close">Close</button></div>
      <div class="qtop"><label class="chk"><input type="checkbox" id="qallow"${allow ? ' checked' : ''}> Students can send questions and links</label>${items.length ? '<button class="btn small" data-a="csv">Download (CSV)</button>' : ''}</div>
      <div class="qlist">${items.length ? [...items].sort((a, b) => (a.done - b.done) || (b.at || 0) - (a.at || 0)).map(q => `<div class="qitem${q.done ? ' done' : ''}" data-id="${escH(q.id)}">
        <p class="qtext">${linkify(q.text)}</p><p class="qmeta">${escH(q.name || 'Anonymous')} · ${q.at ? new Date(q.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : ''}</p>
        <div class="qbtns2"><button class="btn small" data-a="show">Show on screen</button><button class="btn small" data-a="done">${q.done ? 'Mark new' : 'Mark answered'}</button><button class="btn small ghost" data-a="del">Delete</button></div></div>`).join('') : '<p class="muted">No questions yet. Students can send them from their screens with "Ask a question".</p>'}</div></div>`;
  }
  wrap.addEventListener('change', e => { if (e.target.id === 'qallow') { allow = e.target.checked; onAllow(allow); } });
  wrap.addEventListener('click', e => {
    if (e.target === wrap) return close();
    const b = e.target.closest('[data-a]'); if (!b) return;
    const a = b.dataset.a, id = b.closest('.qitem') && b.closest('.qitem').dataset.id, q = items.find(x => x.id === id);
    if (a === 'close') return close();
    if (a === 'csv') {
      const c = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const rows = [['time', 'name', 'question', 'answered'].join(','), ...items.map(x => [x.at ? new Date(x.at).toLocaleString() : '', x.name || '', x.text, x.done ? 'yes' : ''].map(c).join(','))];
      const el = document.createElement('a'); el.href = URL.createObjectURL(new Blob([rows.join('\n')], { type: 'text/csv' })); el.download = 'questions.csv'; document.body.appendChild(el); el.click(); el.remove();
      return;
    }
    if (!q) return;
    if (a === 'show') { onShow(q); close(); }
    if (a === 'done') onDone(q, !q.done);
    if (a === 'del') { if (!b.classList.contains('confirm')) { b.classList.add('confirm'); b.textContent = 'Click again to delete'; return; } onDelete(q); }
  });
  const onKey = e => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  let closed = false;
  function close() { if (closed) return; closed = true; document.removeEventListener('keydown', onKey); wrap.remove(); onClose && onClose(); prev && prev.focus && prev.focus(); }
  document.body.appendChild(wrap); render(); wrap.querySelector('[data-a="close"]').focus();
  return { update(l, al) { items = l; if (al !== undefined) allow = al; if (!closed && !wrap.querySelector('.confirm')) render(); }, close };
}

// ---- wild card: which card the winning-card slide turns over ----
// Every wild card vote needs its winning-card slide. The editor adds one, but a deck imported from JSON
// might not have it, so one is added here too; each carries a fresh copy of its vote slide's cards.
export function withWildShows(slides) {
  const out = slides.map(s => { if (s.type !== 'wildshow') return s; const v = slides.find(x => x.id === s.from && x.type === 'wildcard'); return v ? { ...s, cards: copyCards(v) } : s; });
  for (const v of slides.filter(x => x.type === 'wildcard'))
    if (!out.some(x => x.type === 'wildshow' && x.from === v.id)) out.splice(out.indexOf(v) + 1, 0, { id: v.id + '-card', type: 'wildshow', heading: '', from: v.id, cards: copyCards(v), notes: '' });
  return out;
}
export const wildVoteFor = (slides, show) => show && show.type === 'wildshow' ? slides.find(x => x.id === show.from && x.type === 'wildcard') || null : null;
export const wildShowFor = (slides, vote) => vote ? slides.find(x => x.type === 'wildshow' && x.from === vote.id) || null : null;
export function wildCounts(vote, responses) { const c = cardList(vote).map(() => 0); valuesFor(responses, vote).forEach(v => c[v]++); return c; }
// The most votes wins; your own pick (from the stage doc) wins over the vote. Ties are broken at random,
// but the same way on every device (seeded by the slide and the vote counts), so the screen and the
// remote always agree. `basis` records what the decision was made from.
export function wildDecide(show, vote, responses, override) {
  const c = wildCounts(vote, responses), n = c.length; if (!n) return null;
  const total = c.reduce((a, b) => a + b, 0), o = Number.isInteger(override) && override >= 0 && override < n ? override : null;
  const basis = c.join('.') + '|' + (o ?? '');
  if (o != null) return { pick: o, how: 'presenter', votes: c[o], total, basis };
  const mx = Math.max(...c), top = c.map((x, i) => x === mx ? i : -1).filter(i => i >= 0);
  let h = 2166136261; for (const ch of show.id + basis) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return { pick: top[(h >>> 0) % top.length], how: !total ? 'none' : top.length > 1 ? 'tie' : 'vote', votes: mx, total, basis };
}
// Call when the presenter lands on slide i. If it is a winning-card slide, returns the live value to
// publish (the card to show), or null when nothing needs to change. The card is settled on arrival, so
// a late vote doesn't swap it while it's on screen. Coming back later re-decides only if the votes (or
// your pick) changed in the meantime. onlyIfMissing: decide only if no card has been chosen yet.
export function wildArrive(slides, i, responses, live, wild, onlyIfMissing) {
  const show = slides[i], vote = wildVoteFor(slides, show); if (!vote) return null;
  const was = live[show.id];
  if (onlyIfMissing && was) return null;
  const d = wildDecide(show, vote, responses, (wild || {})[vote.id]); if (!d) return null;
  if (was && was.basis === d.basis && Number.isInteger(was.pick)) return null;
  return { ...d, n: Date.now() };
}
// A dialog for choosing the card yourself. onPick(index) picks a card; onPick(null) goes back to the vote.
export function openCardPicker({ vote, counts, chosen, auto, onScreen, projected, onPick }) {
  const prev = document.activeElement, wrap = document.createElement('div'); wrap.className = 'modal upick';
  const cs = cardList(vote), ok = Number.isInteger(chosen) && chosen >= 0 && chosen < cs.length, vw = k => `${k} ${k === 1 ? 'vote' : 'votes'}`;
  const plain = t => String(t || '').replace(/[*_=#>`\[\]()]/g, '').replace(/\s+/g, ' ').trim();
  const peek = c => c.kind === 'picture' ? (c.alt || c.by || 'Picture') : plain(c.text).slice(0, 140) + (plain(c.text).length > 140 ? '…' : '');
  const KIND = { question: 'Question', quote: 'Quote', picture: 'Picture' };
  wrap.innerHTML = `<div class="mbox ubox" role="dialog" aria-modal="true" aria-labelledby="wpt">
    <div class="mhead"><h2 id="wpt">${onScreen ? 'Show a different card' : 'Choose the card'}</h2><button class="btn ghost" data-a="close">Close</button></div>
    <p class="muted small">${onScreen ? 'The card you pick replaces the one on screen, on every device.' : 'The next slide shows the card with the most votes. Pick a card here to show it instead.'}${projected ? ' If this screen is projected, the room can see this list.' : ''}</p>
    <div class="wplist">
      <button class="wpopt" data-p="-1" aria-pressed="${!ok}"><span class="wpb"><b>Let the vote decide</b>${Number.isInteger(auto) ? `<small>Right now: ${escH(cardName(vote, auto))} (${vw(counts[auto] || 0)})</small>` : ''}</span></button>
      ${cs.map((c, i) => `<button class="wpopt" data-p="${i}" aria-pressed="${ok && chosen === i}">${c.kind === 'picture' && c.src ? `<img src="${escH(c.src)}" alt="">` : ''}<span class="wpb"><b>${escH(cardName(vote, i))} <span class="wpk">${KIND[c.kind] || 'Question'}</span></b><span>${escH(peek(c))}</span></span><small class="wpv">${vw(counts[i] || 0)}</small></button>`).join('')}
    </div></div>`;
  wrap.addEventListener('click', e => {
    if (e.target === wrap) return close();
    if (e.target.closest('[data-a="close"]')) return close();
    const b = e.target.closest('[data-p]'); if (!b) return;
    const p = +b.dataset.p; close(); onPick(p < 0 ? null : p);
  });
  const onKey = e => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  function close() { document.removeEventListener('keydown', onKey); wrap.remove(); prev && prev.focus && prev.focus(); }
  document.body.appendChild(wrap); (wrap.querySelector('.wpopt[aria-pressed="true"]') || wrap.querySelector('.wpopt')).focus();
}
