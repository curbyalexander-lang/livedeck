// =====================================================================
// Slide types. Each entry in TYPES defines one kind of slide:
//   label, group, blurb      – shown in the "Add slide" picker
//   defaults                 – starting content for a new slide
//   fields                   – what the authoring tool's properties panel edits
//   stage(s, ctx)            – HTML for the big screen
//   phone(s)                 – HTML for audience phones (content slides)
//   mount(s, el, value, submit, ctx) – live control on phones (interactive slides)
//   valid(s, v)              – is a phone response acceptable?
//   viz(s, values), stat()   – how results are drawn on the big screen
//   sim(s, rnd)              – a fake response, for sample previews
//   after(s, root, ctx, animate) – runs after render (spinner animation)
//   action, run(s, live)     – presenter button + the live state it produces
//   update(s, root, ctx)     – refresh live data without re-rendering (custom widgets)
// To invent a new interaction, add one more entry here. Nothing else changes.
// =====================================================================

import { esc, safeUrl } from './util.js?v=2.3';
import { mdToHtml } from './format.js?v=2.3';
import { quizTypes } from './quiz.js?v=2.3';
import { themeStyle } from './themes.js?v=2.3';
import { customType } from './widgets.js?v=2.3';
export { esc, safeUrl };
const reduce = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const F = (k, label, type = 'text', hint = '', opts = null, when = null) => ({ k, label, type, hint, opts, when });
const list = (a, max) => (Array.isArray(a) ? a : []).map(x => String(x).trim()).filter(Boolean).slice(0, max);

const richText = mdToHtml;
const img = (src, alt) => safeUrl(src) ? `<img src="${esc(safeUrl(src))}" alt="${esc(alt || '')}">` : `<div class="ph">Add an image in the panel</div>`;
// While the editor renders its preview, text gets data-f (field) / data-i (list index) markers so it
// can be edited in place. EDIT is only true during that one synchronous render.
let EDIT = false;
const A = (f, i, ph) => EDIT ? ` data-f="${f}"${i != null ? ` data-i="${i}"` : ''}${ph ? ` data-ph="${esc(ph)}"` : ''}` : '';
const h1 = (t, f, req) => t || (EDIT && req) ? `<h1${f ? A(f, null, req ? 'Type a heading' : '') : ''}>${esc(t)}</h1>` : '';
const body = (t, s = {}, f = 'body') => `<div class="body${({ s: ' sz-s', l: ' sz-l', xl: ' sz-xl' })[s.size] || ''}${s.align === 'center' ? ' al-c' : ''}"${EDIT ? ` data-f="${f}" data-ph="Type here"` : ''}>${richText(t)}</div>`;
// Layouts for text slides
const LAYOUTS = [['standard', 'Heading and text'], ['two', 'Two columns'], ['section', 'Section header'], ['statement', 'Big statement or quote'], ['title', 'Title only']];
const BODYHINT = 'Blank line = new paragraph. Start lines with "- " for bullets or "1. " for numbers; press Tab (or add two spaces) for a sub-point. **bold**, *italic*, __underline__, ==highlight==, [link](https://…). Or click the text on the slide and use the formatting bar.';
function textStage(s) {
  const L = s.layout || 'standard';
  if (L === 'two') return `${h1(s.heading, 'heading', true)}<div class="cols2">${body(s.body, s)}${body(s.body2, s, 'body2')}</div>`;
  if (L === 'section') return `<div class="sect">${h1(s.heading, 'heading', true)}${s.body || EDIT ? body(s.body, s) : ''}</div>`;
  if (L === 'statement') return `<div class="stmt">${body(s.body, s)}${s.heading || EDIT ? `<h1 class="kick"${A('heading', null, 'Attribution or source (optional)')}>${esc(s.heading)}</h1>` : ''}</div>`;
  if (L === 'title') return h1(s.heading, 'heading', true);
  return `${h1(s.heading, 'heading', true)}${body(s.body, s)}`;
}

function videoEmbed(url, thumb, title, vtt) {
  const u = String(url || '').trim(), t = esc(String(title || '').trim() || 'Video');
  if (!u) return `<div class="ph">Paste a YouTube, Vimeo, or .mp4 link</div>`;
  if (thumb) return `<div class="ph vidph">▶ Video</div>`;
  let m = u.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/)|youtu\.be\/)([\w-]{11})/);
  if (m) return `<iframe src="https://www.youtube-nocookie.com/embed/${m[1]}?rel=0&cc_load_policy=1" title="${t}" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe>`;
  m = u.match(/vimeo\.com\/(?:video\/)?(\d+)/);
  if (m) return `<iframe src="https://player.vimeo.com/video/${m[1]}" title="${t}" allow="autoplay; fullscreen; picture-in-picture" allowfullscreen></iframe>`;
  const s = safeUrl(u);
  const cc = safeUrl(String(vtt || '').trim());
  return s ? `<video src="${esc(s)}" controls playsinline aria-label="${t}">${cc ? `<track kind="captions" src="${esc(cc)}" srclang="en" label="Captions" default>` : ''}</video>` : `<div class="ph">That link doesn't look like a video</div>`;
}

// A still picture of a video for exports: YouTube's thumbnail when there is one, plus the link.
function videoStill(url) {
  const u = String(url || '').trim(); if (!u) return '';
  const m = u.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/)|youtu\.be\/)([\w-]{11})/);
  const link = safeUrl(u) ? `<a class="vlink" href="${esc(u)}">${esc(u)}</a>` : '';
  return `<div class="vstill">${m ? `<img src="https://i.ytimg.com/vi/${m[1]}/hqdefault.jpg" alt="Video thumbnail" onerror="this.remove()">` : ''}<span class="vplay">▶</span>${link}</div>`;
}

// ---------- shared pieces for interactive slides ----------
function interactiveStage(T, s, ctx) {
  const v = ctx.values || [], on = !!ctx.reveal;
  if ((ctx.exporting || ctx.mode === 'edit') && !v.length) // exported or edited without results: show the activity itself, not a live counter
    return `<div class="head">${h1(s.prompt, 'prompt', true)}</div><div class="viz">${ctx.mode === 'edit' && T.edit ? T.edit(s) : T.still ? T.still(s) : ''}</div><p class="foot">Live activity</p>`;
  const stat = `${v.length} ${v.length === 1 ? 'response' : 'responses'}${on && T.stat ? T.stat(s, v) : ''}`;
  const foot = on ? (ctx.mode === 'edit' ? 'Sample results shown for preview' : '') : (ctx.mode === 'present' ? 'Results hidden. Press R to reveal.' : 'Results stay hidden until you reveal them');
  return `<div class="head">${h1(s.prompt, 'prompt', true)}<p class="stat">${stat}</p></div>
  <div class="viz">${on ? T.viz(s, v) : T.pending ? T.pending(s, v) : `<div class="wait"><span class="wn">${v.length}</span><span class="wl">${v.length === 1 ? 'response' : 'responses'} so far</span></div>`}</div>
  <p class="foot">${foot}</p>`;
}
const rows = items => `<div class="rows">${items.map(r => `<div class="row${r.top ? ' lead' : ''}"><span>${r.num ? r.num + '. ' : ''}<span${r.f ? A(r.f, r.i) : ''}>${esc(r.label)}</span>${r.chip || ''}</span><span class="rt"><span class="rb" style="width:${Math.max(0, Math.min(100, r.pct)).toFixed(1)}%"></span></span><span class="rv">${r.right}</span></div>`).join('')}</div>`;

// ---------- spinner drawing ----------
function wheel(items) {
  const k = Math.max(items.length, 1), R = 100, a = 2 * Math.PI / k; let p = '';
  for (let i = 0; i < k; i++) {
    const a0 = i * a - Math.PI / 2, a1 = a0 + a;
    p += `<path d="M0 0L${(R * Math.cos(a0)).toFixed(2)} ${(R * Math.sin(a0)).toFixed(2)}A${R} ${R} 0 0 1 ${(R * Math.cos(a1)).toFixed(2)} ${(R * Math.sin(a1)).toFixed(2)}Z" class="seg${i % 2 ? '' : ' alt'}"/>`;
    p += `<text transform="rotate(${((a0 + a / 2) * 180 / Math.PI).toFixed(2)}) translate(66 0) rotate(90)" font-size="${k > 8 ? 12 : 15}" font-weight="700" class="segn" text-anchor="middle" dominant-baseline="middle">${i + 1}</text>`;
  }
  return `<svg viewBox="-112 -124 224 238" role="img" aria-label="Spinner wheel"><g class="wg">${p}<circle r="8" class="hub"/></g><path d="M-10 -122L10 -122L0 -99Z" class="ptr"/></svg>`;
}
function spinTo(root, s, live, animate, mode) {
  const its = list(s.items, 12), g = root.querySelector('.wg'), res = root.querySelector('[data-res]');
  const pick = (i, text) => {
    if (res) res.textContent = text ?? (i == null ? (mode === 'phone' ? 'Waiting for the spin…' : mode === 'present' ? 'Press Spin (or S)' : mode === 'export' ? '' : 'Spin while presenting') : its[i]);
    root.querySelectorAll('.plist li').forEach((li, j) => li.classList.toggle('pick', j === i));
  };
  clearTimeout(root._spinT);
  if (!g || !live || !Number.isInteger(live.idx) || live.idx < 0 || live.idx >= its.length) return pick(null);
  const deg = 360 / its.length, from = +g.dataset.r || 0, want = -(live.idx + .5) * deg;
  const next = from + (animate ? 1800 : 0) + (((want - from) % 360) + 360) % 360;
  g.style.transition = animate && !reduce ? 'transform 3.2s cubic-bezier(.15,.85,.2,1)' : 'none';
  g.style.transform = `rotate(${next}deg)`; g.dataset.r = next;
  if (animate && !reduce) { pick(null, 'Spinning…'); root._spinT = setTimeout(() => pick(live.idx), 3300); } else pick(live.idx);
}

// ---------- group prompts: each group gets its own question, quote, or picture ----------
// A "groups" slide holds s.groups = [{ name, kind: 'question'|'quote'|'picture', text, by, src, alt }].
// Who is in which group lives in the session's live state: live[slideId] = { n, a: { uid: groupIndex } }.
// The display writes it (from students' picks, or by assigning evenly); each phone shows only its own group.
export const GROUP_KINDS = [['question', 'Discussion question'], ['quote', 'Quote'], ['picture', 'Picture']];
export const groupList = s => (Array.isArray(s && s.groups) ? s.groups : []).slice(0, 8);
export const groupName = (s, g) => { const x = groupList(s)[g]; return (x && String(x.name || '').trim()) || `Group ${g + 1}`; };
export const groupMap = live => { const a = live && typeof live === 'object' && live.a; return a && typeof a === 'object' ? a : {}; };
export function groupPrompt(gp) {
  gp = gp || {};
  if (gp.kind === 'picture') return `<figure class="gpic">${safeUrl(gp.src) ? `<img src="${esc(safeUrl(gp.src))}" alt="${esc(gp.alt || '')}">` : '<div class="ph">Add a picture in the panel</div>'}${gp.by ? `<figcaption>${esc(gp.by)}</figcaption>` : ''}</figure>`;
  if (gp.kind === 'quote') return `<blockquote class="gquote"><div class="gqt">${richText(gp.text || '')}</div>${gp.by ? `<p class="gby">— ${esc(gp.by)}</p>` : ''}</blockquote>`;
  return `<div class="gq">${richText(gp.text || '')}</div>`;
}
function groupsStage(s, ctx) {
  const gs = groupList(s);
  // You see every group's prompt while editing, on your presenter remote, and in exports you make.
  // The projected screen and students' devices never get this view.
  const a = groupMap(ctx.live), cnt = gs.map(() => 0); Object.values(a).forEach(g => { if (cnt[g] != null) cnt[g]++; });
  const people = i => `${cnt[i]} ${cnt[i] === 1 ? 'person' : 'people'}`;
  if (ctx.mode === 'edit' || ctx.mode === 'thumb' || ctx.thumb || ctx.remote || (ctx.exporting && !ctx.audience))
    return `${h1(s.title, 'title', true)}${s.ins && !ctx.exporting ? `<div class="gins">${richText(s.ins)}</div>` : ''}
    <div class="ggrid n${gs.length}">${gs.map((gp, i) => `<div class="gcell"><p class="glbl">${esc(groupName(s, i))}${ctx.remote && ctx.mode === 'present' ? ` · ${people(i)}` : ''}</p>${groupPrompt(gp)}</div>`).join('')}</div>
    ${ctx.mode === 'edit' ? '<p class="foot">Only you see all the prompts. The big screen shows the instructions; each device shows only its group’s prompt.</p>' : ''}`;
  const live = ctx.mode === 'present'; // counts on the big screen and your remote
  return `${h1(s.title, 'title', true)}${s.ins ? body(s.ins, { size: 'l' }, 'ins') : ''}
    <div class="gchips">${gs.map((_, i) => `<span class="gchip"><b>${esc(groupName(s, i))}</b>${live ? `<small>${people(i)}</small>` : ''}</span>`).join('')}</div>
    <p class="foot">${s.mode === 'auto' ? 'Your device shows your group and its prompt.' : 'Pick your group on your device to see its prompt.'}</p>`;
}
// The phone control: pick a group (or wait to be assigned), then see only that group's prompt.
function groupPhone(el) {
  const st = el._g, { s, ctx } = st, gs = groupList(s), n = gs.length, ok = g => Number.isInteger(g) && g >= 0 && g < n;
  const hadFocus = el.contains(document.activeElement); // this view redraws when groups update; keep the student's place
  let g = null;
  if (s.mode === 'auto') {
    const x = groupMap(ctx.live)[ctx.uid];
    if (ok(x)) { g = x; if (st.v !== g) { st.v = g; st.submit(g); } } // keep a record of the group with this student's answers
  } else if (ok(st.v)) g = st.v;
  if (s.mode === 'auto' && g == null) el.innerHTML = '<p class="look">Finding your group…</p><p class="hint">Your group and its prompt will appear here in a moment.</p>';
  else if (g == null || st.changing) el.innerHTML = `<p class="look">Which group are you in?</p>${gs.map((_, i) => `<button class="opt${i === g ? ' sel' : ''}" data-g="${i}" aria-pressed="${i === g}">${esc(groupName(s, i))}</button>`).join('')}`;
  else el.innerHTML = `<div class="gcard" tabindex="-1"><p class="gname">You’re in <b>${esc(groupName(s, g))}</b></p>${groupPrompt(gs[g])}</div>${s.mode === 'auto' ? '' : '<button class="btn small gchg">Change group</button>'}`;
  if (hadFocus) { const f = el.querySelector('.opt.sel, .gcard, .opt'); if (f) f.focus(); }
  el.onclick = e => {
    const b = e.target.closest('[data-g]');
    if (b) { st.v = +b.dataset.g; st.changing = false; st.submit(st.v); groupPhone(el); return; }
    if (e.target.closest('.gchg')) { st.changing = true; groupPhone(el); }
  };
}
const sameMap = (x, y) => { const k = Object.keys(x); return k.length === Object.keys(y).length && k.every(u => x[u] === y[u]); };
// Work out who is in which group on a groups slide. Returns the new map, or null if nothing changed.
//   pick mode: from each student's choice.  auto mode: keep existing places; newcomers reuse their group
//   from an earlier group slide when it exists here, otherwise go to the smallest group. shuffle: start over.
export function assignGroups(s, responses, live, slides, shuffle) {
  const n = groupList(s).length; if (!n) return null;
  const ok = g => Number.isInteger(g) && g >= 0 && g < n, old = groupMap(live[s.id]), a = {};
  const uids = responses.map(r => r.uid).filter(Boolean).sort();
  if (s.mode !== 'auto') responses.forEach(r => { const v = r.r && r.r[s.id]; if (ok(v)) a[r.uid] = v; });
  else {
    const cnt = Array(n).fill(0), todo = [];
    if (shuffle) { todo.push(...uids); for (let i = todo.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [todo[i], todo[j]] = [todo[j], todo[i]]; } }
    else for (const u of uids) { if (ok(old[u])) { a[u] = old[u]; cnt[old[u]]++; } else todo.push(u); }
    for (const u of todo) {
      let g = null;
      if (!shuffle) for (const o of slides) { if (o.type === 'groups' && o.id !== s.id && ok(groupMap(live[o.id])[u])) { g = groupMap(live[o.id])[u]; break; } }
      if (g == null) g = cnt.indexOf(Math.min(...cnt));
      a[u] = g; cnt[g]++;
    }
  }
  return sameMap(a, old) ? null : a;
}

// ---------- wild card: the room votes for a numbered card; the next slide turns over the winner ----------
// A "wildcard" slide holds s.cards = [{ name, kind: 'question'|'quote'|'picture', text, by, src, alt }]
// (the same shape as group prompts). Its partner "wildshow" slide comes right after it, carries a copy of
// the cards, and shows the one in the session's live state:
//   live[showId] = { pick, how: 'vote'|'tie'|'none'|'presenter', votes, total, basis, n }
// The presenter's own choice lives in the presenter-only stage doc (stage.wild[voteId] = card index).
export const cardList = s => (Array.isArray(s && s.cards) ? s.cards : []).slice(0, 8);
export const cardName = (s, i) => { const x = cardList(s)[i]; return (x && String(x.name || '').trim()) || `Card ${i + 1}`; };
export const copyCards = s => cardList(s).map(c => ({ name: c.name || '', kind: c.kind || 'question', text: c.text || '', by: c.by || '', src: c.src || '', alt: c.alt || '' }));
export const wildPick = (s, live) => live && typeof live === 'object' && Number.isInteger(live.pick) && live.pick >= 0 && live.pick < cardList(s).length ? live : null;
const votesW = n => n === 1 ? 'vote' : 'votes';
// Face-down cards, numbered. With counts, each card also shows its votes (after you reveal results).
function cardRow(s, counts) {
  const cs = cardList(s), t = counts ? Math.max(1, counts.reduce((a, b) => a + b, 0)) : 1, mx = counts ? Math.max(0, ...counts) : 0;
  return `<div class="wcards n${cs.length}">${cs.map((c, i) => {
    const nm = String(c.name || '').trim(), k = counts ? counts[i] || 0 : 0;
    return `<div class="wcard${counts && mx > 0 && k === mx ? ' lead' : ''}"><span class="wnum">${i + 1}</span>${nm ? `<span class="wnm">${esc(nm)}</span>` : ''}${counts ? `<span class="wbar" aria-hidden="true"><span style="width:${(k / t * 100).toFixed(1)}%"></span></span><span class="wct">${k} <small>${votesW(k)}</small></span>` : ''}</div>`;
  }).join('')}</div>`;
}
function wildStage(s, ctx) {
  const cs = cardList(s), w = wildPick(s, ctx.live);
  if (w) {
    const i = w.pick, flip = (ctx.mode === 'present' || ctx.mode === 'audience') && !ctx.thumb && !ctx.preview;
    const foot = ctx.preview ? (w.how === 'presenter' ? 'Your pick · shows when you move on' : 'Shows if you move on now')
      : w.how === 'presenter' ? (ctx.remote ? 'You chose this card' : '')
      : w.how === 'tie' ? `A tie at ${w.votes} ${votesW(w.votes)}, broken at random`
      : w.how === 'none' ? 'No votes, so this card was drawn at random'
      : `The room picked card ${i + 1}: ${w.votes} of ${w.total} ${votesW(w.total)}`;
    return `${h1(s.heading || cardName(s, i), 'heading')}<div class="gshow wface${flip ? ' wflip' : ''}">${groupPrompt(cs[i])}</div><p class="foot">${esc(foot)}</p>`;
  }
  if ((ctx.mode === 'present' && !ctx.thumb) || ctx.mode === 'audience') return `${h1(s.heading || 'Wild card', 'heading')}<div class="gshow wface"><p class="wl">Turning over the card…</p></div><p class="foot"></p>`;
  // Editing, slide thumbnails, and exports without a session: every card, so you can check them.
  return `${s.heading ? h1(s.heading, 'heading') : ''}<div class="ggrid n${cs.length}">${cs.map((gp, i) => `<div class="gcell"><p class="glbl">${esc(cardName(s, i))}</p>${groupPrompt(gp)}</div>`).join('')}</div>
    ${ctx.mode === 'edit' ? '<p class="foot">Only you see every card. While presenting, this slide shows the card with the most votes, or the one you choose.</p>' : ''}`;
}

// ---------- the registry ----------
export const TYPES = {
  title: {
    label: 'Title', group: 'Content', blurb: 'Big title and subtitle',
    defaults: { title: 'Presentation title', sub: 'Subtitle' },
    fields: [F('title', 'Title'), F('sub', 'Subtitle')],
    stage: s => `<div class="tcenter"><h1 class="big"${A('title', null, 'Type a title')}>${esc(s.title)}</h1>${s.sub || EDIT ? `<p class="sub"${A('sub', null, 'Subtitle (optional)')}>${esc(s.sub)}</p>` : ''}</div>`,
    phone: s => `<h2>${esc(s.title)}</h2><p class="look">${esc(s.sub)}</p>`
  },
  text: {
    label: 'Text', group: 'Content', blurb: 'Heading with formatted text, bullets, or numbered lists',
    defaults: { heading: 'Heading', body: 'Write a paragraph here.\n\n- Start lines with a dash\n- to make bullet points', layout: 'standard' },
    fields: [F('layout', 'Layout', 'select', '', LAYOUTS), F('heading', 'Heading'),
      F('body', 'Body', 'textarea', BODYHINT, null, s => s.layout !== 'title'),
      F('body2', 'Right column', 'textarea', 'Same formatting as the body.', null, s => s.layout === 'two'),
      F('size', 'Text size', 'select', '', [['m', 'Normal'], ['s', 'Small'], ['l', 'Large'], ['xl', 'Extra large']], s => s.layout !== 'title')],
    stage: s => textStage(s),
    phone: s => s.layout === 'title' ? `<h2>${esc(s.heading)}</h2>` : `<h2>${esc(s.heading)}</h2><div class="pbody">${richText(s.body)}${s.layout === 'two' ? richText(s.body2) : ''}</div>`
  },
  image: {
    label: 'Image', group: 'Content', blurb: 'One picture, with optional heading and caption',
    defaults: { heading: '', src: '', alt: '', caption: '', fit: 'contain' },
    fields: [F('heading', 'Heading (optional)'), F('src', 'Image', 'media'), F('alt', 'Alt text', 'text', 'Describes the image for screen readers'), F('caption', 'Caption'), F('fit', 'Fit', 'select', '', [['contain', 'Show the whole image'], ['cover', 'Fill the space']])],
    stage: s => `${h1(s.heading, 'heading')}<div class="media fit-${s.fit === 'cover' ? 'cover' : 'contain'}">${img(s.src, s.alt)}</div>${s.caption ? `<p class="cap"${A('caption')}>${esc(s.caption)}</p>` : ''}`,
    phone: s => `${s.heading ? `<h2>${esc(s.heading)}</h2>` : ''}<div class="pimg">${img(s.src, s.alt)}</div>${s.caption ? `<p class="look">${esc(s.caption)}</p>` : ''}`
  },
  split: {
    label: 'Image + text', group: 'Content', blurb: 'Text on one side, picture on the other',
    defaults: { heading: 'Heading', body: 'Explain the picture here.', src: '', alt: '', side: 'right' },
    fields: [F('heading', 'Heading'), F('body', 'Body', 'textarea', 'Blank line = new paragraph. Start lines with "- " for bullets or "1. " for numbers; press Tab (or add two spaces) for a sub-point. **bold**, *italic*, __underline__, ==highlight==, [link](https://…). Or click the text on the slide and use the formatting bar.'), F('size', 'Text size', 'select', '', [['m', 'Normal'], ['s', 'Small'], ['l', 'Large'], ['xl', 'Extra large']]), F('src', 'Image', 'media'), F('alt', 'Alt text'), F('side', 'Image side', 'select', '', [['right', 'Right'], ['left', 'Left']])],
    stage: s => `<div class="split${s.side === 'left' ? ' rev' : ''}"><div>${h1(s.heading, 'heading', true)}${body(s.body, s)}</div><div class="media">${img(s.src, s.alt)}</div></div>`,
    phone: s => `<h2>${esc(s.heading)}</h2><div class="pbody">${richText(s.body)}</div><div class="pimg">${img(s.src, s.alt)}</div>`
  },
  blank: {
    label: 'Free layout', group: 'Content', blurb: 'Place several pictures anywhere; drag to move and resize',
    defaults: { heading: '', pics: [] },
    fields: [F('heading', 'Heading (optional)')],
    stage: s => h1(s.heading, 'heading') || (s.pics && s.pics.length ? '' : '<div class="ph">Add pictures in the panel, then drag them into place</div>'),
    phone: s => s.heading ? `<h2>${esc(s.heading)}</h2>` : ''
  },
  video: {
    label: 'Video', group: 'Content', blurb: 'YouTube, Vimeo, or an .mp4 file',
    defaults: { heading: '', url: '', vtt: '' },
    fields: [F('heading', 'Heading (optional)', 'text', 'Also used as the video’s name for screen readers.'), F('url', 'Video link', 'text', 'YouTube, Vimeo, or a direct .mp4 link (a file in your repo works too, e.g. media/clip.mp4). YouTube captions are turned on automatically.'),
      F('vtt', 'Captions file (optional, .mp4 only)', 'text', 'A .vtt captions file for an .mp4 video, e.g. media/clip.vtt')],
    stage: (s, ctx) => `${h1(s.heading, 'heading')}<div class="media vid">${ctx.exporting ? videoStill(s.url) : videoEmbed(s.url, ctx.thumb, s.heading, s.vtt)}</div>`,
    // Phones show the player inside the slide picture; this link (shown below it) opens the video full size,
    // where students can use their own captions, volume, and speed.
    phone: s => { const u = safeUrl(String(s.url || '').trim()); return u ? `<p><a class="btn" href="${esc(u)}" target="_blank" rel="noopener">Open the video full size${s.heading ? `<span class="vh">: ${esc(s.heading)}</span>` : ''}</a></p><p class="hint">Opens in a new tab, where you can use your own captions, volume, and speed.</p>` : ''; }
  },

  poll: {
    label: 'Poll', group: 'Interactive', blurb: 'Everyone picks one option; live bars', interactive: true,
    defaults: { prompt: 'Your question?', options: ['Option A', 'Option B', 'Option C'] },
    fields: [F('prompt', 'Question'), F('options', 'Options', 'list', 'One per line, 2 to 8')],
    still: s => `<ol class="exlist">${list(s.options, 8).map((o, i) => `<li${A('options', i)}>${esc(o)}</li>`).join('')}</ol>`,
    valid: (s, v) => Number.isInteger(v) && v >= 0 && v < list(s.options, 8).length,
    sim: (s, rnd) => Math.min(Math.floor(rnd() ** 1.4 * list(s.options, 8).length), list(s.options, 8).length - 1),
    viz(s, v) {
      const o = list(s.options, 8), c = o.map(() => 0); v.forEach(x => c[x]++);
      const t = Math.max(1, v.length), mx = Math.max(...c);
      return rows(o.map((label, i) => ({ label, f: 'options', i, pct: c[i] / t * 100, top: mx > 0 && c[i] === mx, right: `${Math.round(c[i] / t * 100)}% <small>(${c[i]})</small>` })));
    },
    mount(s, el, v, submit) {
      el.innerHTML = list(s.options, 8).map((o, i) => `<button class="opt${v === i ? ' sel' : ''}" data-i="${i}" aria-pressed="${v === i}">${esc(o)}</button>`).join('');
      el.onclick = e => { const b = e.target.closest('.opt'); if (!b) return; el.querySelectorAll('.opt').forEach(x => { x.classList.toggle('sel', x === b); x.setAttribute('aria-pressed', String(x === b)); }); submit(+b.dataset.i); };
    }
  },
  slider: {
    label: 'Slider', group: 'Interactive', blurb: 'Rate on a scale; live histogram and average', interactive: true,
    defaults: { prompt: 'How confident are you?', min: 0, max: 10, lo: 'Not at all', hi: 'Completely' },
    fields: [F('prompt', 'Question'), F('min', 'Lowest value', 'number'), F('max', 'Highest value', 'number', 'Up to 20 steps from lowest to highest'), F('lo', 'Low-end label'), F('hi', 'High-end label')],
    still: s => `<div class="vcol exscale"><div class="cls">${Array.from({ length: +s.max - +s.min + 1 }, (_, i) => `<span>${i + +s.min}</span>`).join('')}</div><div class="ends"><span${A('lo')}>${esc(s.lo)}</span><span${A('hi')}>${esc(s.hi)}</span></div></div>`,
    valid: (s, v) => Number.isInteger(v) && v >= +s.min && v <= +s.max,
    sim: (s, rnd) => { const a = +s.min, b = +s.max; return Math.max(a, Math.min(b, Math.round(a + (b - a) * (.62 + (rnd() + rnd() + rnd() - 1.5) * .3)))); },
    stat: (s, v) => v.length ? ` · average ${(v.reduce((a, b) => a + b, 0) / v.length).toFixed(1)}` : '',
    viz(s, v) {
      const a = +s.min, bins = Array(+s.max - a + 1).fill(0); v.forEach(x => bins[x - a]++); const mx = Math.max(1, ...bins);
      return `<div class="vcol"><div class="hist">${bins.map(c => `<div class="col"><div class="b" style="height:${c / mx * 100}%"><span class="cn">${c || ''}</span></div></div>`).join('')}</div><div class="cls">${bins.map((c, i) => `<span>${i + a}</span>`).join('')}</div><div class="ends"><span${A('lo')}>${esc(s.lo)}</span><span${A('hi')}>${esc(s.hi)}</span></div></div>`;
    },
    mount(s, el, v, submit) {
      const mid = Math.round((+s.min + +s.max) / 2);
      const vt = x => `${x}${x === +s.min && s.lo ? ', ' + s.lo : x === +s.max && s.hi ? ', ' + s.hi : ''} (from ${+s.min}${s.lo ? ', ' + s.lo : ''}, to ${+s.max}${s.hi ? ', ' + s.hi : ''})`;
      el.innerHTML = `<div class="bigval" aria-hidden="true">${v ?? '–'}</div><input type="range" min="${+s.min}" max="${+s.max}" step="1" value="${v ?? mid}" aria-label="${esc(s.prompt || 'Your answer')}" aria-valuetext="${esc(vt(v ?? mid))}"><div class="ends" aria-hidden="true"><span>${esc(s.lo)}</span><span>${esc(s.hi)}</span></div>`;
      const r = el.querySelector('input'), bv = el.querySelector('.bigval');
      r.oninput = () => { bv.textContent = r.value; r.setAttribute('aria-valuetext', vt(+r.value)); submit(+r.value); };
    }
  },
  rank: {
    label: 'Ranking', group: 'Interactive', blurb: 'Everyone puts items in order; shows the group ranking', interactive: true,
    defaults: { prompt: 'Rank these from most to least important', items: ['First item', 'Second item', 'Third item', 'Fourth item'] },
    fields: [F('prompt', 'Prompt'), F('items', 'Items', 'list', 'One per line, 2 to 8')],
    still: s => `<ol class="exlist">${list(s.items, 8).map((o, i) => `<li${A('items', i)}>${esc(o)}</li>`).join('')}</ol>`,
    valid(s, v) { const k = list(s.items, 8).length; return Array.isArray(v) && v.length === k && new Set(v).size === k && v.every(x => Number.isInteger(x) && x >= 0 && x < k); },
    sim(s, rnd) { const a = [...list(s.items, 8).keys()]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; },
    viz(s, v) {
      // Points: a #1 pick earns as many points as there are items, the last pick earns 1.
      // Most points = the group's top choice, so the biggest number goes with the longest bar.
      const its = list(s.items, 8), k = its.length, pts = Array(k).fill(0);
      v.forEach(o => o.forEach((it, pos) => pts[it] += k - pos));
      const order = [...its.keys()].sort((a, b) => pts[b] - pts[a]), most = k * v.length;
      return `<div class="rankres">${rows(order.map((i, r) => ({ label: its[i], num: r + 1, f: 'items', i, pct: most ? pts[i] / most * 100 : 0, top: r === 0 && v.length > 0, right: `${pts[i]} <small>${pts[i] === 1 ? 'pt' : 'pts'}</small>` })))}
        <p class="rcap">A #1 pick earns ${k} points, a #2 pick ${k - 1}, down to 1 point for last.</p></div>`;
    },
    mount(s, el, v, submit) {
      // Every move is saved right away, so a student's order counts even if they never press the button.
      // The button is only needed to send the starting order unchanged.
      const its = list(s.items, 8); let o = (Array.isArray(v) ? v : [...its.keys()]).slice(); let sent = Array.isArray(v);
      el.innerHTML = `<p class="hint">1 = your top choice. Use ↑ ↓ to put them in order.</p><div data-rl></div><p class="vh" aria-live="polite" data-ann></p>`;
      const box = el.querySelector('[data-rl]'), ann = el.querySelector('[data-ann]');
      const draw = () => {
        box.innerHTML = `<ol class="slist">${o.map((it, p) => `<li><span class="rk" aria-hidden="true">${p + 1}</span><span class="nm"><span class="vh">${p + 1}. </span>${esc(its[it])}</span><button class="mv" data-p="${p}" data-d="-1" aria-label="Move ${esc(its[it])} up"${p === 0 ? ' disabled' : ''}>↑</button><button class="mv" data-p="${p}" data-d="1" aria-label="Move ${esc(its[it])} down"${p === o.length - 1 ? ' disabled' : ''}>↓</button></li>`).join('')}</ol>${sent ? '<p class="hint">Your ranking is saved. You can keep changing it.</p>' : '<button class="pbtn lock">Submit this order</button>'}`;
      };
      el.onclick = e => {
        const m = e.target.closest('.mv');
        if (m) {
          const p = +m.dataset.p, d = +m.dataset.d, q = p + d; [o[p], o[q]] = [o[q], o[p]]; sent = true; submit(o.slice()); draw();
          // Focus follows the item that moved, so it can keep moving without hunting for it.
          const b = box.querySelector(`.mv[data-p="${q}"][data-d="${d}"]:not([disabled])`) || box.querySelector(`.mv[data-p="${q}"][data-d="${-d}"]`);
          if (b) b.focus();
          ann.textContent = `${its[o[q]]} moved to position ${q + 1} of ${o.length}.`;
          return;
        }
        if (e.target.closest('.lock')) { sent = true; submit(o.slice()); draw(); const b = box.querySelector('.mv:not([disabled])'); if (b) b.focus(); ann.textContent = 'Your ranking is saved.'; }
      };
      draw();
    }
  },
  words: {
    label: 'Word cloud', group: 'Interactive', blurb: 'Short answers grow bigger as more people send them', interactive: true,
    defaults: { prompt: 'In one word…' },
    fields: [F('prompt', 'Prompt')],
    still: () => '<p class="wl">Everyone adds a word or short phrase</p>',
    norm: w => String(w || '').toLowerCase().replace(/[^a-z0-9' -]/g, '').replace(/\s+/g, ' ').trim().slice(0, 30),
    valid: (s, v) => typeof v === 'string' && /^[a-z0-9][a-z0-9' -]{0,29}$/.test(v),
    sim: (s, rnd) => ['engaging', 'curious', 'alive', 'playful', 'surprising', 'clear', 'memorable', 'focused', 'fun', 'energizing'][Math.floor(rnd() ** 1.7 * 10)],
    viz(s, v) {
      const m = new Map(); v.forEach(w => m.set(w, (m.get(w) || 0) + 1));
      const arr = [...m].sort((a, b) => b[1] - a[1]).slice(0, 40), mx = arr.length ? arr[0][1] : 1;
      return arr.length ? `<div class="cloud">${arr.map(([w, c]) => `<span style="font-size:${(1.8 + c / mx * 5).toFixed(2)}cqi">${esc(w)}</span>`).join('')}</div>` : '<p class="wl">No answers yet</p>';
    },
    mount(s, el, v, submit) {
      el.innerHTML = `<form class="wordrow"><input maxlength="30" autocomplete="off" placeholder="Type your answer" aria-label="Your answer" value="${esc(v || '')}"><button class="pbtn">Send</button></form><p class="hint">A word or short phrase. You can change it anytime.</p>`;
      el.querySelector('form').onsubmit = e => {
        e.preventDefault(); const w = TYPES.words.norm(el.querySelector('input').value);
        if (TYPES.words.valid(s, w)) submit(w); else el.querySelector('.hint').textContent = 'Use letters or numbers, up to 30 characters.';
      };
    }
  },
  spinner: {
    label: 'Spinner', group: 'Interactive', blurb: 'You spin; every phone sees where it lands', action: 'Spin',
    defaults: { title: 'Spin for a discussion prompt', items: ['A lesson that flopped', 'A tool you abandoned', 'Your best "aha" moment', 'A student who surprised you'] },
    fields: [F('title', 'Title'), F('items', 'Wheel items', 'list', 'One per line, 2 to 12')],
    stage: (s, ctx) => `${h1(s.title, 'title', true)}<div class="split spinrow"><div class="wheelbox">${wheel(list(s.items, 12))}</div><div>${ctx.exporting && !ctx.live ? '' : '<p class="lbl">The wheel says</p>'}<p class="result" data-res></p><ol class="plist">${list(s.items, 12).map((x, i) => `<li${A('items', i)}>${esc(x)}</li>`).join('')}</ol></div></div>`,
    after: (s, root, ctx, animate) => spinTo(root, s, ctx.live, animate, ctx.mode),
    run(s, prev) { const k = list(s.items, 12).length; let idx = Math.floor(Math.random() * k); if (prev && k > 1 && idx === prev.idx) idx = (idx + 1) % k; return { idx, n: Date.now() }; },
    mount(s, el) { el.innerHTML = `<div class="pwheel">${wheel(list(s.items, 12))}</div><p class="result" data-res aria-live="polite"></p>`; }
  },
  groups: {
    label: 'Group prompts', group: 'Interactive', blurb: 'Each group sees only its own question, quote, or picture on their devices; class slides for each follow',
    defaults: { title: 'Group discussion', ins: 'Look at your device for your group’s prompt, and talk it over together.', mode: 'pick', reveal: 'yes',
      groups: [1, 2, 3].map(i => ({ name: '', kind: 'question', text: `Discussion question for Group ${i}`, by: '', src: '', alt: '' })) },
    fields: [F('title', 'Heading'), F('ins', 'Instructions on the big screen', 'textarea', 'Everyone sees this. Each device shows only its own group’s prompt.'),
      F('mode', 'How students get a group', 'select', '', [['pick', 'Students pick their group'], ['auto', 'LiveDeck assigns groups evenly']]),
      F('groups', 'Groups and their prompts', 'groups', '2 to 8 groups. Students can’t see other groups’ prompts until you reach the class slides.'),
      F('reveal', 'Class discussion slides', 'select', '', [['yes', 'Add a slide for each group after this one'], ['no', 'Don’t add them']])],
    stage: (s, ctx) => groupsStage(s, ctx),
    valid: (s, v) => Number.isInteger(v) && v >= 0 && v < groupList(s).length,
    describe: (s, v) => groupName(s, v),
    mount(s, el, v, submit, ctx = {}) {
      const ok = Number.isInteger(v) && v >= 0 && v < groupList(s).length, last = ctx.lastGroup;
      el._g = { s, ctx, submit, v: ok ? v : null, changing: false };
      // Already picked a group earlier in this session? Start there (they can change it).
      if (!ok && s.mode !== 'auto' && Number.isInteger(last) && last >= 0 && last < groupList(s).length) { el._g.v = last; submit(last); }
      groupPhone(el);
    },
    after(s, root, ctx) { if (!ctx || ctx.mode !== 'phone' || !root._g) return; root._g.ctx = { ...root._g.ctx, ...ctx }; groupPhone(root); }
  },
  groupshow: {
    label: 'Group prompt (class view)', group: 'Interactive', hidden: true, blurb: 'One group’s prompt, shown to the whole class',
    defaults: { heading: '', from: '', g: 0, label: 'Group 1', kind: 'question', text: '', by: '', src: '', alt: '' },
    fields: [F('heading', 'Heading', 'text', 'Leave blank to use the group’s name.'), F('from', 'Prompt', 'groupsrc')],
    stage: s => `${h1(s.heading || s.label, 'heading')}<div class="gshow">${groupPrompt(s)}</div>`,
    phone: s => `<h2>${esc(s.heading || s.label)}</h2>${s.kind === 'picture' ? (s.by ? `<p class="look">${esc(s.by)}</p>` : '') : `<div class="pbody">${groupPrompt(s)}</div>`}`
  },
  wildcard: {
    label: 'Wild card', group: 'Interactive', blurb: 'Everyone votes for a numbered card; the next slide turns over the winning question, quote, or picture', interactive: true,
    defaults: { prompt: 'Pick a card', cards: [1, 2, 3].map(i => ({ name: '', kind: 'question', text: `Question ${i}`, by: '', src: '', alt: '' })) },
    fields: [F('prompt', 'Heading'),
      F('cards', 'Cards', 'groups', '2 to 8 cards. The audience votes on numbers (or the names you give them) without seeing what’s on them. The next slide shows the card with the most votes; while presenting you can choose a different one.', { noun: 'card' })],
    pending: s => cardRow(s), still: s => cardRow(s), edit: s => cardRow(s),
    valid: (s, v) => Number.isInteger(v) && v >= 0 && v < cardList(s).length,
    sim: (s, rnd) => Math.min(Math.floor(rnd() ** 1.3 * cardList(s).length), cardList(s).length - 1),
    describe: (s, v) => cardName(s, v),
    viz(s, v) { const c = cardList(s).map(() => 0); v.forEach(x => c[x]++); return cardRow(s, c); },
    mount(s, el, v, submit) {
      el.innerHTML = `${cardList(s).map((c, i) => { const nm = String(c.name || '').trim(); return `<button class="opt wopt${v === i ? ' sel' : ''}" data-i="${i}" aria-pressed="${v === i}"><b>${nm ? `${i + 1} · ${esc(nm)}` : `Card ${i + 1}`}</b></button>`; }).join('')}<p class="hint">You can change your vote until the presenter moves on.</p>`;
      el.onclick = e => { const b = e.target.closest('.opt'); if (!b) return; el.querySelectorAll('.opt').forEach(x => { x.classList.toggle('sel', x === b); x.setAttribute('aria-pressed', String(x === b)); }); submit(+b.dataset.i); };
    }
  },
  wildshow: {
    label: 'Wild card (winning card)', group: 'Interactive', hidden: true, livePhone: true, blurb: 'Turns over the card the room voted for',
    defaults: { heading: '', from: '', cards: [] },
    fields: [F('heading', 'Heading', 'text', 'Leave blank to use the card’s number or name.'), F('from', 'Cards', 'wildsrc')],
    stage: (s, ctx) => wildStage(s, ctx),
    phone(s, ctx = {}) {
      const w = wildPick(s, ctx.live); if (!w) return `<h2>${esc(s.heading || 'Wild card')}</h2><p class="look">The winning card will show here in a moment.</p>`;
      const gp = cardList(s)[w.pick];
      return `<h2>${esc(s.heading || cardName(s, w.pick))}</h2>${gp.kind === 'picture' ? (gp.by ? `<p class="look">${esc(gp.by)}</p>` : '') : `<div class="pbody">${groupPrompt(gp)}</div>`}`;
    },
    announce: (s, live) => { const w = wildPick(s, live); return w ? cardName(s, w.pick) : ''; }
  }
};

Object.assign(TYPES, quizTypes({ F, esc, rows }));
TYPES.custom = customType({ F, h1 });
for (const T of Object.values(TYPES)) if (T.interactive && !T.stage) T.stage = (s, ctx) => interactiveStage(T, s, ctx);

export function newSlide(type) {
  const T = TYPES[type];
  return { id: 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), type, ...JSON.parse(JSON.stringify(T.defaults)), notes: '' };
}
export function renderSlide(s, ctx = {}) {
  const T = TYPES[s && s.type];
  if (!T) return `<div class="slide"><p class="body">Unknown slide type</p></div>`;
  EDIT = ctx.mode === 'edit' && !!ctx.inline;
  const cls = `t-${s.type}${({ s: ' hs-s', l: ' hs-l', xl: ' hs-xl' })[s.hsize] || ''}${s.align === 'center' ? ' sal-c' : ''}${s.type === 'text' ? ' lay-' + (s.layout || 'standard') : ''}`;
  const own = (HEX.test(s.bg || '') ? `--s-bg:${s.bg};background-image:none;` : '') + (HEX.test(s.ink || '') ? `--s-ink:${s.ink};` : '');
  try { return `<div class="slide ${cls}" style="${themeStyle(ctx.theme)}${own}">${picsHtml(s, true)}${T.stage(s, ctx)}${picsHtml(s, false)}</div>`; }
  finally { EDIT = false; }
}
// Pictures layer: any slide can carry freely placed pictures (s.pics), each positioned in
// percent of the slide: { id, src, alt, x, y, w, h, fit: 'contain'|'cover', back: behind the text? }
const pct = (v, lo, hi) => Math.max(lo, Math.min(hi, Number(v) || 0)).toFixed(2);
export const picStyle = p => `left:${pct(p.x, -100, 200)}%;top:${pct(p.y, -100, 200)}%;width:${pct(p.w, 1, 300)}%;height:${pct(p.h, 1, 300)}%;object-fit:${p.fit === 'cover' ? 'cover' : 'contain'}`;
function picsHtml(s, back) {
  const list = (Array.isArray(s.pics) ? s.pics : []).filter(p => !!p.back === back && (SHAPES[p.shape] || safeUrl(p.src)));
  if (!list.length) return '';
  return `<div class="pics${back ? ' back' : ''}">${list.map(p => SHAPES[p.shape] ? shapeHtml(p) : `<img class="pic" data-pid="${esc(p.id)}" src="${esc(safeUrl(p.src))}" alt="${esc(p.alt || '')}" style="${picStyle(p)}" draggable="false">`).join('')}</div>`;
}
// Shapes live in the same layer as pictures: { id, shape, x, y, w, h, fill, fo (fill opacity 0-1), stroke, sw (border 0-8), dir, flip, back }
// Drawn as SVG in real proportions (the slide is 16:9, so 1 unit = 1/1600 of the slide width) so borders and arrowheads never stretch.
const HEX = /^#[0-9a-f]{6}$/i;
export const SHAPES = { rect: 'Rectangle', round: 'Rounded rectangle', circle: 'Circle / oval', line: 'Line', arrow: 'Arrow' };
export const isLine = p => p.shape === 'line' || p.shape === 'arrow';
export function shapeSvg(p, W, H) {
  const col = c => HEX.test(c || '') ? c : '#000000', n = v => (+v).toFixed(1);
  const sw = Math.max(0, Math.min(8, Number(p.sw) || 0)) * 4, fo = Math.max(0, Math.min(1, p.fo == null ? 1 : Number(p.fo)));
  if (isLine(p)) {
    const w = Math.max(sw, 4), d = p.dir || 'h';
    let [x1, y1, x2, y2] = d === 'v' ? [W / 2, 0, W / 2, H] : d === 'd' ? [0, 0, W, H] : d === 'u' ? [0, H, W, 0] : [0, H / 2, W, H / 2];
    if (p.flip) [x1, y1, x2, y2] = [x2, y2, x1, y1];
    let head = '';
    if (p.shape === 'arrow') {
      const L = Math.hypot(x2 - x1, y2 - y1) || 1, ux = (x2 - x1) / L, uy = (y2 - y1) / L, hl = Math.min(L * .6, w * 3.2 + 14), hw = hl * .55;
      const bx = x2 - ux * hl, by = y2 - uy * hl;
      head = `<path d="M${n(x2)} ${n(y2)}L${n(bx - uy * hw)} ${n(by + ux * hw)}L${n(bx + uy * hw)} ${n(by - ux * hw)}Z" fill="${col(p.stroke)}"/>`;
      x2 = bx + ux * 2; y2 = by + uy * 2;
    }
    return `<line x1="${n(x1)}" y1="${n(y1)}" x2="${n(x2)}" y2="${n(y2)}" stroke="${col(p.stroke)}" stroke-width="${w}" stroke-linecap="${p.shape === 'arrow' ? 'butt' : 'round'}"/>${head}`;
  }
  const a = sw / 2, fill = `fill="${col(p.fill)}" fill-opacity="${fo}"`, st = sw ? ` stroke="${col(p.stroke)}" stroke-width="${sw}"` : '';
  if (p.shape === 'circle') return `<ellipse cx="${n(W / 2)}" cy="${n(H / 2)}" rx="${n(Math.max(1, W / 2 - a))}" ry="${n(Math.max(1, H / 2 - a))}" ${fill}${st}/>`;
  const r = p.shape === 'round' ? Math.min(W, H) * .18 : 0;
  return `<rect x="${n(a)}" y="${n(a)}" width="${n(Math.max(1, W - sw))}" height="${n(Math.max(1, H - sw))}" rx="${n(r)}" ${fill}${st}/>`;
}
export function shapeHtml(p) {
  const W = Math.max(1, Number(p.w) || 1) * 16, H = Math.max(1, Number(p.h) || 1) * 9;
  return `<svg class="pic shp" data-pid="${esc(p.id)}" style="${picStyle(p)}" viewBox="0 0 ${W.toFixed(1)} ${H.toFixed(1)}" preserveAspectRatio="none" overflow="visible" aria-hidden="true" focusable="false">${shapeSvg(p, W, H)}</svg>`;
}
export const phonePics = s => (Array.isArray(s.pics) ? s.pics : []).filter(p => safeUrl(p.src)).map(p => `<div class="pimg"><img src="${esc(safeUrl(p.src))}" alt="${esc(p.alt || '')}"></div>`).join('');
// Stable fake responses for previews (seeded by the slide id, so they don't jump while you type)
export function sampleValues(s, n = 20) {
  const T = TYPES[s.type]; if (!T || !T.sim) return [];
  let h = 2166136261; for (const ch of String(s.id) + JSON.stringify(s.options || s.items || [s.min, s.max])) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  const rnd = () => { h = Math.imul(h ^ h >>> 15, 2246822507); h = Math.imul(h ^ h >>> 13, 3266489909); return ((h ^= h >>> 16) >>> 0) / 4294967296; };
  return Array.from({ length: n }, () => T.sim(s, rnd)).filter(v => T.valid(s, v));
}
export function describe(s, v) {
  if (s.type === 'poll') return list(s.options, 8)[v] ?? '';
  if (s.type === 'rank') return v.map(i => list(s.items, 8)[i]).join(' > ');
  if (s.type === 'custom') return v;
  if (TYPES[s.type] && TYPES[s.type].describe) return TYPES[s.type].describe(s, v);
  return String(v);
}
