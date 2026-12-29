/**
 * Wiederholung eines erledigten Blocks: Karteikarten nur noch auf Knopfdruck (Entscheidung 21.12.2026).
 * Grund: Die Doppel-Sperre erkennt umformulierte Lücken nicht zuverlässig (docs/MESSUNG-2026-12-20-2.md).
 * Der erste Abschluss bleibt automatisch. Echte Ansicht und echter Reducer, die KI ist nachgestellt.
 */
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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
function screen({ isRepeat, cards = [], result = gaps, state = {} }) {
  const app = { state: { ...initialState, activeProjectId: 'p-a', blocks: [block], flashcards: cards, ...state } };
  const view = mount(BlockCompletePhase, () => ({
    block, result, allBlocks: app.state.blocks, isRepeat, projectId: app.state.activeProjectId,
    allCards: app.state.flashcards, existingCards: openCardsOfBlock(app.state.flashcards, block, 'p-a'),
    onContinue() {}, onPause() {}, onAddFlashcards: (payload, projectId) => { app.last = { type: 'ADD_FLASHCARDS', payload, projectId }; app.state = appReducer(app.state, app.last); },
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
  it('nur falsch Genanntes, keine Lücke: auch dafür gibt es Karten, beim ersten Mal von selbst', async () => {
    const wrong = 'Du hast angenommen, X. Tatsächlich ist es Y.'; const result = { status: 'grosse_luecken', uncertainPoints: [], misconceptions: [wrong], goodPoints: [] };
    const s = screen({ isRepeat: true, result }); s.tap(); await settle();
    assert.deepEqual(calls.map((c) => c.body.uncertainConcepts), [[wrong]]);
    screen({ isRepeat: false, result }); await settle(); assert.equal(calls.length, 2);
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

describe('Erster Abschluss: läuft von selbst und nennt danach die echte Zahl', () => {
  it('erst der Wartehinweis, genau ein Aufruf, kein Link, dann „2 neue Karteikarten angelegt.“', async () => {
    const s = screen({ isRepeat: false });
    assert.ok(s.text().includes(PENDING));
    await settle();
    s.view.render();
    assert.equal(calls.length, 1);
    assert.equal(s.app.state.flashcards.length, 2);
    assert.equal(s.link(), undefined);
    assert.ok(s.text().includes('2 neue Karteikarten angelegt.'), s.text());
    assert.ok(!s.text().includes(PENDING));
  });
  it('gezählt wird, was wirklich entstanden ist: eine Karte ist Einzahl, doppelte zählen nicht', async () => {
    answer = () => json({ data: { flashcards: [model('A')] } });
    const one = screen({ isRepeat: false });
    await settle(); one.view.render();
    assert.ok(one.text().includes('1 neue Karteikarte angelegt.'), one.text());
    answer = () => json({ data: { flashcards: [model('A'), model('B')] } });
    const both = screen({ isRepeat: false, cards: [stored('alt', 'A')] });
    await settle(); both.view.render();
    assert.ok(both.text().includes('1 neue Karteikarte angelegt.'), both.text());
    const none = screen({ isRepeat: false, cards: [stored('a', 'A'), stored('b', 'B')] });
    await settle(); none.view.render();
    assert.ok(none.text().includes(NOTHING), none.text());
  });
  it('leere Liste: kein Fehler, keine „0 neue Karteikarten“, kein stehen gebliebener Wartehinweis', async () => {
    answer = () => json({ data: { flashcards: [] } });
    const s = screen({ isRepeat: false });
    await settle(); s.view.render();
    assert.ok(!s.text().includes(FAILED) && !s.text().includes(NOTHING) && !s.text().includes(PENDING) && !/\b0 neue/.test(s.text()), s.text());
  });
  it('Fehler und unbrauchbare Antwort: die ruhige Meldung statt einer Zahl', async () => {
    for (const bad of [() => json({ error: 'x' }, 500), () => json({ data: { flashcards: [{ concept: 'A' }] } })]) {
      answer = bad;
      const s = screen({ isRepeat: false });
      await settle(); s.view.render();
      assert.ok(s.text().includes(FAILED), s.text());
      assert.equal(s.app.state.flashcards.length, 0);
    }
  });
  it('nach einem Fehler gibt es den Link auch hier: ein Aufruf pro Tipp, danach die echte Zahl und kein Link mehr', async () => {
    const good = answer; answer = () => json({ error: 'x' }, 500);
    const s = screen({ isRepeat: false }); assert.equal(s.link(), undefined, 'solange der erste Aufruf läuft');
    await settle(); s.view.render(); assert.equal(calls.length, 1); assert.ok(s.link(), 'Link fehlt nach dem Fehler');
    s.tap(); s.view.render(); assert.ok(s.text().includes(PENDING), s.text()); assert.equal(s.link(), undefined, 'der Aufruf läuft schon');
    await settle(); s.view.render(); assert.equal(calls.length, 2, 'ein Tipp, ein Aufruf'); assert.ok(s.link(), 'nach dem zweiten Fehler wieder');
    answer = good; const twice = s.link().props.onClick; twice(); twice();
    await settle(); s.view.render(); assert.equal(calls.length, 3, 'Doppeltippen'); assert.equal(s.link(), undefined);
    assert.equal(s.app.state.flashcards.length, 2); assert.ok(s.text().includes('2 neue Karteikarten angelegt.'), s.text());
  });
});

describe('SessionScreen merkt sich beim Start, ob der Block schon erledigt war', () => {
  /** Die Phasen wie ein Nutzer durchgehen; der Reducer setzt beim Betreten von COMPLETE „completed“. */
  function reachCompletion(status) {
    const app = { state: { ...initialState, activeProjectId: 'p-a', blocks: [{ ...block, status, cards: [{ concept: 'A', explanation: 'E.', question: 'F?' }] }], currentBlockId: 1 } };
    const view = mount(SessionScreen, () => ({
      block: app.state.blocks[0], blocks: app.state.blocks, flashcards: app.state.flashcards, activeProjectId: 'p-a',
      onRecordCompletion: (result) => { app.state = appReducer(app.state, { type: 'BLOCK_FINISHED', blockId: 1, status: result.status, uncertainPoints: result.uncertainPoints, goodPoints: [] }); },
    }));
    const phase = (name) => elements(view.tree).find((e) => e.type?.name === name);
    phase('FocusRitualPhase').props.onMood('good');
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
    assert.equal(props.projectId, 'p-a', 'das Fach der Sitzung kommt an');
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

describe('Späte Antwort: Karten gehören dem Fach, aus dem der Aufruf kam (Gegenprüfung 22.12.2026, Befund 2)', () => {
  const other = { id: 1, title: 'Fotosynthese', status: 'completed' };
  const subjects = [
    { id: 'p-a', topic: 'A', goalType: 'understand', blocks: [block], recommendedOrder: [1] },
    { id: 'p-b', topic: 'B', goalType: 'understand', blocks: [other], recommendedOrder: [1] },
  ];
  const cardB = { ...stored('b', 'B'), blockTitle: 'Fotosynthese', projectId: 'p-b', fsrs: { reps: 3, stability: 9.51234, difficulty: 4.1 } };
  const legacy = { ...stored('alt', 'Alt'), projectId: undefined, difficulty: 2.11810397, fsrs: { reps: 5, stability: 20.5, difficulty: 6.2 } };

  /** Der Aufruf läuft, die Aktionen passieren, die Ansicht ist weg, dann kommt die Antwort. */
  async function answerAfter(actions, { isRepeat = false, cards = [cardB, legacy], reply = [model('A'), model('B')], state = {} } = {}) {
    let release;
    answer = () => new Promise((r) => { release = () => r(json({ data: { flashcards: reply } })); });
    const s = screen({ isRepeat, cards, state: { projects: subjects, ...state } });
    if (isRepeat) s.tap();
    for (const action of actions) s.app.state = appReducer(s.app.state, action);
    s.view.unmount();
    const before_ = s.app.state;
    release(); await settle();
    return { app: s.app, before: before_, added: s.app.state.flashcards.filter((c) => !before_.flashcards.includes(c)) };
  }
  const SAVE = { type: 'SAVE_CURRENT_PROJECT' };
  const toB = [SAVE, { type: 'LOAD_PROJECT', payload: 'p-b' }];
  const removed = (id) => ({ type: 'DELETE_PROJECT', payload: id });

  for (const isRepeat of [false, true]) {
    it(`Fach gewechselt (${isRepeat ? 'Wiederholung' : 'erster Abschluss'}): Karten in A, aktives Fach bleibt B, B löschen nimmt sie nicht mit`, async () => {
      const { app, added } = await answerAfter(toB, { isRepeat });
      assert.deepEqual(added.map((c) => c.projectId), ['p-a', 'p-a']);
      assert.equal(app.state.activeProjectId, 'p-b');
      assert.equal(app.state.blocks[0].title, 'Fotosynthese');
      const afterDelete = appReducer(app.state, removed('p-b'));
      assert.deepEqual(afterDelete.flashcards.map((c) => c.projectId), [undefined, 'p-a', 'p-a']);
    });
  }
  it('„Neues Fach“: Karten in A, das neue Fach bekommt weder Karten noch eine Nummer', async () => {
    const { app, added } = await answerAfter([SAVE, { type: 'START_NEW_PROJECT' }]);
    assert.deepEqual(added.map((c) => c.projectId), ['p-a', 'p-a']);
    assert.equal(app.state.activeProjectId, null);
  });
  it('neues Material schon bestätigt: Karten in A, nicht im neuen Fach', async () => {
    const { app, added } = await answerAfter([SAVE, { type: 'START_NEW_PROJECT' }, { type: 'SET_MATERIAL', topic: 'C', materialText: 'x' },
      { type: 'ANALYSIS_SUCCESS', data: { subject: 'c', blocks: [{ id: 1, title: 'C1' }] } }, { type: 'CONFIRM_MATERIAL' }]);
    assert.deepEqual(added.map((c) => c.projectId), ['p-a', 'p-a']);
    assert.ok(app.state.activeProjectId && app.state.activeProjectId !== 'p-a');
  });
  it('Fach inzwischen gelöscht: keine Karten, kein Absturz, Stand unverändert', async () => {
    for (const actions of [[SAVE, removed('p-a')], [...toB, removed('p-a')], [SAVE, removed('p-a'), removed('p-b')]]) {
      const { app, before: before_ } = await answerAfter(actions);
      assert.equal(JSON.stringify(app.state), JSON.stringify(before_));
    }
  });
  it('kein Wechsel oder wieder zurück in A: wie bisher', async () => {
    for (const actions of [[], [...toB, SAVE, { type: 'LOAD_PROJECT', payload: 'p-a' }]]) {
      const { app, added } = await answerAfter(actions);
      assert.deepEqual(added.map((c) => c.projectId), ['p-a', 'p-a']);
      assert.equal(app.state.activeProjectId, 'p-a');
    }
  });
  it('die Begriffs-Sperre gilt im ursprünglichen Fach, nicht im aktiven', async () => {
    const { added } = await answerAfter(toB, { cards: [{ ...stored('a', 'A'), question: 'Andere Frage?' }] });
    assert.deepEqual(added.map((c) => c.concept), ['B']);
  });
  it('Aufrufer ohne projectId: Ergebnis wie bisher', () => {
    const state = { ...initialState, activeProjectId: 'p-b', projects: subjects, blocks: [other], flashcards: [cardB] };
    const next = appReducer(state, { type: 'ADD_FLASHCARDS', payload: [{ ...model('Neu'), id: 'n', blockId: 1, blockTitle: 'Fotosynthese' }] });
    assert.equal(next.flashcards[1].projectId, 'p-b');
  });
  it('App.jsx reicht das Fach weiter', () => {
    assert.match(readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8'), /onAddFlashcards=\{\(cards, projectId\) => dispatchGuarded\(\{ type: 'ADD_FLASHCARDS', payload: cards, projectId \}\)\}/);
  });
  it('200 zufällige Stände: vorhandene Karten byte-gleich, nie im falschen Fach, Reducer zweimal gleich', async () => {
    const rng = (n) => () => (n = (n * 16807) % 2147483647) / 2147483647;
    let grown = 0;
    for (let n = 1; n <= 200; n++) {
      const r = rng(n); const pick = (values) => values[Math.floor(r() * values.length)];
      const cards = Array.from({ length: Math.floor(r() * 6) }, (_, i) => stored(`alt${i}`, pick(['A', 'B', 'C']), {
        blockTitle: pick(['Zellmembran', 'Fotosynthese']), projectId: pick([undefined, 'p-a', 'p-b']), status: pick(['new', 'review', 'mastered']), difficulty: pick(['leicht', 1 + r() * 9]),
        fsrs: { reps: Math.floor(r() * 5), stability: r() * 30, difficulty: 1 + r() * 9, due: '2027-01-10T08:00:00.000Z' } }));
      const actions = pick([[], toB, [SAVE, { type: 'START_NEW_PROJECT' }], [...toB, removed('p-a')]]);
      const { app, before: before_, added } = await answerAfter(actions, { cards, reply: [model(pick(['A', 'Neu'])), model(pick(['B', 'Neu2']))] });
      assert.equal(JSON.stringify(app.state.flashcards.slice(0, before_.flashcards.length)), JSON.stringify(before_.flashcards), `Startwert ${n}`);
      assert.ok(added.every((c) => c.projectId === 'p-a'), `Startwert ${n}`);
      assert.deepEqual(appReducer(app.state, app.last), app.state, `Startwert ${n}: zweimal`);
      if (added.length) grown++;
    }
    assert.ok(grown > 50, `nur ${grown} Läufe mit neuen Karten`);
  });
});

describe('Frisches Fach: Nummer steht vor dem ersten Karten-Aufruf (live 22.12.2026, Nachtrag zu #126)', () => {
  // Live: Block direkt aus der Analyse-Ansicht gestartet (START_BLOCK ohne CONFIRM_MATERIAL). Das Fach hatte beim
  // Start des Aufrufs keine Nummer, „Neues Fach“ speicherte es unter einer, die Karten bekamen eine andere.
  const stock = { id: 'p-b', topic: 'B', goalType: 'understand', blocks: [{ id: 1, title: 'Fotosynthese', status: 'completed' }], recommendedOrder: [1] };
  const legacy = { ...stored('alt', 'Alt'), projectId: undefined, difficulty: 2.11810397, fsrs: { reps: 5, stability: 20.5, difficulty: 6.2 } };
  const run = (state, actions) => actions.reduce(appReducer, state);
  const START = { type: 'START_BLOCK', blockId: 1 };
  const analysed = (over = {}) => run({ ...initialState, flashcards: [legacy], ...over }, [
    { type: 'SET_MATERIAL', topic: 'Zelle', materialText: 'x' },
    { type: 'ANALYSIS_SUCCESS', data: { subject: 'biologie', blocks: [{ id: 1, title: 'Zellmembran', content: 'Inhalt' }], recommendedOrder: [1] } },
  ]);
  const tick = () => new Promise((r) => setTimeout(r, 3)); // die Nummer ist die Uhrzeit: ohne Pause fiele der Fehler nicht auf

  async function lateAnswer(start, leave) {
    let release;
    answer = () => new Promise((r) => { release = () => r(json({ data: { flashcards: [model('A'), model('B')] } })); });
    const done = run(start, [START, { type: 'BLOCK_FINISHED', blockId: 1, status: 'grosse_luecken' }]);
    const s = screen({ isRepeat: false, state: done, cards: done.flashcards });
    await tick();
    s.app.state = run(s.app.state, [{ type: 'RETURN_TO_DASHBOARD' }, { type: 'SAVE_CURRENT_PROJECT' }, ...leave]);
    s.view.unmount();
    await tick();
    const before_ = s.app.state;
    release(); await settle();
    const own = before_.projects.find((p) => p.topic === 'Zelle');
    return { state: s.app.state, before: before_, own, added: s.app.state.flashcards.slice(before_.flashcards.length) };
  }
  for (const [name, leave, active] of [
    ['„Neues Fach“', [{ type: 'START_NEW_PROJECT' }], null],
    ['ein vorhandenes Fach', [{ type: 'LOAD_PROJECT', payload: 'p-b' }], 'p-b'],
  ]) {
    it(`Wechsel zu ${name} während des Aufrufs: Karten tragen die Nummer des gespeicherten Fachs`, async () => {
      const { state, before: before_, own, added } = await lateAnswer(analysed({ projects: [stock] }), leave);
      assert.deepEqual(added.map((c) => c.projectId), [own.id, own.id]);
      assert.equal(state.activeProjectId, active);
      assert.equal(JSON.stringify(state.projects), JSON.stringify(before_.projects));
      assert.equal(JSON.stringify(state.flashcards[0]), JSON.stringify(legacy), 'Altkarte unberührt');
    });
  }
  it('START_BLOCK vergibt die Nummer einmal; Speichern übernimmt sie, ein zweiter Start ändert sie nicht', () => {
    const s = run(analysed(), [START]);
    assert.ok(s.activeProjectId);
    const saved = run(s, [{ type: 'SAVE_CURRENT_PROJECT' }]);
    assert.deepEqual([saved.projects.length, saved.projects[0].id, saved.activeProjectId], [1, s.activeProjectId, s.activeProjectId]);
    assert.equal(run(saved, [START]).activeProjectId, s.activeProjectId);
  });
  it('alter gespeicherter Stand ohne Nummer: sie entsteht beim Blockstart, sonst ändert sich nichts', () => {
    const old = { ...initialState, topic: 'Zelle', blocks: [block], flashcards: [legacy], activeProjectId: null };
    const { activeProjectId, screen: _s, currentBlockId, ...rest } = run(old, [START]);
    const { activeProjectId: _a, screen: _o, currentBlockId: _c, ...same } = old;
    assert.ok(activeProjectId); assert.equal(currentBlockId, 1);
    assert.equal(JSON.stringify(rest), JSON.stringify(same));
  });
  it('neu analysiert, die alte Nummer zeigt noch auf ein Fach mit erledigtem Block: der Blockstart nimmt eine neue', () => {
    const s = run(analysed({ projects: [stock], activeProjectId: 'p-b' }), [START, { type: 'SAVE_CURRENT_PROJECT' }]);
    assert.notEqual(s.activeProjectId, 'p-b');
    assert.equal(JSON.stringify(s.projects[0]), JSON.stringify(stock));
  });
  it('200 zufällige Stände: Blockstart ändert keine Karte, kein Fach und keinen FSRS-Wert', () => {
    let given = 0;
    for (let n = 1; n <= 200; n++) {
      let x = n; const r = () => (x = (x * 16807) % 2147483647) / 2147483647; const pick = (v) => v[Math.floor(r() * v.length)];
      const flashcards = Array.from({ length: Math.floor(r() * 7) }, (_, i) => stored(`c${i}`, pick(['A', 'B']), {
        projectId: pick([undefined, 'p-a', 'p-b']), aspect: pick([undefined, 'verstehen', 'anwenden']), difficulty: pick(['leicht', 1 + r() * 9]),
        fsrs: pick([undefined, { reps: Math.floor(r() * 9), stability: r() * 40, difficulty: 1 + r() * 9, due: '2027-01-10T08:00:00.000Z' }]) }));
      const state = { ...initialState, blocks: [{ ...block, status: pick(['not-started', 'in-progress', 'completed']) }], flashcards, projects: pick([[], [stock]]), activeProjectId: pick([null, 'p-a', 'p-b']) };
      const once = appReducer(state, START);
      assert.equal(JSON.stringify([once.flashcards, once.projects]), JSON.stringify([flashcards, state.projects]), `Startwert ${n}`);
      assert.ok(once.activeProjectId, `Startwert ${n}`);
      assert.deepEqual(appReducer(once, START), once, `Startwert ${n}: zweimal`);
      if (once.activeProjectId !== state.activeProjectId) given++;
    }
    assert.ok(given > 50, `nur ${given} neue Nummern`);
  });
});
