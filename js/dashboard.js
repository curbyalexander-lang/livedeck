import { esc, newSlide } from './types.js?v=2.3';
import { EXAMPLES } from './widgets.js?v=2.3';
import { VERSION } from './version.js?v=2.3';

export function sampleDeck(w = {}) {
  const s = (type, o) => Object.assign(newSlide(type), o);
  return {
    title: 'Sample: Beyond the Slide',
    slides: [
      s('title', { title: 'Beyond the Slide', sub: 'A presentation the room plays with you', notes: 'Show the join code. Wait for phones.' }),
      s('slider', { prompt: 'How confident are you using AI in your teaching?', min: 0, max: 10, lo: 'Not at all', hi: 'Completely' }),
      s('poll', { prompt: 'Which framework best explains why teachers adopt new technology?', options: ['TPACK', 'Technology Acceptance Model', 'Constructionism', 'SAMR'] }),
      s('text', { heading: 'Learning by making', body: 'Papert argued that people learn best when they build things they can share, test, and talk about.\n\n- Objects to think with\n- Ideas made visible\n- Learning in public' }),
      s('rank', { prompt: 'Rank what matters most for student engagement', items: ['Choice', 'Challenge', 'Relevance', 'Collaboration'] }),
      s('video', { heading: 'Watch together', url: '' }),
      s('spinner', { title: 'Spin for a discussion prompt', items: ['A lesson that flopped', 'A tool you abandoned', 'Your best "aha" moment', 'A student who surprised you', 'Something you would never automate', 'A rule you broke on purpose'] }),
      s('words', { prompt: 'In one word: what should a presentation feel like?' }),
      s('wildcard', { prompt: 'Wild card: pick a number', notes: 'Votes stay hidden until you reveal. Press C (or Choose card on the remote) to pick a different card.', cards: [
        { name: '', kind: 'question', text: 'What is a teaching habit you would never give up?', by: '', src: '', alt: '' },
        { name: '', kind: 'quote', text: 'The best way to predict the future is to invent it.', by: 'Alan Kay', src: '', alt: '' },
        { name: '', kind: 'question', text: 'What did a student teach you this year?', by: '', src: '', alt: '' }] }),
      ...(w.estimate ? [s('custom', { prompt: 'In what year was the first email sent?', widgetId: w.estimate, config: '{ "answer": 1971, "min": 1950, "max": 2000 }' })] : []),
      ...(w.timer ? [s('custom', { prompt: '', widgetId: w.timer, config: '{ "seconds": 90, "label": "Turn and talk" }' })] : []),
      s('title', { title: 'Thank you', sub: 'What interaction should we try next?' })
    ]
  };
}

export async function mount(root, store) {
  const local = store.mode === 'local';
  root.innerHTML = `<div class="page">
  <header class="top"><strong class="brand">LiveDeck</strong><span class="grow"></span><span class="muted">${esc(store.label())}</span>${local ? '' : '<button class="btn ghost" id="so">Sign out</button>'}</header>
  ${local ? `<div class="note"><strong>Local mode.</strong> Decks are saved in this browser only, and phones can't join yet. Add your Firebase config to <code>js/config.js</code> to go live (see README). To try the audience side now, open the join link in another tab of this browser.</div>` : ''}
  <div class="titlerow"><h1>My presentations</h1><div class="actions">
    <button class="btn primary" id="new">New presentation</button>
    <button class="btn" id="sample">Add sample deck</button>
    <label class="btn">Import JSON<input type="file" accept="application/json,.json" id="imp" hidden></label>
  </div></div>
  <p class="err" id="err"></p>
  <nav id="fbar" class="fbar" aria-label="Folders"></nav>
  <div id="fhead"></div>
  <div id="list" class="decklist"><p class="muted">Loading…</p></div>
  <p class="muted small ver">LiveDeck version ${VERSION} · ${local ? 'local mode' : 'Firebase'}</p></div>`;
  const $ = s => root.querySelector(s), err = m => $('#err').textContent = m || '';
  if (!local) $('#so').onclick = () => store.signOut();

  // ---------- folders ----------
  // A deck's folder is the `folder` name saved on the deck (one level, no folders inside folders).
  // Folders you've made that have no decks yet are remembered in this browser until you move a deck in.
  const ALL = '\u0001all', NONE = '\u0001none';
  const mem = k => { try { return JSON.parse(localStorage.getItem('livedeck:dash:' + k)); } catch (e) { return null; } };
  const keep = (k, v) => { try { localStorage.setItem('livedeck:dash:' + k, JSON.stringify(v)); } catch (e) { } };
  const byName = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
  const folderOf = d => String(d.folder || '').trim();
  const isFolder = v => v !== ALL && v !== NONE;
  let decks = [], view = mem('view') || ALL, editing = null; // editing: 'new' | 'rename' | null
  const names = () => [...new Set([...(mem('folders') || []), ...decks.map(folderOf).filter(Boolean)])].sort(byName);
  const setView = v => { view = v; editing = null; keep('view', v); render(); };
  const cleanName = v => String(v || '').replace(/\s+/g, ' ').trim().slice(0, 60);
  const remember = n => keep('folders', [...new Set([...(mem('folders') || []), n])]);
  const forget = n => keep('folders', (mem('folders') || []).filter(x => x !== n));

  async function move(ids, folder) {
    try {
      for (const id of ids) { await store.setDeckFolder(id, folder); const d = decks.find(x => x.id === id); if (d) d.folder = folder; }
      if (folder) remember(folder);
    } catch (e) { err(e.message); }
    render();
  }

  async function create(deck) {
    // New and imported decks go into the folder you're looking at.
    try { const id = await store.createDeck({ ...deck, folder: isFolder(view) ? view : '' }); location.hash = '#edit-' + id; } catch (e) { err(e.message); }
  }
  $('#new').onclick = () => create({ title: 'Untitled presentation', slides: [newSlide('title')] });
  $('#sample').onclick = async () => {
    // The sample also adds two example custom widgets to your library.
    const w = {};
    try {
      const have = await store.listItems('widgets');
      for (const [key, name] of [['estimate', 'Estimation'], ['timer', 'Shared timer']]) {
        const found = have.find(x => x.name === name); const ex = EXAMPLES.find(x => x.name === name);
        w[key] = found ? found.id : await store.saveItem('widgets', { name: ex.name, description: ex.description, code: ex.code, config: ex.config });
      }
    } catch (e) { }
    create(sampleDeck(w));
  };
  $('#imp').onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const d = JSON.parse(await f.text());
      if (!d || !Array.isArray(d.slides)) throw new Error('That file is not a LiveDeck export.');
      const remap = {}; // bring bundled custom widgets into your library
      for (const [oldId, w] of Object.entries(d.widgets || {})) if (w && typeof w.code === 'string') remap[oldId] = await store.saveItem('widgets', { name: String(w.name || 'Imported widget'), description: String(w.description || ''), code: w.code, config: String(w.config || '') });
      create({ title: String(d.title || 'Imported presentation'), theme: d.theme || null, slides: d.slides.map(s => ({ ...s, ...(s.type === 'custom' && remap[s.widgetId] ? { widgetId: remap[s.widgetId] } : {}), id: newSlide('title').id + Math.random().toString(36).slice(2, 4) })) });
    } catch (x) { err(x.message); }
  };

  async function load() {
    try { decks = await store.listDecks(); } catch (e) { $('#list').innerHTML = ''; return err(e.message); }
    decks.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    render();
  }

  const nameForm = (id, value, label) => `<form class="fform" id="${id}"><input maxlength="60" value="${esc(value)}" placeholder="Folder name" aria-label="${label}" required><button class="btn small primary">${value ? 'Rename' : 'Create'}</button><button type="button" class="btn small ghost" data-cancel="1">Cancel</button><span class="err small" data-ferr></span></form>`;

  function render() {
    const fs = names();
    if (isFolder(view) && !fs.includes(view)) view = ALL;
    const count = v => v === ALL ? decks.length : v === NONE ? decks.filter(d => !folderOf(d)).length : decks.filter(d => folderOf(d) === v).length;
    const chip = (v, label) => `<button class="fchip${view === v ? ' sel' : ''}" data-view="${esc(v)}" aria-pressed="${view === v}">${esc(label)} <span class="fcount">${count(v)}</span></button>`;
    $('#fbar').innerHTML = chip(ALL, 'All presentations') + (fs.length ? chip(NONE, 'Not in a folder') : '') + fs.map(n => chip(n, n)).join('')
      + (editing === 'new' ? nameForm('nf', '', 'New folder name') : '<button class="btn small" id="nfb">+ New folder</button>');
    $('#fhead').innerHTML = isFolder(view) ? (editing === 'rename' ? `<div class="fhead">${nameForm('rf', view, 'New name for this folder')}</div>`
      : `<div class="fhead"><h2>${esc(view)}</h2><button class="btn small" id="fren">Rename</button><button class="btn small ghost" id="fdel">Delete folder</button></div>`) : '';

    const shown = view === ALL ? decks : view === NONE ? decks.filter(d => !folderOf(d)) : decks.filter(d => folderOf(d) === view);
    const opts = cur => `<option value=""${cur ? '' : ' selected'}>No folder</option>${fs.map(n => `<option value="${esc(n)}"${n === cur ? ' selected' : ''}>${esc(n)}</option>`).join('')}<option value="${NONE}new">New folder…</option>`;
    $('#list').innerHTML = !decks.length ? `<div class="empty"><p>No presentations yet.</p><p class="muted">Start a new one, or add the sample deck to see every slide type.</p></div>`
      : !shown.length ? `<div class="empty"><p>${isFolder(view) ? 'This folder is empty.' : 'Every presentation is in a folder.'}</p><p class="muted">${isFolder(view) ? 'Use “Move to” on any presentation, or drag one onto this folder’s name above. New presentations you start here go into this folder.' : ''}</p></div>`
      : shown.map(d => `<div class="deck" draggable="true" data-id="${esc(d.id)}">
      <div class="dmeta"><a class="dname" draggable="false" href="#edit-${esc(d.id)}">${esc(d.title || 'Untitled')}</a>
      <span class="muted">${view === ALL && folderOf(d) ? `<span class="ftag">${esc(folderOf(d))}</span> · ` : ''}${(d.slides || []).length} slides · edited ${d.updatedAt ? new Date(d.updatedAt).toLocaleString() : '—'}</span></div>
      <label class="mvl">Move to <select class="dmv" data-id="${esc(d.id)}" aria-label="Folder for ${esc(d.title || 'Untitled')}">${opts(folderOf(d))}</select></label>
      <a class="btn" href="#edit-${esc(d.id)}">Edit</a><button class="btn exp" data-id="${esc(d.id)}">Export</button><a class="btn primary" href="#present-${esc(d.id)}">Present</a>
      <button class="btn ghost del" data-id="${esc(d.id)}">Delete</button></div>`).join('');
    wire(fs);
  }

  function wire(fs) {
    root.querySelectorAll('.fchip').forEach(b => {
      b.onclick = () => setView(b.dataset.view);
      // Drag a presentation onto a folder (or onto "Not in a folder") to move it
      if (b.dataset.view === ALL) return;
      b.ondragover = e => { if (e.dataTransfer.types.includes('text/x-livedeck')) { e.preventDefault(); b.classList.add('drop'); } };
      b.ondragleave = () => b.classList.remove('drop');
      b.ondrop = e => { e.preventDefault(); b.classList.remove('drop'); const id = e.dataTransfer.getData('text/x-livedeck'); if (id) move([id], b.dataset.view === NONE ? '' : b.dataset.view); };
    });
    root.querySelectorAll('.deck[draggable]').forEach(r => {
      r.ondragstart = e => { if (e.target.closest && e.target.closest('select')) { e.preventDefault(); return; } e.dataTransfer.setData('text/x-livedeck', r.dataset.id); e.dataTransfer.effectAllowed = 'move'; r.classList.add('dragging'); };
      r.ondragend = () => r.classList.remove('dragging');
    });
    // Folder name forms (new folder / rename)
    for (const id of ['nf', 'rf']) {
      const f = $('#' + id); if (!f) continue;
      const inp = f.querySelector('input'); inp.focus(); inp.select();
      f.querySelector('[data-cancel]').onclick = () => { editing = null; render(); };
      inp.onkeydown = e => { if (e.key === 'Escape') { editing = null; render(); } };
      f.onsubmit = async e => {
        e.preventDefault();
        const n = cleanName(inp.value), clash = fs.find(x => x.toLowerCase() === n.toLowerCase() && !(id === 'rf' && x === view));
        if (!n) return; if (n.startsWith('\u0001')) return;
        if (clash) { f.querySelector('[data-ferr]').textContent = `There's already a folder called “${clash}”.`; return; }
        editing = null;
        if (id === 'nf') { remember(n); setView(n); return; }
        const old = view; forget(old); remember(n); view = n; keep('view', n);
        await move(decks.filter(d => folderOf(d) === old).map(d => d.id), n);
      };
    }
    const nfb = $('#nfb'); if (nfb) nfb.onclick = () => { editing = 'new'; render(); };
    const fren = $('#fren'); if (fren) fren.onclick = () => { editing = 'rename'; render(); };
    const fdel = $('#fdel');
    if (fdel) fdel.onclick = async () => {
      const n = decks.filter(d => folderOf(d) === view).length;
      if (!fdel.classList.contains('confirm')) { fdel.classList.add('confirm'); fdel.textContent = n ? `Click again: delete folder, keep its ${n} presentation${n === 1 ? '' : 's'}` : 'Click again to delete folder'; setTimeout(() => { if (fdel.isConnected) { fdel.classList.remove('confirm'); fdel.textContent = 'Delete folder'; } }, 4000); return; }
      const old = view; forget(old); view = NONE; keep('view', NONE);
      await move(decks.filter(d => folderOf(d) === old).map(d => d.id), '');
      if (!decks.some(d => !folderOf(d))) setView(ALL);
    };
    root.querySelectorAll('.dmv').forEach(sel => sel.onchange = () => {
      let to = sel.value;
      if (to === NONE + 'new') {
        to = cleanName(prompt('Name for the new folder:') || '');
        if (!to) { render(); return; }
        to = fs.find(x => x.toLowerCase() === to.toLowerCase()) || to; // same name as an existing folder: use that one
      }
      move([sel.dataset.id], to);
    });
    root.querySelectorAll('.exp').forEach(b => b.onclick = async () => {
      const deck = decks.find(x => x.id === b.dataset.id); if (!deck) return;
      const widgets = {}; try { (await store.listItems('widgets')).forEach(w => widgets[w.id] = w); } catch (e) { }
      const { openExport } = await import('./export.js?v=2.3'); openExport({ store, deck, widgets });
    });
    root.querySelectorAll('.del').forEach(b => b.onclick = async () => {
      if (!b.classList.contains('confirm')) { b.classList.add('confirm'); b.textContent = 'Click again to delete'; setTimeout(() => { b.classList.remove('confirm'); b.textContent = 'Delete'; }, 3000); return; }
      try { const f = folderOf(decks.find(x => x.id === b.dataset.id) || {}); await store.deleteDeck(b.dataset.id); decks = decks.filter(x => x.id !== b.dataset.id); if (f) remember(f); render(); } catch (e) { err(e.message); }
    });
  }
  load();
}
