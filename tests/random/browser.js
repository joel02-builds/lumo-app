/**
 * Ein nachgestellter Browser für den Zufallstester: die echte App (src/main.jsx, einmal gebaut, echtes React) läuft
 * je Seitenaufruf in einer eigenen Instanz mit eigenem Modulzustand. Tabs teilen sich localStorage, IndexedDB und Cookies.
 * Die Zeit ist virtuell, der Server ist der echte (tests/random/server.js). Aller Zufall kommt aus `world.rand`.
 */
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { createDocument, createEventTarget, Element } from './dom.js';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const STUBS = {
  'virtual:pwa-register/react': 'export const useRegisterSW = () => ({ needRefresh: [false, () => {}], offlineReady: [false, () => {}], updateServiceWorker: () => {} });',
  'canvas-confetti': 'export default () => null;',
};
// Alles, was der App-Code als globalen Namen benutzt, kommt als Parameter. So bleibt jede Seite für sich.
const GLOBALS = ['window', 'self', 'globalThis', 'document', 'navigator', 'location', 'localStorage', 'sessionStorage', 'indexedDB', 'fetch', 'setTimeout',
  'clearTimeout', 'setInterval', 'clearInterval', 'setImmediate', 'MessageChannel', 'Date', 'Math', 'crypto', 'performance', 'BroadcastChannel', 'FileReader',
  'Blob', 'URL', 'console', 'alert', 'requestAnimationFrame', 'cancelAnimationFrame', 'ResizeObserver', 'speechSynthesis', 'process'];

/**
 * Baut die App einmal zu einem Skript. `root` erlaubt einen anderen Stand des Projekts (alte App-Version), `patch` baut
 * absichtlich Fehler ein: [[Datei, alter Text, neuer Text], …]. Damit prüft der Selbsttest, dass jede Regel anschlägt.
 */
export async function buildApp(root = ROOT, patch = []) {
  const open = new Set(patch);
  // Vite richtet sich beim Übersetzen auch nach NODE_ENV; der Server-Teil des Testers stellt es auf „test“.
  const env = process.env.NODE_ENV; process.env.NODE_ENV = 'production';
  const result = await build({
    configFile: false, envFile: false, root, logLevel: 'silent', mode: 'production', publicDir: false,
    define: { 'process.env.NODE_ENV': '"production"' },
    plugins: [{
      name: 'zufallstester', enforce: 'pre',
      resolveId: (id) => (STUBS[id] !== undefined ? `\0stub:${id}` : /\.css$/.test(id) ? '\0leer' : null),
      load: (id) => (id.startsWith('\0stub:') ? STUBS[id.slice(6)] : id === '\0leer' ? '' : null),
      transform(code, id) {
        let text = code;
        for (const change of patch) { const [file, from, to] = change; if (id.replaceAll('\\', '/').endsWith(file) && text.includes(from)) { text = text.replace(from, to); open.delete(change); } }
        return text === code ? null : { code: text, map: null };
      },
    }],
    build: { write: false, minify: false, modulePreload: false, rollupOptions: { input: `${root.replace(/[\\/]$/, '')}/src/main.jsx`, output: { format: 'iife', codeSplitting: false } } },
  });
  if (env === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = env;
  if (open.size) throw new Error(`Eingebauter Fehler passt nicht mehr zum Quelltext: ${[...open].map((c) => c.slice(0, 2).join(': ')).join(' | ')}`);
  const { output } = Array.isArray(result) ? result[0] : result;
  const { code } = output.find((o) => o.type === 'chunk');
  return new Function(...GLOBALS, code);
}

/** Wiederholbarer Zufall (mulberry32). */
export function prng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export const CONSENT = 'lumo_cookie_consent';
const ACTIVE_TAB = 'lumo_active_tab';
/** Daten des Nutzers: Die schreibt nur der Tab, der zuletzt übernommen hat. */
const USER_DATA = /^lumo_(project|project_rev|idb_behind|idb_unread|notes|note_.*|streak|sync_replace|sync_sent|import_pending|analysis)$/;
const isState = (path) => path.startsWith('/api/state');

/** `speech`: was `window` an Sprachausgabe und Spracheingabe hat; Vorgabe ist ein Browser, der vorlesen kann. */
const SPEECH = { speechSynthesis: { cancel() {}, speak() {}, getVoices: () => [] }, SpeechSynthesisUtterance: class { constructor(text) { this.text = text; } } };
export function createWorld({ app, server, startAt, speech = SPEECH }) {
  const world = {
    now: startAt, rand: prng(1), problems: [], requests: [],
    net: { mode: 'ok', idb: 'ok', local: 'ok' }, // ok | langsam | offline | 429 ; ok | lesefehler | haengt (antwortet nie) | traege (erst nach Sekunden) | gesperrt ; localStorage ok | voll | gesperrt
    tabs: [], store: new Map(), idb: new Map(), cookie: null, downloads: [], writes: 0, localFailed: false, locked: false, answers: {},
    localIsNewest: true, // falsch: localStorage war voll, und der neueste Stand steht seitdem nur in IndexedDB
    skew: 0, // so weit geht die Uhr des Geräts falsch (ms); die Zeit selbst vergeht richtig
    online: true, front: null, owner: null, // der Tab, den man sieht, und die Seite, die zuletzt „ich bin aktiv“ geschrieben hat
  };
  let timers = []; let nextTimer = 1; const io = new Set();
  const between = (a, b) => a + world.rand() * (b - a);
  const report = (rule, detail) => world.problems.push({ rule, detail });
  /** Ein Tab mit einer alten App-Version (`app`) kennt die Regel nicht. */
  const writing = (page, what) => { if (world.owner && world.owner !== page && !page.tab.app) report('zwei-schreiber', `${what} aus einem Tab, der abgelöst wurde`); };

  // ── Zeit ──────────────────────────────────────────────────────────────────────────────────────────────────────
  const later = (page, fn, ms = 0, every = null) => { const t = { id: nextTimer++, at: world.now + Math.max(0, Number(ms) || 0), page, fn, every }; timers.push(t); return t.id; };
  const settle = async () => {
    do { await new Promise((r) => setImmediate(r)); if (io.size) await Promise.race(io); } while (io.size);
    for (const tab of world.tabs) if (tab.wantsReload) { tab.wantsReload = false; tab.load(); await settle(); }
  };
  const due = (until) => { let best = null; for (const t of timers) if (t.at <= until && (!best || t.at < best.at || (t.at === best.at && t.id < best.id))) best = t; return best; };
  const fire = (t) => {
    if (t.every !== null) t.at = world.now + Math.max(1, t.every); else timers.splice(timers.indexOf(t), 1);
    if (t.page?.dead) { if (t.every !== null) timers.splice(timers.indexOf(t), 1); return; }
    try { t.fn(); } catch (err) { if (t.page) t.page.window.reportError(err); else throw err; }
  };
  /** Zeit vergehen lassen; alle Zeitgeber laufen in der richtigen Reihenfolge. */
  world.advance = async (ms) => {
    const until = world.now + ms;
    await settle();
    for (let t = due(until); t; t = due(until)) { world.now = Math.max(world.now, t.at); fire(t); await settle(); }
    world.now = until;
  };
  /** Gerät im Ruhezustand: Die Zeit springt, fällige Zeitgeber laufen danach je einmal. */
  world.sleep = async (ms) => { await settle(); world.now += ms; await world.advance(0); };
  const VirtualDate = class extends Date {
    constructor(...a) { if (a.length) super(...a); else super(world.now + world.skew); }
    static now() { return Math.floor(world.now + world.skew); }
  };

  /**
   * Die Seite mit dem neuesten Stand geht zu oder wird abgelöst, und er steht nirgends: Er ist weg. Verhindern kann das keine App, solange
   * wirklich keiner der beiden Speicher geht (jetzt oder bei ihrem letzten Versuch, genau diesen Stand zu sichern). Geht einer wieder und hat
   * sie es seither nicht noch einmal versucht (alle 5 s, dazu 4 s Wartezeit auf eine hängende IndexedDB), ist es ihr Fehler.
   * Auch nicht, wenn IndexedDB noch mit Früherem beschäftigt ist: Sie hat ihr genau diesen Stand schon gegeben, oder der Stand dieser Seite
   * ist dort noch nicht einmal gelesen (vorher darf sie nicht schreiben). Hat sie von sich aus gewartet, ist es ihr Fehler.
   */
  const lose = (page) => {
    const works = world.net.local === 'ok' || ['ok', 'traege'].includes(world.net.idb);
    const isBusy = Boolean(page?.unsaved) && [...(page.asked ?? [])].some((asked) => (asked.until ?? Infinity) > world.now && (asked.at >= page.unsaved.at || !page.idbRead));
    if (page?.unsaved && (!works || isBusy || world.now - page.unsaved.failedAt < 12000)) world.locked = true;
  };
  const failed = (page) => { if (page.unsaved) page.unsaved.failedAt = world.now; };
  /** Steht dieser Stand in IndexedDB? saveProjectAsync hängt dort nur Merker an. */
  const holds = (stored, text) => Boolean(stored && text) && stored.startsWith(text.slice(0, -1));

  // ── Gemeinsamer Speicher ──────────────────────────────────────────────────────────────────────────────────────
  const storageFor = (page, map, shared) => {
    const tell = (key, oldValue, newValue) => {
      if (!shared || oldValue === newValue) return;
      for (const tab of world.tabs) if (tab.page && tab.page !== page && !tab.page.dead) { const to = tab.page; later(to, () => to.window.dispatchEvent({ type: 'storage', key, oldValue, newValue, bubbles: false }), 1); }
    };
    const api = {
      getItem: (k) => map.get(String(k)) ?? null,
      setItem: (k, v) => {
        if (page.dead) return;
        const full = shared && world.net.local === 'voll' && String(v).length > 800;
        // Die Sicherung nach IndexedDB versucht es am Ende auch hier noch einmal, manchmal mit einem Stand, der inzwischen überholt ist.
        const isOld = (page.texts ??= new Set()).has(String(v)) && page.mine !== String(v);
        if (k === 'lumo_project' && !isOld && !(full && map.get(k) === String(v))) { // steht er schon genau so dort, schadet der zweite Versuch nicht
          const text = String(v); const isSaved = !full || page.joined === text || holds(world.idb.get('lumo_v2'), text); page.mine = text; page.texts.add(text);
          world.localIsNewest = !full; if (isSaved || page.unsaved?.text !== text) page.unsaved = isSaved ? null : { text, since: page.unsaved?.since ?? world.now, at: world.now };
        }
        if (full) throw Object.assign(new Error('Speicher voll'), { name: 'QuotaExceededError' });
        if (k === 'lumo_project') world.writes += 1;
        if (shared && k === ACTIVE_TAB) { if (world.owner !== page) lose(world.owner); world.owner = page; } else if (shared && USER_DATA.test(k)) writing(page, k);
        const old = map.get(String(k)) ?? null; map.set(String(k), String(v)); tell(String(k), old, String(v));
      },
      removeItem: (k) => {
        if (page.dead || !map.has(String(k))) return;
        if (shared && k === ACTIVE_TAB) world.owner = null; else if (shared && USER_DATA.test(k)) writing(page, `${k} (entfernt)`);
        const old = map.get(String(k)); map.delete(String(k)); tell(String(k), old, null);
      },
      clear: () => { for (const k of [...map.keys()]) api.removeItem(k); }, key: (i) => [...map.keys()][i] ?? null,
    };
    const locked = () => { if (shared && world.net.local === 'gesperrt') throw Object.assign(new Error('Speicher gesperrt'), { name: 'SecurityError' }); };
    return new Proxy(api, {
      get: (o, k) => (locked(), k === 'length' ? map.size : k in o ? o[k] : typeof k === 'string' ? map.get(k) : undefined),
      ownKeys: () => (locked(), [...map.keys()]), getOwnPropertyDescriptor: (o, k) => (map.has(k) ? { enumerable: true, configurable: true, value: map.get(k) } : undefined),
    });
  };
  let idbReady = 0; // Auch eine träge Datenbank antwortet in der Reihenfolge der Anfragen, und was sie noch vor sich hat, geht Neuem vor
  const idbDelay = () => { const slow = world.net.idb === 'traege'; idbReady = Math.max(idbReady, world.now + between(slow ? 600 : 1, slow ? 1800 : 6)); return idbReady - world.now; };
  const idbFor = (page) => {
    // Ein schon abgeschicktes Schreiben kann das Schließen der Seite überleben oder nicht.
    const request = (work, { write = false } = {}) => {
      const req = {}; const asked = { at: world.now }; (page.asked ??= new Set()).add(asked);
      // Auf eine Anfrage, die nie beantwortet wird, wartet die App 4 s. Dass IndexedDB inzwischen wieder geht, kann sie so lange nicht wissen.
      if (world.net.idb === 'haengt') { failed(page); asked.until = world.now + 4000; return req; } const survives = write && world.rand() < 0.5;
      later(null, () => {
        page.asked.delete(asked);
        if (page.dead && !survives) return;
        let ok = true; let result;
        try { result = work(); } catch (error) { ok = false; req.error = error; }
        if (page.dead) return;
        req.result = result;
        try { (ok ? req.onsuccess : req.onerror)?.({ target: req }); } catch (err) { page.window.reportError(err); }
      }, idbDelay());
      return req;
    };
    const store = {
      get: (k) => request(() => { if (world.net.idb === 'lesefehler') { failed(page); throw new Error('IDB: UnknownError'); } page.idbRead = true; const v = world.idb.get(k); return v === undefined ? undefined : JSON.parse(v); }),
      put: (v, k) => {
        writing(page, 'IndexedDB'); const text = JSON.stringify(v); const { unsaved } = page;
        return request(() => {
          world.idb.set(k, text); if (k !== 'lumo_v2' || !page.unsaved) return;
          // Waren die beiden Hälften des Geräts verschieden, legt die App sie hier zusammen ab. Ob dabei etwas fehlt, zeigt der Vergleich am Ende.
          if (v._newerThanLs && page.unsaved === unsaved) page.joined = unsaved.text;
          if (page.joined === page.unsaved.text || holds(text, page.unsaved.text)) page.unsaved = null;
        }, { write: true });
      },
      delete: (k) => { writing(page, 'IndexedDB (löschen)'); return request(() => { world.idb.delete(k); }, { write: true }); },
    };
    const db = { objectStoreNames: { contains: () => true }, createObjectStore() {}, close() {}, transaction: () => ({ objectStore: () => store }) };
    return { open: () => request(() => { if (world.net.idb === 'gesperrt') { failed(page); throw new Error('IDB: SecurityError'); } return db; }), deleteDatabase: () => request(() => { world.idb.clear(); }, { write: true }) };
  };

  // ── Netz: Der Weg hin und zurück dauert getrennt, damit sich Anfragen überholen können ───────────────────────────
  const send = async (page, path, options, record) => {
    const headers = { 'Content-Type': 'application/json', ...(world.cookie ? { cookie: world.cookie } : {}) };
    record.sent = true; const users = server.users();
    const work = server.request(path, { method: options.method || 'GET', headers, body: options.body });
    io.add(work);
    try {
      const { status, text, cookie, gives, lost } = await work;
      // Nutzer und Cookie entstehen nur beim Abgleich, und nur mit Einwilligung; nie beim Löschen und nie bei einer KI-Anfrage.
      if ((gives || server.users() > users) && !(record.consent && isState(path))) report('ohne-einwilligung', `${record.method} ${path}: Der Server hat einen Nutzer angelegt oder ein Cookie gesetzt`);
      record.call = server.ai.calls; // Anfragen laufen nacheinander: Das ist die Nummer ihres KI-Aufrufs
      if (isState(path)) world.answers[status] = (world.answers[status] ?? 0) + 1;
      if (cookie !== undefined) world.cookie = cookie;
      return { status, text, lost };
    } finally { io.delete(work); }
  };
  /**
   * Flugmodus, Funkloch oder Netzwechsel, wie der Browser es meldet (navigator.onLine und Ereignis). Was zu einer Analyse gerade unterwegs ist,
   * reißt ab: Die Anfrage kann beim Server sein, ihre Antwort kommt nie an. Das bloße net.mode 'offline' ist das Netz, das nur so tut.
   */
  const cutOff = new Set();
  world.setOnline = (on) => {
    if (world.online === on) return;
    world.online = on; world.net.mode = on ? 'ok' : 'offline';
    if (!on) for (const lose of [...cutOff]) later(null, lose, 5);
    for (const { page } of world.tabs) if (page && !page.dead) { page.window.navigator.onLine = on; page.window.dispatchEvent({ type: on ? 'online' : 'offline', bubbles: false }); }
  };
  const fetchFor = (page) => (url, options = {}) => new Promise((resolve, reject) => {
    const path = String(url); const { mode } = world.net; const state = isState(path);
    const record = { path, method: options.method || 'GET', at: world.now, session: page.session && { ...page.session }, consent: world.store.get(CONSENT) === 'accepted', ...(path === '/api/analyze' ? { body: options.body } : {}) };
    world.requests.push(record);
    // Ohne Einwilligung geht nur eines hinaus: „Serverdaten löschen“, je Bestätigung genau einmal. Das überträgt nichts, und nach „Daten
    // auf diesem Gerät löschen“ kann auf dem Server noch etwas liegen.
    const asked = record.method === 'DELETE' && page.deletesAsked > 0; if (asked) page.deletesAsked -= 1;
    if (state && !asked && !record.consent) report('ohne-einwilligung', `${record.method} ${path}`);
    if (state && record.method !== 'GET') writing(page, `${record.method} ${path}`);
    const slow = mode === 'langsam';
    const there = state ? between(slow ? 200 : 20, slow ? 6000 : 200) : between(100, 500) + (path === '/api/analyze' ? world.net.upload ?? 0 : 0); // upload: so lange dauert das Hochladen (big-pdf.test.js)
    const quick = path.startsWith('/api/analy'); // Aufträge beantwortet der Server sofort, die KI arbeitet danach weiter (ai.hold)
    const back = state ? between(slow ? 200 : 20, slow ? 6000 : 200) : between(quick ? 50 : 500, slow ? 20000 : quick ? 600 : 6000);
    const survives = world.rand() < 0.5; // abgeschickt, obwohl die Seite inzwischen zu ist
    let over = false;
    const done = (fn, value) => { cutOff.delete(cut); if (!over) { over = true; if (!page.dead) fn(value); } };
    const cut = () => done(reject, new TypeError('Failed to fetch')); if (quick) cutOff.add(cut);
    options.signal?.addEventListener('abort', () => done(reject, Object.assign(new Error('aborted'), { name: 'AbortError' })));
    const answer = ({ status, text }) => done(resolve, { ok: status >= 200 && status < 300, status, headers: { get: () => null }, text: async () => text, json: async () => JSON.parse(text) });
    later(null, async () => {
      if ((page.dead && !survives) || (over && !state)) return;
      if (world.net.mode === 'offline') { later(null, () => done(reject, new TypeError('Failed to fetch')), 5); return; }
      if (state && world.net.mode === '429') { world.answers[429] = (world.answers[429] ?? 0) + 1; later(null, () => answer({ status: 429, text: JSON.stringify({ error: 'Kurz warten.', retryAfter: 60 }) }), back); return; }
      const reply = await send(page, path, options, record);
      if (reply.lost) return; // die Antwort kommt nie an (nur in Tests, die den Server selbst nachstellen)
      later(null, () => answer(reply), back);
    }, there);
  });

  // ── Seite und Tab ─────────────────────────────────────────────────────────────────────────────────────────────
  const channels = new Set();
  function loadPage(tab) {
    const page = { tab, dead: false, deletesAsked: 0 }; // deletesAsked: so oft „Serverdaten wirklich löschen?“ bestätigt, ohne dass die Anfrage schon hinausging
    const session = tab.session;
    const base = {
      navigator: { onLine: world.online, userAgent: 'Zufallstester', platform: 'Win32', maxTouchPoints: 0, language: 'de', storage: { persist: async () => true, persisted: async () => true, estimate: async () => ({ usage: 0, quota: 1e9 }) } },
      location: { href: 'http://localhost/', origin: 'http://localhost', hostname: 'localhost', pathname: '/', search: '', hash: '', reload: () => { tab.wantsReload = true; } },
      localStorage: storageFor(page, world.store, true), sessionStorage: storageFor(page, session, false), indexedDB: idbFor(page), fetch: fetchFor(page),
      setTimeout: (fn, ms, ...a) => later(page, () => fn(...a), ms), clearTimeout: (id) => { timers = timers.filter((t) => t.id !== id); },
      setInterval: (fn, ms, ...a) => later(page, () => fn(...a), ms, ms), clearInterval: (id) => { timers = timers.filter((t) => t.id !== id); },
      setImmediate: undefined, MessageChannel: undefined, Date: VirtualDate, performance: { now: () => world.now - page.born }, process: undefined,
      Math: Object.create(Math, { random: { value: () => world.rand() } }),
      crypto: { randomUUID: () => 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(world.rand() * 16).toString(16)), getRandomValues: (a) => a.map((_, i) => { a[i] = Math.floor(world.rand() * 256); return a[i]; }) },
      BroadcastChannel: class { constructor(name) { Object.assign(this, { name, page, onmessage: null }); this.listeners = []; channels.add(this); }
        postMessage(data) { for (const c of channels) if (c !== this && c.name === this.name && !c.page.dead) later(c.page, () => { const e = { data }; c.onmessage?.(e); c.listeners.forEach((l) => l(e)); }, 1); }
        addEventListener(_, fn) { this.listeners.push(fn); } removeEventListener(_, fn) { this.listeners = this.listeners.filter((l) => l !== fn); } close() { channels.delete(this); } },
      FileReader: class { read(result) { later(page, () => { this.result = result; this.onload?.({ target: this }); }, 2); } readAsText(file) { this.read(file.text); }
        readAsDataURL(file) { this.read(`data:${file.type};base64,${Buffer.from(file.bytes).toString('base64')}`); } },
      Blob: class { constructor(parts) { this.text = parts.join(''); } },
      URL: { createObjectURL: (blob) => { world.downloads.push(blob.text); return 'blob:x'; }, revokeObjectURL() {} },
      console: { log() {}, info() {}, debug() {}, warn() {}, error: (...a) => { page.errors.push(a.map(String).join(' ')); } },
      alert() {}, requestAnimationFrame: (fn) => later(page, () => fn(world.now), 16), cancelAnimationFrame: (id) => { timers = timers.filter((t) => t.id !== id); },
      ResizeObserver: undefined, ...speech,
      matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }), open() {}, scrollTo() {}, innerHeight: 800, innerWidth: 375,
      HTMLIFrameElement: class {}, HTMLElement: Element, getSelection: () => null, parentNode: undefined,
    };
    page.errors = []; page.born = world.now;
    const window = createEventTarget(base);
    window.window = window.self = window.globalThis = window;
    window.document = createDocument(window);
    window.reportError = (err) => { page.errors.push(String(err?.stack || err)); report('absturz', String(err?.message || err)); window.onerror?.(String(err?.message), '', 0, 0, err); };
    page.window = window; page.document = window.document;
    if (world.front !== tab) { page.document.visibilityState = 'hidden'; page.document.hidden = true; }
    tab.page = page;
    try { (tab.app ?? app)(...GLOBALS.map((name) => window[name])); } catch (err) { window.reportError(err); }
    return page;
  }

  /** Nur ein Tab ist zu sehen, alle anderen liegen verborgen dahinter. */
  const bringToFront = (tab) => {
    world.front = tab;
    for (const { page } of world.tabs) {
      if (!page || page.dead) continue;
      const state = page.tab === tab ? 'visible' : 'hidden'; if (page.document.visibilityState === state) continue;
      page.document.visibilityState = state; page.document.hidden = state === 'hidden'; page.document.dispatchEvent({ type: 'visibilitychange' });
    }
  };
  /** Neuer Tab. `hinten`: im Hintergrund geöffnet, man bleibt, wo man ist. `app`: eine ältere App-Version. */
  world.openTab = ({ hinten = false, ...options } = {}) => {
    const tab = { id: world.tabs.length + 1, session: new Map(), page: null, wantsReload: false, ...options };
    tab.load = ({ crash = false } = {}) => { tab.unload({ crash }); loadPage(tab); };
    tab.unload = ({ crash = false } = {}) => {
      const { page } = tab;
      if (!page || page.dead) return;
      if (!crash) { page.document.visibilityState = 'hidden'; page.document.dispatchEvent({ type: 'visibilitychange' }); page.window.dispatchEvent({ type: 'pagehide', persisted: false, bubbles: false }); }
      lose(page); page.dead = true; timers = timers.filter((t) => t.page !== page);
    };
    tab.close = (o) => { tab.unload(o); world.tabs.splice(world.tabs.indexOf(tab), 1); };
    /** Tab in den Vordergrund holen. */
    tab.focus = () => { bringToFront(tab); tab.page.window.dispatchEvent({ type: 'focus', bubbles: false }); };
    world.tabs.push(tab); if (!hinten) bringToFront(tab); tab.load();
    return tab;
  };
  /** Der neueste gespeicherte Stand auf dem Gerät. War localStorage beim letzten Speichern voll, steht er nur in IndexedDB. */
  world.local = () => { try { return JSON.parse((world.localIsNewest ? null : world.idb.get('lumo_v2')) ?? world.store.get('lumo_project') ?? 'null'); } catch { return null; } };
  world.settle = settle;
  world.destroy = () => { world.tabs.forEach((t) => { if (t.page) t.page.dead = true; }); world.tabs = []; timers = []; channels.clear(); };
  return world;
}

/** Eine Datei, wie der Browser sie aus der Auswahl gibt. `content`: Text (UTF-8) oder Bytes. */
export function fileOf(name, content, type = /\.pdf$/i.test(name) ? 'application/pdf' : 'text/plain') {
  const bytes = Uint8Array.from(typeof content === 'string' ? Buffer.from(content) : content);
  return { name, type, size: bytes.length, bytes, text: Buffer.from(bytes).toString('utf8'), arrayBuffer: async () => bytes.buffer };
}

// ── Bedienen wie ein Mensch: sichtbare Knöpfe und Felder ────────────────────────────────────────────────────────────
const matches = (label, want) => (want instanceof RegExp ? want.test(label) : label === want);
export function screenOf(tab) {
  const body = () => tab.page.document.body; // nach dem Neuladen ist es ein neues Dokument
  const buttons = () => body().shown((e) => e.localName === 'button' || e.attrs.role === 'button');
  // Ohne Layout bekommt jeder Knopf eine eigene Stelle, sonst hielte der Doppeltipp-Schutz jeden Tipp für den zweiten.
  const spot = (el) => ({ clientX: 100, clientY: 50 * (buttons().indexOf(el) + 1) });
  const press = (el, at = {}) => { tab.page.document.activeElement = el; el.dispatchEvent({ type: 'click', button: 0, detail: 1, ...spot(el), timeStamp: tab.page.window.performance.now(), ...at }); };
  const find = (want) => buttons().filter((b) => matches(b.label, want) && !b.disabled);
  return {
    text: () => body().shownText.replace(/\s+/g, ' '),
    buttons, press, find, spot,
    has: (want) => find(want).length > 0,
    /** Zweiter Tipp eines Doppeltipps: derselbe Knopf, sonst der, der jetzt an seiner Stelle liegt. */
    pressAt(label, at) { const b = find(label).at(-1) ?? buttons()[Math.round(at.clientY / 50) - 1]; if (b && !b.disabled) press(b, at); },
    fields: () => body().shown((e) => (e.localName === 'textarea' || e.localName === 'input') && !e.disabled),
    type(field, value) { if (!field) return false; field.value = value; field.dispatchEvent({ type: 'input' }); return true; },
    change(field, extra) { Object.assign(field, extra); field.dispatchEvent({ type: 'change' }); },
  };
}
