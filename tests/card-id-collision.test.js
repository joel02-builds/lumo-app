/**
 * LÜCKEN-TEST – heute ERWARTET ROT (als `todo` markiert, die CI bleibt grün). Kein Fix in diesem Zweig.
 *
 * Kartennummer = `${block.id}-${Modell-id}` (BlockCompletePhase.jsx). Blocknummern beginnen je Fach wieder
 * bei 1, ADD_FLASHCARDS verwirft gleiche Nummern still. Neue Karten eines zweiten Fachs (oder einer
 * Wiederholung desselben Blocks) gehen dadurch verloren.
 *
 * Damit die ECHTE Nummernvergabe läuft, wird die echte Komponente geladen. Ohne jsdom (keine neue
 * Abhängigkeit) sind nur Reacts Hooks ersetzt: Effekte laufen sofort. Die Modellantwort ist nachgestellt;
 * angenommen ist, dass das Modell je Aufruf wieder bei "1" zählt – das ist NICHT mit echter KI belegt.
 *
 * Wer den Fehler behebt: `todo` entfernen, dann müssen beide Fälle grün sein.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const realFetch = globalThis.fetch;
let vite, BlockCompletePhase, appReducer, initialState, calculateNextReview;
let answer = [];

before(async () => {
  vite = await createServer({
    configFile: false, root, logLevel: 'silent', appType: 'custom',
    server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] },
    resolve: { alias: [{ find: /^react$/, replacement: fileURLToPath(new URL('./helpers/hooksNow.js', import.meta.url)) }] },
  });
  ({ default: BlockCompletePhase } = await vite.ssrLoadModule('/src/screens/session/BlockCompletePhase.jsx'));
  ({ appReducer, initialState } = await vite.ssrLoadModule('/src/state/appReducer.js'));
  ({ calculateNextReview } = await vite.ssrLoadModule('/src/utils/fsrs.js'));
  globalThis.fetch = async () => new Response(JSON.stringify({ data: { flashcards: answer } }), { status: 200, headers: { 'Content-Type': 'application/json' } });
});
after(async () => { globalThis.fetch = realFetch; await vite.close(); });

/** Modellantwort: n Karten, je Aufruf wieder ab "1" gezählt. */
const modelCards = (label, n = 3) => Array.from({ length: n }, (_, i) => ({ id: String(i + 1), concept: `${label} K${i + 1}`, question: `${label} Frage ${i + 1}?`, answer: 'A.', hint: 'H.', difficulty: 'leicht' }));
const blocks = (fach) => [1, 2, 3, 4].map((id) => ({ id, title: `${fach} Block ${id}`, subject: fach, content: 'Inhalt', status: 'not-started' }));

/** Schließt einen Block mit Lücken ab, wie die echte Ansicht: sie erzeugt die Karten und meldet sie dem Reducer. */
async function finishBlock(state, block, label) {
  answer = modelCards(label);
  let next = state;
  await new Promise((resolve) => {
    BlockCompletePhase({
      block, result: { status: 'grosse_luecken', uncertainPoints: ['Lücke'], goodPoints: [] }, allBlocks: state.blocks,
      onContinue() {}, onPause() {},
      onAddFlashcards: (payload) => { next = appReducer(state, { type: 'ADD_FLASHCARDS', payload }); resolve(); },
    });
  });
  return next;
}

/** Fach A: vier Blöcke mit je drei Karten; die erste Karte einmal bewertet (FSRS). */
async function subjectA() {
  let s = { ...initialState, topic: 'Biologie', blocks: blocks('Biologie') };
  for (const b of s.blocks) s = await finishBlock(s, b, b.title);
  const first = s.flashcards[0];
  return appReducer(s, { type: 'UPDATE_FLASHCARD', payload: { id: first.id, updates: calculateNextReview(first, 2) } });
}

describe('Kartennummern kollidieren', { todo: 'Nr. 3: Nummer ohne Fach – neue Karten gehen still verloren' }, () => {
  it('zweites Fach: alle zwölf neuen Karten kommen dazu, die alten bleiben unverändert', async () => {
    const a = await subjectA();
    assert.equal(a.flashcards.length, 12);
    const before = JSON.stringify(a.flashcards);

    let s = appReducer(appReducer(a, { type: 'SAVE_CURRENT_PROJECT' }), { type: 'START_NEW_PROJECT' });
    s = { ...s, topic: 'Geschichte', blocks: blocks('Geschichte') };
    for (const b of s.blocks) s = await finishBlock(s, b, b.title);

    assert.equal(JSON.stringify(s.flashcards.slice(0, 12)), before, 'alte Karten samt FSRS unverändert');
    assert.equal(s.flashcards.length, 24);
  });

  it('gleicher Block noch einmal: neue Lücken ergeben neue Karten', async () => {
    let s = await subjectA();
    s = await finishBlock(s, s.blocks[0], 'zweiter Durchgang');
    assert.equal(s.flashcards.length, 15);
  });
});
