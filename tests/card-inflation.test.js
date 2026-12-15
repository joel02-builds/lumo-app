/**
 * Karteninflation: Wer denselben Block mehrmals abschließt, bekam jedes Mal neue Karteikarten.
 * Seit #106 haben neue Karten eindeutige Nummern; gemessen am 15.12.2026 (KI nachgestellt, echter
 * Reducer, echte Block-Abschluss-Ansicht): 10 Abschlüsse desselben Blocks mit denselben Lücken = 40 Karten.
 *
 * Jetzt (src/utils/cardLimits.js): Eine neue Karte mit derselben Frage wie eine vorhandene Karte desselben
 * Blocks entsteht nicht (normalisiert: Groß-/Kleinschreibung, Satzzeichen, Leerraum), und ein Abschluss legt
 * höchstens 5 neue Karten an. Bestehende Karten bleiben unberührt (byte-gleich).
 *
 * Bewusst offen (als `todo` markiert, erwartet rot): Eine Obergrenze je Block gegen UMFORMULIERTE Fragen.
 * Ob sie nötig ist, zeigt erst eine Messung am echten Modell; sie ließ sich am 15.12.2026 nicht machen
 * (Test-Schlüssel meldete „Nutzungslimit erreicht“).
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const realFetch = globalThis.fetch;
const MAX_NEW_PER_COMPLETION = 5;
const MAX_ACTIVE_PER_BLOCK = 10; // nur für das offene Todo unten, noch kein Beschluss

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
    assert.ok(s.flashcards.filter((c) => c.blockId === block.id).length <= MAX_ACTIVE_PER_BLOCK);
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

  it('eine andere Frage derselben Karte wird angelegt (Umformulierung ist nicht textgleich)', async () => {
    let s = await complete(fresh(), 4);
    s = await complete(s, 4, 'Erkläre: ');
    assert.equal(s.flashcards.length, 8);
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

describe('Noch offen (erwartet rot, Entscheidung nach Messung am echten Modell)', () => {
  it('derselbe Block zehnmal, jedes Mal UMFORMULIERT: höchstens zehn aktive Karten', { todo: 'Obergrenze je Block: erst nach Messung, ob nötig' }, async () => {
    let s = fresh();
    for (let i = 0; i < 10; i++) s = await complete(s, 4, `Variante ${i}: `);
    const active = s.flashcards.filter((c) => c.blockId === block.id && c.status !== 'mastered');
    assert.ok(active.length <= MAX_ACTIVE_PER_BLOCK, `${active.length} aktive Karten für einen Block, vorgeschlagen ${MAX_ACTIVE_PER_BLOCK}`);
  });
});
