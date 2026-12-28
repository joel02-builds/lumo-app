/**
 * Doppeltippen in der Sitzung (Dez 2026). Zwei Ursachen, beide im Browser gemessen:
 *   DT-01…04  Dieselbe Karte wird zweimal verlassen: eine Karte übersprungen, auf der vorletzten eine leere Karte und
 *             dann ein Absturz (Bewertungen der Runde weg). Dazu: ein ungültiger Kartenindex beendet die Runde ruhig.
 *   DT-05…07  Der zweite Tipp trifft den Knopf des nächsten Bildschirms (utils/doubleTap.js, Listener in App.jsx).
 *   DT-08     200 Zufallsläufe: Doppelt getippt ergibt byte-gleich dasselbe wie einmal getippt.
 * Echte Ansichten, echte App.jsx, echter Reducer; KI und Dokument sind nachgestellt.
 */
import { describe, it, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const NAMES = ['window', 'document', 'navigator', 'localStorage', 'fetch', 'setTimeout'];
const saved = {}; const open = [];
const realTimeout = globalThis.setTimeout;
let vite, App, CardLearningPhase, SessionScreen, FlashcardScreen, appReducer, initialState, findRateTarget, calculateNextReview, mount, elements, textOf, store, clicks;
const set = (name, value) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });

before(async () => {
  for (const n of NAMES) saved[n] = Object.getOwnPropertyDescriptor(globalThis, n);
  const target = { addEventListener() {}, removeEventListener() {} };
  set('window', { ...target, innerHeight: 800, matchMedia: () => ({ matches: false, ...target }), location: { reload() {} } });
  set('document', {
    visibilityState: 'visible', documentElement: { style: { setProperty() {} }, setAttribute() {}, removeAttribute() {} },
    addEventListener(type, fn) { if (type === 'click') clicks.add(fn); }, removeEventListener(type, fn) { clicks.delete(fn); },
  });
  set('navigator', { onLine: true, userAgent: 'test' });
  set('localStorage', { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k), key: (i) => [...store.keys()][i] ?? null, get length() { return store.size; } });
  set('fetch', async (url) => new Response(JSON.stringify({ data: String(url).endsWith('/evaluate-card-answer') ? { isGood: true, feedback: 'Kern erklärt.', misconception: '', unknownTerms: [] } : {} }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
  // Übergänge zwischen Karten (300 ms) kürzen; beide Tipps eines Doppeltipps liegen im Test davor.
  set('setTimeout', (fn, ms, ...rest) => (ms === 300 || ms === 600 ? setImmediate(fn) : realTimeout(fn, ms, ...rest)));
  const hooks = fileURLToPath(new URL('./helpers/hooksApp.js', import.meta.url));
  store = new Map(); clicks = new Set();
  vite = await createServer({
    configFile: false, root, logLevel: 'silent', appType: 'custom',
    server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] },
    resolve: { alias: [{ find: /^react$/, replacement: hooks }, { find: 'virtual:pwa-register/react', replacement: hooks }] },
  });
  const load = (path) => vite.ssrLoadModule(path);
  ({ mount, elements, textOf } = await load('/tests/helpers/hooksStateful.js'));
  ({ default: App } = await load('/src/App.jsx'));
  ({ default: CardLearningPhase } = await load('/src/screens/session/CardLearningPhase.jsx'));
  ({ default: SessionScreen } = await load('/src/screens/session/SessionScreen.jsx'));
  ({ default: FlashcardScreen } = await load('/src/screens/FlashcardScreen.jsx'));
  ({ appReducer, initialState } = await load('/src/state/appReducer.js'));
  ({ findRateTarget } = await load('/src/utils/rateTarget.js'));
  ({ calculateNextReview } = await load('/src/utils/fsrs.js'));
});
after(async () => {
  await vite.close();
  for (const n of NAMES) { if (saved[n]) Object.defineProperty(globalThis, n, saved[n]); else delete globalThis[n]; }
});
beforeEach(() => { store = new Map([['lumo_cookie_consent', 'declined']]); clicks = new Set(); });
afterEach(() => { open.splice(0).forEach((v) => v.unmount()); });
const settle = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r)); };
const show = (Component, props) => { const v = mount(Component, props); open.push(v); return v; };

const learn = (c) => ({ concept: c, explanation: `Erklärung ${c}.`, question: `Warum ${c}?`, why_question: `Wieso ${c}?`, keywords: [], visual_type: 'none' });
const blockOf = (concepts) => ({ id: 1, title: 'Zelle', content: 'Inhalt', subject: 'bio', status: 'in-progress', cards: concepts.map(learn) });
const buttonsOf = (view) => elements(view.tree).filter((e) => e.type === 'button' || e.type?.name === 'Button');
const press = (view, label) => { const b = buttonsOf(view).filter((x) => textOf(x) === label).pop(); assert.ok(b, `Knopf „${label}“ fehlt. Da: ${buttonsOf(view).map(textOf).join(' | ')}`); return b.props.onClick; };
function phase(concepts, props = {}) {
  const done = []; const block = blockOf(concepts);
  const view = show(CardLearningPhase, { block, onDone: (a, r) => done.push([a, r]), onExit() {}, ...props });
  const s = {
    view, done, block, text: () => textOf(view.tree), has: (label) => buttonsOf(view).some((b) => textOf(b) === label),
    tap: (label) => press(view, label)(),
    async answer() { s.tap('Hat es klick gemacht? ✓'); s.tap('Ja, verstanden'); await s.again(); },
    async again() { elements(view.tree).filter((e) => e.type === 'textarea').pop().props.onChange({ target: { value: 'Meine Antwort.' } }); s.tap('Abschicken'); await settle(); },
  };
  return s;
}

describe('Ein Tipp bewertet eine Karte und geht einen Schritt weiter', () => {
  it('DT-01 Doppeltipp auf die Bewertung: keine Karte wird übersprungen, der erste Tipp zählt', async () => {
    for (const second of ['Gut', 'Leicht', 'Schwer', 'Nochmal', 'Überspringen']) {
      const s = phase(['A', 'B', 'C']);
      await s.answer(); s.tap('Gut'); s.tap(second); await settle();
      assert.match(s.text(), /Erklärung B|Hat es klick/, second); assert.equal(elements(s.view.tree).find((e) => e.type?.name === 'HighlightedText').props.text, 'Erklärung B.', `danach „${second}“`);
      await s.answer(); s.tap('Gut'); await settle(); await s.answer(); s.tap('Gut'); await settle();
      assert.deepEqual(s.done, [[{ A: 2, B: 2, C: 2 }, {}]], `danach „${second}“`);
    }
    // „Überspringen“ unter „Tiefer denken“ geht ohne Bewertung weiter: auch doppelt nur eine Karte
    const s = phase(['A', 'B', 'C']);
    await s.answer(); s.tap('Überspringen'); s.tap('Überspringen'); await settle();
    await s.answer(); s.tap('Überspringen'); s.tap('Überspringen'); await settle();
    await s.answer(); s.tap('Gut'); await settle();
    assert.deepEqual(s.done, [[{ C: 2 }, {}]], 'Karte B und C kamen beide dran');
  });
  it('DT-02 Doppeltipp auf der vorletzten und der letzten Karte: keine leere Karte, Bewertungen genau einmal', async () => {
    const s = phase(['A', 'B', 'C']);
    await s.answer(); s.tap('Gut'); await settle();
    await s.answer(); s.tap('Schwer'); s.tap('Schwer'); await settle();
    await s.answer(); s.tap('Leicht'); s.tap('Leicht'); await settle();
    s.tap('Lieber überspringen');
    assert.deepEqual(s.done.map(([a]) => a), [{ A: 2, B: 1, C: 3 }]);
  });
  it('DT-03 „Nochmal“ sperrt die Karte nicht, und schnelles bewusstes Weitertippen auf der nächsten Karte geht', async () => {
    const s = phase(['A', 'B']);
    await s.answer(); s.tap('Nochmal'); await s.again(); s.tap('Nochmal'); await s.again(); s.tap('Gut'); await settle();
    s.tap('Hat es klick gemacht? ✓'); s.tap('Ja, verstanden'); await s.again(); s.tap('Leicht'); await settle();
    assert.deepEqual(s.done, [[{ A: 2, B: 3 }, {}]], 'zuletzt Gut: ohne Schlussrunde fertig');
  });
  it('DT-04 Kein Kartenindex führt ins Leere: nur „Überblick“ im Block, und Karten, die unterwegs fehlen', async () => {
    const only = phase(['Überblick']); only.tap('Verstanden, weiter →'); await settle();
    assert.deepEqual(only.done, [[{}, {}]], 'geht zu CHECK statt zu einer leeren Karte');
    const s = phase(['A', 'B', 'C']);
    await s.answer(); s.tap('Gut'); await settle();
    s.block.cards.length = 1; s.view.render(); await settle(); // Karte 2 gibt es nicht mehr
    assert.deepEqual(s.done, [[{ A: 2 }, {}]], 'die abgegebene Bewertung bleibt');
  });
});

/** Ein Finger: tippt über die Klick-Listener von App.jsx. `act` läuft nur, wenn der Tipp nicht verschluckt wird. */
function finger() {
  const nodes = new Map(); let at = 1000;
  return (label, act, { after = 120, x = 180, y = 600, detail = 1 } = {}) => {
    at += after;
    if (label && !nodes.has(label)) nodes.set(label, { label });
    const event = { detail, timeStamp: at, clientX: x, clientY: y, target: { closest: () => (label ? nodes.get(label) : null) }, stopped: false, stopPropagation() { this.stopped = true; }, preventDefault() {} };
    for (const fn of [...clicks]) fn(event);
    if (!event.stopped) act?.();
    return !event.stopped;
  };
}
const fsrs = { due: '2026-12-01T00:00:00.000Z', stability: 5, difficulty: 5, elapsed_days: 1, scheduled_days: 3, learning_steps: 0, reps: 3, lapses: 0, state: 2, last_review: '2026-11-20T00:00:00.000Z' };
const flash = (id, concept) => ({ id, concept, question: `${concept}?`, answer: 'x', hint: 'h', subject: 'bio', blockId: 1, blockTitle: 'Zelle', projectId: 'p', status: 'review', difficulty: 'leicht', _algorithm: 'fsrs6', fsrs });

describe('Der zweite Tipp trifft nicht den Knopf des nächsten Bildschirms', () => {
  const blocks = [blockOf(['A', 'B']), { ...blockOf(['C']), id: 2, title: 'Nerv', status: 'not-started' }];
  const startApp = () => {
    store.set('lumo_project', JSON.stringify({ projectName: 'Bio', blocks, recommendedOrder: [1, 2], projects: [{ id: 'p', topic: 'Bio', blocks }], activeProjectId: 'p', flashcards: [] }));
    return show(App, {});
  };
  const screen = (view, name) => elements(view.tree).find((e) => typeof e.type === 'function' && (e.type.name === name || e.type.path?.endsWith(`/${name}.jsx`)))?.props;
  const inSession = () => {
    const app = startApp();
    (screen(app, 'WelcomeBackScreen') || screen(app, 'DashboardScreen')).onStartBlock(1);
    return { app, session: () => screen(app, 'SessionScreen') };
  };

  it('DT-05a „Nein, nochmal“ führt nicht ins freie Nachfragen (dort wären die Bewertungen der Runde weg)', () => {
    startApp(); const tap = finger(); let left = 0;
    const s = phase(['A', 'B'], { onAskFreely: () => { left += 1; } });
    s.tap('Hat es klick gemacht? ✓');
    tap('Nein, nochmal', press(s.view, 'Nein, nochmal')); tap('frei nachfragen', press(s.view, 'Ich möchte lieber frei nachfragen'));
    assert.equal(left, 0);
    tap('frei nachfragen', press(s.view, 'Ich möchte lieber frei nachfragen'), { after: 400 }); assert.equal(left, 1, 'bewusst getippt geht es weiter');
  });
  it('DT-05b Doppeltipp auf eine Stimmung: ein Aufruf, und die Warteseite wird nicht übersprungen', () => {
    startApp(); const tap = finger(); let asked = 0; const before_ = globalThis.fetch;
    set('fetch', (url, o) => { if (String(url).endsWith('/generate-cards')) { asked += 1; return new Promise((_, no) => o.signal.addEventListener('abort', () => no(new DOMException('ab', 'AbortError')))); } return before_(url, o); });
    try {
      const v = show(SessionScreen, { block: { ...blocks[0], cards: undefined }, blocks, flashcards: [], onRecordCompletion() {}, onPause() {} });
      const mood = screen(v, 'FocusRitualPhase').onMood;
      tap('Müde', () => mood('tired')); tap('Müde', () => mood('tired')); tap("Los geht's →", screen(v, 'WarmupPhase').onStart);
      assert.ok(screen(v, 'WarmupPhase')); assert.equal(asked, 1);
    } finally { set('fetch', before_); }
  });
  it('DT-05c „Notiert, weiter“ nach der Auswertung überspringt nicht den Abschluss', () => {
    startApp(); const tap = finger();
    const v = show(SessionScreen, { block: { ...blocks[0], cardsDone: true }, blocks, flashcards: [], onRecordCompletion() {}, onPause() {} });
    tap('CHECK weiter', () => screen(v, 'CheckUnderstandingPhase').onDone({ status: 'sicher' })); tap('COMPLETE weiter', screen(v, 'BlockCompletePhase').onContinue);
    assert.ok(screen(v, 'BlockCompletePhase'));
  });
  it('DT-05d „Pause“ öffnet nicht die Einstellungen, „Nächsten Block starten“ nicht den Lernstand', () => {
    for (const next of ['onSettings', 'onViewWeakSpots']) {
      const { app, session } = inSession(); const tap = finger();
      tap('Pause', session().onPause); assert.equal(typeof screen(app, 'DashboardScreen')[next], 'function');
      tap('Übersicht', screen(app, 'DashboardScreen')[next]);
      assert.ok(screen(app, 'DashboardScreen'), next);
      app.unmount(); open.length = 0; clicks.clear();
    }
  });
  it('DT-05e Karteikarten: Der zweite Tipp auf die Bewertung deckt die nächste Karte nicht auf und bewertet nichts doppelt', () => {
    startApp(); const tap = finger(); let cards = [flash('k1', 'A'), flash('k2', 'B')]; const rated = [];
    const v = show(FlashcardScreen, () => ({ flashcards: cards, onUpdateFlashcard: (id, u) => { rated.push(id); cards = cards.map((c) => (c.id === id ? { ...c, ...u } : c)); }, onRemoveFlashcard() {}, onBack() {} }));
    const card = () => elements(v.tree).find((e) => e.type?.name === 'FlashCard').props;
    const first = card().card.id; let opened = false;
    tap('Gut', () => card().onRate(first, calculateNextReview(card().card, 2))); tap(null, () => { opened = true; });
    assert.notEqual(card().card.id, first); assert.equal(opened, false); assert.deepEqual(rated, [first]);
    tap(null, () => { opened = true; }, { after: 400 }); assert.equal(opened, true, 'bewusst getippt deckt sie sich auf');
  });
  it('DT-06 Was weiter gehen muss: derselbe Knopf, andere Stelle, später, Tastatur, Klick ohne Koordinaten', () => {
    startApp(); assert.equal(clicks.size, 1, 'genau ein Listener in App.jsx');
    let tap = finger(); tap('A'); assert.equal(tap('B', null, { after: 299 }), false); assert.equal(tap('B', null, { after: 1 }), true, 'ab 300 ms');
    tap = finger(); tap('An/Aus', null, { after: 5000 }); assert.equal(tap('An/Aus'), true, 'derselbe Knopf');
    tap = finger(); tap('A', null, { after: 9000 }); assert.equal(tap('B', null, { y: 640 }), true, 'andere Stelle');
    tap = finger(); tap('A', null, { after: 15000 }); assert.equal(tap('B', null, { detail: 0 }), true, 'Tastatur');
    tap = finger(); tap('A', null, { after: 20000, x: 0, y: 0 }); assert.equal(tap('B', null, { x: 0, y: 0 }), true, 'Klick eines Hilfsprogramms ohne Koordinaten');
  });
  it('DT-07 Beim Abbau der App verschwindet der Listener', () => { const app = startApp(); app.unmount(); open.length = 0; assert.equal(clicks.size, 0); });
});

it('DT-08 200 Zufallsläufe: Doppelt getippt sind Bewertungen, Karteikarten (FSRS), Blöcke und Fächer byte-gleich zu einmal getippt', async () => {
  let seed = 20261223; const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  const LABELS = ['Schwer', 'Gut', 'Leicht', 'Nochmal']; const now = new Date('2026-12-22T10:00:00Z'); const RealDate = Date;
  async function run(plan, doubled, state) {
    const s = phase(['Überblick', 'A', 'B', 'C']);
    // „Überblick“ steht als Einleitung über Karte A und braucht keinen eigenen Tipp (overviewIntro.js)
    for (const { again, label, second } of plan) {
      await s.answer(); if (again) { s.tap('Nochmal'); await s.again(); }
      s.tap(label); if (doubled) s.tap(second); await settle();
    }
    if (s.has('Lieber überspringen')) s.tap('Lieber überspringen');
    assert.equal(s.done.length, 1);
    const updates = Object.entries(s.done[0][0]).flatMap(([concept, q]) => {
      const c = findRateTarget(state.flashcards, concept, { blockId: 1, blockTitle: 'Zelle', projectId: 'p' });
      return c ? [{ id: c.id, updates: calculateNextReview(c, q) }] : [];
    });
    const next = updates.length ? appReducer(state, { type: 'UPDATE_FLASHCARDS_BATCH', payload: updates }) : state;
    return JSON.stringify([s.done, next.flashcards, next.blocks, next.projects]);
  }
  globalThis.Date = class extends RealDate { constructor(...a) { super(...(a.length ? a : [now])); } static now() { return now.getTime(); } };
  try {
    for (let n = 0; n < 200; n++) {
      const cards = ['A', 'B', 'C', 'D', 'A'].map((c, i) => ({ ...flash(`k${i}`, c), aspect: rnd(3) ? 'verstehen' : 'anwenden', fsrs: { ...fsrs, stability: 1 + rnd(30), difficulty: 1 + rnd(9), reps: rnd(9) } }));
      const state = { ...initialState, activeProjectId: 'p', blocks: [{ id: 1, title: 'Zelle', status: 'in-progress' }], projects: [{ id: 'q', blocks: [] }], flashcards: cards };
      const plan = [0, 1, 2].map(() => ({ again: rnd(4) === 0, label: LABELS[rnd(3)], second: LABELS[rnd(4)] }));
      assert.equal(await run(plan, true, state), await run(plan, false, state), `Lauf ${n}`);
      open.splice(0).forEach((v) => v.unmount());
    }
  } finally { globalThis.Date = RealDate; }
});
