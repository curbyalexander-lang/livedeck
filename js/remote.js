// Presenter remote (#remote-CODE): run a live session from your phone or iPad.
// Timer, current slide (with live results and drawing), next slide, notes, and big controls.
// Everything goes through the session, so the display (and the audience's phones) follow along.
import { TYPES, renderSlide, esc, cardName } from './types.js?v=2.3';
import { createInk } from './ink.js?v=2.3';
import { prepare, valuesFor, inkSync, fmtTime, answerList, makeAnswerSlide, openAnswerPicker, openQuestions, wildArrive, wildDecide, wildCounts, wildVoteFor, wildShowFor, openCardPicker } from './live.js?v=2.3';

const GOALS = [0, 5, 10, 15, 20, 30, 45, 50, 60, 75, 90, 120];
const LAST = 'livedeck:lastremote';
const QR_LIB = 'https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.js';

// Pull a session code out of whatever a QR code holds: a remote link (…#remote-CODE), a join link
// (…#join-CODE), a screen link, or just the 5-character code itself.
export function codeFrom(text) {
  const t = String(text || '').trim();
  const m = t.match(/#(?:remote|join|screen)-([A-Za-z0-9]{5})(?![A-Za-z0-9])/) || t.match(/^([A-Za-z0-9]{5})$/);
  return m ? m[1].toUpperCase() : '';
}
let qrLoading = null;
const loadQr = () => window.jsQR ? Promise.resolve() : (qrLoading = qrLoading || new Promise((res, rej) => {
  const sc = document.createElement('script'); sc.src = QR_LIB; sc.onload = res; sc.onerror = () => { qrLoading = null; rej(new Error('Could not load the QR reader. Check your connection, or type the code.')); }; document.head.appendChild(sc);
}));
// Read a QR code from a photo. Tries a few sizes, since photos of a projector vary a lot.
async function readQr(file) {
  await loadQr();
  let img;
  try { img = await createImageBitmap(file); }
  catch (e) { img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Could not open that photo.')); i.src = URL.createObjectURL(file); }); }
  const W = img.width, H = img.height, c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true });
  for (const max of [1600, 1000, 640, 2400]) {
    const k = Math.min(1, max / Math.max(W, H)); c.width = Math.round(W * k); c.height = Math.round(H * k);
    g.drawImage(img, 0, 0, c.width, c.height);
    const hit = window.jsQR(g.getImageData(0, 0, c.width, c.height).data, c.width, c.height, { inversionAttempts: 'attemptBoth' });
    if (hit && hit.data) return hit.data;
  }
  return '';
}

// The start screen of the remote (#remote with no code): type the code, photograph a QR code, or resume.
function startScreen(root, store) {
  let last = null; try { last = JSON.parse(localStorage.getItem(LAST)); } catch (e) { }
  if (!last || !last.code || Date.now() - (last.at || 0) > 12 * 3600e3) last = null;
  root.innerHTML = `<main class="page narrow rstart">
    <h1>LiveDeck Remote</h1>
    ${last ? `<p><a class="btn big primary rresume" href="#remote-${esc(last.code)}">Resume “${esc(last.title || 'Presentation')}” <span class="muted">(${esc(last.code)})</span></a></p>` : ''}
    <form id="rcf" class="wordrow"><input id="rcode" maxlength="5" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="Code" aria-label="Session code" aria-describedby="rcmsg"><button class="pbtn">Open</button></form>
    <p class="hint" id="rcmsg" aria-live="polite">Type the 5-character code from the main screen, or take a photo of one of its QR codes.</p>
    <p><button class="btn big rscan" id="rscan" type="button">Scan QR code</button><input type="file" accept="image/*" capture="environment" id="rshot" hidden></p>
    <p class="hint">Opens your camera. Take a photo of the join QR code or the presenter remote QR code, then tap Use Photo.</p>
    <p class="muted small rwho">${store.label ? `Signed in as ${esc(store.label())}` : ''}</p>
  </main>`;
  const $ = q => root.querySelector(q), msg = t => $('#rcmsg').textContent = t, open = c => { location.hash = '#remote-' + c; };
  $('#rcf').onsubmit = e => { e.preventDefault(); const c = codeFrom($('#rcode').value.replace(/[^A-Za-z0-9]/g, '')); if (c) open(c); else { msg('Codes are 5 letters or numbers.'); $('#rcode').focus(); } };
  $('#rscan').onclick = () => { loadQr().catch(() => { }); $('#rshot').click(); };
  $('#rshot').onchange = async e => {
    const f = e.target.files && e.target.files[0]; e.target.value = ''; if (!f) return;
    msg('Reading the QR code…');
    try {
      const c = codeFrom(await readQr(f));
      if (c) { msg(`Found code ${c}. Opening…`); open(c); }
      else msg('Couldn’t find a LiveDeck QR code in that photo. Try again closer, with the whole code in the picture, or type the code.');
    } catch (x) { msg(x.message || 'Couldn’t read that photo. Type the code instead.'); }
  };
  if (!last) $('#rcode').focus();
}

export async function mount(root, store, arg) {
  const code = String(arg || '').toUpperCase();
  if (!code) return startScreen(root, store);
  const fail = (h, p) => { try { const l = JSON.parse(localStorage.getItem(LAST)); if (l && l.code === code) localStorage.removeItem(LAST); } catch (e) { } root.innerHTML = `<div class="page narrow"><h1>${h}</h1><p>${p}</p><p><a class="btn primary" href="#remote">Enter a different code</a> <a class="btn" href="#decks">Your presentations</a></p></div>`; };
  const sess0 = await store.getSession(code).catch(() => null);
  if (!sess0) return fail('No session with that code', 'Start presenting on the main screen first, then scan the remote code it shows.');
  if (!sess0.open) return fail('That session has ended', 'Start a new one from your presentations list.');
  const deck = await store.getDeck(sess0.deckId).catch(() => null);
  if (!deck) return fail('Can’t open this session', 'Sign in with the same account that started the presentation.');
  try { localStorage.setItem(LAST, JSON.stringify({ code, title: deck.title || '', at: Date.now() })); } catch (e) { }
  const { theme } = await prepare(store, deck);
  const notesById = {}; (deck.slides || []).forEach(s => notesById[s.id] = s.notes || '');
  // The running session's slide list is the source of truth (it's what the screen and phones show).
  let pub = sess0.slides || [], slides = pub.map(s => ({ ...s, notes: notesById[s.id] || '' }));
  const adoptList = list => { pub = list; slides = list.map(s => ({ ...s, notes: notesById[s.id] || '' })); };
  let cur = Math.min(sess0.current || 0, slides.length - 1), reveal = sess0.reveal || {}, live = sess0.live || {}, join = !!(sess0.ui && sess0.ui.join);
  let reachedR = Math.max(sess0.reached || 0, sess0.current || 0), responses = [], timer = { running: false, start: 0, acc: 0, goal: 0 }, ended = false, drawing = false, wake = null;
  let wild = {}, gotR = false; // wild card: your own card picks (presenter-only), and whether answers have loaded

  root.innerHTML = `<div class="remote" id="remote">
  <header class="rtop"><strong class="rtitle">${esc(deck.title || 'Presentation')}</strong><span class="grow"></span>
    <span class="chip" id="rjoined">● 0 joined</span><span class="chip">Code ${esc(code)}</span></header>
  <section class="rtimer" aria-label="Timer"><div><div class="relapsed" id="relapsed">0:00</div><div class="rsub"><span id="rgoal"></span></div></div>
    <div class="rtright"><div class="rclock" id="rclock"></div><div class="rtbtns"><button class="btn small" id="tgo">Start</button><button class="btn small" id="treset">Reset</button>
    <label class="sr" for="tgoal">Talk length</label><select id="tgoal" class="tsel">${GOALS.map(g => `<option value="${g}">${g ? g + ' min' : 'No limit'}</option>`).join('')}</select></div></div></section>
  <section class="rcur"><p class="rlbl"><span>Now · <b id="rnum"></b></span><span class="muted" id="rhint">Swipe the slide to move</span></p>
    <div class="rprev" id="rcurwrap"><div id="rslot"></div><div class="inkhost" id="rink"></div></div><div id="rinkbar"></div></section>
  <section class="rnext"><p class="rlbl">Next</p><div id="rnext"></div></section>
  <section class="rnotes"><p class="rlbl">Notes</p><div id="rnotes" class="rnotext"></div></section>
  <div class="rdock">
    <div class="rtools"><button class="btn" id="rreveal">Reveal</button><button class="btn" id="ract"></button><button class="btn" id="ruse" hidden>Use answers</button><button class="btn" id="rwild" hidden>Choose card</button><button class="btn" id="rq">Questions</button><button class="btn" id="rqhide" hidden>Hide question</button><button class="btn" id="rdraw">Draw</button>
      <button class="btn" id="rjoin">Join screen</button><button class="btn" id="rall">Slides</button><button class="btn ghost" id="rend">End</button></div>
    <div class="rnav"><button class="btn rback" id="rprevb"><span aria-hidden="true">‹</span> Back</button><button class="btn primary rfwd" id="rnextb">Next <span aria-hidden="true">›</span></button></div>
  </div>
  <div class="modal" id="rgrid" hidden><div class="mbox"><div class="mhead"><h2>Jump to a slide</h2><button class="btn ghost" id="rgclose">Close</button></div><div class="rgrid" id="rgitems"></div></div></div>
  </div>`;
  const $ = s => root.querySelector(s);

  const sync = inkSync(store, code, 'remote');
  const ink = createInk($('#rink'), { storageKey: 'livedeck:rink:' + code, onCommit: sync.onCommit, onLive: sync.onLive, barParent: $('#rinkbar'), toggleButton: false });
  const push = patch => store.updateSession(code, patch).catch(e => console.warn('Session update failed', e));
  const onLive = v => { const s = slides[cur]; let j; try { j = JSON.stringify(v); } catch (e) { return; } live = { ...live, [s.id]: j }; push({ live }); refresh(); };
  const ctx = (s, extra = {}) => ({ mode: 'present', remote: true, theme, onLive, thumb: s.type === 'video', values: valuesFor(responses, s), reveal: !!reveal[s.id], live: live[s.id] ?? null, ...extra });

  function draw(animate = false) {
    const s = slides[cur], T = TYPES[s.type] || {};
    $('#rslot').innerHTML = renderSlide(s, ctx(s));
    if (T.after) T.after(s, $('#rslot'), ctx(s), animate);
    ink.setSlide(s.id);
    const n = slides[cur + 1], nx = n ? ctx(n, { thumb: true, values: [], reveal: false }) : null;
    // Next is a winning card? Preview the card it would turn over if you moved on now (only you see this).
    const nv = wildVoteFor(slides, n), nd = nv && gotR && wildDecide(n, nv, responses, wild[nv.id]);
    if (nd) Object.assign(nx, { live: nd, preview: true });
    $('#rnext').innerHTML = n ? renderSlide(n, nx) : '<div class="rend">End of presentation</div>';
    if (n && TYPES[n.type]?.after) TYPES[n.type].after(n, $('#rnext'), ctx(n, { thumb: true }), false);
    $('#rnotes').textContent = s.notes || 'No notes for this slide.';
    buttons();
  }
  function refresh() { const s = slides[cur], T = TYPES[s.type] || {}; if (T.update) { T.update(s, $('#rslot'), ctx(s)); buttons(); } else draw(); }
  function buttons() {
    const s = slides[cur], T = TYPES[s.type] || {};
    $('#rnum').textContent = `${cur + 1} of ${slides.length}`;
    $('#rprevb').disabled = cur === 0 || ended; $('#rnextb').disabled = cur === slides.length - 1 || ended;
    $('#rreveal').hidden = !T.interactive; $('#rreveal').textContent = reveal[s.id] ? 'Hide results' : 'Reveal'; $('#rreveal').classList.toggle('on', !!reveal[s.id]);
    $('#ract').hidden = !T.action; $('#ract').textContent = T.action || '';
    $('#ruse').hidden = !['open', 'words'].includes(s.type) || ended;
    const wv = s.type === 'wildcard' ? s : wildVoteFor(slides, s), wo = wv ? wild[wv.id] : null;
    $('#rwild').hidden = !wv || ended; $('#rwild').classList.toggle('on', Number.isInteger(wo) && s.type === 'wildcard');
    $('#rwild').textContent = s.type === 'wildshow' ? 'Change card' : Number.isInteger(wo) ? `Your pick: ${cardName(wv, wo)}` : 'Choose card';
    $('#rqhide').hidden = !qshow;
    $('#rjoin').classList.toggle('on', join); $('#rdraw').classList.toggle('on', drawing);
    $('#rjoined').textContent = `● ${responses.length} joined`;
  }

  function go(i) {
    if (ended || i < 0 || i >= slides.length || i === cur) return;
    if (!timer.running && !timer.acc && i > cur) setTimer({ running: true, start: Date.now() }); // timer starts with your first Next
    cur = i; reachedR = Math.max(reachedR, cur); const patch = { current: cur, reached: reachedR }; if (join) { join = false; patch.ui = { join: false }; }
    if (wildCheck(false)) patch.live = live;
    draw(); push(patch);
  }
  // Wild card: when you land on a winning-card slide, settle which card it shows (see wildArrive in live.js).
  function wildCheck(onlyIfMissing) { if (!gotR) return false; const d = wildArrive(slides, cur, responses, live, wild, onlyIfMissing); if (!d) return false; live = { ...live, [slides[cur].id]: d }; return true; }
  function chooseCard() {
    const s = slides[cur], vote = s.type === 'wildcard' ? s : wildVoteFor(slides, s); if (!vote || ended) return;
    const show = wildShowFor(slides, vote), auto = show && wildDecide(show, vote, responses, null);
    openCardPicker({ vote, counts: wildCounts(vote, responses), chosen: wild[vote.id], auto: auto ? auto.pick : null, onScreen: s.type === 'wildshow', onPick: i => setWild(vote, i) });
  }
  function setWild(vote, i) {
    wild = { ...wild, [vote.id]: i }; store.setStage(code, { wild: { [vote.id]: i } }).catch(e => console.warn('Could not save your card choice', e));
    const s = slides[cur];
    if (s.type === 'wildshow' && s.from === vote.id && wildCheck(false)) push({ live });
    draw();
  }
  function toggleReveal() { const s = slides[cur]; if (!TYPES[s.type]?.interactive) return; reveal = { ...reveal, [s.id]: !reveal[s.id] }; refresh(); push({ reveal }); }
  function action() { const s = slides[cur], T = TYPES[s.type]; if (!T || !T.run) return; live = { ...live, [s.id]: T.run(s, live[s.id]) }; T.after(s, $('#rslot'), ctx(s), true); push({ live }); }

  // ---- timer (kept in the presenter-only stage doc, so it survives a reload and shows on every remote) ----
  const elapsed = () => timer.acc + (timer.running ? Date.now() - timer.start : 0);
  function setTimer(p) { timer = { ...timer, ...p }; store.setStage(code, { timer }).catch(() => { }); tick(); }
  function tick() {
    const e = elapsed();
    $('#relapsed').textContent = fmtTime(e);
    $('#tgo').textContent = timer.running ? 'Pause' : (e ? 'Resume' : 'Start');
    $('#rclock').textContent = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    const g = timer.goal * 60000, el = $('#rgoal'), box = $('.rtimer');
    if (g) { const left = g - e; el.textContent = left >= 0 ? `${fmtTime(left)} left of ${timer.goal} min` : `${fmtTime(-left)} over`; box.classList.toggle('warn', left >= 0 && left < 5 * 60000); box.classList.toggle('over', left < 0); }
    else { el.textContent = timer.running || e ? 'Elapsed' : 'Starts when you tap Next'; box.classList.remove('warn', 'over'); }
  }
  $('#tgo').onclick = () => timer.running ? setTimer({ running: false, acc: elapsed() }) : setTimer({ running: true, start: Date.now() });
  $('#treset').onclick = () => setTimer({ running: false, acc: 0, start: 0 });
  $('#tgoal').onchange = e => setTimer({ goal: +e.target.value });
  const tickT = setInterval(tick, 500);

  // ---- controls ----
  $('#rprevb').onclick = () => go(cur - 1); $('#rnextb').onclick = () => go(cur + 1);
  $('#rreveal').onclick = toggleReveal; $('#ract').onclick = action; $('#rwild').onclick = chooseCard;
  $('#rdraw').onclick = () => { ink.toggle(); drawing = ink.active; $('#rhint').textContent = drawing ? 'Drawing shows on the main screen' : 'Swipe the slide to move'; buttons(); };
  $('#rjoin').onclick = () => { join = !join; push({ ui: { join } }); buttons(); };
  $('#rall').onclick = () => {
    $('#rgitems').innerHTML = slides.map((s, i) => `<button class="rgi${i === cur ? ' on' : ''}" data-i="${i}" aria-label="Slide ${i + 1}"><span>${i + 1}</span>${renderSlide(s, ctx(s, { thumb: true, values: [], reveal: false }))}</button>`).join('');
    $('#rgrid').hidden = false;
  };
  $('#rgclose').onclick = () => { $('#rgrid').hidden = true; };
  $('#rgrid').onclick = e => { const b = e.target.closest('.rgi'); if (b) { $('#rgrid').hidden = true; go(+b.dataset.i); } else if (e.target.id === 'rgrid') $('#rgrid').hidden = true; };
  $('#rend').onclick = async () => {
    const b = $('#rend');
    if (!b.classList.contains('confirm')) { b.classList.add('confirm'); b.textContent = 'Tap again to end'; setTimeout(() => { b.classList.remove('confirm'); b.textContent = 'End'; }, 3000); return; }
    await push({ open: false }); showEnded();
  };
  function showEnded() { ended = true; setTimer({ running: false, acc: elapsed() }); root.querySelector('.rcur').insertAdjacentHTML('afterbegin', `<div class="rended"><p>This session has ended. Results are saved; download them from the main screen or with Export.</p><p class="endbtns">${window.LD_APP === 'remote' ? '<a class="btn primary" href="#remote">Open another session</a>' : `<a class="btn primary" href="#edit-${esc(sess0.deckId)}">Edit this presentation</a><a class="btn" href="#decks">Back to presentations</a>`}</p></div>`); try { localStorage.removeItem(LAST); } catch (e) { } buttons(); }

  // Swipe the current slide to move (when not drawing)
  let sx = null, sy = 0;
  $('#rcurwrap').addEventListener('pointerdown', e => { if (!drawing) { sx = e.clientX; sy = e.clientY; } });
  $('#rcurwrap').addEventListener('pointerup', e => {
    if (sx == null || drawing) return; const dx = e.clientX - sx, dy = e.clientY - sy; sx = null;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) go(cur + (dx < 0 ? 1 : -1));
  });
  const onKey = e => {
    if (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
    if (document.querySelector('.modal.upick, .modal.qpanel')) return;
    if (ink.key(e)) { e.preventDefault(); drawing = ink.active; buttons(); return; }
    if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') { e.preventDefault(); go(cur + 1); }
    else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); go(cur - 1); }
    else if (e.key === 'r' || e.key === 'R') toggleReveal();
    else if (e.key === 's' || e.key === 'S') action();
    else if (e.key === 'c' || e.key === 'C') chooseCard();
    else if (e.key === 'd' || e.key === 'D') $('#rdraw').click();
  };
  document.addEventListener('keydown', onKey);

  // Keep the screen awake while presenting (where the browser allows it)
  const lock = async () => { try { if ('wakeLock' in navigator && document.visibilityState === 'visible') wake = await navigator.wakeLock.request('screen'); } catch (e) { } };
  const onVis = () => { if (document.visibilityState === 'visible') lock(); };
  document.addEventListener('visibilitychange', onVis); lock();

  // ---- follow the session (the display or another remote may change it) ----
  // ---- students' answers -> a spinner or ranking slide; questions from the audience ----
  let questions = [], qpanel = null, qa = sess0.qa !== false, qshow = sess0.qshow || null;
  $('#ruse').onclick = () => openAnswerPicker({
    answers: answerList(responses, slides[cur]),
    onCreate: (kind, items) => {
      const np = pub.slice(); np.splice(cur + 1, 0, makeAnswerSlide(slides[cur], kind, items));
      adoptList(np); cur += 1; reachedR = Math.max(reachedR, cur); draw(); push({ slides: np, current: cur, reached: reachedR });
    }
  });
  $('#rq').onclick = () => {
    qpanel = openQuestions({
      list: questions, allowed: qa, title: 'Questions',
      onShow: q => { qshow = { text: q.text, name: q.name || '' }; push({ qshow }); buttons(); },
      onDone: (q, v) => store.updateQuestion(code, q.id, { done: v }).catch(() => { }),
      onDelete: q => store.deleteQuestion(code, q.id).catch(() => { }),
      onAllow: v => { qa = v; push({ qa: v }); },
      onClose: () => { qpanel = null; }
    });
  };
  $('#rqhide').onclick = () => { qshow = null; push({ qshow: null }); buttons(); };
  const qcount = () => { const n = questions.filter(q => !q.done).length; $('#rq').textContent = n ? `Questions (${n})` : 'Questions'; $('#rq').classList.toggle('on', n > 0); };

  const unsubS = store.watchSession(code, s => {
    if (!s) return; if (!s.open) { if (!ended) showEnded(); return; }
    qa = s.qa !== false; qshow = s.qshow || null;
    if (Array.isArray(s.slides) && s.slides.map(x => x.id).join() !== pub.map(x => x.id).join()) { // slides were added (e.g. on the main screen)
      adoptList(s.slides); cur = Math.max(0, Math.min(slides.length - 1, s.current || 0)); reveal = s.reveal || {}; live = s.live || {}; reachedR = Math.max(reachedR, s.reached || 0, cur); draw(); return;
    }
    const nc = Math.max(0, Math.min(slides.length - 1, s.current || 0)), nr = s.reveal || {}, nl = s.live || {};
    reachedR = Math.max(reachedR, s.reached || 0, nc);
    join = !!(s.ui && s.ui.join);
    if (nc !== cur) { cur = nc; reveal = nr; live = nl; draw(); return; }
    const sl = slides[cur], T = TYPES[sl.type] || {};
    const lc = JSON.stringify(live[sl.id] ?? null) !== JSON.stringify(nl[sl.id] ?? null), rc = !!reveal[sl.id] !== !!nr[sl.id];
    reveal = nr; live = nl;
    if (lc && T.run) T.after(sl, $('#rslot'), ctx(sl), true); else if (lc || rc) refresh(); else buttons();
  });
  const unsubQ = store.watchQuestions ? store.watchQuestions(code, l => { questions = l; qcount(); qpanel && qpanel.update(l, qa); }) : null;
  const unsubR = store.watchResponses(code, list => {
    responses = list;
    if (!gotR) { gotR = true; if (!ended && wildCheck(true)) push({ live }); draw(); return; } // first load: also fills in the next-card preview
    if (TYPES[slides[cur].type]?.interactive) refresh(); else buttons();
  });
  const unsubT = store.watchStage(code, st => {
    sync.apply(st, ink);
    const nw = st.wild || {}; if (JSON.stringify(nw) !== JSON.stringify(wild)) { wild = nw; if (!ended) draw(); }
    if (st.timer && JSON.stringify(st.timer) !== JSON.stringify(timer)) { timer = { ...timer, ...st.timer }; $('#tgoal').value = String(timer.goal || 0); tick(); }
  });
  const beat = () => store.setStage(code, { remoteAt: Date.now() }).catch(() => { });
  beat(); const beatT = setInterval(beat, 20000);

  draw(); tick();
  return () => { clearInterval(tickT); clearInterval(beatT); ink.destroy(); document.removeEventListener('keydown', onKey); document.removeEventListener('visibilitychange', onVis); try { wake && wake.release(); } catch (e) { } [unsubS, unsubR, unsubT, unsubQ].forEach(u => u && u()); qpanel && qpanel.close(); };
}
