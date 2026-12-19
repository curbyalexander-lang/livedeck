// Authoring tool: slide rail (left), live preview (center), properties (right). Autosaves.
import { TYPES, renderSlide, newSlide, esc, sampleValues, SHAPES, isLine, shapeHtml, GROUP_KINDS, groupList, copyCards } from './types.js?v=2.3';
import { normalize, loadFonts, DEFAULT_THEME } from './themes.js?v=2.3';
import { openThemePanel } from './themepanel.js?v=2.3';
import { openWidgetLib } from './widgetlib.js?v=2.3';
import { VERSION } from './version.js?v=2.3';
import { createArrange } from './arrange.js?v=2.3';
import { createInline } from './inline.js?v=2.3';
import { safeUrl } from './util.js?v=2.3';

export async function mount(root, store, id) {
  const deck = await store.getDeck(id);
  if (!deck) { root.innerHTML = `<div class="page"><h1>Presentation not found</h1><p><a class="btn" href="#decks">Back</a></p></div>`; return; }
  deck.id = id; deck.slides = Array.isArray(deck.slides) ? deck.slides : [];
  if (!deck.slides.length) deck.slides.push(newSlide('title'));
  deck.theme = normalize(deck.theme || DEFAULT_THEME); loadFonts(deck.theme);
  let sel = 0, sample = true, timer = 0, saving = Promise.resolve(), dragFrom = -1, widgets = {}, arr = null, inl = null, hotPicking = false;
  const setWidgets = arr => { widgets = {}; (arr || []).forEach(w => widgets[w.id] = w); };
  try { setWidgets(await store.listItems('widgets')); } catch (e) { }

  root.innerHTML = `<div class="ed">
  <header class="edbar"><a class="btn ghost" href="#decks">← Presentations</a>
    <input id="dtitle" class="dtitle" aria-label="Presentation title" maxlength="120">
    <span class="status" id="status" aria-live="polite">Saved</span><span class="status" title="LiveDeck version">v${VERSION}</span><span class="grow"></span>
    <button class="btn" id="theme">Theme</button><button class="btn" id="wlib">Widgets</button><button class="btn" id="export">Export</button><button class="btn primary" id="present">Present</button></header>
  <aside class="rail"><ol id="thumbs" class="thumbs"></ol><button class="btn add" id="add">+ Add slide</button></aside>
  <main class="canvas"><div class="ctop"><span id="slabel" class="muted"></span>
    <label class="chk"><input type="checkbox" id="sample" checked> Preview with sample results</label></div>
    <div class="fmtbar" id="fmtbar" role="toolbar" aria-label="Text formatting" hidden>
      <button data-cmd="bold" title="Bold (Cmd/Ctrl+B)" aria-label="Bold"><b>B</b></button><button data-cmd="italic" title="Italic (Cmd/Ctrl+I)" aria-label="Italic"><i>I</i></button><button data-cmd="underline" title="Underline (Cmd/Ctrl+U)" aria-label="Underline"><u>U</u></button><button data-cmd="highlight" title="Highlight" aria-label="Highlight"><mark>ab</mark></button>
      <span class="fsep"></span><button data-cmd="insertUnorderedList" title="Bulleted list" aria-label="Bulleted list">• List</button><button data-cmd="insertOrderedList" title="Numbered list" aria-label="Numbered list">1. List</button><button data-cmd="outdent" title="Move out a level (Shift+Tab)" aria-label="Outdent">⇤</button><button data-cmd="indent" title="Make a sub-point (Tab)" aria-label="Indent">⇥</button>
      <span class="fsep"></span><button data-cmd="link" title="Link" aria-label="Add link">Link</button><button data-cmd="removeFormat" title="Clear formatting" aria-label="Clear formatting">Clear</button>
      <span class="flink" id="flink" hidden><input id="flinkurl" type="text" inputmode="url" placeholder="https://…" aria-label="Link address"><button id="flinkok">Add link</button><button id="flinkno" aria-label="Cancel">✕</button></span>
      <span class="grow"></span>
      <label>Size <select id="fsize"><option value="m">Normal</option><option value="s">Small</option><option value="l">Large</option><option value="xl">Extra large</option></select></label>
      <label>Align <select id="falign"><option value="left">Left</option><option value="center">Centered</option></select></label>
    </div>
    <div class="stagewrap" id="preview"></div><p class="muted small">Click any text on the slide to edit it right there. Media, video, and wheel spins play in the preview just as they will when presenting.</p></main>
  <section class="props" id="props"></section>
  <div class="modal" id="picker" hidden><div class="mbox" role="dialog" aria-label="Add a slide"><div class="mhead"><h2>Add a slide</h2><button class="btn ghost" id="pclose">Close</button></div><div id="pgrid"></div></div></div>
  </div>`;
  const $ = s => root.querySelector(s);
  const status = t => $('#status').textContent = t;
  $('#dtitle').value = deck.title || '';
  $('#dtitle').oninput = e => { deck.title = e.target.value; queue(); };

  function queue() {
    const g = Math.max(syncGroups(), syncWild()); if (g === 2) drawAll(); else if (g === 1) drawThumbs();
    status('Unsaved changes'); clearTimeout(timer); timer = setTimeout(save, 700);
  }
  // Group prompts: keep one class-discussion slide per group right after each group slide, carrying a
  // copy of that group's prompt. Returns 0 (nothing changed), 1 (copies updated) or 2 (slides added/removed).
  // s.made counts the groups that already got a slide, so a class slide you delete stays deleted.
  function syncGroups() {
    const S = deck.slides, cur = S[sel]; let out = 0;
    for (const gsl of S.filter(x => x.type === 'groups')) {
      const gs = groupList(gsl), n = gs.length, want = gsl.reveal !== 'no';
      const kids = () => S.filter(x => x.type === 'groupshow' && x.from === gsl.id);
      for (const k of kids()) if (!want || !(Number.isInteger(k.g) && k.g >= 0 && k.g < n)) { S.splice(S.indexOf(k), 1); out = 2; }
      if (want) for (let g = Math.min(Number(gsl.made) || 0, n); g < n; g++) {
        if (kids().some(k => k.g === g)) continue;
        const before = kids().filter(k => k.g < g), at = before.length ? Math.max(...before.map(k => S.indexOf(k))) : S.indexOf(gsl);
        S.splice(at + 1, 0, { ...newSlide('groupshow'), from: gsl.id, g }); out = 2;
      }
      gsl.made = want ? n : 0;
      for (const k of kids()) {
        const src = gs[k.g] || {}, copy = { label: String(src.name || '').trim() || `Group ${k.g + 1}`, kind: src.kind || 'question', text: src.text || '', by: src.by || '', src: src.src || '', alt: src.alt || '' };
        for (const [key, val] of Object.entries(copy)) if (k[key] !== val) { k[key] = val; out = Math.max(out, 1); }
      }
    }
    if (out === 2) { const i = S.indexOf(cur); sel = i >= 0 ? i : Math.max(0, Math.min(sel, S.length - 1)); }
    return out;
  }
  // Wild card: every vote slide has exactly one winning-card slide (right after it when it's made),
  // carrying a copy of the cards. Same return values as syncGroups.
  function syncWild() {
    const S = deck.slides, cur = S[sel]; let out = 0;
    for (const v of S.filter(x => x.type === 'wildcard')) {
      const kids = S.filter(x => x.type === 'wildshow' && x.from === v.id);
      if (!kids.length) { S.splice(S.indexOf(v) + 1, 0, { ...newSlide('wildshow'), from: v.id }); out = 2; }
      for (const k of kids.slice(1)) { S.splice(S.indexOf(k), 1); out = 2; }
      const k = S.find(x => x.type === 'wildshow' && x.from === v.id), c = copyCards(v);
      if (JSON.stringify(k.cards) !== JSON.stringify(c)) { k.cards = c; out = Math.max(out, 1); }
    }
    if (out === 2) { const i = S.indexOf(cur); sel = i >= 0 ? i : Math.max(0, Math.min(sel, S.length - 1)); }
    return out;
  }
  function save() {
    clearTimeout(timer); timer = 0; status('Saving…');
    saving = store.saveDeck(deck).then(() => status('Saved'), e => status('Save failed: ' + e.message));
    return saving;
  }

  // ---- thumbnails ----
  const ctxFor = (s, mode) => ({ mode, theme: deck.theme, widgets, thumb: mode === 'thumb', values: sample ? sampleValues(s) : [], reveal: sample, live: sample && s.type === 'spinner' ? { idx: 0, n: 1 } : null });
  function thumbHtml(s, i) { return `<span class="tn">${i + 1}</span><div class="tb">${renderSlide(s, ctxFor(s, 'thumb'))}</div>`; }
  function drawThumbs() {
    $('#thumbs').innerHTML = deck.slides.map((s, i) => `<li draggable="true" data-i="${i}" class="${i === sel ? 'on' : ''}" tabindex="0" aria-label="Slide ${i + 1}: ${esc(TYPES[s.type]?.label || s.type)}">${thumbHtml(s, i)}</li>`).join('');
    root.querySelectorAll('.thumbs li').forEach(li => li.querySelectorAll('.tb').forEach(tb => { const T = TYPES[deck.slides[+li.dataset.i].type]; if (T && T.after) T.after(deck.slides[+li.dataset.i], tb, ctxFor(deck.slides[+li.dataset.i], 'thumb'), false); }));
  }
  function updateThumb() {
    const li = $(`.thumbs li[data-i="${sel}"]`); if (!li) return drawThumbs();
    const s = deck.slides[sel]; li.innerHTML = thumbHtml(s, sel);
    const T = TYPES[s.type]; if (T.after) T.after(s, li.querySelector('.tb'), ctxFor(s, 'thumb'), false);
  }
  const th = $('#thumbs');
  th.onclick = e => { const li = e.target.closest('li'); if (li) select(+li.dataset.i); };
  th.onkeydown = e => {
    const li = e.target.closest('li'); if (!li) return;
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(+li.dataset.i); }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); select(Math.max(0, Math.min(deck.slides.length - 1, sel + (e.key === 'ArrowDown' ? 1 : -1)))); $(`.thumbs li[data-i="${sel}"]`)?.focus(); }
  };
  th.ondragstart = e => { const li = e.target.closest('li'); if (!li) return; dragFrom = +li.dataset.i; e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', String(dragFrom)); } catch (x) { } };
  th.ondragover = e => { if (dragFrom < 0) return; e.preventDefault(); root.querySelectorAll('.thumbs li').forEach(l => l.classList.remove('dropbefore')); e.target.closest('li')?.classList.add('dropbefore'); };
  th.ondrop = e => {
    e.preventDefault(); const li = e.target.closest('li'); const to = li ? +li.dataset.i : deck.slides.length - 1;
    if (dragFrom >= 0 && to !== dragFrom) { const [m] = deck.slides.splice(dragFrom, 1); deck.slides.splice(to, 0, m); sel = to; queue(); }
    dragFrom = -1; drawAll();
  };
  th.ondragend = () => { dragFrom = -1; root.querySelectorAll('.thumbs li').forEach(l => l.classList.remove('dropbefore')); };

  // ---- preview ----
  function drawPreview() {
    const s = deck.slides[sel], T = TYPES[s.type], el = $('#preview');
    el.innerHTML = renderSlide(s, { ...ctxFor(s, 'edit'), inline: true });
    if (T && T.after) T.after(s, el, ctxFor(s, 'edit'), false);
    if (arr) arr.render();
    if (inl) inl.enable();
    fmtSync();
    $('#slabel').textContent = `Slide ${sel + 1} of ${deck.slides.length} · ${T ? T.label : s.type}`;
  }
  $('#sample').onchange = e => { sample = e.target.checked; drawPreview(); drawThumbs(); };

  // ---- properties ----
  function fieldHtml(f, v) {
    const id = 'f-' + f.k, hint = f.hint ? `<small>${esc(f.hint)}</small>` : '';
    let input;
    if (f.type === 'textarea') input = `<textarea id="${id}" data-k="${f.k}" rows="7">${esc(v)}</textarea>`;
    else if (f.type === 'list') input = `<textarea id="${id}" data-k="${f.k}" data-list="1" rows="6">${esc((v || []).join('\n'))}</textarea>`;
    else if (f.type === 'number') input = `<input id="${id}" data-k="${f.k}" type="number" step="1" value="${esc(v)}">`;
    else if (f.type === 'select') input = `<select id="${id}" data-k="${f.k}">${f.opts.map(([val, lab]) => `<option value="${esc(val)}"${val === v ? ' selected' : ''}>${esc(lab)}</option>`).join('')}</select>`;
    else if (f.type === 'media') input = `<div class="mediaf"><input id="${id}" data-k="${f.k}" type="text" inputmode="url" placeholder="https://…  or  media/photo.jpg" value="${esc(String(v || '').startsWith('data:') ? '' : v)}">
      ${store.canUpload ? `<label class="btn small">Upload<input type="file" accept="image/*" data-up="${f.k}" hidden></label>` : ''}</div>
      ${String(v || '').startsWith('data:') ? '<small>Uploaded image stored in this browser. <button class="linkbtn" data-clear="' + f.k + '">Remove</button></small>' : ''}<small class="uperr" data-uperr="${f.k}"></small>`;
    else if (f.type === 'rows') { // a small table: one row per statement / choice / pair / item
      const sl = deck.slides[sel], rws = Array.isArray(v) ? v : [];
      const col = (c, r, i) => {
        const val = r[c.k] ?? '';
        if (c.type === 'select') { const opts = typeof c.opts === 'function' ? c.opts(sl) : c.opts; return `<select data-rk="${c.k}" data-ri="${i}" aria-label="${esc(c.k)} for row ${i + 1}">${opts.map(([ov, ol]) => `<option value="${esc(ov)}"${String(val) === String(ov) ? ' selected' : ''}>${esc(ol)}</option>`).join('')}</select>`; }
        if (c.type === 'check') return `<label class="chk small"><input type="checkbox" data-rk="${c.k}" data-ri="${i}"${val ? ' checked' : ''}> ${esc(c.label)}</label>`;
        return `<input type="text" data-rk="${c.k}" data-ri="${i}" value="${esc(val)}" placeholder="${esc(c.ph || '')}" aria-label="${esc(c.ph || c.k)} ${i + 1}">`;
      };
      input = `<div class="rowsf" data-rows="${f.k}">${rws.map((r, i) => `<div class="rowi"><span class="rnum">${i + 1}</span>${f.cols.map(c => col(c, r, i)).join('')}<button class="btn small ghost" data-rowdel="${i}" aria-label="Remove row ${i + 1}"${rws.length <= 2 ? ' disabled' : ''}>✕</button></div>`).join('')}
        <button class="btn small" data-rowadd="${f.k}"${rws.length >= (f.max || 10) ? ' disabled' : ''}>+ ${esc(f.addLabel || 'Add')}</button></div>`;
    }
    else if (f.type === 'hotarea') {
      const sl = deck.slides[sel], on = Number(sl.tr) > 0;
      input = `<div class="hotf"><button class="btn small${hotPicking ? ' on' : ''}" data-act="hotpick">${hotPicking ? 'Click the spot on the slide…' : on ? 'Move it: click on the slide' : 'Set it: click on the slide'}</button>
        <select data-k="tr" aria-label="Size of the correct area">${[['0', 'No correct area'], ['0.05', 'Small circle'], ['0.09', 'Medium circle'], ['0.15', 'Large circle']].map(([ov, ol]) => `<option value="${ov}"${String(Number(sl.tr) || 0) === ov ? ' selected' : ''}>${ol}</option>`).join('')}</select></div>`;
    }
    else if (f.type === 'groups') { // group prompts, and wild card cards (f.opts.noun says which)
      const gs = Array.isArray(v) ? v : [], noun = (f.opts && f.opts.noun) || 'group', Noun = noun[0].toUpperCase() + noun.slice(1);
      input = `<div class="grpf">${gs.map((g, i) => `<div class="grp1" data-gi="${i}">
        <div class="grhead"><b>${i + 1}</b><input data-gk="name" value="${esc(g.name || '')}" placeholder="${Noun} ${i + 1}" aria-label="Name for ${noun} ${i + 1} (optional)" title="${noun === 'card' ? 'Name (optional), e.g. Wild, Deep end, Lightning round' : 'Name (optional), e.g. Table A'}"><button class="btn small ghost" data-gdel="${i}" aria-label="Remove ${noun} ${i + 1}"${gs.length <= 2 ? ' disabled' : ''}>✕</button></div>
        <select data-gk="kind" aria-label="What ${noun} ${i + 1} ${noun === 'card' ? 'shows' : 'gets'}">${GROUP_KINDS.map(([kv, kl]) => `<option value="${kv}"${(g.kind || 'question') === kv ? ' selected' : ''}>${kl}</option>`).join('')}</select>
        ${g.kind === 'picture' ? `<div class="mediaf"><input data-gk="src" type="text" inputmode="url" placeholder="https://…  or  media/photo.jpg" value="${esc(String(g.src || '').startsWith('data:') ? '' : g.src || '')}" aria-label="Picture link for ${noun} ${i + 1}">${store.canUpload ? `<label class="btn small">Upload<input type="file" accept="image/*" data-gup="${i}" hidden></label>` : ''}</div>
          ${String(g.src || '').startsWith('data:') ? '<small>Uploaded image stored in this browser.</small>' : ''}
          <input data-gk="alt" value="${esc(g.alt || '')}" placeholder="Alt text (describe the picture)" aria-label="Alt text for ${noun} ${i + 1}">
          <input data-gk="by" value="${esc(g.by || '')}" placeholder="Caption (optional)" aria-label="Caption for ${noun} ${i + 1}">`
        : `<textarea data-gk="text" rows="3" placeholder="${g.kind === 'quote' ? 'The quote' : `The question or task for this ${noun}`}" aria-label="${g.kind === 'quote' ? 'Quote' : 'Question'} for ${noun} ${i + 1}">${esc(g.text || '')}</textarea>
          ${g.kind === 'quote' ? `<input data-gk="by" value="${esc(g.by || '')}" placeholder="Who said it (optional)" aria-label="Who said the quote for ${noun} ${i + 1}">` : ''}`}
        <small class="uperr" data-guperr="${i}"></small></div>`).join('')}
        <button class="btn small" data-gadd="1"${gs.length >= 8 ? ' disabled' : ''}>+ Add a ${noun}</button></div>`;
    }
    else if (f.type === 'groupsrc') {
      const si = deck.slides.findIndex(x => x.id === v && x.type === 'groups'), sl = deck.slides[sel];
      input = si >= 0 ? `<p class="muted small">Shows ${esc(sl.label || 'this group')}’s prompt from slide ${si + 1}. Edit the prompt there and this slide updates on its own.</p><button class="btn small" data-act="gotosrc">Go to slide ${si + 1}</button>`
        : '<p class="muted small">The group prompts slide this came from was deleted, so this slide no longer updates.</p>';
    }
    else if (f.type === 'wildsrc') {
      const si = deck.slides.findIndex(x => x.id === v && x.type === 'wildcard');
      input = si >= 0 ? `<p class="muted small">Shows the card the room votes for on slide ${si + 1} (or the one you choose while presenting). Edit the cards there and this slide updates on its own.</p><button class="btn small" data-act="gotosrc">Go to slide ${si + 1}</button>`
        : '<p class="muted small">The wild card vote this came from was deleted.</p>';
    }
    else if (f.type === 'widget') {
      const ws = Object.values(widgets).sort((a, b) => (a.name || '').localeCompare(b.name || ''));
      input = `<select id="${id}" data-k="${f.k}"><option value="">Choose a widget…</option>${ws.map(w => `<option value="${esc(w.id)}"${w.id === v ? ' selected' : ''}>${esc(w.name || 'Untitled')}</option>`).join('')}</select>
      <div class="wact"><button class="btn small" data-act="wedit">${v && widgets[v] ? 'Edit this widget' : 'Open widget library'}</button></div>${v && !widgets[v] ? '<small class="uperr">This widget is missing from your library.</small>' : ''}`;
    }
    else input = `<input id="${id}" data-k="${f.k}" type="text" value="${esc(v)}">`;
    return `<div class="field"><label for="${id}">${esc(f.label)}</label>${input}${hint}</div>`;
  }
  function drawProps() {
    const s = deck.slides[sel], T = TYPES[s.type];
    $('#props').innerHTML = `<div class="phead"><h2>${esc(T ? T.label : s.type)}</h2>
      <div class="ptools"><button class="btn small" data-act="up" aria-label="Move slide up"${sel === 0 ? ' disabled' : ''}>↑</button><button class="btn small" data-act="down" aria-label="Move slide down"${sel === deck.slides.length - 1 ? ' disabled' : ''}>↓</button><button class="btn small" data-act="dup">Duplicate</button><button class="btn small ghost" data-act="del"${deck.slides.length < 2 ? ' disabled' : ''}>Delete</button></div></div>
      ${T ? `<p class="muted small">${esc(T.blurb)}</p>` + T.fields.filter(f => !f.when || f.when(s)).map(f => fieldHtml(f, s[f.k])).join('') : ''}
      ${styleField(s)}
      <div class="field"><label for="f-hsize">Heading size</label><div class="mediaf"><select id="f-hsize" data-k="hsize">${[['m', 'Normal'], ['s', 'Small'], ['l', 'Large'], ['xl', 'Extra large']].map(([v, l]) => `<option value="${v}"${(s.hsize || 'm') === v ? ' selected' : ''}>${l}</option>`).join('')}</select>
        <button class="btn small" data-act="hsizeall" title="Give every slide in this presentation this heading size">Use on all slides</button></div><small id="hsizemsg"></small></div>
      ${picsPanel(s)}
      <div class="field"><label for="f-notes">Speaker notes</label><textarea id="f-notes" data-k="notes" rows="4">${esc(s.notes || '')}</textarea><small>Only you see these, below the slide while presenting.</small></div>`;
  }
  // ---- slide style: background colour, text colour, alignment ----
  function styleField(s) {
    const th = normalize(deck.theme), HEX = /^#[0-9a-f]{6}$/i;
    const pick = (k, lab, def) => `<div class="stylerow"><label for="f-${k}">${lab}</label><input type="color" id="f-${k}" data-k="${k}" value="${HEX.test(s[k] || '') ? s[k] : (HEX.test(def) ? def : '#ffffff')}">
      ${s[k] ? `<button class="btn small ghost" data-act="reset-${k}">Use theme</button>` : '<span class="muted small">Theme</span>'}</div>`;
    return `<div class="field stylef"><label>Slide style</label>
      ${pick('bg', 'Background', th.bg)}${pick('ink', 'Text color', th.ink)}
      <div class="stylerow"><label for="f-align">Text alignment</label><select id="f-align" data-k="align"><option value="left"${s.align !== 'center' ? ' selected' : ''}>Left</option><option value="center"${s.align === 'center' ? ' selected' : ''}>Centered</option></select></div>
      <div class="mediaf"><button class="btn small" data-act="styleall" title="Give every slide this background, text color and alignment">Use on all slides</button></div><small id="stylemsg"></small></div>`;
  }
  // ---- pictures and shapes (any slide can hold several, placed freely) ----
  const COLOR = (p, k, lab, i) => `<input type="color" data-pk="${k}" value="${/^#[0-9a-f]{6}$/i.test(p[k] || '') ? p[k] : '#000000'}" aria-label="${lab} for item ${i + 1}" title="${lab}">`;
  function shapeRow(p, i) {
    const opt = (k, opts) => `<select data-pk="${k}" aria-label="${k} for item ${i + 1}">${opts.map(([v, l]) => `<option value="${v}"${String(p[k] ?? '') === String(v) ? ' selected' : ''}>${l}</option>`).join('')}</select>`;
    const line = isLine(p);
    return `<div class="pfields"><div class="prow2">${opt('shape', Object.entries(SHAPES))}</div>
      ${line ? `<div class="prow2"><span class="plab">Color</span>${COLOR(p, 'stroke', 'Line color', i)}${opt('sw', [[1, 'Thin'], [2, 'Medium'], [4, 'Thick'], [7, 'Extra thick']])}</div>
        <div class="prow2">${opt('dir', [['h', 'Across'], ['v', 'Up and down'], ['d', 'Diagonal ↘'], ['u', 'Diagonal ↗']])}${p.shape === 'arrow' ? `<label class="chk small"><input type="checkbox" data-pk="flip"${p.flip ? ' checked' : ''}> Point the other way</label>` : ''}</div>`
      : `<div class="prow2"><span class="plab">Fill</span>${COLOR(p, 'fill', 'Fill color', i)}${opt('fo', [[1, 'Solid'], [0.75, '75%'], [0.5, '50% see-through'], [0.25, '25%'], [0, 'No fill']])}</div>
        <div class="prow2"><span class="plab">Border</span>${COLOR(p, 'stroke', 'Border color', i)}${opt('sw', [[0, 'None'], [1, 'Thin'], [2, 'Medium'], [4, 'Thick'], [7, 'Extra thick']])}</div>`}
      <div class="prow2"><label class="chk small"><input type="checkbox" data-pk="back"${p.back ? ' checked' : ''}> Behind text</label></div></div>`;
  }
  function picsPanel(s) {
    const list = Array.isArray(s.pics) ? s.pics : [], on = arr && arr.selected;
    return `<div class="field picsf"><label>Pictures and shapes on this slide${list.length ? ` (${list.length})` : ''}</label>
      <div class="piclist">${list.map((p, i) => SHAPES[p.shape] ? `<div class="picrow shaperow${p.id === on ? ' on' : ''}" data-pid="${esc(p.id)}">
        <button class="pthumb sthumb" data-pa="sel" aria-label="Select ${esc(SHAPES[p.shape])} ${i + 1}">${shapeHtml({ ...p, x: 0, y: 0, w: 4, h: isLine(p) ? 4 : Math.min(8, 4 * p.h / Math.max(p.w, .1)) })}</button>
        ${shapeRow(p, i)}
        <div class="pbtns"><button class="btn small" data-pa="up" aria-label="Bring forward"${i === list.length - 1 ? ' disabled' : ''}>↑</button><button class="btn small" data-pa="down" aria-label="Send backward"${i === 0 ? ' disabled' : ''}>↓</button><button class="btn small ghost" data-pa="del" aria-label="Remove shape">✕</button></div>
      </div>` : `<div class="picrow${p.id === on ? ' on' : ''}" data-pid="${esc(p.id)}">
        <button class="pthumb" data-pa="sel" aria-label="Select picture ${i + 1}">${safeUrl(p.src) ? `<img src="${esc(safeUrl(p.src))}" alt="">` : ''}</button>
        <div class="pfields"><input data-pk="alt" value="${esc(p.alt || '')}" placeholder="Alt text (describe it)" aria-label="Alt text for picture ${i + 1}">
        <div class="prow2"><select data-pk="fit" aria-label="Fit"><option value="contain"${p.fit !== 'cover' ? ' selected' : ''}>Whole picture</option><option value="cover"${p.fit === 'cover' ? ' selected' : ''}>Crop to fill box</option></select>
        <label class="chk small"><input type="checkbox" data-pk="back"${p.back ? ' checked' : ''}> Behind text</label></div></div>
        <div class="pbtns"><button class="btn small" data-pa="up" aria-label="Bring forward"${i === list.length - 1 ? ' disabled' : ''}>↑</button><button class="btn small" data-pa="down" aria-label="Send backward"${i === 0 ? ' disabled' : ''}>↓</button><button class="btn small ghost" data-pa="del" aria-label="Remove picture">✕</button></div>
      </div>`).join('')}</div>
      <div class="mediaf"><input id="newpic" type="text" inputmode="url" placeholder="Paste an image link…" aria-label="Image link"><button class="btn small" data-act="addpic">Add</button>
      ${store.canUpload ? '<label class="btn small">Upload<input type="file" accept="image/*" multiple data-picup="1" hidden></label>' : ''}</div>
      <div class="shapeadd"><span class="plab">Add a shape</span>${Object.entries(SHAPES).map(([k, l]) => `<button class="btn small" data-act="addshape" data-shape="${k}" title="${l}">${{ rect: '▭ Rectangle', round: '▢ Rounded', circle: '◯ Circle', line: '╱ Line', arrow: '→ Arrow' }[k]}</button>`).join('')}</div>
      <small class="uperr" id="picerr"></small>
      <small>${list.length ? 'Drag items on the slide to move them. Drag a corner to resize (pictures keep their shape; hold Shift to stretch), or an edge to stretch one side. Arrow keys nudge the selected item; Delete removes it.' : 'Add pictures (you can upload several at once) or shapes, then drag them into place on the slide.'}</small></div>`;
  }
  function addShape(kind) {
    const s = deck.slides[sel]; s.pics = Array.isArray(s.pics) ? s.pics : [];
    const n = s.pics.length, line = kind === 'line' || kind === 'arrow', th = normalize(deck.theme);
    const p = { id: 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), shape: kind, back: false,
      x: +(30 + (n * 4) % 30).toFixed(2), y: +(30 + (n * 5) % 30).toFixed(2), w: line ? 30 : kind === 'circle' ? 18 : 30, h: line ? 8 : 32,
      fill: /^#[0-9a-f]{6}$/i.test(th.accent) ? th.accent : '#1d5fd1', fo: 1, stroke: '#000000', sw: line ? 2 : 0, dir: 'h', flip: false };
    s.pics.push(p); drawPreview(); arr.select(p.id); drawProps(); updateThumb(); queue();
  }
  function addPics(srcs) {
    const s = deck.slides[sel]; s.pics = Array.isArray(s.pics) ? s.pics : [];
    let last = null, pending = srcs.length;
    srcs.forEach((src, k) => {
      const img = new Image();
      const place = ar => {
        const n = s.pics.length, w = srcs.length > 1 ? Math.min(30, 90 / srcs.length) : 36, h = Math.min(80, w * 16 / 9 / (ar || 4 / 3));
        const p = { id: 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), src, alt: '', fit: 'contain', back: false, w: +w.toFixed(2), h: +h.toFixed(2),
          x: +(srcs.length > 1 ? 5 + k * (90 / srcs.length) : 8 + (n * 6) % 48).toFixed(2), y: +(srcs.length > 1 ? (100 - h) / 2 : 12 + (n * 6) % 40).toFixed(2) };
        s.pics.push(p); last = p.id;
        if (--pending === 0) { if (deck.slides[sel] === s) { drawPreview(); arr.select(last); drawProps(); } updateThumb(); queue(); }
      };
      img.onload = () => place(img.naturalWidth / img.naturalHeight); img.onerror = () => place(4 / 3); img.src = src;
    });
  }
  function picAction(a, pid) {
    const s = deck.slides[sel], L = s.pics || [], i = L.findIndex(p => p.id === pid); if (i < 0) return;
    if (a === 'sel') { arr.select(pid); return; }
    if (a === 'up' && i < L.length - 1) [L[i], L[i + 1]] = [L[i + 1], L[i]];
    else if (a === 'down' && i > 0) [L[i], L[i - 1]] = [L[i - 1], L[i]];
    else if (a === 'del') L.splice(i, 1);
    else return;
    drawPreview(); drawProps(); updateThumb(); queue();
  }

  function setField(k, el) {
    const s = deck.slides[sel], T = TYPES[s.type], f = T.fields.find(x => x.k === k) || { type: 'text' };
    if (f.type === 'list') s[k] = el.value.split('\n').map(x => x.trim()).filter(Boolean);
    else if (f.type === 'number') {
      let n = Math.round(Number(el.value)); if (!Number.isFinite(n)) return;
      s[k] = n;
      if (s.type === 'slider') { if (k === 'min' && s.max <= s.min) s.max = s.min + 1; if (k === 'max' && s.max <= s.min) s.min = s.max - 1; if (s.max - s.min > 20) { if (k === 'min') s.max = s.min + 20; else s.min = s.max - 20; } }
    } else if (k === 'tr') s[k] = Number(el.value) || 0;
    else s[k] = el.value;
    if (s.type === 'hotspot' && k === 'src') measureAr(s);
    drawPreview(); updateThumb(); queue();
    if (f.type === 'widget' || k === 'layout' || ((k === 'bg' || k === 'ink') && !props.querySelector(`[data-act="reset-${k}"]`))) drawProps();
    if (k === 'align' || k === 'layout') fmtSync();
  }
  // Hotspot pictures need their shape so dots land in the same place on every screen
  function measureAr(s) {
    if (!s.src) { s.ar = 0; return; }
    const im = new Image(); im.onload = () => { s.ar = +(im.naturalWidth / im.naturalHeight).toFixed(4); if (deck.slides[sel] === s) drawPreview(); updateThumb(); queue(); }; im.src = s.src;
  }
  const props = $('#props');
  const gkey = sl => ((TYPES[sl.type].fields || []).find(f => f.type === 'groups') || {}).k || 'groups'; // 'groups' or 'cards'
  props.oninput = e => {
    const gk = e.target.dataset.gk;
    if (gk) {
      const sl = deck.slides[sel], g = (sl[gkey(sl)] || [])[+e.target.closest('[data-gi]').dataset.gi]; if (!g) return;
      g[gk] = e.target.value; drawPreview(); updateThumb(); queue(); if (gk === 'kind') drawProps();
      return;
    }
    const rk = e.target.dataset.rk;
    if (rk) { const key = e.target.closest('[data-rows]').dataset.rows, sl = deck.slides[sel], r = (sl[key] || [])[+e.target.dataset.ri]; if (!r) return; r[rk] = e.target.type === 'checkbox' ? e.target.checked : e.target.value; drawPreview(); updateThumb(); queue(); return; }
    const pk = e.target.dataset.pk;
    if (pk) {
      const row = e.target.closest('.picrow'), p = (deck.slides[sel].pics || []).find(x => x.id === row.dataset.pid); if (!p) return;
      const was = isLine(p);
      p[pk] = e.target.type === 'checkbox' ? e.target.checked : ['sw', 'fo'].includes(pk) ? Number(e.target.value) : e.target.value;
      if (pk === 'shape') { if (isLine(p) && !was) { p.sw = Math.max(1, Number(p.sw) || 2); p.h = Math.min(p.h, 8); } if (!isLine(p) && was) { p.h = Math.max(p.h, 20); p.sw = 0; } }
      drawPreview(); updateThumb(); queue();
      if (pk === 'shape') drawProps(); else if (e.target.tagName !== 'INPUT' || e.target.type === 'checkbox') { const th = row.querySelector('.sthumb'); if (th) th.innerHTML = shapeHtml({ ...p, x: 0, y: 0, w: 4, h: isLine(p) ? 4 : Math.min(8, 4 * p.h / Math.max(p.w, .1)) }); }
      return;
    }
    const k = e.target.dataset.k; if (k && e.target.type !== 'file') setField(k, e.target);
  };
  props.onkeydown = e => {
    if (e.target.id === 'newpic' && e.key === 'Enter') { e.preventDefault(); props.querySelector('[data-act="addpic"]').click(); }
    if (e.key === 'Tab' && e.target.dataset.k === 'body') { // Tab / Shift+Tab on a bullet line: sub-point / back out
      const ta = e.target, v = ta.value, a = ta.selectionStart, ls = v.lastIndexOf('\n', a - 1) + 1, le = v.indexOf('\n', a) < 0 ? v.length : v.indexOf('\n', a), line = v.slice(ls, le);
      if (!/^[ \t]*([-•]|\d+[.)])\s/.test(line)) return;
      e.preventDefault();
      const nl = e.shiftKey ? line.replace(/^( {1,2}|\t)/, '') : '  ' + line, d = nl.length - line.length;
      ta.value = v.slice(0, ls) + nl + v.slice(le); ta.selectionStart = ta.selectionEnd = Math.max(ls, a + d);
      setField('body', ta);
    }
  };
  props.onchange = async e => {
    if (e.target.tagName === 'SELECT') return; // handled by input
    if (e.target.dataset.k === 'categories') { drawProps(); return; } // refresh the group choices for each item
    if (e.target.dataset.picup && e.target.files.length) {
      const err = props.querySelector('#picerr'); err.textContent = 'Uploading…'; const urls = [];
      for (const f of [...e.target.files].slice(0, 12)) { try { urls.push(await store.upload(f)); } catch (x) { err.textContent = x.message || 'Upload failed.'; } }
      if (urls.length) { if (err.textContent === 'Uploading…') err.textContent = ''; addPics(urls); }
      return;
    }
    if (e.target.dataset.gup != null && e.target.files[0]) {
      const gi = +e.target.dataset.gup, msg = props.querySelector(`[data-guperr="${gi}"]`); msg.textContent = 'Uploading…';
      try { const url = await store.upload(e.target.files[0]), sl = deck.slides[sel], g = (sl[gkey(sl)] || [])[gi]; if (g) g.src = url; drawProps(); drawPreview(); updateThumb(); queue(); }
      catch (x) { msg.textContent = x.message || 'Upload failed.'; }
      return;
    }
    const k = e.target.dataset.up; if (!k || !e.target.files[0]) return;
    const msg = props.querySelector(`[data-uperr="${k}"]`); msg.textContent = 'Uploading…';
    try { deck.slides[sel][k] = await store.upload(e.target.files[0]); if (deck.slides[sel].type === 'hotspot' && k === 'src') measureAr(deck.slides[sel]); drawProps(); drawPreview(); updateThumb(); queue(); }
    catch (x) { msg.textContent = x.message || 'Upload failed.'; }
  };
  props.onclick = e => {
    const c = e.target.closest('[data-clear]'); if (c) { deck.slides[sel][c.dataset.clear] = ''; drawProps(); drawPreview(); updateThumb(); queue(); return; }
    const pa = e.target.closest('[data-pa]'); if (pa) return picAction(pa.dataset.pa, pa.closest('.picrow').dataset.pid);
    const ra = e.target.closest('[data-rowadd],[data-rowdel]');
    if (ra && !ra.disabled) {
      const sl = deck.slides[sel], key = ra.dataset.rowadd || ra.closest('[data-rows]').dataset.rows, f = TYPES[sl.type].fields.find(x => x.k === key);
      sl[key] = Array.isArray(sl[key]) ? sl[key] : [];
      if (ra.dataset.rowadd) { const blank = {}; f.cols.forEach(c => blank[c.k] = c.type === 'check' ? false : ''); sl[key].push(blank); }
      else sl[key].splice(+ra.dataset.rowdel, 1);
      drawProps(); drawPreview(); updateThumb(); queue();
      if (ra.dataset.rowadd) { const ins = props.querySelectorAll(`[data-rows="${key}"] .rowi input[type=text]`); const last = [...ins].filter(x => x.dataset.ri == sl[key].length - 1)[0]; last && last.focus(); }
      return;
    }
    const ga = e.target.closest('[data-gadd],[data-gdel]');
    if (ga && !ga.disabled) {
      const sl = deck.slides[sel], gk = gkey(sl); sl[gk] = Array.isArray(sl[gk]) ? sl[gk] : [];
      if (ga.dataset.gadd) sl[gk].push({ name: '', kind: 'question', text: '', by: '', src: '', alt: '' }); else sl[gk].splice(+ga.dataset.gdel, 1);
      queue(); drawAll();
      if (ga.dataset.gadd) { const t = props.querySelectorAll('.grp1 textarea'); t.length && t[t.length - 1].focus(); }
      return;
    }
    const b = e.target.closest('[data-act]'); if (!b) return;
    const a = b.dataset.act, S = deck.slides;
    if (a === 'gotosrc') { const i = S.findIndex(x => x.id === S[sel].from); if (i >= 0) select(i); return; }
    if (a === 'hotpick') { hotPicking = !hotPicking; drawProps(); return; }
    if (a === 'addpic') { const u = props.querySelector('#newpic').value.trim(); if (!safeUrl(u)) { props.querySelector('#picerr').textContent = 'That doesn\u2019t look like an image link (it should start with https://).'; return; } addPics([u]); return; }
    if (a === 'wedit') return openLib(S[sel].widgetId);
    if (a === 'addshape') return addShape(b.dataset.shape);
    if (a === 'reset-bg' || a === 'reset-ink') { delete S[sel][a.slice(6)]; drawProps(); drawPreview(); updateThumb(); queue(); return; }
    if (a === 'styleall') { const src = S[sel]; S.forEach(x => { for (const k of ['bg', 'ink', 'align']) { if (src[k] && !(k === 'align' && src[k] === 'left')) x[k] = src[k]; else delete x[k]; } }); drawThumbs(); drawPreview(); queue(); props.querySelector('#stylemsg').textContent = `All ${S.length} slides now use this style.`; return; }
    if (a === 'hsizeall') { const v = S[sel].hsize || 'm'; S.forEach(x => { if (v === 'm') delete x.hsize; else x.hsize = v; }); drawThumbs(); drawPreview(); queue(); props.querySelector('#hsizemsg').textContent = `All ${S.length} slides now use this heading size.`; return; }
    if (a === 'up' && sel > 0) { [S[sel - 1], S[sel]] = [S[sel], S[sel - 1]]; sel--; }
    else if (a === 'down' && sel < S.length - 1) { [S[sel + 1], S[sel]] = [S[sel], S[sel + 1]]; sel++; }
    else if (a === 'dup') {
      const copy = JSON.parse(JSON.stringify(S[sel])); copy.id = newSlide(copy.type).id; if (copy.type === 'groups') copy.made = 0;
      const pair = copy.type === 'wildcard' ? S.findIndex(x => x.type === 'wildshow' && x.from === S[sel].id) : -1, at = pair > sel ? pair : sel;
      if (copy.type === 'wildshow') return; // its vote slide is what to copy; the pair is made from that
      S.splice(at + 1, 0, copy); sel = at + 1;
    }
    else if (a === 'del') {
      if (S.length < 2) return;
      const gone = S[sel], kids = gone.type === 'groups' ? S.filter(x => x.type === 'groupshow' && x.from === gone.id).length : 0;
      // A wild card vote and its winning-card slide only work together, so deleting either deletes both.
      const mate = gone.type === 'wildcard' ? S.find(x => x.type === 'wildshow' && x.from === gone.id) : gone.type === 'wildshow' ? S.find(x => x.type === 'wildcard' && x.id === gone.from) : null;
      if (!b.classList.contains('confirm')) { b.classList.add('confirm'); b.textContent = kids ? `Confirm: also deletes its ${kids} class slide${kids === 1 ? '' : 's'}` : mate ? `Confirm: also deletes its ${gone.type === 'wildcard' ? 'winning-card' : 'vote'} slide` : 'Confirm delete'; return; }
      S.splice(sel, 1);
      if (mate) { const j = S.indexOf(mate); S.splice(j, 1); if (j < sel) sel--; }
      if (kids) for (let i = S.length - 1; i >= 0; i--) if (S[i].type === 'groupshow' && S[i].from === gone.id) { S.splice(i, 1); if (i < sel) sel--; }
      if (!S.length) S.push(newSlide('title'));
      sel = Math.max(0, Math.min(sel, S.length - 1));
    } else return;
    queue(); drawAll();
  };

  // ---- add-slide picker ----
  const groups = {};
  for (const [k, T] of Object.entries(TYPES)) if (!T.hidden) (groups[T.group] ||= []).push([k, T]);
  $('#pgrid').innerHTML = Object.entries(groups).map(([g, list]) => `<h3>${esc(g)}</h3><div class="pgrid">${list.map(([k, T]) => `<button class="ptype" data-type="${k}"><strong>${esc(T.label)}</strong><span>${esc(T.blurb)}</span></button>`).join('')}</div>`).join('');
  const openPicker = () => { $('#picker').hidden = false; $('#picker .ptype').focus(); };
  const closePicker = () => { $('#picker').hidden = true; $('#add').focus(); };
  $('#add').onclick = openPicker; $('#pclose').onclick = closePicker;
  $('#picker').onclick = e => {
    if (e.target.id === 'picker') return closePicker();
    const b = e.target.closest('.ptype'); if (!b) return;
    deck.slides.splice(sel + 1, 0, newSlide(b.dataset.type)); sel++; closePicker(); queue(); drawAll();
  };
  const onKey = e => {
    if (e.key === 'Escape' && !$('#picker').hidden) return closePicker();
    if (document.querySelector('.modal:not([hidden])') || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || e.target.isContentEditable) return;
    if (arr.key(e)) e.preventDefault();
  };
  document.addEventListener('keydown', onKey);

  // ---- theme + widget library ----
  $('#theme').onclick = () => openThemePanel({ store, deck, slide: () => deck.slides[sel], ctxFor, onChange: () => { queue(); drawPreview(); drawThumbs(); } });
  function openLib(startId) {
    openWidgetLib({ store, theme: deck.theme, startId, onSaved: arr => { setWidgets(arr); drawAll(); } });
  }
  $('#wlib').onclick = () => openLib();

  // ---- export / present ----
  $('#export').onclick = async () => { const { openExport } = await import('./export.js?v=2.3'); openExport({ store, deck, widgets }); };
  $('#present').onclick = async () => { await save(); location.hash = '#present-' + id; };

  // Hotspot: click the picture on the slide to set the correct area
  $('#preview').addEventListener('pointerdown', e => {
    if (!hotPicking) return; const w = e.target.closest('.hwrap'); if (!w) return;
    e.preventDefault(); e.stopPropagation();
    const r = w.getBoundingClientRect(), s = deck.slides[sel];
    s.tx = +((e.clientX - r.left) / r.width).toFixed(3); s.ty = +((e.clientY - r.top) / r.height).toFixed(3); if (!(Number(s.tr) > 0)) s.tr = 0.09;
    hotPicking = false; drawPreview(); drawProps(); updateThumb(); queue();
  }, true);
  arr = createArrange($('#preview'), {
    getSlide: () => deck.slides[sel],
    onSelect: id => root.querySelectorAll('.picrow').forEach(r => r.classList.toggle('on', r.dataset.pid === id)),
    onCommit: structural => { if (structural) { drawPreview(); drawProps(); } updateThumb(); queue(); }
  });
  // Type directly on the slide; keep the panel's fields in step.
  inl = createInline($('#preview'), {
    getSlide: () => deck.slides[sel],
    onField: f => { const el = props.querySelector(`[data-k="${f}"]`), v = deck.slides[sel][f]; if (el && document.activeElement !== el) el.value = Array.isArray(v) ? v.join('\n') : (v ?? ''); updateThumb(); queue(); },
    onDone: () => drawPreview(),
    onFocus: () => fmtSync()
  });

  // ---- formatting bar (shown on slides with body text) ----
  const fbar = $('#fmtbar');
  function fmtSync() {
    const s = deck.slides[sel], hasBody = TYPES[s.type] && TYPES[s.type].fields.some(f => f.k === 'body');
    fbar.hidden = !hasBody; if (!hasBody) return;
    const on = !!(inl && inl.bodyActive);
    fbar.classList.toggle('active', on);
    fbar.querySelectorAll('[data-cmd]').forEach(b => { b.disabled = !on; b.classList.toggle('on', on && ['bold', 'italic', 'underline', 'insertUnorderedList', 'insertOrderedList'].includes(b.dataset.cmd) && inl.state(b.dataset.cmd)); });
    $('#fsize').value = s.size || 'm'; $('#falign').value = s.align || 'left';
  }
  fbar.addEventListener('mousedown', e => { if (e.target.closest('[data-cmd]')) e.preventDefault(); }); // keep the text selection
  fbar.addEventListener('click', e => {
    const b = e.target.closest('[data-cmd]'); if (!b || b.disabled) return;
    if (b.dataset.cmd === 'link') { inl.keep(); $('#flink').hidden = false; $('#flinkurl').value = ''; $('#flinkurl').focus(); return; }
    inl.apply(b.dataset.cmd); fmtSync();
  });
  const linkDone = ok => {
    let u = $('#flinkurl').value.trim(); $('#flink').hidden = true;
    if (!ok || !u) { inl.reset(); return; }
    if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
    u = u.replace(/^http:\/\//i, 'https://');
    if (inl.collapsed) inl.apply('insertHTML', `<a href="${esc(u)}">${esc(u)}</a>`); else inl.apply('createLink', u);
  };
  $('#flinkok').onclick = () => linkDone(true); $('#flinkno').onclick = () => linkDone(false);
  $('#flinkurl').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); linkDone(true); } if (e.key === 'Escape') { e.preventDefault(); linkDone(false); } };
  document.addEventListener('selectionchange', () => { if (inl && inl.bodyActive) fmtSync(); });
  const setStyle = (k, v) => { deck.slides[sel][k] = v; const el = props.querySelector(`[data-k="${k}"]`); if (el) el.value = v; drawPreview(); updateThumb(); queue(); };
  $('#fsize').onchange = e => setStyle('size', e.target.value);
  $('#falign').onchange = e => setStyle('align', e.target.value);
  function select(i) { sel = i; hotPicking = false; root.querySelectorAll('.thumbs li').forEach(l => l.classList.toggle('on', +l.dataset.i === sel)); drawPreview(); drawProps(); }
  function drawAll() { drawThumbs(); drawPreview(); drawProps(); }
  { const a = syncGroups(), b = syncWild(); if (a || b) { status('Unsaved changes'); timer = setTimeout(save, 700); } }
  drawAll();

  return () => { document.removeEventListener('keydown', onKey); if (timer) save(); };
}
