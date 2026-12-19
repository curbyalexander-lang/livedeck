// Data layer. The rest of the app only talks to the object returned by getStore(),
// so it works the same whether it's backed by Firebase or by this browser (local mode).
import { FIREBASE_CONFIG as CFG } from './config.js?v=2.3';

const FIREBASE_VERSION = '10.12.2';
const configured = !!(CFG && CFG.apiKey && !/^PASTE/.test(CFG.apiKey) && CFG.projectId);
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const makeCode = () => Array.from({ length: 5 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');
const clean = o => JSON.parse(JSON.stringify(o)); // drops undefined, which Firestore rejects

export async function getStore() { return configured ? firebaseStore() : localStore(); }

async function firebaseStore() {
  const B = `https://www.gstatic.com/firebasejs/${FIREBASE_VERSION}/`;
  const [{ initializeApp }, A, F, S] = await Promise.all(['app', 'auth', 'firestore', 'storage'].map(m => import(`${B}firebase-${m}.js`)));
  const app = initializeApp(CFG), auth = A.getAuth(app), db = F.getFirestore(app);
  let storage = null; try { if (CFG.storageBucket) storage = S.getStorage(app); } catch (e) { }
  A.getRedirectResult(auth).catch(() => { }); // finishes a redirect sign-in, if one was started
  let user = null; const subs = new Set();
  const ready = new Promise(res => { let first = true; A.onAuthStateChanged(auth, u => { user = u; if (first) { first = false; res(u); } else subs.forEach(f => f(u)); }); });
  const withId = d => ({ ...d.data(), id: d.id });
  return {
    mode: 'firebase',
    ready: () => ready, user: () => user,
    onUser(f) { subs.add(f); return () => subs.delete(f); },
    isPresenter: () => !!(user && !user.isAnonymous),
    label: () => user ? (user.email || user.displayName || 'Signed in') : '',
    signIn: () => A.signInWithPopup(auth, new A.GoogleAuthProvider()),
    signInRedirect: () => A.signInWithRedirect(auth, new A.GoogleAuthProvider()), // fallback when pop-ups don't work
    signOut: () => A.signOut(auth),
    async audienceId() { if (!user) user = (await A.signInAnonymously(auth)).user; return user.uid; },
    async listDecks() { const s = await F.getDocs(F.query(F.collection(db, 'decks'), F.where('owner', '==', user.uid))); return s.docs.map(withId); },
    async getDeck(id) { const d = await F.getDoc(F.doc(db, 'decks', id)); return d.exists() ? withId(d) : null; },
    async createDeck(deck) { const ref = F.doc(F.collection(db, 'decks')); await F.setDoc(ref, clean({ ...deck, id: undefined, owner: user.uid, updatedAt: Date.now() })); return ref.id; },
    async saveDeck(deck) { const { id, ...rest } = deck; await F.setDoc(F.doc(db, 'decks', id), clean({ ...rest, owner: user.uid, updatedAt: Date.now() })); },
    deleteDeck: id => F.deleteDoc(F.doc(db, 'decks', id)),
    // Moving a deck to a folder changes only its folder, not its 'edited' time.
    setDeckFolder: (id, folder) => F.updateDoc(F.doc(db, 'decks', id), { folder }),
    async getSession(code) { const d = await F.getDoc(F.doc(db, 'sessions', code)); return d.exists() ? d.data() : null; },
    async createSession(data) {
      for (let t = 0; t < 8; t++) {
        const code = makeCode(), ref = F.doc(db, 'sessions', code);
        if ((await F.getDoc(ref)).exists()) continue;
        await F.setDoc(ref, clean({ ...data, owner: user.uid, createdAt: Date.now() })); return code;
      }
      throw new Error('Could not find a free session code. Try again.');
    },
    updateSession: (code, patch) => F.updateDoc(F.doc(db, 'sessions', code), clean(patch)),
    watchSession: (code, cb) => F.onSnapshot(F.doc(db, 'sessions', code), d => cb(d.exists() ? d.data() : null), () => cb(null)),
    setResponse: (code, uid, r) => F.setDoc(F.doc(db, 'sessions', code, 'responses', uid), clean({ r, updatedAt: Date.now() })),
    // Past sessions of a deck, and their answers (for exporting results)
    async listSessions(deckId) { const q = await F.getDocs(F.query(F.collection(db, 'sessions'), F.where('owner', '==', user.uid), F.where('deckId', '==', deckId))); return q.docs.map(d => ({ code: d.id, createdAt: d.data().createdAt || 0, open: !!d.data().open, live: d.data().live || {} })); },
    async getResponses(code) { const q = await F.getDocs(F.collection(db, 'sessions', code, 'responses')); return q.docs.map(d => ({ uid: d.id, ...d.data() })); },
    // Presenter-only shared state for a session (drawings, timer, remote heartbeat). Phones never read it.
    setStage: (code, patch) => F.setDoc(F.doc(db, 'sessions', code, 'stage', 'main'), clean(patch), { merge: true }),
    watchStage: (code, cb) => F.onSnapshot(F.doc(db, 'sessions', code, 'stage', 'main'), d => cb(d.exists() ? d.data() : {}), () => { }),
    // Questions and links sent by the audience (anyone in the session can send; only the presenter reads)
    addQuestion: (code, q) => F.addDoc(F.collection(db, 'sessions', code, 'questions'), clean(q)),
    watchQuestions: (code, cb) => F.onSnapshot(F.collection(db, 'sessions', code, 'questions'), s => cb(s.docs.map(d => ({ ...d.data(), id: d.id }))), () => { }),
    updateQuestion: (code, id, patch) => F.updateDoc(F.doc(db, 'sessions', code, 'questions', id), clean(patch)),
    deleteQuestion: (code, id) => F.deleteDoc(F.doc(db, 'sessions', code, 'questions', id)),
    // What the audience may see after the fact: your drawings and revealed results (no names, no ids).
    setPublic: (code, patch) => F.setDoc(F.doc(db, 'sessions', code, 'public', 'main'), clean(patch), { merge: true }),
    watchPublic: (code, cb) => F.onSnapshot(F.doc(db, 'sessions', code, 'public', 'main'), d => cb(d.exists() ? d.data() : {}), () => cb({})),
    watchResponses: (code, cb) => F.onSnapshot(F.collection(db, 'sessions', code, 'responses'), s => cb(s.docs.map(d => ({ uid: d.id, ...d.data() }))), () => { }),
    // Your libraries of saved themes and custom widgets (kind = 'themes' or 'widgets')
    async listItems(kind) { const s = await F.getDocs(F.query(F.collection(db, kind), F.where('owner', '==', user.uid))); return s.docs.map(withId); },
    async saveItem(kind, item) {
      const ref = item.id ? F.doc(db, kind, item.id) : F.doc(F.collection(db, kind));
      const { id, ...rest } = item; await F.setDoc(ref, clean({ ...rest, owner: user.uid, updatedAt: Date.now() })); return ref.id;
    },
    deleteItem: (kind, id) => F.deleteDoc(F.doc(db, kind, id)),
    canUpload: !!storage,
    async upload(file) {
      const r = S.ref(storage, `media/${user.uid}/${Date.now()}-${file.name.replace(/[^\w.-]/g, '_')}`);
      await S.uploadBytes(r, file, { contentType: file.type }); return S.getDownloadURL(r);
    }
  };
}

function localStore() {
  const K = 'livedeck:';
  const get = k => { try { return JSON.parse(localStorage.getItem(K + k)); } catch (e) { return null; } };
  const subs = new Map();
  const emit = k => (subs.get(k) || []).forEach(f => f());
  const set = (k, v) => { try { localStorage.setItem(K + k, JSON.stringify(v)); } catch (e) { throw new Error('This browser is out of local storage space (large uploaded images use a lot). Connect Firebase or use image links.'); } emit(k); };
  const watch = (k, f) => { if (!subs.has(k)) subs.set(k, new Set()); subs.get(k).add(f); f(); return () => subs.get(k).delete(f); };
  addEventListener('storage', e => { if (e.key && e.key.startsWith(K)) emit(e.key.slice(K.length)); });
  let aud = null; try { aud = sessionStorage.getItem(K + 'aud'); } catch (e) { }
  if (!aud) { aud = 'a' + Math.random().toString(36).slice(2, 10); try { sessionStorage.setItem(K + 'aud', aud); } catch (e) { } }
  const user = { uid: 'local' };
  return {
    mode: 'local',
    ready: async () => user, user: () => user, onUser: () => () => { },
    isPresenter: () => true, label: () => 'Local mode', signIn: async () => { }, signOut: async () => { },
    audienceId: async () => aud,
    listDecks: async () => Object.values(get('decks') || {}),
    getDeck: async id => (get('decks') || {})[id] || null,
    async createDeck(deck) { const id = 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); const all = get('decks') || {}; all[id] = clean({ ...deck, id, owner: 'local', updatedAt: Date.now() }); set('decks', all); return id; },
    async saveDeck(deck) { const all = get('decks') || {}; all[deck.id] = clean({ ...deck, updatedAt: Date.now() }); set('decks', all); },
    async deleteDeck(id) { const all = get('decks') || {}; delete all[id]; set('decks', all); },
    async setDeckFolder(id, folder) { const all = get('decks') || {}; if (all[id]) { all[id].folder = folder; set('decks', all); } },
    getSession: async code => get('s:' + code),
    async createSession(data) { let code; do code = makeCode(); while (get('s:' + code)); set('s:' + code, clean({ ...data, owner: 'local', createdAt: Date.now() })); set('r:' + code, {}); return code; },
    async updateSession(code, patch) { const s = get('s:' + code); if (s) set('s:' + code, clean({ ...s, ...patch })); },
    watchSession: (code, cb) => watch('s:' + code, () => cb(get('s:' + code))),
    async setResponse(code, uid, r) { const all = get('r:' + code) || {}; all[uid] = clean({ r, updatedAt: Date.now() }); set('r:' + code, all); },
    async listSessions(deckId) {
      const out = [];
      for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (!k || !k.startsWith(K + 's:')) continue; const v = get(k.slice(K.length)); if (v && v.deckId === deckId) out.push({ code: k.slice(K.length + 2), createdAt: v.createdAt || 0, open: !!v.open, live: v.live || {} }); }
      return out;
    },
    getResponses: async code => Object.entries(get('r:' + code) || {}).map(([uid, v]) => ({ uid, ...v })),
    async setStage(code, patch) { // merges one level deep, like Firestore's merge
      const cur = get('st:' + code) || {};
      for (const [k, v] of Object.entries(clean(patch))) cur[k] = v && typeof v === 'object' && !Array.isArray(v) && cur[k] && typeof cur[k] === 'object' ? { ...cur[k], ...v } : v;
      set('st:' + code, cur);
    },
    watchStage: (code, cb) => watch('st:' + code, () => cb(get('st:' + code) || {})),
    async addQuestion(code, q) { const all = get('q:' + code) || {}; const id = 'q' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5); all[id] = clean(q); set('q:' + code, all); return id; },
    watchQuestions: (code, cb) => watch('q:' + code, () => cb(Object.entries(get('q:' + code) || {}).map(([id, v]) => ({ ...v, id })))),
    async updateQuestion(code, id, patch) { const all = get('q:' + code) || {}; if (all[id]) { all[id] = { ...all[id], ...clean(patch) }; set('q:' + code, all); } },
    async deleteQuestion(code, id) { const all = get('q:' + code) || {}; delete all[id]; set('q:' + code, all); },
    async setPublic(code, patch) {
      const cur = get('pub:' + code) || {};
      for (const [k, v] of Object.entries(clean(patch))) cur[k] = v && typeof v === 'object' && !Array.isArray(v) && cur[k] && typeof cur[k] === 'object' ? { ...cur[k], ...v } : v;
      set('pub:' + code, cur);
    },
    watchPublic: (code, cb) => watch('pub:' + code, () => cb(get('pub:' + code) || {})),
    watchResponses: (code, cb) => watch('r:' + code, () => cb(Object.entries(get('r:' + code) || {}).map(([uid, v]) => ({ uid, ...v })))),
    listItems: async kind => Object.values(get('lib:' + kind) || {}),
    async saveItem(kind, item) { const all = get('lib:' + kind) || {}; const id = item.id || 'i' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); all[id] = clean({ ...item, id, owner: 'local', updatedAt: Date.now() }); set('lib:' + kind, all); return id; },
    async deleteItem(kind, id) { const all = get('lib:' + kind) || {}; delete all[id]; set('lib:' + kind, all); },
    canUpload: true,
    upload: file => new Promise((res, rej) => {
      if (file.size > 1.5e6) return rej(new Error('In local mode, uploads must be under 1.5 MB. Paste a link instead, or connect Firebase.'));
      const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = () => rej(fr.error); fr.readAsDataURL(file);
    })
  };
}
