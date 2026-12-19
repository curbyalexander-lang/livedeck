// The display: the forward-facing screen you project. It starts (or resumes) a live session and
// follows the session state, so it can be driven by its own keys/buttons OR by the presenter
// remote on your phone or iPad (#remote-CODE). Opening #screen-CODE shows the display for a
// session that's already running (e.g. started from your iPad).
import { TYPES, renderSlide, esc, assignGroups, groupMap } from './types.js?v=2.3';
import { createInk } from './ink.js?v=2.3';
import { prepare, valuesFor, downloadCsv, qrSvg, inkSync, answerList, makeAnswerSlide, openAnswerPicker, openQuestions, linkify, wildArrive, wildDecide, wildCounts, wildVoteFor, wildShowFor, openCardPicker } from './live.js?v=2.3';
import * as CFG from './config.js?v=2.3';

export const mount = (root, store, deckId) => display(root, store, { deckId });

export async function display(root, store, { deckId, code }) {
  const fail = (h, p) => { root.innerHTML = `<div class="page"><h1>${h}</h1><p>${p}</p><p><a class="btn" href="#decks">Back to presentations</a></p></div>`; };
  let sess = null;
  if (code) {
    sess = await store.getSession(code).catch(() => null);
    if (!sess) return fail('No session with that code', 'Check the code, or start presenting from your presentations list.');
    if (!sess.open) return fail('That session has ended', 'Start a new one from your presentations list.');
    deckId = sess.deckId;
  }
  const deck = await store.getDeck(deckId).catch(() => null);
  if (!deck || !(deck.slides || []).length) return fail('Nothing to present', code ? 'Sign in with the account that started this session.' : 'This presentation has no slides yet.');
  let { theme, slides, pub } = await prepare(store, deck);
  const notesById = {}; (deck.slides || []).forEach(x => notesById[x.id] = x.notes || '');
  // The live slide list can grow during a session (e.g. a spinner made from students' answers)
  const adoptList = list => { pub = list; slides = list.map(x => ({ ...x, notes: notesById[x.id] || x.notes || '' })); };
  const KEY = 'livedeck:session:' + deckId;

  // Resume a session (this tab's, or the code we were given); otherwise start a new one.
  let cur = 0, reveal = {}, live = {}, showJoin = true, reached = 0;
  if (!code) { try { code = sessionStorage.getItem(KEY); } catch (e) { } if (code) sess = await store.getSession(code).catch(() => null); }
  if (code && sess && sess.open && sess.deckId === deckId) {
    cur = Math.min(sess.current || 0, slides.length - 1); reached = Math.max(cur, sess.reached || 0); reveal = sess.reveal || {}; live = sess.live || {}; showJoin = !!(sess.ui && sess.ui.join);
    await store.updateSession(code, { slides: pub, title: deck.title || '', theme });
  } else {
    code = await store.createSession({ deckId, title: deck.title || '', theme, slides: pub, current: 0, reveal: {}, live: {}, ui: { join: true }, open: true });
  }
  try { sessionStorage.setItem(KEY, code); } catch (e) { }

  const base = location.href.split('#')[0];
  const joinUrl = base + '#join-' + code, remoteUrl = base + '#remote-' + code;
  // What the join screen tells people to type. Set SHORT_JOIN_URL in js/config.js to show a short link instead.
  const shortBase = String(CFG.SHORT_JOIN_URL || (base + '#join')).replace(/^https?:\/\//, '').replace(/\/$/, '');
  let responses = [], showBadge = true, ended = false, remoteAt = 0;
  let wild = {}, gotR = false; // wild card: your own card picks (presenter-only), and whether answers have loaded
  let questions = [], qpanel = null, qa = !(sess && sess.qa === false), qshow = null;
  const published = {}; let pubT = 0; // results already shared with the audience

  root.innerHTML = `<div class="pres">
  <div class="stage" id="stage"><div id="slotwrap"><div id="slot"></div><div class="inkhost" id="inkhost"></div></div>
    <div class="badge" id="badge">Join: <a href="${esc(joinUrl)}" target="_blank" rel="noopener" title="Opens the join page with this session's code">${esc(shortBase)}</a> · code <b>${code}</b><button class="bx" id="bhide" aria-label="Hide the join reminder" title="Hide">×</button></div>
    <div class="joinov" id="joinov"><div class="jbox"><div class="qr">${qrSvg(joinUrl)}</div><div class="jtext">
      <p class="jl">On your phone, scan the code or go to</p><p class="jurl"><a href="${esc(joinUrl)}" target="_blank" rel="noopener" title="Opens the join page with this session's code">${esc(shortBase)}</a></p>
      <p class="jl">and enter</p><p class="jcode">${code}</p><p class="jcount" id="jcount"></p>
      <div class="jbtns"><button class="btn" id="jclose">Start</button><button class="btn ghost" id="jcopy" title="Copy a link that includes the code, to paste into D2L, email, or chat">Copy link</button></div></div></div></div>
    <div class="qov" id="qov" hidden><div class="qovbox"><p class="qovlbl">Question</p><p class="qovtext" id="qovtext"></p><p class="qovname" id="qovname"></p><button class="btn" id="qovclose">Close</button></div></div>
  </div>
  <div class="bar"><button class="btn" id="prev" aria-label="Previous slide">←</button><span class="num" id="num"></span><button class="btn" id="next" aria-label="Next slide">→</button>
    <button class="btn" id="reveal">Reveal results</button><button class="btn" id="act"></button><button class="btn" id="use" hidden title="Turn these answers into a spinner or ranking slide">Use answers</button><button class="btn" id="wild" hidden title="Choose which card the next slide shows (C)">Choose card</button><span class="grow"></span>
    <span class="joined" id="joined"></span><span class="rchip" id="rchip" hidden>Remote connected</span>
    <button class="btn" id="qbtn" title="Questions and links sent by the audience">Questions</button><button class="btn primary" id="rbtn">Presenter remote</button><button class="btn" id="jbtn">Join info</button><button class="btn" id="nbtn">Notes</button>
    <button class="btn" id="csv">Results CSV</button><button class="btn" id="fs">Full screen</button><button class="btn ghost" id="end">End session</button><a class="btn ghost" id="exit" href="#decks" title="Leave this screen. The session stays open until you end it.">Exit</a></div>
  <div class="notes" id="notes" hidden></div>
  <p class="help">Keys: ← → move · R reveal · S spin · C choose a wild card · D draw (P pen, H highlighter, L laser, E eraser, Esc stop) · J join info · N notes · F full screen. Reloading keeps the same session and code.</p>
  <div class="modal" id="rmodal" hidden><div class="mbox rbox" role="dialog" aria-label="Presenter remote">
    <div class="mhead"><h2>Run the slides from your phone or iPad</h2><button class="btn ghost" id="rclose">Close</button></div>
    <div class="rmgrid"><div class="qr">${qrSvg(remoteUrl)}</div><div>
      <p>Scan this with your phone or iPad's camera. You'll get the presenter view there: a timer, the current and next slides, your notes, big Next and Back buttons, and drawing that shows up on this screen.</p>
      <p class="muted small">${store.mode === 'firebase' ? 'Sign in on that device with the same Google account you use here.' : 'Local mode: the remote only works in another tab of this same browser. Connect Firebase to use a real phone.'}</p>
      <p><a class="btn" href="${esc(remoteUrl)}" target="_blank" rel="noopener">Open presenter view in a new window</a></p>
      <p class="muted small"><b>Use the remote often?</b> On your phone or iPad, open <a href="${esc(new URL('remote.html', base).href)}" target="_blank" rel="noopener">${esc(new URL('remote.html', base).href.replace(/^https?:\/\//, ''))}</a> in Safari, then tap Share → Add to Home Screen. The Remote app asks for this code (${esc(code)}) or a photo of either QR code.</p>
      <p class="muted small">Two screens on one computer? Open the presenter view in a new window, keep it on your laptop screen, and drag this window to the projector.</p>
      <p class="muted small rurl">${esc(remoteUrl)}</p></div></div></div></div>
  </div>`;
  const $ = s => root.querySelector(s);
  if (!$('.joinov .qr').innerHTML) $('.joinov .qr').hidden = true;

  const sync = inkSync(store, code, 'display');
  const ink = createInk($('#inkhost'), { storageKey: 'livedeck:ink:' + code, onCommit: sync.onCommit, onLive: sync.onLive });
  const push = patch => store.updateSession(code, patch).catch(e => console.warn('Session update failed', e));
  const onLive = v => { const s = slides[cur]; let j; try { j = JSON.stringify(v); } catch (e) { return; } live = { ...live, [s.id]: j }; push({ live }); refresh(); };
  const fromWidget = k => onKey({ key: k.key, ctrlKey: k.ctrl, metaKey: k.meta, shiftKey: k.shift, target: document.body, preventDefault() { } });
  const ctx = s => ({ mode: 'present', theme, onLive, onKey: fromWidget, values: valuesFor(responses, s), reveal: !!reveal[s.id], live: live[s.id] ?? null });

  function draw(animate = false) {
    const s = slides[cur], T = TYPES[s.type] || {}, slot = $('#slot');
    slot.innerHTML = renderSlide(s, ctx(s));
    if (T.after) T.after(s, slot, ctx(s), animate);
    ink.setSlide(s.id); buttons();
    if (!gBusy) groupSync();
  }
  // Group prompts: record who is in which group (students' picks, or even automatic groups) in the
  // session's live state, so each phone shows its own group's prompt and the screen shows counts.
  let gBusy = false;
  function groupSync(shuffle = false) {
    if (ended) return;
    let next = null;
    slides.forEach((s, i) => {
      if (s.type !== 'groups' || i > Math.max(reached, cur)) return;
      const a = assignGroups(s, responses, live, slides, shuffle && i === cur);
      if (a) (next ||= { ...live })[s.id] = { n: Date.now(), a };
    });
    if (!next) return;
    live = next; push({ live });
    if (slides[cur].type === 'groups') { gBusy = true; try { refresh(); } finally { gBusy = false; } }
  }
  function refresh() { const s = slides[cur], T = TYPES[s.type] || {}; if (T.update) { T.update(s, $('#slot'), ctx(s)); buttons(); } else draw(); }
  function buttons() {
    const s = slides[cur], T = TYPES[s.type] || {};
    $('#num').textContent = `${cur + 1} / ${slides.length}`;
    $('#prev').disabled = cur === 0 || ended; $('#next').disabled = cur === slides.length - 1 || ended;
    $('#reveal').hidden = !T.interactive; $('#reveal').textContent = reveal[s.id] ? 'Hide results' : 'Reveal results'; $('#reveal').classList.toggle('on', !!reveal[s.id]);
    const shuf = s.type === 'groups' && s.mode === 'auto' && !ended;
    $('#act').hidden = !T.action && !shuf; if (!$('#act').classList.contains('confirm')) $('#act').textContent = shuf ? 'Reshuffle groups' : (T.action || '');
    $('#use').hidden = !['open', 'words'].includes(s.type) || ended;
    const wv = s.type === 'wildcard' ? s : wildVoteFor(slides, s), wo = wv && Number.isInteger(wild[wv.id]);
    $('#wild').hidden = !wv || ended; $('#wild').classList.toggle('on', !!wo && s.type === 'wildcard');
    $('#wild').textContent = s.type === 'wildshow' ? 'Change card' : wo ? 'Card chosen' : 'Choose card';
    $('#notes').textContent = s.notes || 'No notes for this slide.';
    counts();
  }
  function counts() {
    const n = responses.length;
    $('#joined').textContent = `● ${n} joined`;
    $('#jcount').textContent = n ? `${n} ${n === 1 ? 'person has' : 'people have'} joined` : 'Waiting for people to join…';
  }
  function overlays() { $('#joinov').hidden = !showJoin; $('#badge').hidden = showJoin || !showBadge; $('#jbtn').classList.toggle('on', showJoin); }
  function setJoin(v) { showJoin = v; overlays(); push({ ui: { join: v } }); }

  function go(i) { if (ended || i < 0 || i >= slides.length || i === cur) return; cur = i; reached = Math.max(reached, cur); const lv = wildCheck(false); draw(); push({ current: cur, reached, ...(lv ? { live } : {}) }); }
  // Wild card: when you land on a winning-card slide, settle which card it shows (see wildArrive in live.js).
  function wildCheck(onlyIfMissing) { if (!gotR) return false; const d = wildArrive(slides, cur, responses, live, wild, onlyIfMissing); if (!d) return false; live = { ...live, [slides[cur].id]: d }; return true; }
  function chooseCard() {
    const s = slides[cur], vote = s.type === 'wildcard' ? s : wildVoteFor(slides, s); if (!vote || ended) return;
    const show = wildShowFor(slides, vote), auto = show && wildDecide(show, vote, responses, null);
    openCardPicker({ vote, counts: wildCounts(vote, responses), chosen: wild[vote.id], auto: auto ? auto.pick : null, onScreen: s.type === 'wildshow', projected: true, onPick: i => setWild(vote, i) });
  }
  function setWild(vote, i) {
    wild = { ...wild, [vote.id]: i }; store.setStage(code, { wild: { [vote.id]: i } }).catch(e => console.warn('Could not save your card choice', e));
    const s = slides[cur];
    if (s.type === 'wildshow' && s.from === vote.id && wildCheck(false)) { push({ live }); draw(); } else buttons();
  }
  function toggleReveal() { const s = slides[cur]; if (!TYPES[s.type]?.interactive) return; reveal = { ...reveal, [s.id]: !reveal[s.id] }; refresh(); push({ reveal }); publishSoon(); }
  function action() { const s = slides[cur], T = TYPES[s.type]; if (!T || !T.run) return; live = { ...live, [s.id]: T.run(s, live[s.id]) }; T.after(s, $('#slot'), ctx(s), true); push({ live }); }
  function fullscreen() { const st = $('#stage'); if (document.fullscreenElement) document.exitFullscreen().catch(() => { }); else st.requestFullscreen?.().catch(() => { }); }
  function showEnded() {
    ended = true; try { sessionStorage.removeItem(KEY); } catch (e) { }
    $('#slot').innerHTML = `<div class="slide"><div class="tcenter"><h1 class="big">Session ended</h1><p class="sub">${responses.length} ${responses.length === 1 ? 'participant' : 'participants'} · results saved</p>
      <div class="endbtns"><a class="btn primary" href="#edit-${esc(deckId)}">Edit this presentation</a><a class="btn" href="#decks">Back to presentations</a><button class="btn" id="endcsv">Download results (CSV)</button></div></div></div>`;
    $('#endcsv').onclick = csv;
    if (document.fullscreenElement) document.exitFullscreen().catch(() => { });
    $('#end').hidden = true; $('#exit').textContent = 'Back to presentations'; showJoin = false; showBadge = false; overlays(); buttons();
  }

  // Follow the session: changes made by the remote (or another display) show up here.
  function apply(s) {
    if (!s) return;
    if (!s.open) { if (!ended) showEnded(); return; }
    qa = s.qa !== false;
    const nq = s.qshow || null; if (JSON.stringify(nq) !== JSON.stringify(qshow)) { qshow = nq; qov(); }
    if (Array.isArray(s.slides) && s.slides.map(x => x.id).join() !== pub.map(x => x.id).join()) { // slides were added (e.g. from the remote)
      adoptList(s.slides); cur = Math.max(0, Math.min(slides.length - 1, s.current || 0)); reveal = s.reveal || {}; live = s.live || {}; reached = Math.max(reached, s.reached || 0, cur); draw(); return;
    }
    const nc = Math.max(0, Math.min(slides.length - 1, s.current || 0)), nr = s.reveal || {}, nl = s.live || {}, nj = !!(s.ui && s.ui.join);
    reached = Math.max(reached, s.reached || 0, nc);
    if (JSON.stringify(nr) !== JSON.stringify(reveal)) publishSoon();
    if (nj !== showJoin) { showJoin = nj; overlays(); }
    if (nc !== cur) { cur = nc; reveal = nr; live = nl; draw(); return; }
    const sl = slides[cur], T = TYPES[sl.type] || {};
    const liveChanged = JSON.stringify(live[sl.id] ?? null) !== JSON.stringify(nl[sl.id] ?? null), revChanged = !!reveal[sl.id] !== !!nr[sl.id];
    reveal = nr; live = nl;
    if (liveChanged && T.run) T.after(sl, $('#slot'), ctx(sl), true); // e.g. the remote spun the wheel
    else if (liveChanged || revChanged) refresh();
  }

  $('#wild').onclick = chooseCard;
  $('#prev').onclick = () => go(cur - 1); $('#next').onclick = () => go(cur + 1);
  $('#reveal').onclick = toggleReveal;
  $('#act').onclick = () => {
    if (slides[cur].type !== 'groups') return action();
    const b = $('#act'); // reshuffling moves everyone, so it takes a second click
    if (!b.classList.contains('confirm')) { b.classList.add('confirm'); b.textContent = 'Click again to reshuffle'; setTimeout(() => { b.classList.remove('confirm'); buttons(); }, 3000); return; }
    b.classList.remove('confirm'); groupSync(true); buttons();
  }; $('#fs').onclick = fullscreen;
  $('#jbtn').onclick = () => setJoin(!showJoin);
  $('#jclose').onclick = () => { showBadge = true; setJoin(false); };
  $('#bhide').onclick = () => { showBadge = false; overlays(); };
  $('#jcopy').onclick = async () => {
    const b = $('#jcopy');
    try { await navigator.clipboard.writeText(joinUrl); b.textContent = 'Link copied'; }
    catch (e) { b.textContent = 'Copy failed'; }
    setTimeout(() => { b.textContent = 'Copy link'; }, 2500);
  };
  $('#nbtn').onclick = () => { $('#notes').hidden = !$('#notes').hidden; $('#nbtn').classList.toggle('on', !$('#notes').hidden); };
  $('#rbtn').onclick = () => { $('#rmodal').hidden = false; $('#rclose').focus(); };
  $('#rclose').onclick = () => { $('#rmodal').hidden = true; $('#rbtn').focus(); };
  $('#rmodal').onclick = e => { if (e.target.id === 'rmodal') $('#rmodal').hidden = true; };
  $('#end').onclick = async () => {
    const b = $('#end');
    if (!b.classList.contains('confirm')) { b.classList.add('confirm'); b.textContent = 'Click again to end'; setTimeout(() => { b.classList.remove('confirm'); b.textContent = 'End session'; }, 3000); return; }
    await push({ open: false }); showEnded();
  };
  // Results CSV. For group slides, the group comes from the assignments this screen made (the latest, after any reshuffle).
  function csv() {
    const gsl = slides.filter(s => s.type === 'groups');
    const rows = gsl.length ? responses.map(p => { const r = { ...(p.r || {}) }; gsl.forEach(s => { const g = groupMap(live[s.id])[p.uid]; if (g != null) r[s.id] = g; }); return { ...p, r }; }) : responses;
    downloadCsv(deck.title, code, slides, rows);
  }
  $('#csv').onclick = csv;

  // ---- students' answers -> a spinner or ranking slide, right after this one ----
  $('#use').onclick = () => openAnswerPicker({
    answers: answerList(responses, slides[cur]),
    onCreate: (kind, items) => {
      const np = pub.slice(); np.splice(cur + 1, 0, makeAnswerSlide(slides[cur], kind, items));
      adoptList(np); cur += 1; reached = Math.max(reached, cur); draw(); push({ slides: np, current: cur, reached });
    }
  });

  // ---- questions and links from the audience ----
  function qov() {
    $('#qov').hidden = !qshow;
    if (qshow) { $('#qovtext').innerHTML = linkify(qshow.text); $('#qovname').textContent = qshow.name ? '— ' + qshow.name : ''; }
  }
  const setQshow = v => { qshow = v; qov(); push({ qshow: v }); };
  $('#qovclose').onclick = () => setQshow(null);
  $('#qbtn').onclick = () => {
    qpanel = openQuestions({
      list: questions, allowed: qa, title: 'Questions',
      onShow: q => setQshow({ text: q.text, name: q.name || '' }),
      onDone: (q, v) => store.updateQuestion(code, q.id, { done: v }).catch(() => { }),
      onDelete: q => store.deleteQuestion(code, q.id).catch(() => { }),
      onAllow: v => { qa = v; push({ qa: v }); },
      onClose: () => { qpanel = null; }
    });
  };
  function qcount() { const n = questions.filter(q => !q.done).length; $('#qbtn').textContent = n ? `Questions (${n})` : 'Questions'; $('#qbtn').classList.toggle('on', n > 0); }

  const onKey = e => {
    if (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
    if (document.querySelector('.modal.upick, .modal.qpanel')) return;
    if (qshow && e.key === 'Escape') { setQshow(null); return; }
    if (!$('#rmodal').hidden) { if (e.key === 'Escape') $('#rmodal').hidden = true; return; }
    if (ink.key(e)) { e.preventDefault(); return; }
    const k = e.key;
    if (k === 'd' || k === 'D') { ink.toggle(); return; }
    if (k === 'ArrowRight' || k === 'PageDown' || k === ' ') { e.preventDefault(); if (showJoin) setJoin(false); else go(cur + 1); }
    else if (k === 'ArrowLeft' || k === 'PageUp') { e.preventDefault(); go(cur - 1); }
    else if (k === 'r' || k === 'R') toggleReveal();
    else if (k === 's' || k === 'S') action();
    else if (k === 'c' || k === 'C') chooseCard();
    else if (k === 'f' || k === 'F') fullscreen();
    else if (k === 'j' || k === 'J') setJoin(!showJoin);
    else if (k === 'n' || k === 'N') $('#nbtn').click();
  };
  document.addEventListener('keydown', onKey);

  const unsubR = store.watchResponses(code, list => {
    responses = list.sort((a, b) => (a.uid < b.uid ? -1 : 1));
    if (!gotR) { gotR = true; if (!ended && wildCheck(true)) { push({ live }); draw(); } } // e.g. reloaded on a winning-card slide
    publishSoon(); groupSync();
    if (!ended && TYPES[slides[cur].type]?.interactive) refresh(); else counts();
  });
  // Share revealed results with the audience (anonymous answer lists only), so students can see and
  // export them on their own devices. Unrevealed slides are withdrawn.
  function publishSoon() { clearTimeout(pubT); pubT = setTimeout(publish, 1200); }
  function publish() {
    if (!store.setPublic) return;
    const patch = {};
    slides.forEach(s => {
      if (!TYPES[s.type]?.interactive) return;
      const j = reveal[s.id] ? JSON.stringify(valuesFor(responses, s)) : null;
      if (published[s.id] !== j && !(published[s.id] === undefined && j === null)) { patch[s.id] = j; published[s.id] = j; }
    });
    if (Object.keys(patch).length) store.setPublic(code, { results: patch }).catch(e => console.warn('Could not share results', e));
  }
  const unsubS = store.watchSession(code, apply);
  const unsubQ = store.watchQuestions ? store.watchQuestions(code, l => { questions = l; qcount(); qpanel && qpanel.update(l, qa); }) : null;
  const chip = () => { $('#rchip').hidden = !(Date.now() - remoteAt < 45000); };
  const unsubT = store.watchStage(code, st => {
    sync.apply(st, ink); remoteAt = st.remoteAt || 0; chip();
    const nw = st.wild || {}; if (JSON.stringify(nw) !== JSON.stringify(wild)) { wild = nw; if (!ended) buttons(); }
  });
  const chipT = setInterval(chip, 10000);
  overlays(); draw();

  return () => { clearTimeout(pubT); clearInterval(chipT); ink.destroy(); document.removeEventListener('keydown', onKey); [unsubR, unsubS, unsubT, unsubQ].forEach(u => u && u()); qpanel && qpanel.close(); if (document.fullscreenElement) document.exitFullscreen().catch(() => { }); };
}
