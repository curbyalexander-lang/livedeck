// Audience view (phone or laptop). No account needed: Firebase anonymous sign-in gives each device an id.
// Students follow the presenter by default, can page back through slides already shown (never ahead),
// take private notes on each slide (saved on their device), and save the slides, the presenter's
// drawings, revealed results, and their notes as a PDF.
import { TYPES, esc, phonePics, renderSlide, groupList, groupName, groupPrompt } from './types.js?v=2.3';
import { normalize, loadFonts, FONTS, readable } from './themes.js?v=2.3';
import { paintStrokes } from './ink.js?v=2.3';

const READABLE = ['title', 'text', 'split', 'groupshow', 'wildshow', 'video']; // slides whose text (or, for video, a full-size link) is also shown below the picture on small screens

export async function mount(root, store, arg) {
  const code = String(arg || '').toUpperCase();
  if (!code) {
    root.innerHTML = `<div class="phone"><h2>Join a presentation</h2><form id="jf" class="wordrow"><input id="jc" maxlength="5" autocomplete="off" autocapitalize="characters" placeholder="Code" aria-label="Session code"><button class="pbtn">Join</button></form><p class="hint" id="jm">Enter the 5-character code on the screen.</p></div>`;
    root.querySelector('#jf').onsubmit = e => {
      e.preventDefault(); const c = root.querySelector('#jc').value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (c.length === 5) location.hash = '#join-' + c; else root.querySelector('#jm').textContent = 'Codes are 5 letters or numbers.';
    };
    root.querySelector('#jc').focus();
    return;
  }

  root.innerHTML = `<div class="phone"><p class="look">Connecting…</p></div>`;
  let uid;
  try { uid = await store.audienceId(); }
  catch (e) { root.innerHTML = `<div class="phone"><h2>Can't connect</h2><p class="look">Ask the presenter to turn on Anonymous sign-in in Firebase. (${esc(e.code || e.message)})</p></div>`; return; }

  const load = k => { try { return JSON.parse(localStorage.getItem(k)) || {}; } catch (e) { return {}; } };
  const MKEY = 'livedeck:mine:' + code, NKEY = 'livedeck:notes:' + code, AKEY = 'livedeck:asked:' + code;
  let asked = []; try { asked = JSON.parse(localStorage.getItem(AKEY)) || []; } catch (e) { }
  const drawAsked = () => { const el = $('#asklist'); if (el) el.innerHTML = asked.length ? `<p class="hint">You sent:</p><ul class="asked">${asked.slice(-5).reverse().map(a => `<li>${esc(a.text)}</li>`).join('')}</ul>` : ''; };
  let mine = load(MKEY), notes = load(NKEY);
  let session = null, pub = {}, theme = null, view = -1, follow = true, liveIdx = 0, reached = 0, ended = false;
  let registered = false, built = false, sendT = 0, noteT = 0, liveN = null, sig = '', visSig = '', inkSig = '', announced = -1, liveJ = '';
  const $ = s => root.querySelector(s);

  function send(msg) {
    try { localStorage.setItem(MKEY, JSON.stringify(mine)); } catch (e) { }
    clearTimeout(sendT);
    sendT = setTimeout(() => store.setResponse(code, uid, mine)
      .then(() => saved(msg || 'Response sent.'), () => saved(ended ? 'This session has ended, so answers can no longer be sent.' : 'Could not send. Check your connection and try again.')), 250);
  }
  const saved = t => { const el = $('#saved'); if (el) el.textContent = t; };
  const results = s => { const j = pub.results && pub.results[s.id]; if (typeof j !== 'string') return null; try { const v = JSON.parse(j); return Array.isArray(v) ? v : null; } catch (e) { return null; } };
  const strokes = s => { const j = pub.ink && pub.ink[s.id]; if (typeof j !== 'string') return []; try { return JSON.parse(j); } catch (e) { return []; } };

  function build() {
    built = true;
    root.innerHTML = `<div class="phone aud" id="aud">
      <div class="ptop"><span class="ptl"><i class="dot" id="adot"></i><span id="atitle"></span></span><span id="astatus"></span></div>
      <div class="anav"><button class="btn anb" id="aprev"><span aria-hidden="true">‹</span> Back</button><span class="apos" id="apos"></span><button class="btn anb" id="anext">Next <span aria-hidden="true">›</span></button></div>
      <p class="vh" id="aann" aria-live="polite"></p>
      <div class="abanner" id="abanner" hidden><span id="abtext"></span><button class="btn small primary" id="alive">Back to live</button></div>
      <div id="avis"></div>
      <div id="pc"></div><p class="saved" id="saved" aria-live="polite"></p>
      <div class="anotes"><label for="anote" id="anotelbl">My notes</label><textarea id="anote" rows="4" placeholder="Type your notes for this slide. They're saved on this device."></textarea><small class="muted" id="anotesaved"></small></div>
      <div class="aask" id="aask"><button class="btn" id="askbtn" aria-expanded="false">Ask a question or share a link</button>
        <form id="askf" hidden><label for="asktext">Your question or link for the presenter</label>
        <textarea id="asktext" maxlength="500" rows="3" placeholder="Type a question, or paste a link to share"></textarea>
        <input id="askname" maxlength="40" autocomplete="name" placeholder="Your name (optional)" aria-label="Your name (optional)">
        <div class="openrow"><span class="hint" id="askmsg" aria-live="polite"></span><button class="pbtn">Send</button></div></form>
        <div id="asklist"></div></div>
      <div class="aexport"><button class="btn" id="aexp">Save slides + my notes (PDF)</button><button class="btn ghost" id="atxt">Download my notes (.txt)</button></div>
    </div>`;
    $('#aprev').onclick = () => go(view - 1);
    $('#anext').onclick = () => go(view + 1);
    $('#alive').onclick = () => { follow = true; go(liveIdx, true); };
    $('#anote').oninput = e => {
      const s = session.slides[view]; if (!s) return;
      if (e.target.value) notes[s.id] = e.target.value; else delete notes[s.id];
      clearTimeout(noteT); $('#anotesaved').textContent = '';
      noteT = setTimeout(() => { try { localStorage.setItem(NKEY, JSON.stringify(notes)); $('#anotesaved').textContent = 'Saved on this device'; } catch (x) { $('#anotesaved').textContent = 'Could not save (storage full?)'; } }, 400);
    };
    $('#aexp').onclick = exportPdf;
    // ---- questions and links for the presenter ----
    try { $('#askname').value = localStorage.getItem('livedeck:askname') || ''; } catch (e) { }
    $('#askbtn').onclick = () => { const f = $('#askf'); f.hidden = !f.hidden; $('#askbtn').setAttribute('aria-expanded', String(!f.hidden)); if (!f.hidden) $('#asktext').focus(); };
    $('#askf').onsubmit = async e => {
      e.preventDefault();
      const text = $('#asktext').value.replace(/\s+$/g, '').trim().slice(0, 500), name = $('#askname').value.trim().slice(0, 40);
      if (!text) { $('#askmsg').textContent = 'Type a question or link first.'; return; }
      try { localStorage.setItem('livedeck:askname', name); } catch (x) { }
      $('#askmsg').textContent = 'Sending…';
      try {
        await store.addQuestion(code, { text, ...(name ? { name } : {}), at: Date.now(), by: uid });
        asked.push({ text, at: Date.now() }); try { localStorage.setItem(AKEY, JSON.stringify(asked)); } catch (x) { }
        $('#asktext').value = ''; $('#askmsg').textContent = 'Sent to the presenter.'; drawAsked();
      } catch (x) { $('#askmsg').textContent = session && session.qa === false ? 'The presenter has paused questions.' : 'Could not send. Check your connection and try again.'; }
    };
    drawAsked();
    $('#atxt').onclick = exportTxt;
    addEventListener('resize', paintInk);
  }

  function go(i, keepFollow) {
    const max = reached;
    i = Math.max(0, Math.min(max, i));
    if (!keepFollow) follow = !ended && i === liveIdx;
    if (i !== view) { view = i; drawView(); } else chrome();
  }

  function chrome() { // nav, status, banner
    const n = session.slides.length, max = reached;
    $('#apos').textContent = `Slide ${view + 1} of ${n}`;
    $('#aprev').disabled = view <= 0; $('#anext').disabled = view >= max;
    $('#atitle').textContent = session.title || 'Presentation';
    $('#adot').classList.toggle('off', ended || !follow);
    $('#astatus').textContent = ended ? 'Session ended' : follow ? 'Live' : 'Browsing';
    const qOff = ended || session.qa === false;
    $('#askbtn').disabled = qOff; $('#askbtn').textContent = ended ? 'Questions are closed' : session.qa === false ? 'The presenter has paused questions' : 'Ask a question or share a link';
    if (qOff) $('#askf').hidden = true;
    const showBanner = !ended && !follow;
    $('#abanner').hidden = !showBanner;
    if (showBanner) $('#abtext').textContent = `The presenter is on slide ${liveIdx + 1}.`;
  }

  function visualHtml(s) {
    const T = TYPES[s.type]; if (!T) return '';
    const live = (session.live || {})[s.id];
    if (s.type === 'custom') return '';
    if (T.interactive) { const v = results(s); return v ? renderSlide(s, { mode: 'audience', theme, values: v, reveal: true, live }) : ''; }
    return renderSlide(s, { mode: 'audience', theme, live });
  }
  function drawVisual() {
    const s = session.slides[view], T = TYPES[s.type] || {}, html = visualHtml(s);
    visSig = s.id + '|' + html.length + '|' + ((pub.results || {})[s.id] || '') + '|' + JSON.stringify((session.live || {})[s.id] ?? null);
    $('#avis').innerHTML = html ? `<div class="avwrap"><div class="avslide">${html}</div><canvas class="aink" aria-hidden="true"></canvas></div>${T.interactive ? '<p class="hint">Results as revealed by the presenter</p>' : ''}` : '';
    if (html && T.after && !T.interactive) T.after(s, $('#avis'), { mode: 'audience', live: (session.live || {})[s.id] }, false);
    paintInk();
  }
  function paintInk() {
    const c = $('#avis canvas.aink'), s = session && session.slides[view]; if (!c || !s) return;
    inkSig = s.id + '|' + ((pub.ink || {})[s.id] || '');
    requestAnimationFrame(() => paintStrokes(c, strokes(s)));
  }
  function drawView() {
    const s = session.slides[view], T = TYPES[s && s.type];
    // If focus was inside the content that's about to be replaced, it would fall to the top of the page.
    const a = document.activeElement, lostFocus = !!a && ($('#pc').contains(a) || $('#avis').contains(a));
    sig = JSON.stringify(s); liveN = null; liveJ = JSON.stringify((session.live || {})[s && s.id] ?? null);
    chrome(); drawVisual();
    const pc = $('#pc'); saved('');
    if (!T) pc.innerHTML = '';
    else if (T.mount) {
      if (ended) pc.innerHTML = `<h2>${esc(s.prompt || s.title || '')}</h2><p class="look">This activity is closed.</p>`;
      else {
        pc.innerHTML = `<h2>${esc(s.prompt || s.title || '')}</h2><div id="ctl"></div>`;
        const ctl = $('#ctl'), live = (session.live || {})[s.id];
        liveN = live == null ? null : (typeof live === 'string' ? live : live.n);
        const pctx = { mode: 'phone', theme, live, value: mine[s.id], uid, lastGroup: mine._grp };
        T.mount(s, ctl, mine[s.id], v => { mine[s.id] = v; if (s.type === 'groups') mine._grp = v; send(s.type === 'words' ? `Sent “${v}”. You can change it anytime.` : s.type === 'groups' ? 'Group saved.' : null); }, pctx);
        if (T.after && s.type !== 'custom') T.after(s, ctl, pctx, false);
        if (T.interactive && session.reveal && session.reveal[s.id]) saved('Results are up on the screen.');
      }
    } else pc.innerHTML = READABLE.includes(s.type) ? `<div class="aread">${T.phone(s, { live: (session.live || {})[s.id] })}</div>` : (s.pics && s.pics.length ? '' : '');
    $('#anotelbl').textContent = `My notes for slide ${view + 1}`;
    $('#anote').value = notes[s.id] || ''; $('#anotesaved').textContent = notes[s.id] ? 'Saved on this device' : '';
    // Tell screen reader users the slide changed. If their focus was on the old slide, move it to the
    // new slide's heading (which is read out) instead of letting it drop to the top of the page.
    if (view !== announced) {
      announced = view;
      const name = s.title || s.heading || s.prompt || s.label || (T && T.announce ? T.announce(s, (session.live || {})[s.id]) : '') || '', what = T && T.mount ? `, ${T.label.toLowerCase()} activity` : '';
      const h = lostFocus && ($('#pc h2') || $('#apos'));
      if (h) { h.tabIndex = -1; h.focus(); }
      if (h && h.tagName === 'H2') $('#aann').textContent = '';
      else $('#aann').textContent = `Slide ${view + 1} of ${session.slides.length}${name ? ': ' + name : ''}${what}.`;
    }
  }

  // ---- export (student copy) ----
  const lastSlide = () => reached; // only slides the presenter actually showed
  function exportTxt() {
    const lines = [`${session.title || 'Presentation'} — my notes`, new Date().toLocaleDateString(), ''];
    session.slides.slice(0, lastSlide() + 1).forEach((s, i) => {
      lines.push(`Slide ${i + 1}: ${s.title || s.heading || s.prompt || s.label || TYPES[s.type]?.label || ''}`);
      lines.push(notes[s.id] ? notes[s.id] : '(no notes)'); lines.push('');
    });
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/plain' }));
    a.download = (session.title || 'notes').replace(/[^\w-]+/g, '_') + '_notes.txt'; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  // On a group slide, the student's own copy includes their group's prompt
  function myGroup(s) {
    const g = s.type === 'groups' ? mine[s.id] : null, gp = Number.isInteger(g) ? groupList(s)[g] : null;
    return gp ? `<div class="pnotes gmine"><p class="pnum">My group: ${esc(groupName(s, g))}</p><div class="gcard">${groupPrompt(gp)}</div></div>` : '';
  }
  async function exportPdf() {
    const list = session.slides.slice(0, lastSlide() + 1);
    const pr = document.createElement('div'); pr.id = 'printroot'; pr.className = 'handout';
    pr.innerHTML = list.map((s, i) => {
      const T = TYPES[s.type] || {}, v = T.interactive ? results(s) : null;
      const html = renderSlide(s, { mode: 'export', exporting: true, audience: true, theme, values: v || [], reveal: !!v, live: (session.live || {})[s.id] });
      return `<section class="ppage">${i === 0 ? `<p class="pdoc"><b>${esc(session.title || 'Presentation')}</b> · ${esc(new Date().toLocaleDateString())}</p>` : ''}
        <div class="pslidewrap">${html}<canvas class="pink" data-i="${i}"></canvas></div>
        ${myGroup(s)}<div class="pnotes"><p class="pnum">Slide ${i + 1} · My notes</p>${notes[s.id] ? `<p>${esc(notes[s.id]).replace(/\n/g, '<br>')}</p>` : '<p class="muted">No notes.</p>'}</div></section>`;
    }).join('');
    document.body.appendChild(pr);
    pr.querySelectorAll('.ppage').forEach((pg, i) => { const s = list[i], T = TYPES[s.type]; if (T && T.after && !T.interactive && s.type !== 'custom') T.after(s, pg, { mode: 'export', live: (session.live || {})[s.id] }, false); });
    pr.querySelectorAll('canvas.pink').forEach(c => paintStrokes(c, strokes(list[+c.dataset.i]), 1600, 900));
    const page = document.createElement('style'); page.textContent = '@page{size:letter portrait;margin:0.5in}'; document.head.appendChild(page);
    await Promise.all([...pr.querySelectorAll('img')].map(im => im.complete ? 0 : new Promise(r => { im.onload = im.onerror = r; setTimeout(r, 6000); })));
    try { await document.fonts.ready; } catch (e) { }
    const cleanup = () => { pr.remove(); page.remove(); removeEventListener('afterprint', cleanup); };
    addEventListener('afterprint', cleanup);
    setTimeout(() => { if (document.getElementById('printroot')) cleanup(); }, 120000);
    window.print();
  }

  // ---- follow the session ----
  const unsubS = store.watchSession(code, s => {
    if (!s) { root.innerHTML = `<div class="phone"><h2>No session with code ${esc(code)}</h2><p class="look">Check the code on the screen.</p><p><a class="btn" href="#join">Try another code</a></p></div>`; built = false; return; }
    if (!registered && s.open) { registered = true; store.setResponse(code, uid, mine).catch(() => { }); }
    session = s; theme = normalize(s.theme); loadFonts(theme);
    const wasEnded = ended; ended = !s.open;
    liveIdx = Math.max(0, Math.min(s.current || 0, s.slides.length - 1));
    reached = Math.max(reached, s.reached || 0, liveIdx);
    if (!built) { build(); const st = $('#aud'); st.style.setProperty('--acc', readable(theme.accent, '#ffffff', '#000000', 3)); st.style.setProperty('--hf', FONTS[theme.headFont].css); }
    if (follow && !ended) { if (view !== liveIdx) { view = liveIdx; drawView(); return; } }
    if (view < 0) { view = liveIdx; drawView(); return; }
    const slide = s.slides[view];
    if (JSON.stringify(slide) !== sig || wasEnded !== ended) { drawView(); return; }
    chrome();
    const T = TYPES[slide.type], live = (s.live || {})[slide.id], n = live == null ? null : (typeof live === 'string' ? live : live.n);
    if (T && T.livePhone && JSON.stringify(live ?? null) !== liveJ) { // e.g. the wild card was turned over, or the presenter swapped it
      drawView(); const t = T.announce && T.announce(slide, live); if (t) $('#aann').textContent = `The card is ${t}.`; return;
    }
    if (T && T.after && n !== liveN && $('#ctl')) { liveN = n; T.after(slide, $('#ctl'), { mode: 'phone', live, value: mine[slide.id], uid }, true); }
    if (T && T.run && !T.interactive) drawVisual(); // e.g. the wheel spun
    if (T && T.interactive && s.reveal && s.reveal[slide.id]) saved('Results are up on the screen.');
  });
  const unsubP = store.watchPublic ? store.watchPublic(code, p => {
    pub = p || {};
    if (!session || view < 0 || !built) return;
    const s = session.slides[view];
    if (((pub.results || {})[s.id] || '') !== (visSig.split('|')[2] || '')) drawVisual();
    else if (s.id + '|' + ((pub.ink || {})[s.id] || '') !== inkSig) paintInk();
  }) : null;

  return () => { clearTimeout(sendT); clearTimeout(noteT); removeEventListener('resize', paintInk); unsubS && unsubS(); unsubP && unsubP(); };
}
