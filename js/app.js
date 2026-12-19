// Router. Views live behind the URL hash so the whole app is one static page:
//   #decks            your presentations
//   #edit-<deckId>    authoring tool
//   #present-<deckId> presenter screen (starts a live session)
//   #join  /  #join-<CODE>   audience phones
//   #remote-<CODE>    presenter remote (phone/iPad): timer, next slide, notes, controls
//   #screen-<CODE>    the display for a session that's already running
import { getStore } from './store.js?v=2.3';
import { esc } from './types.js?v=2.3';

const root = document.getElementById('app');
const REMOTE_APP = window.LD_APP === 'remote'; // set by remote.html, the home-screen remote app
let store, cleanup = null, token = 0;

function parse() {
  const h = location.hash.slice(1) || (REMOTE_APP ? 'remote' : '');
  const m = h.match(/^(edit|present|join|remote|screen)(?:-([\w-]+))?$/);
  return m ? { view: m[1], arg: m[2] || '' } : { view: 'decks', arg: '' };
}

async function route() {
  const my = ++token;
  if (cleanup) { try { cleanup(); } catch (e) { } cleanup = null; }
  window.scrollTo(0, 0);
  const { view, arg } = parse();
  if (view !== 'join' && !store.isPresenter()) return signIn();
  root.innerHTML = '<p class="loading">Loading…</p>';
  try {
    const mod = await import(`./${({ decks: 'dashboard', edit: 'editor' })[view] || view}.js?v=2.3`);
    if (my !== token) return;
    cleanup = (await mod.mount(root, store, arg)) || null;
  } catch (e) {
    console.error(e);
    root.innerHTML = `<div class="page"><h1>Something went wrong</h1><p class="err">${esc(e.message || e)}</p><p><a class="btn" href="#decks">Back to presentations</a></p></div>`;
  }
}

function signIn() {
  if (REMOTE_APP) return remoteSignIn();
  // Students who reach the site's main address (e.g. through a short link) see the join box first.
  root.innerHTML = `<div class="page narrow center"><h1>LiveDeck</h1>
  <h2 class="jhead">Join a presentation</h2>
  <form id="jf" class="wordrow jform"><input id="jc" maxlength="5" autocomplete="off" autocapitalize="characters" placeholder="Code" aria-label="Session code"><button class="pbtn">Join</button></form>
  <p class="hint" id="jm">Enter the 5-character code on the screen.</p>
  <div class="presenter"><p class="muted">Presenting? Sign in to build and present your decks.</p>
  <button class="btn" id="si">Sign in with Google</button><p class="err" id="err"></p></div></div>`;
  document.getElementById('jf').onsubmit = e => {
    e.preventDefault(); const c = document.getElementById('jc').value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (c.length === 5) location.hash = '#join-' + c; else document.getElementById('jm').textContent = 'Codes are 5 letters or numbers.';
  };
  document.getElementById('si').onclick = async () => {
    try { await store.signIn(); route(); }
    catch (e) { document.getElementById('err').textContent = e.code === 'auth/unauthorized-domain' ? 'This web address is not on your Firebase Authorized domains list yet (see README).' : (e.message || 'Sign-in failed.'); }
  };
}

// The home-screen remote has its own storage, so you sign in once inside it.
function remoteSignIn() {
  root.innerHTML = `<main class="page narrow center"><h1>LiveDeck Remote</h1>
  <p>Sign in with the Google account you present with. You only need to do this once on this device.</p>
  <button class="btn big primary" id="si">Sign in with Google</button>
  <p><button class="btn" id="si2" hidden>Try signing in another way</button></p><p class="err" id="err" aria-live="polite"></p>
  <p class="muted small">Joining as an audience member? <a href="index.html#join">Go to the join page</a>.</p></main>`;
  const err = t => document.getElementById('err').textContent = t;
  document.getElementById('si').onclick = async () => {
    err('');
    try { await store.signIn(); route(); }
    catch (e) {
      if (e.code === 'auth/popup-closed-by-user') return err('Sign-in was closed before it finished. Try again.');
      if (e.code === 'auth/unauthorized-domain') return err('This web address is not on your Firebase Authorized domains list yet (see README).');
      err('The sign-in window didn’t work here. Try the other way below.'); if (store.signInRedirect) document.getElementById('si2').hidden = false;
    }
  };
  document.getElementById('si2').onclick = () => store.signInRedirect().catch(e => err(e.message || 'Sign-in failed.'));
}

(async () => {
  try { store = await getStore(); await store.ready(); }
  catch (e) { root.innerHTML = `<div class="page"><h1>Could not start</h1><p class="err">${esc(e.message || e)}</p><p>Check js/config.js and your connection.</p></div>`; return; }
  store.onUser(() => route());
  addEventListener('hashchange', route);
  route();
})();
