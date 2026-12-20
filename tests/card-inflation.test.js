/**
 * Karteninflation: Wer denselben Block mehrmals abschließt, bekam jedes Mal neue Karteikarten.
 * Seit #106 haben neue Karten eindeutige Nummern; gemessen am 15.12.2026 (KI nachgestellt, echter
 * Reducer, echte Block-Abschluss-Ansicht): 10 Abschlüsse desselben Blocks mit denselben Lücken = 40 Karten.
 *
 * Jetzt (src/utils/cardLimits.js): Eine neue Karte mit derselben Frage wie eine vorhandene Karte desselben
 * Blocks entsteht nicht (normalisiert: Groß-/Kleinschreibung, Satzzeichen, Leerraum), und ein Abschluss legt
 * höchstens 5 neue Karten an. Bestehende Karten bleiben unberührt (byte-gleich).
 *
 * Seit 20.12.2026 (docs/PLAN-KARTEN-IDENTITAET.md, Schritt 2 und 3) zusätzlich: Liegt im selben Fach und
 * Block schon eine offene Karte mit gleichem Begriff und gleicher Art, entsteht keine weitere. Damit sind
 * UMFORMULIERTE Fragen erfasst, solange der Begriff gleich bleibt. Ob das Modell ihn gleich lässt, ist am
 * echten Modell nicht gemessen. Eine Obergrenze je Block gibt es weiterhin nicht.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const realFetch = globalThis.fetch;
const MAX_NEW_PER_COMPLETION = 5;

let vite, BlockCompletePhase, appReducer, initialState;
before(async () => {
  vite = await createServer({
    configFile: false, root, logLevel: 'silent', appType: 'custom',
    server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] },
    resolve: { alias: [{ find: /^react$/, replacement: fileURLToPath(new URL('./helpers/hooksNow.js', import.meta.url)) }] },
  });
  ({ default: BlockCompletePhase } = await vite.ssrLoadModule('/src/screens/session/BlockCompletePhase.jsx'));
  ({ appReducer, initialState } = await vite.ssrLoadModule('/src/state/appReducer.js'));
});
after(async () => { globalThis.fetch = realFetch; await vite.close(); });

const block = { id: 1, title: 'Generalstände', subject: 'Geschichte', content: 'Inhalt', status: 'not-started' };
/** Antwort des Modells: n Karten; `wording` ändert nur die Formulierung der Fragen, nicht die Begriffe. */
const modelCards = (n, wording = '') => Array.from({ length: n }, (_, i) => ({ id: String(i + 1), concept: `Begriff ${i + 1}`, question: `${wording}Frage ${i + 1}?`, answer: 'A.', hint: 'H.', difficulty: 'leicht' }));

/** Ein Abschluss mit Lücken: wie die echte Ansicht (KI nachgestellt). */
async function complete(state, n, wording = '', theBlock = block) {
  globalThis.fetch = async () => new Response(JSON.stringify({ data: { flashcards: modelCards(n, wording) } }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  const payload = await new Promise((resolve) => BlockCompletePhase({
    block: theBlock, result: { status: 'grosse_luecken', uncertainPoints: ['Lücke'], goodPoints: [] }, allBlocks: state.blocks,
    onContinue() {}, onPause() {}, onAddFlashcards: resolve,
  }));
  globalThis.fetch = realFetch;
  return appReducer(state, { type: 'ADD_FLASHCARDS', payload });
}
const fresh = () => ({ ...initialState, blocks: [block] });

describe('Karteninflation: Regeln gegen zu viele Karten', () => {
  it('ein Abschluss erzeugt höchstens fünf neue Karten, auch wenn das Modell mehr liefert', async () => {
    const s = await complete(fresh(), 8);
    assert.equal(s.flashcards.length, MAX_NEW_PER_COMPLETION);
    assert.deepEqual(s.flashcards.map((c) => c.concept), ['Begriff 1', 'Begriff 2', 'Begriff 3', 'Begriff 4', 'Begriff 5'], 'die ersten fünf');
  });

  it('die Grenze steht an einer Stelle (Konstante) und ist 5', async () => {
    const { MAX_NEW_CARDS_PER_COMPLETION } = await vite.ssrLoadModule('/src/utils/cardLimits.js');
    assert.equal(MAX_NEW_CARDS_PER_COMPLETION, 5);
  });

  it('derselbe Block zehnmal mit denselben Lücken: es bleibt bei den ersten vier Karten', async () => {
    let s = fresh();
    for (let i = 0; i < 10; i++) s = await complete(s, 4);
    assert.equal(s.flashcards.length, 4);
  });

  it('schon der erste Abschluss bringt seine Karten (die Regeln leeren ihn nicht)', async () => {
    const s = await complete(fresh(), 4);
    assert.equal(s.flashcards.length, 4);
  });

  it('textgleich heißt normalisiert: Großschreibung, Satzzeichen und Leerraum zählen nicht', async () => {
    let s = await complete(fresh(), 1);
    const q = s.flashcards[0].question; // „Frage 1?“
    const variants = [q.toUpperCase(), q.replace('?', ''), `  ${q.replace(' ', '   ')}  `, q.replace('?', ' ?!')];
    for (const v of variants) {
      const again = appReducer(s, { type: 'ADD_FLASHCARDS', payload: [{ ...s.flashcards[0], id: `x-${v}`, question: v }] });
      assert.equal(again.flashcards.length, 1, `„${v}“ gilt als gleiche Frage`);
    }
  });

  it('dieselbe Lücke nur umformuliert (gleicher Begriff, gleiche Art): keine neue Karte', async () => {
    let s = await complete(fresh(), 4);
    s = await complete(s, 4, 'Erkläre: ');
    assert.equal(s.flashcards.length, 4);
  });

  it('derselbe Block zehnmal, jedes Mal umformuliert: es bleibt bei vier Karten', async () => {
    let s = fresh();
    for (let i = 0; i < 10; i++) s = await complete(s, 4, `Variante ${i}: `);
    assert.equal(s.flashcards.length, 4);
  });

  it('dieselbe Frage in einem anderen Block oder Fach wird angelegt', async () => {
    let s = await complete(fresh(), 3);
    const otherBlock = { ...block, id: 2, title: 'Bastille' };
    s = await complete({ ...s, blocks: [block, otherBlock] }, 3, '', otherBlock);
    assert.equal(s.flashcards.length, 6, 'anderer Block');
    const otherSubject = { ...block, title: 'Zellmembran', subject: 'Biologie' }; // wieder Blocknummer 1, anderer Titel
    s = await complete(s, 3, '', otherSubject);
    assert.equal(s.flashcards.length, 9, 'anderes Fach mit derselben Blocknummer');
  });

  it('Alt-Daten bleiben byte-gleich, auch mit FSRS und Fälligkeit; Doppel werden nicht angelegt', async () => {
    const old = (id, q) => ({ id, blockId: 1, blockTitle: 'Generalstände', concept: 'alt', question: q, answer: 'A.', hint: 'H.', difficulty: 'leicht', status: 'review', reviewCount: 3, nextReview: '2027-01-10T08:00:00.000Z', lastReviewed: '2026-12-10T08:00:00.000Z', fsrs: { reps: 3, lapses: 0, state: 2, stability: 30.5, difficulty: 4.2, due: '2027-01-10T08:00:00.000Z', last_review: '2026-12-10T08:00:00.000Z' } });
    const start = { ...fresh(), flashcards: [old('1-1', 'Frage 1?'), old('1-2', 'Ganz andere Frage?')] };
    const before = JSON.stringify(start.flashcards);
    const s = await complete(start, 4); // Frage 1? ist schon da
    assert.equal(JSON.stringify(s.flashcards.slice(0, 2)), before);
    assert.equal(s.flashcards.length, 2 + 3, 'nur drei neue (Frage 1? war ein Doppel)');
  });

  it('dieselbe Meldung zweimal: nichts doppelt', async () => {
    const s = await complete(fresh(), 4);
    const again = appReducer(s, { type: 'ADD_FLASHCARDS', payload: s.flashcards });
    assert.equal(again.flashcards.length, 4);
  });

  it('Karten ohne Frage oder ohne Blocknummer werden nie als Doppel verworfen', () => {
    const s0 = { ...fresh(), flashcards: [{ id: 'a', blockId: 1, blockTitle: 'T', question: '' }, { id: 'b', question: 'Hallo?' }] };
    const s = appReducer(s0, { type: 'ADD_FLASHCARDS', payload: [{ id: 'c', blockId: 1, blockTitle: 'T', question: '' }, { id: 'd', question: 'Hallo?' }] });
    assert.equal(s.flashcards.length, 4);
  });
});

describe('Begriffs-Sperre und Karten-Art', () => {
  const have = (extra = {}) => ({ id: 'alt', blockId: 1, blockTitle: 'Generalstände', concept: 'Ballhausschwur', question: 'Was?', status: 'new', ...extra });
  const next = (extra = {}) => ({ id: 'neu', blockId: 1, blockTitle: 'Generalstände', concept: 'Ballhausschwur', question: 'Ganz anders?', ...extra });
  const add = (cards, incoming, state = {}) => appReducer({ ...fresh(), activeProjectId: 'p-a', flashcards: cards, ...state }, { type: 'ADD_FLASHCARDS', payload: incoming });
  const added = (cards, incoming, state) => add(cards, incoming, state).flashcards.length - cards.length;

  it('je Begriff eine offene Karte je Art; ohne Art gilt „verstehen“', () => {
    assert.equal(added([have()], [next()]), 0, 'alte Karte ohne Art');
    assert.equal(added([have({ aspect: 'verstehen' })], [next({ aspect: 'verstehen' })]), 0);
    assert.equal(added([have()], [next({ aspect: 'anwenden' })]), 1);
    assert.equal(added([have(), have({ id: 'alt2', question: 'Wie?', aspect: 'anwenden' })], [next({ aspect: 'anwenden' })]), 0);
    assert.equal(added([], [next(), next({ id: 'neu2', question: 'Noch anders?' })]), 1, 'auch innerhalb eines Schubs');
  });
  it('gemeistert sperrt nicht: die Lücke bekommt wieder eine Karte, die alte bleibt byte-gleich', () => {
    const old = have({ status: 'mastered', fsrs: { reps: 6, stability: 40 } });
    const s = add([old], [next()]);
    assert.equal(s.flashcards.length, 2);
    assert.equal(JSON.stringify(s.flashcards[0]), JSON.stringify(old));
  });
  it('anderes Fach sperrt nicht; alte Karte ohne Fach im selben Block sperrt', () => {
    assert.equal(added([have({ projectId: 'p-b' })], [next()]), 1);
    assert.equal(added([have({ projectId: 'p-a' })], [next()]), 0);
    assert.equal(added([have()], [next()]), 0);
    assert.equal(added([have({ blockTitle: 'Zellmembran' })], [next()]), 1, 'anderer Block mit derselben Nummer');
  });
  it('Begriff wird normalisiert verglichen; ein leerer Begriff sperrt nie', () => {
    assert.equal(added([have()], [next({ concept: '  ballhaus-SCHWUR ' })]), 1, 'Trennung im Wort ist ein anderer Begriff');
    assert.equal(added([have()], [next({ concept: ' BALLHAUSSCHWUR! ' })]), 0);
    assert.equal(added([have({ concept: '' })], [next({ concept: '' })]), 1);
  });
  it('200 zufällige Stände: keine vorhandene Karte ändert sich, und der Fach-Schutz meldet genau dann, wenn der Reducer ein neues Fach anlegt', async () => {
    const { guardedBlocksFor } = await vite.ssrLoadModule('/src/utils/projectGuard.js');
    const rng = (seed) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let seed = 1; seed <= 200; seed++) {
      const r = rng(seed);
      const pick = (list) => list[Math.floor(r() * list.length)];
      const card = (id) => ({ id, blockId: pick([1, 2]), blockTitle: pick(['Generalstände', 'Bastille']), concept: pick(['A', 'B', 'C']), question: `Frage ${pick([1, 2, 3, 4])}?`,
        aspect: pick([undefined, 'verstehen', 'anwenden']), projectId: pick([undefined, 'p-a', 'p-b']), status: pick(['new', 'review', 'mastered']),
        fsrs: { reps: Math.floor(r() * 5), stability: r() * 30, difficulty: 1 + r() * 9, due: '2027-01-10T08:00:00.000Z' } });
      const done = { ...block, status: 'completed' };
      const state = { ...initialState, activeProjectId: pick(['p-a', 'p-b', null]), blocks: [pick([block, done])],
        projects: [{ id: 'p-a', blocks: [done] }, { id: 'p-b', blocks: [block] }], flashcards: Array.from({ length: Math.floor(r() * 8) }, (_, i) => card(`alt${i}`)) };
      const action = { type: 'ADD_FLASHCARDS', payload: Array.from({ length: Math.floor(r() * 4) }, (_, i) => ({ ...card(`neu${i}`), projectId: undefined, status: 'new' })) };
      const before_ = JSON.stringify(state.flashcards);
      const s = appReducer(state, action);
      assert.equal(JSON.stringify(s.flashcards.slice(0, state.flashcards.length)), before_, `Startwert ${seed}`);
      const newSubject = s.flashcards.length > state.flashcards.length && state.activeProjectId && s.activeProjectId !== state.activeProjectId;
      assert.equal(guardedBlocksFor(state, action) > 0, Boolean(newSubject), `Startwert ${seed}`);
    }
  });
});

describe('Vorhandene Begriffe gehen an die Kartenerzeugung', () => {
  /** Die echte Ansicht; zurück kommen die gesendete Anfrage und die gemeldeten Karten. */
  async function view(existingCards, answer) {
    let sent;
    globalThis.fetch = async (url, opts) => { sent = JSON.parse(opts.body); return new Response(JSON.stringify({ data: { flashcards: answer } }), { status: 200, headers: { 'Content-Type': 'application/json' } }); };
    const payload = await new Promise((resolve) => BlockCompletePhase({ block, result: { status: 'grosse_luecken', uncertainPoints: ['Lücke'], goodPoints: [] }, allBlocks: [block], existingCards, onContinue() {}, onPause() {}, onAddFlashcards: resolve }));
    globalThis.fetch = realFetch;
    return { sent, payload };
  }

  it('gesendet werden nur Begriff und Art, jedes Paar einmal; Antwort ohne Art wird „verstehen“', async () => {
    const { sent, payload } = await view(
      [{ concept: 'Ballhausschwur', question: 'Geheim?', fsrs: { reps: 2 } }, { concept: 'ballhausschwur', aspect: 'verstehen' }, { concept: 'Ballhausschwur', aspect: 'anwenden' }, { concept: '' }],
      modelCards(2).map((c, i) => (i ? { ...c, aspect: 'anwenden' } : c)),
    );
    assert.deepEqual(sent.existingCards, [{ concept: 'ballhausschwur', aspect: 'verstehen' }, { concept: 'Ballhausschwur', aspect: 'anwenden' }]);
    assert.deepEqual(payload.map((c) => c.aspect), ['verstehen', 'anwenden']);
  });
  it('höchstens zehn Einträge, die zuletzt angelegten; ohne Karten eine leere Liste', async () => {
    const many = Array.from({ length: 14 }, (_, i) => ({ concept: `K${i}` }));
    assert.deepEqual((await view(many, modelCards(1))).sent.existingCards.map((c) => c.concept), many.slice(4).map((c) => c.concept));
    assert.deepEqual((await view(undefined, modelCards(1))).sent.existingCards, []);
  });
  it('offene Karten des Blocks im aktuellen Fach; die Sitzung reicht genau diese weiter', async () => {
    const { openCardsOfBlock } = await vite.ssrLoadModule('/src/utils/cardLimits.js');
    const c = (id, extra) => ({ id, blockId: 1, blockTitle: 'Generalstände', ...extra });
    const all = [c('mein', { projectId: 'p-a' }), c('alt', {}), c('fremd', { projectId: 'p-b' }), c('fertig', { status: 'mastered' }), c('anderer', { blockTitle: 'Bastille' })];
    assert.deepEqual(openCardsOfBlock(all, block, 'p-a').map((x) => x.id), ['mein', 'alt']);
    const { readFileSync } = await import('node:fs');
    assert.match(readFileSync(new URL('../src/screens/session/SessionScreen.jsx', import.meta.url), 'utf8'), /existingCards=\{openCardsOfBlock\(flashcards, block, activeProjectId\)\}/);
  });
});

describe('Messskript (nur mit nachgestellter KI)', () => {
  const client = (seen) => ({ messages: { stream: (params) => { seen.push(params); return { finalMessage: async () => ({ usage: { input_tokens: 1500, output_tokens: 500 }, content: [{ type: 'text', text: JSON.stringify({ flashcards: modelCards(2) }) }] }) }; } } });

  it('21 Aufrufe, die wichtigsten zuerst; Zuordnung und Sperre wie in der App', async () => {
    const { run, CALLS } = await import('../scripts/flashcard-concepts-eval.mjs');
    const seen = [];
    const out = await run(client(seen), { limit: 1 });
    assert.equal(CALLS, 21);
    assert.equal(seen.length, 21);
    assert.equal(seen.filter((p) => p.messages[0].content.includes('Vorhandene Karteikarten')).length, 15, 'jede Wiederholung mit Liste');
    assert.deepEqual(out.results.filter((r) => r.newGap).map((r) => [r.call, r.block, r.variant]), [[8, 'F1', 'b'], [12, 'G1', 'b']]);
    assert.deepEqual(out.results.filter((r) => r.extra).map((r) => [r.call, r.block, r.completion]), [[4, 'Z1', 4]]);
    assert.deepEqual(out.results[1].cards.map((c) => c.decision), ['gesperrt: Frage', 'gesperrt: Frage']);
    assert.ok(Math.abs(out.cost - 21 * 0.012) < 1e-9);
  });
  it('die Zuordnung des Modells zählt wie in der Route: gleiche Art gesperrt, ungültige gezählt', async () => {
    const { run } = await import('../scripts/flashcard-concepts-eval.mjs');
    let n = 0;
    const answers = [[{ concept: 'Alt', question: 'A?', aspect: 'verstehen' }], [{ concept: 'Neu', question: 'B?', aspect: 'verstehen', covers_concept: 'ALT' }, { concept: 'Anders', question: 'C?', aspect: 'anwenden', covers_concept: 'Alt' }, { concept: 'Fremd', question: 'D?', aspect: 'verstehen', covers_concept: 'gibt es nicht' }]];
    const mock = { messages: { stream: () => ({ finalMessage: async () => ({ usage: { input_tokens: 1, output_tokens: 1 }, content: [{ type: 'text', text: JSON.stringify({ flashcards: answers[n++] ?? [] }) }] }) }) } };
    const second = (await run(mock, { limit: 1 })).results[1];
    assert.deepEqual(second.cards.map((c) => [c.coverage, c.decision, c.storedConcept]), [['gültig', 'gesperrt: Zuordnung', null], ['gültig', 'angelegt', 'Alt'], ['ungültig', 'angelegt', 'Fremd']]);
    assert.deepEqual([second.delivered, second.invalid, second.created], [3, 1, 2]);
  });
  it('die Kostengrenze bricht vor dem Überschreiten ab; die Schätzung rechnet gegen die Konsolen-Zahl', async () => {
    const { run, estimate } = await import('../scripts/flashcard-concepts-eval.mjs');
    const seen = [];
    const out = await run(client(seen), { limit: 0.05 });
    assert.equal(out.aborted, 'Kostengrenze');
    assert.ok(out.cost <= 0.05 * 0.95, String(out.cost));
    const e = estimate({ limit: 0.3, consoleUsed: 8.1, consoleLimit: 10 });
    assert.deepEqual([e.calls, +e.expected.toFixed(3), +e.after.toFixed(3), +e.atMost.toFixed(3)], [21, 0.252, 8.352, 8.385]);
  });
  it('ein API-Fehler (Guthaben) bricht sofort ab, ohne weitere Aufrufe', async () => {
    const { run } = await import('../scripts/flashcard-concepts-eval.mjs');
    let n = 0;
    const failing = { messages: { stream: () => ({ finalMessage: async () => { n += 1; throw Object.assign(new Error('credit balance is too low'), { status: 400 }); } }) } };
    const out = await run(failing, { limit: 1 });
    assert.deepEqual([n, out.calls, out.results.length, out.aborted], [1, 0, 0, 'Fehlerklasse billing (HTTP 400)']);
  });
});
