/**
 * Karteninflation: Wer denselben Block mehrmals abschließt, bekommt jedes Mal neue Karteikarten.
 * Seit #106 haben neue Karten eindeutige Nummern, es gibt aber keine Obergrenze (weder je Abschluss,
 * je Block, je Fach noch gesamt); der Server schützt nur die Größe (1 MB Zustand, server/index.js:1155).
 * Gemessen am 15.12.2026 (KI nachgestellt, echter Reducer, echte Block-Abschluss-Ansicht):
 * 10 Abschlüsse desselben Blocks mit denselben Lücken = 40 Karten, alle sofort fällig.
 *
 * Diese Tests beschreiben die ERWARTETE Obergrenze. Sie sind als `todo` markiert (erwartet rot):
 * CI bleibt grün, die Ausgabe zeigt, dass sie noch fehlschlagen. Kein Fix in diesem PR.
 * Die Zahlen sind ein Vorschlag, der Wert ist offen (Entscheidung des Inhabers).
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const realFetch = globalThis.fetch;
const MAX_NEW_PER_COMPLETION = 5;  // Vorschlag: die gemessene Antwort hatte 3 bis 5 Karten je Aufruf
const MAX_ACTIVE_PER_BLOCK = 10;   // Vorschlag: nicht gemeisterte Karten je Block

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
const modelCards = (n) => Array.from({ length: n }, (_, i) => ({ id: String(i + 1), concept: `Begriff ${i + 1}`, question: `Frage ${i + 1}?`, answer: 'A.', hint: 'H.', difficulty: 'leicht' }));

/** Ein Abschluss mit Lücken: wie die echte Ansicht (KI nachgestellt, immer dieselben n Karten). */
async function complete(state, n) {
  globalThis.fetch = async () => new Response(JSON.stringify({ data: { flashcards: modelCards(n) } }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  const payload = await new Promise((resolve) => BlockCompletePhase({
    block, result: { status: 'grosse_luecken', uncertainPoints: ['Lücke'], goodPoints: [] }, allBlocks: state.blocks,
    onContinue() {}, onPause() {}, onAddFlashcards: resolve,
  }));
  globalThis.fetch = realFetch;
  return appReducer(state, { type: 'ADD_FLASHCARDS', payload });
}

describe('Obergrenze für neue Karteikarten (Vorschlag, erwartet rot)', () => {
  it('ein Abschluss erzeugt höchstens fünf neue Karten, auch wenn das Modell mehr liefert', { todo: 'Obergrenze je Abschluss fehlt' }, async () => {
    const s = await complete({ ...initialState, blocks: [block] }, 8);
    assert.ok(s.flashcards.length <= MAX_NEW_PER_COMPLETION, `${s.flashcards.length} Karten, erlaubt ${MAX_NEW_PER_COMPLETION}`);
  });

  it('derselbe Block zehnmal mit denselben Lücken: höchstens zehn aktive Karten', { todo: 'Obergrenze je Block fehlt' }, async () => {
    let s = { ...initialState, blocks: [block] };
    for (let i = 0; i < 10; i++) s = await complete(s, 4);
    const active = s.flashcards.filter((c) => c.blockId === block.id && c.status !== 'mastered');
    assert.ok(active.length <= MAX_ACTIVE_PER_BLOCK, `${active.length} aktive Karten für einen Block, erlaubt ${MAX_ACTIVE_PER_BLOCK}`);
  });

  it('Kontrolle: schon der erste Abschluss bringt die neuen Karten, die Grenze darf ihn nicht leeren', async () => {
    const s = await complete({ ...initialState, blocks: [block] }, 4);
    assert.equal(s.flashcards.length, 4);
  });
});
