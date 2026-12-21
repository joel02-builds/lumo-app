/**
 * Wiederholung eines erledigten Blocks: Karteikarten nur noch auf Knopfdruck (Entscheidung 21.12.2026).
 * Grund: Die Doppel-Sperre erkennt umformulierte Lücken nicht zuverlässig (docs/MESSUNG-2026-12-20-2.md).
 * Der erste Abschluss bleibt automatisch. Echte Ansicht und echter Reducer, die KI ist nachgestellt.
 */
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const realFetch = globalThis.fetch;
const LINK = 'Karteikarten für diese Lücken erstellen';
const PENDING = 'Lumo erstellt Karteikarten für deine Lücken.';
const NOTHING = 'Dazu hast du schon Karten.';
const FAILED = 'Karteikarten konnten nicht erstellt werden – Lücken sind oben gespeichert.';
const PAUSE = 'Lumo macht für heute Pause. Morgen geht es weiter.';

let vite, BlockCompletePhase, SessionScreen, appReducer, initialState, openCardsOfBlock, mount, elements, textOf;
before(async () => {
  const stateful = fileURLToPath(new URL('./helpers/hooksStateful.js', import.meta.url));
  vite = await createServer({
    configFile: false, root, logLevel: 'silent', appType: 'custom',
    server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] },
    resolve: { alias: [{ find: /^react$/, replacement: stateful }] },
  });
  ({ mount, elements, textOf } = await vite.ssrLoadModule('/tests/helpers/hooksStateful.js'));
  ({ default: BlockCompletePhase } = await vite.ssrLoadModule('/src/screens/session/BlockCompletePhase.jsx'));
  ({ default: SessionScreen } = await vite.ssrLoadModule('/src/screens/session/SessionScreen.jsx'));
  ({ appReducer, initialState } = await vite.ssrLoadModule('/src/state/appReducer.js'));
  ({ openCardsOfBlock } = await vite.ssrLoadModule('/src/utils/cardLimits.js'));
});
after(async () => { globalThis.fetch = realFetch; console.warn = realWarn; await vite.close(); });

/** Nachgestellte KI: zählt die Aufrufe, `answer` ist eine Kartenliste, ein Fehler oder ein offenes Versprechen. */
let calls, answer;
const realWarn = console.warn;
console.warn = () => {}; // die Ansicht meldet jeden Fehlversuch; hier sind es viele, absichtlich
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
beforeEach(() => {
  calls = [];
  answer = () => json({ data: { flashcards: [model('A'), model('B')] } });
  globalThis.fetch = async (url, opts) => { calls.push({ url: String(url), body: JSON.parse(opts.body) }); return answer(); };
});
const settle = () => new Promise((r) => setTimeout(r, 15));

const block = { id: 1, title: 'Zellmembran', subject: 'Biologie', content: 'Inhalt', status: 'completed' };
const model = (concept) => ({ id: '1', concept, question: `Frage ${concept}?`, answer: 'A.', hint: 'H.', difficulty: 'leicht' });
const stored = (id, concept, extra = {}) => ({ id, blockId: 1, blockTitle: 'Zellmembran', projectId: 'p-a', concept, question: `Frage ${concept}?`, status: 'review', ...extra });
const gaps = { status: 'grosse_luecken', uncertainPoints: ['Lücke'], goodPoints: [] };

/** Abschluss-Ansicht am echten Reducer. */
function screen({ isRepeat, cards = [], result = gaps }) {
  const app = { state: { ...initialState, activeProjectId: 'p-a', blocks: [block], flashcards: cards } };
  const view = mount(BlockCompletePhase, () => ({
    block, result, allBlocks: app.state.blocks, isRepeat,
    allCards: app.state.flashcards, existingCards: openCardsOfBlock(app.state.flashcards, block, 'p-a'),
    onContinue() {}, onPause() {}, onAddFlashcards: (c) => { app.state = appReducer(app.state, { type: 'ADD_FLASHCARDS', payload: c }); },
  }));
  const link = () => elements(view.tree).find((e) => e.type === 'button' && textOf(e) === LINK);
  return { app, view, link, text: () => textOf(view.tree), tap: () => link().props.onClick() };
}

describe('Wiederholung: Karten erst auf Knopfdruck', () => {
  it('ohne Tippen: kein KI-Aufruf, kein Wartehinweis, leiser Link; „Weiter“ bleibt die Hauptaktion', async () => {
    const s = screen({ isRepeat: true });
    await settle();
    assert.equal(calls.length, 0);
    assert.ok(!s.text().includes(PENDING));
    assert.equal(s.link().props.className, 'text-link');
    assert.match(s.text(), /Notiert, weiter →/);
  });
  it('Tippen: erst Wartehinweis, genau ein Aufruf mit den vorhandenen Begriffen, dann die Zahl', async () => {
    let release;
    answer = () => new Promise((r) => { release = () => r(json({ data: { flashcards: [model('A'), model('B')] } })); });
    const s = screen({ isRepeat: true, cards: [stored('alt', 'Alt')] });
    s.tap();
    assert.ok(s.text().includes(PENDING));
    assert.equal(s.link(), undefined);
    release(); await settle();
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0].body.existingCards, [{ concept: 'Alt', aspect: 'verstehen' }]);
    assert.ok(s.text().includes('2 neue Karteikarten angelegt.'), s.text());
    assert.equal(s.app.state.flashcards.length, 3);
    assert.equal(s.link(), undefined, 'nach dem Ergebnis kein zweiter Aufruf');
  });
  it('eine neue Karte: Einzahl', async () => {
    answer = () => json({ data: { flashcards: [model('A')] } });
    const s = screen({ isRepeat: true });
    s.tap(); await settle();
    assert.ok(s.text().includes('1 neue Karteikarte angelegt.'), s.text());
  });
  it('Doppeltippen löst nicht zwei Aufrufe aus', async () => {
    const s = screen({ isRepeat: true });
    const click = s.link().props.onClick;
    click(); click(); await settle();
    assert.equal(calls.length, 1);
    assert.equal(s.app.state.flashcards.length, 2);
  });
  it('ohne Lücken: kein Link, kein Aufruf', async () => {
    const s = screen({ isRepeat: true, result: { status: 'grosse_luecken', uncertainPoints: [], goodPoints: [] } });
    await settle();
    assert.equal(s.link(), undefined);
    assert.equal(calls.length, 0);
  });
  it('0 neue, weil die Sperre alles hält: „Dazu hast du schon Karten.“', async () => {
    const s = screen({ isRepeat: true, cards: [stored('a', 'A'), stored('b', 'B')] });
    s.tap(); await settle();
    assert.ok(s.text().includes(NOTHING), s.text());
    assert.equal(s.app.state.flashcards.length, 2);
  });
  it('0 neue, weil das Modell nichts liefert: derselbe Satz, auch wenn die Karten schon gemeistert sind', async () => {
    answer = () => json({ data: { flashcards: [] } });
    const s = screen({ isRepeat: true, cards: [stored('a', 'A', { status: 'mastered' })] });
    s.tap(); await settle();
    assert.ok(s.text().includes(NOTHING), s.text());
  });
  for (const [name, reply, cards] of [
    ['leere Liste bei einem Block ohne Karten', () => json({ data: { flashcards: [] } }), []],
    ['nur unvollständige Karten', () => json({ data: { flashcards: [{ concept: 'x' }] } }), [stored('a', 'A')]],
    ['Antwort ohne Kartenliste', () => json({ data: {} }), [stored('a', 'A')]],
    ['Serverfehler (z. B. Guthaben)', () => json({ error: 'Lumo ist gerade nicht erreichbar. Bitte versuch es später nochmal.' }, 500), []],
    ['Zeitüberschreitung', () => { throw Object.assign(new Error('abgebrochen'), { name: 'AbortError' }); }, []],
  ]) {
    it(`Fehlversuch (${name}): ruhige Meldung, nichts erfunden, Link bleibt und geht noch einmal`, async () => {
      answer = reply;
      const s = screen({ isRepeat: true, cards });
      s.tap(); await settle();
      assert.ok(s.text().includes(FAILED), s.text());
      assert.ok(!s.text().includes(NOTHING));
      assert.equal(s.app.state.flashcards.length, cards.length);
      answer = () => json({ data: { flashcards: [model('Neu')] } });
      s.tap(); await settle();
      assert.equal(calls.length, 2);
      assert.ok(s.text().includes('1 neue Karteikarte angelegt.'), s.text());
      assert.ok(!s.text().includes(FAILED));
    });
  }
  it('Pause (503): der Pausen-Satz steht da, der Link bleibt nutzbar', async () => {
    answer = () => json({ error: PAUSE }, 503);
    const s = screen({ isRepeat: true });
    s.tap(); await settle();
    assert.ok(s.text().includes(PAUSE), s.text());
    assert.ok(s.link());
  });
});

describe('Erster Abschluss: unverändert', () => {
  it('der Aufruf läuft von selbst, einmal, ohne Link und mit dem bisherigen Hinweis', async () => {
    const s = screen({ isRepeat: false });
    assert.ok(s.text().includes(PENDING));
    await settle();
    s.view.render();
    assert.equal(calls.length, 1);
    assert.equal(s.app.state.flashcards.length, 2);
    assert.equal(s.link(), undefined);
    assert.ok(s.text().includes(PENDING), 'Hinweis bleibt wie bisher');
  });
  it('leere Liste: wie bisher kein Fehler', async () => {
    answer = () => json({ data: { flashcards: [] } });
    const s = screen({ isRepeat: false });
    await settle();
    assert.ok(!s.text().includes(FAILED) && !s.text().includes(NOTHING));
  });
});

describe('SessionScreen merkt sich beim Start, ob der Block schon erledigt war', () => {
  /** Die Phasen wie ein Nutzer durchgehen; der Reducer setzt beim Betreten von COMPLETE „completed“. */
  function reachCompletion(status) {
    const app = { state: { ...initialState, activeProjectId: 'p-a', blocks: [{ ...block, status }], currentBlockId: 1 } };
    const view = mount(SessionScreen, () => ({
      block: app.state.blocks[0], blocks: app.state.blocks, flashcards: app.state.flashcards, activeProjectId: 'p-a',
      onRecordCompletion: (result) => { app.state = appReducer(app.state, { type: 'BLOCK_FINISHED', blockId: 1, status: result.status, uncertainPoints: result.uncertainPoints, goodPoints: [] }); },
    }));
    const phase = (name) => elements(view.tree).find((e) => e.type?.name === name);
    phase('FocusRitualPhase').props.onDone();
    phase('ElaborationPhase').props.onDone();
    phase('CardLearningPhase').props.onDone({});
    phase('CheckUnderstandingPhase').props.onDone(gaps);
    view.render(); // App zeichnet nach BLOCK_FINISHED neu
    const complete = phase('BlockCompletePhase');
    view.unmount();
    return { app, props: complete.props };
  }
  it('erster Abschluss bleibt einer, obwohl der Block inzwischen erledigt ist', () => {
    const { app, props } = reachCompletion('in-progress');
    assert.equal(app.state.blocks[0].status, 'completed');
    assert.equal(props.block.status, 'completed');
    assert.equal(props.isRepeat, false);
  });
  it('erledigter Block: Wiederholung', () => {
    const { props } = reachCompletion('completed');
    assert.equal(props.isRepeat, true);
    assert.ok(Array.isArray(props.allCards));
  });
});

describe('Vorhandene Karten bleiben unberührt', () => {
  it('200 zufällige Stände: Wiederholung mit Tippen ändert keine vorhandene Karte, ohne Tippen gar nichts', async () => {
    const rng = (seed) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    let grown = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const r = rng(seed);
      const pick = (values) => values[Math.floor(r() * values.length)];
      const cards = Array.from({ length: Math.floor(r() * 7) }, (_, i) => stored(`alt${i}`, pick(['A', 'B', 'C']), {
        blockId: pick([1, 2]), projectId: pick([undefined, 'p-a']), status: pick(['new', 'review', 'mastered']), aspect: pick([undefined, 'verstehen', 'anwenden']),
        fsrs: { reps: Math.floor(r() * 5), stability: r() * 30, difficulty: 1 + r() * 9, due: '2027-01-10T08:00:00.000Z' } }));
      const reply = Array.from({ length: Math.floor(r() * 4) }, () => model(pick(['A', 'B', 'Neu'])));
      answer = () => json({ data: { flashcards: reply } });
      const s = screen({ isRepeat: true, cards });
      const before_ = JSON.stringify(cards);
      assert.equal(JSON.stringify(s.app.state.flashcards), before_);
      s.tap();
      await settle();
      assert.equal(JSON.stringify(s.app.state.flashcards.slice(0, cards.length)), before_, `Startwert ${seed}`);
      assert.ok(!s.text().includes(PENDING) || /angelegt|Dazu hast du/.test(s.text()), `Startwert ${seed}: Antwort verarbeitet`);
      if (s.app.state.flashcards.length > cards.length) grown++;
    }
    // Sonst wäre „unverändert“ auch ohne jede verarbeitete Antwort wahr.
    assert.equal(calls.length, 200);
    assert.ok(grown > 50, `nur ${grown} Läufe mit neuen Karten`);
  });
});
