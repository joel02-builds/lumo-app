/**
 * Pause nach den Karten, Wiedereinstieg bei CHECK (Dez 2026). Vorher begann der Block nach einer Pause wieder bei
 * Karte 1, und dieselben Karteikarten wurden ein zweites Mal bewertet. Der Merker `cardsDone` steht am Block:
 * gesetzt am Ende der Kartenphase, entfernt beim Abschluss. Echter Reducer, echte Ansichten, KI nachgestellt.
 * Neuladen über den echten Speicherweg: tests/load-path.test.js (LP-05).
 */
import { describe, it, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
let vite, SessionScreen, CheckUnderstandingPhase, appReducer, initialState, SCREENS, findRateTarget, calculateNextReview, mergeStates, keepProgress, mount, elements, textOf;
const realLog = console.log;
before(async () => {
  const stateful = fileURLToPath(new URL('./helpers/hooksStateful.js', import.meta.url));
  vite = await createServer({
    configFile: false, root, logLevel: 'silent', appType: 'custom',
    server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] },
    resolve: { alias: [{ find: /^react$/, replacement: stateful }] },
  });
  ({ mount, elements, textOf } = await vite.ssrLoadModule('/tests/helpers/hooksStateful.js'));
  ({ default: SessionScreen } = await vite.ssrLoadModule('/src/screens/session/SessionScreen.jsx'));
  ({ default: CheckUnderstandingPhase } = await vite.ssrLoadModule('/src/screens/session/CheckUnderstandingPhase.jsx'));
  ({ appReducer, initialState, SCREENS } = await vite.ssrLoadModule('/src/state/appReducer.js'));
  ({ findRateTarget } = await vite.ssrLoadModule('/src/utils/rateTarget.js'));
  ({ calculateNextReview } = await vite.ssrLoadModule('/src/utils/fsrs.js'));
  ({ mergeStates } = await vite.ssrLoadModule('/src/utils/serverSync.js'));
  ({ keepProgress } = await vite.ssrLoadModule('/src/utils/stateMerge.js'));
  console.log = (...a) => { if (!String(a[0]).startsWith('[Sync]')) realLog(...a); };
});
after(async () => { console.log = realLog; await vite.close(); });
const open = [];
afterEach(() => { open.splice(0).forEach((v) => v.unmount()); });

const learn = (concept) => ({ concept, explanation: `Erklärung ${concept}.`, question: `Warum ${concept}?`, keywords: [], visual_type: 'none' });
const block = (id, extra = {}) => ({ id, title: `Titel ${id}`, subject: 'biologie', content: 'Inhalt', status: 'not-started', confidence: null, cards: [learn('A'), learn('B')], ...extra });
const card = (id, concept, extra = {}) => ({ id, concept, blockId: 1, blockTitle: 'Titel 1', projectId: 'p-a', question: `${id}?`, answer: 'A', status: 'review', difficulty: 'leicht', _algorithm: 'fsrs6',
  fsrs: { due: '2026-01-01T00:00:00.000Z', stability: 5, difficulty: 5, elapsed_days: 1, scheduled_days: 3, learning_steps: 0, reps: 3, lapses: 0, state: 2, last_review: '2025-12-20T00:00:00.000Z' }, ...extra });
const start = (extra = {}) => ({ ...initialState, topic: 'Bio', blocks: [block(1), block(2)], recommendedOrder: [1, 2], activeProjectId: 'p-a', flashcards: [card('k1', 'A'), card('k2', 'B')], screen: SCREENS.DASHBOARD, ...extra });

/** Sitzung am echten Reducer, verdrahtet wie in App.jsx. */
function enter(app, blockId = 1) {
  const dispatch = (a) => { app.state = appReducer(app.state, a); };
  dispatch({ type: 'START_BLOCK', blockId });
  const current = () => app.state.blocks.find((b) => b.id === blockId);
  const view = mount(SessionScreen, () => ({
    block: current(), blocks: app.state.blocks, flashcards: app.state.flashcards, activeProjectId: app.state.activeProjectId,
    onSaveCardResults: (answers) => {
      app.saves = (app.saves || 0) + 1;
      const updates = Object.entries(answers).flatMap(([concept, q]) => {
        const c = findRateTarget(app.state.flashcards, concept, { blockId, blockTitle: current().title, projectId: app.state.activeProjectId });
        return c ? [{ id: c.id, updates: calculateNextReview(c, q) }] : [];
      });
      if (updates.length) dispatch({ type: 'UPDATE_FLASHCARDS_BATCH', payload: updates });
    },
    onCardsDone: () => dispatch({ type: 'CARDS_DONE', blockId }),
    onSaveCards: (cards) => dispatch({ type: 'SAVE_BLOCK_CARDS', payload: { blockId, cards } }),
    onRecordCompletion: (r) => dispatch({ type: 'BLOCK_FINISHED', blockId, ...r }),
    onPause: () => dispatch({ type: 'RETURN_TO_DASHBOARD' }),
  }));
  open.push(view);
  const child = (name) => elements(view.tree).find((e) => e.type?.name === name);
  const phase = () => ['FocusRitualPhase', 'ElaborationPhase', 'CardLearningPhase', 'CheckUnderstandingPhase', 'BlockCompletePhase'].find(child);
  return {
    child, phase,
    toCards() { child('FocusRitualPhase').props.onDone(); child('ElaborationPhase').props.onDone(); },
    cards(answers) { child('CardLearningPhase').props.onDone(answers, {}); },
    pause() { child(phase()).props.onExit(); open.splice(open.indexOf(view), 1)[0].unmount(); },
    finish() { child('CheckUnderstandingPhase').props.onDone({ status: 'sicher', goodPoints: [], uncertainPoints: [] }); view.render(); },
  };
}
const markerOf = (app, id = 1) => app.state.blocks.find((b) => b.id === id).cardsDone;
const json = JSON.stringify;

describe('Wiedereinstieg nach der Pause', () => {
  it('Karten fertig, Pause in CHECK: Der nächste Einstieg beginnt bei CHECK, die Bewertung bleibt genau einmal', () => {
    const app = { state: start() };
    let s = enter(app); assert.equal(s.phase(), 'FocusRitualPhase');
    s.toCards(); s.cards({ A: 2, B: 1 }); assert.equal(s.phase(), 'CheckUnderstandingPhase');
    s.pause();
    assert.equal(app.state.screen, SCREENS.DASHBOARD); assert.equal(app.state.blocks[0].status, 'in-progress');
    const cards = json(app.state.flashcards); assert.equal(app.state.flashcards[0].fsrs.reps, 4);
    s = enter(app); assert.equal(s.phase(), 'CheckUnderstandingPhase');
    s.pause(); s = enter(app); assert.equal(s.phase(), 'CheckUnderstandingPhase', 'auch nach der zweiten Pause');
    assert.equal(app.saves, 1); assert.equal(json(app.state.flashcards), cards);
  });
  it('„Karten nochmal ansehen“: Karten kommen wieder, danach CHECK, nichts wird ein zweites Mal bewertet', () => {
    const app = { state: start() };
    let s = enter(app); s.toCards(); s.cards({ A: 2, B: 2 }); s.pause();
    const cards = json(app.state.flashcards);
    s = enter(app); s.child('CheckUnderstandingPhase').props.onReviewCards(); assert.equal(s.phase(), 'CardLearningPhase');
    s.cards({ A: 0, B: 3 });
    assert.equal(s.phase(), 'CheckUnderstandingPhase'); assert.equal(app.saves, 1); assert.equal(json(app.state.flashcards), cards);
  });
  it('Pause mitten in den Karten: kein Merker, der Block beginnt wie bisher vorn', () => {
    const app = { state: start() };
    let s = enter(app); s.toCards(); s.pause();
    assert.equal(markerOf(app), undefined); s = enter(app); assert.equal(s.phase(), 'FocusRitualPhase');
  });
  it('ohne Karteikarten (erster Block): Merker wird trotzdem gesetzt', () => {
    const app = { state: start({ flashcards: [] }) };
    const s = enter(app); s.toCards(); s.cards({ A: 2 }); s.pause();
    assert.equal(enter(app).phase(), 'CheckUnderstandingPhase');
  });
  it('Abschluss entfernt den Merker: „Nochmal lernen“ startet vorn und bewertet wieder', () => {
    const app = { state: start() };
    let s = enter(app); s.toCards(); s.cards({ A: 2 }); s.pause(); s = enter(app); s.finish();
    assert.equal(app.state.blocks[0].status, 'completed'); assert.ok(!('cardsDone' in app.state.blocks[0]));
    app.state = appReducer(app.state, { type: 'RETURN_TO_DASHBOARD' });
    s = enter(app); assert.equal(s.phase(), 'FocusRitualPhase');
    s.toCards(); s.cards({ A: 2 }); assert.equal(app.saves, 2);
  });
  it('Pause in einer Wiederholung: weiter bei CHECK, bleibt eine Wiederholung', () => {
    const app = { state: start({ blocks: [block(1, { status: 'completed', confidence: 'sicher' }), block(2)] }) };
    let s = enter(app); s.toCards(); s.cards({ A: 2 }); s.pause();
    s = enter(app); assert.equal(s.phase(), 'CheckUnderstandingPhase'); assert.equal(app.saves, 1);
    s.finish(); assert.equal(s.child('BlockCompletePhase').props.isRepeat, true);
  });
  it('Abschluss nach dem Wiedereinstieg hat die Lernkarten (Lernzettel, Übersicht), nicht eine leere Liste', () => {
    const app = { state: start() };
    let s = enter(app); s.toCards(); s.cards({ A: 2 }); s.pause(); s = enter(app); s.finish();
    assert.deepEqual(s.child('BlockCompletePhase').props.cards.map((c) => c.concept), ['A', 'B']);
  });
  it('Fachwechsel und zurück: Der Merker bleibt beim Block dieses Fachs, nicht beim gleichnamigen im anderen', () => {
    const other = { id: 'p-b', topic: 'Chemie', goalType: 'exam', blocks: [block(1)], recommendedOrder: [1] };
    const app = { state: start({ projects: [other] }) };
    const s = enter(app); s.toCards(); s.cards({ A: 2 }); s.pause();
    app.state = appReducer(appReducer(app.state, { type: 'SAVE_CURRENT_PROJECT' }), { type: 'LOAD_PROJECT', payload: 'p-b' });
    assert.equal(enter(app).phase(), 'FocusRitualPhase');
    app.state = appReducer(appReducer(app.state, { type: 'SAVE_CURRENT_PROJECT' }), { type: 'LOAD_PROJECT', payload: 'p-a' });
    assert.equal(enter(app).phase(), 'CheckUnderstandingPhase');
  });
});

describe('Reducer und Ansicht', () => {
  it('CARDS_DONE zweimal: gleich; nur dieser Block, unbekannter Block ändert nichts', () => {
    const s0 = start(); const s1 = appReducer(s0, { type: 'CARDS_DONE', blockId: 1 });
    assert.equal(json(appReducer(s1, { type: 'CARDS_DONE', blockId: 1 })), json(s1));
    assert.equal(s1.blocks[0].cardsDone, true); assert.equal(json(s1.blocks[1]), json(s0.blocks[1])); assert.equal(json(s1.flashcards), json(s0.flashcards));
    assert.equal(json(appReducer(s0, { type: 'CARDS_DONE', blockId: 99 }).blocks), json(s0.blocks));
  });
  it('der leise Link steht nur nach einem Wiedereinstieg da', () => {
    const draw = (props) => { const v = mount(CheckUnderstandingPhase, { block: block(1), onDone() {}, onExit() {}, ...props }); open.push(v); return v; };
    const fresh = draw({}); assert.doesNotMatch(textOf(fresh.tree), /Karten nochmal ansehen/); assert.match(textOf(fresh.tree), /Kein Zurückschauen/);
    let n = 0; const again = draw({ onReviewCards: () => { n++; } });
    const link = elements(again.tree).find((e) => e.type === 'button' && textOf(e) === 'Karten nochmal ansehen');
    assert.equal(link.props.className, 'text-link'); link.props.onClick(); assert.equal(n, 1);
    assert.doesNotMatch(textOf(again.tree), /Kein Zurückschauen/);
    const app = { state: start() }; const s = enter(app); s.toCards(); s.cards({ A: 2 });
    assert.equal(s.child('CheckUnderstandingPhase').props.onReviewCards, undefined, 'direkt nach den Karten kein Zurück');
  });
  it('App.jsx reicht den Merker durch', () => {
    const src = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
    assert.match(src, /type: 'CARDS_DONE', blockId: currentBlock\?*\.id/); assert.match(src, /<SessionScreen[\s\S]*?onCardsDone=\{handleCardsDone\}/);
  });
});

describe('Abgleich mit dem Server', () => {
  const snap = (blocks, extra = {}) => ({ projectName: 'Bio', activeProjectId: 'p-a', blocks, recommendedOrder: [1, 2], projects: [], flashcards: [], sessionsTotal: 0, ...extra });
  const paused = () => block(1, { status: 'in-progress', cardsDone: true });
  const open1 = () => block(1, { status: 'in-progress' });
  const doneB = (id) => block(id, { status: 'completed', confidence: 'sicher' });
  it('der Stand ohne Merker gewinnt: Der Merker kommt dazu, sonst würden die Karten ein zweites Mal bewertet', () => {
    const server = snap([open1(), doneB(2)], { sessionsTotal: 1 }); const local = snap([paused(), block(2)]);
    const merged = mergeStates(local, server);
    assert.equal(merged.blocks[0].cardsDone, true); assert.equal(merged.blocks[1].status, 'completed');
    assert.equal(mergeStates(snap([open1(), doneB(2)], { sessionsTotal: 1 }), snap([paused(), block(2)])).blocks[0].cardsDone, true);
  });
  it('ein erledigter Block bekommt ihn nie, egal welche Seite gewinnt', () => {
    for (const [a, b] of [[snap([doneB(1)]), snap([paused()])], [snap([paused()]), snap([doneB(1)])]]) {
      const m = mergeStates(a, b); assert.equal(m.blocks[0].status, 'completed'); assert.ok(!m.blocks[0].cardsDone);
    }
  });
  it('nur derselbe Block im selben Fach; ohne Merker bleibt der Gewinner dasselbe Objekt', () => {
    const w = snap([open1()]); assert.equal(keepProgress(w, snap([open1()])), w);
    const other = snap([block(1, { status: 'in-progress', cardsDone: true, title: 'Anders' })]);
    assert.ok(!keepProgress(w, other).blocks[0].cardsDone);
    const twin = { id: 'p-b', topic: 'Kopie', blocks: [paused()], recommendedOrder: [1] };
    assert.ok(!keepProgress(snap([open1()], { projects: [{ ...twin, blocks: [open1()] }] }), snap([open1()], { projects: [twin] })).blocks[0].cardsDone, 'gleiches Material in einem anderen Fach');
  });
});

describe('FSRS-Beleg', () => {
  it('200 zufällige Abläufe mit Pausen: jede Kartenphase zählt genau einmal, nicht bewertete Karten byte-gleich', () => {
    const rng = (seed) => () => (seed = (seed * 16807) % 2147483647) / 2147483647; let resumed = 0; let reviewed = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const r = rng(seed); const pick = (v) => v[Math.floor(r() * v.length)];
      const cards = Array.from({ length: 2 + Math.floor(r() * 8) }, (_, i) => card(`k${i}`, pick(['A', 'B', 'C']), {
        blockId: pick([1, 1, 2]), projectId: pick([undefined, 'p-a', 'p-a', 'p-b']), aspect: pick([undefined, 'verstehen', 'anwenden']), status: pick(['new', 'review', 'mastered']), difficulty: pick(['leicht', 4.5]) }));
      const app = { state: start({ flashcards: cards }) }; const answers = () => ({ A: Math.floor(r() * 4), B: Math.floor(r() * 4) });
      let s = enter(app); s.toCards();
      const hit = new Set(['A', 'B'].map((c) => findRateTarget(cards, c, { blockId: 1, blockTitle: 'Titel 1', projectId: 'p-a' })?.id).filter(Boolean));
      s.cards(answers()); const after_ = json(app.state.flashcards);
      for (let i = 0; i < 1 + Math.floor(r() * 4); i++) {
        s.pause(); app.state = JSON.parse(json(app.state)); s = enter(app); resumed++; assert.equal(s.phase(), 'CheckUnderstandingPhase', `Startwert ${seed}`);
        if (r() < 0.4) { s.child('CheckUnderstandingPhase').props.onReviewCards(); if (r() < 0.7) s.cards(answers()); reviewed++; }
      }
      assert.equal(app.saves, 1, `Startwert ${seed}`); assert.equal(json(app.state.flashcards), after_, `Startwert ${seed}`);
      app.state.flashcards.forEach((c, i) => assert.equal(json(c) === json(JSON.parse(json(cards[i]))), !hit.has(c.id), `Startwert ${seed} ${c.id}`));
      open.splice(0).forEach((v) => v.unmount());
    }
    assert.ok(resumed > 200 && reviewed > 50);
  });
});
