/**
 * Neue Karteikarten bekommen eine eindeutige Nummer (card-ids).
 *
 * Vorher: `${block.id}-${Modell-id}`. Das Modell zählt je Aufruf wieder ab "1" und jede Analyse ihre Blöcke
 * ab 1 (gemessen am 14.12.2026), ADD_FLASHCARDS verwirft gleiche Nummern still: Karten eines zweiten Fachs
 * oder eines wiederholten Blocks gingen verloren. Alte Karten behalten ihre Nummern.
 *
 * Damit die ECHTE Nummernvergabe läuft, wird die echte Komponente geladen. Ohne jsdom (keine neue
 * Abhängigkeit) sind nur Reacts Hooks ersetzt: Effekte laufen sofort. Die Modellantwort ist nachgestellt
 * (ids wie gemessen).
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const realFetch = globalThis.fetch;
let vite, BlockCompletePhase, appReducer, initialState, calculateNextReview, mergeStates, sendServerState, loadServerState;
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
  ({ mergeStates, sendServerState, loadServerState } = await vite.ssrLoadModule('/src/utils/serverSync.js'));
});
after(async () => { globalThis.fetch = realFetch; await vite.close(); });

/** Modellantwort: n Karten, je Aufruf wieder ab "1" gezählt. */
const modelCards = (label, n = 3) => Array.from({ length: n }, (_, i) => ({ id: String(i + 1), concept: `${label} K${i + 1}`, question: `${label} Frage ${i + 1}?`, answer: 'A.', hint: 'H.', difficulty: 'leicht' }));
const blocks = (fach) => [1, 2, 3, 4].map((id) => ({ id, title: `${fach} Block ${id}`, subject: fach, content: 'Inhalt', status: 'not-started' }));
const ids = (cards) => cards.map((c) => c.id);
const unique = (cards) => new Set(ids(cards)).size === cards.length;

/** Schließt einen Block mit Lücken ab, wie die echte Ansicht: sie erzeugt die Karten und meldet sie dem Reducer. */
async function finishBlock(state, block, label) {
  answer = modelCards(label);
  globalThis.fetch = async () => new Response(JSON.stringify({ data: { flashcards: answer } }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  const payload = await new Promise((resolve) => {
    BlockCompletePhase({
      block, result: { status: 'grosse_luecken', uncertainPoints: ['Lücke'], goodPoints: [] }, allBlocks: state.blocks,
      onContinue() {}, onPause() {}, onAddFlashcards: resolve,
    });
  });
  globalThis.fetch = realFetch;
  return appReducer(state, { type: 'ADD_FLASHCARDS', payload });
}

/** Fach A: vier Blöcke mit je drei Karten; die erste Karte einmal bewertet (FSRS). */
async function subjectA() {
  let s = { ...initialState, topic: 'Biologie', blocks: blocks('Biologie') };
  for (const b of s.blocks) s = await finishBlock(s, b, b.title);
  const first = s.flashcards[0];
  return appReducer(s, { type: 'UPDATE_FLASHCARD', payload: { id: first.id, updates: calculateNextReview(first, 2) } });
}

/** Bestand von vor der Änderung: alte Nummern, bewertet und mit Fälligkeit. */
function legacyState() {
  const card = (id, blockId) => ({ id, blockId, blockTitle: `Biologie Block ${blockId}`, concept: 'alt ' + id, question: `alt ${id}?`, answer: 'A.', hint: 'H.', difficulty: 'leicht', status: 'review', nextReview: '2026-12-20T08:00:00.000Z', lastReviewed: '2026-12-10T08:00:00.000Z', fsrs: { reps: 3, state: 2, stability: 6.1, difficulty: 4.2, due: '2026-12-20T08:00:00.000Z', last_review: '2026-12-10T08:00:00.000Z' } });
  return { ...initialState, topic: 'Biologie', blocks: blocks('Biologie'), flashcards: [card('1-1', 1), card('1-2', 1), card('2-1', 2)] };
}

async function newSubject(state, name) {
  let s = appReducer(appReducer(state, { type: 'SAVE_CURRENT_PROJECT' }), { type: 'START_NEW_PROJECT' });
  s = { ...s, topic: name, blocks: blocks(name) };
  for (const b of s.blocks) s = await finishBlock(s, b, b.title);
  return s;
}

describe('Eindeutige Kartennummern', () => {
  it('zweites Fach: alle zwölf neuen Karten kommen dazu, die alten bleiben unverändert', async () => {
    const a = await subjectA();
    assert.equal(a.flashcards.length, 12);
    const before = JSON.stringify(a.flashcards);
    const s = await newSubject(a, 'Geschichte');
    assert.equal(JSON.stringify(s.flashcards.slice(0, 12)), before, 'alte Karten samt FSRS unverändert');
    assert.equal(s.flashcards.length, 24);
    assert.ok(unique(s.flashcards));
  });

  it('gleicher Block noch einmal: neue Lücken ergeben neue Karten', async () => {
    let s = await subjectA();
    s = await finishBlock(s, s.blocks[0], 'zweiter Durchgang');
    assert.equal(s.flashcards.length, 15);
    assert.ok(unique(s.flashcards));
  });

  it('alte und neue Karten im selben Bestand: alte Nummern, FSRS und Fälligkeit bleiben', async () => {
    const old = legacyState();
    const before = JSON.stringify(old.flashcards);
    let s = await finishBlock(old, old.blocks[0], 'neu');
    s = await newSubject(s, 'Geschichte');
    assert.equal(JSON.stringify(s.flashcards.slice(0, 3)), before);
    assert.deepEqual(ids(s.flashcards.slice(0, 3)), ['1-1', '1-2', '2-1']);
    assert.equal(s.flashcards.length, 3 + 3 + 12);
    assert.ok(unique(s.flashcards));
  });

  it('dieselbe Meldung zweimal: keine Doppel (Reducer bleibt wiederholbar)', async () => {
    const s = await subjectA();
    const again = appReducer(s, { type: 'ADD_FLASHCARDS', payload: s.flashcards.slice(0, 3) });
    assert.equal(again.flashcards.length, 12);
  });

  it('ohne crypto.randomUUID (älteres Gerät) sind die Nummern auch eindeutig', async () => {
    const { newFlashcardId } = await vite.ssrLoadModule('/src/utils/flashcardId.js');
    const own = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
    Object.defineProperty(globalThis, 'crypto', { configurable: true, value: {} });
    try {
      const made = Array.from({ length: 500 }, (_, i) => newFlashcardId(1, i % 3));
      assert.equal(new Set(made).size, 500);
      assert.ok(made.every((id) => id.startsWith('1-')));
    } finally {
      Object.defineProperty(globalThis, 'crypto', own);
    }
  });
});

describe('Sync-Rundlauf über die echten Routen', () => {
  let server, base, dir, cookie;
  before(async () => {
    dir = mkdtempSync(join(tmpdir(), 'lumo-cardids-'));
    process.env.DB_PATH = dir; // muss vor dem Import des Servers stehen
    process.env.ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY || 'test-key-card-ids';
    process.env.NODE_ENV = 'test';
    const { app } = await import('../server/index.js');
    server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
    base = `http://127.0.0.1:${server.address().port}`;
  });
  after(async () => { await new Promise((r) => server.close(r)); try { rmSync(dir, { recursive: true, force: true }); } catch { /* Windows hält die Datei */ } });

  /** Der echte Client; nur Adresse und Cookie (das sonst der Browser führt) kommen hier dazu. */
  const viaServer = async (fn) => {
    globalThis.fetch = async (path, init = {}) => {
      const res = await realFetch(base + path, { ...init, headers: { ...init.headers, ...(cookie ? { Cookie: cookie } : {}) } });
      cookie = res.headers.get('set-cookie')?.split(';')[0] || cookie;
      return res;
    };
    try { return await fn(); } finally { globalThis.fetch = realFetch; }
  };
  const send = (state) => viaServer(() => sendServerState(state));
  const load = async () => (await viaServer(() => loadServerState())).state;
  const snapshot = (s) => ({ projectName: s.topic, blocks: s.blocks, recommendedOrder: [1, 2, 3, 4], projects: s.projects, activeProjectId: s.activeProjectId, flashcards: s.flashcards, sessionsTotal: s.sessionsTotal });

  it('speichern, holen, abgleichen: nichts doppelt, nichts weg; der Schutz greift auch für neue Nummern', async () => {
    const old = legacyState();
    assert.equal(await send(snapshot(old)), 'ok');

    let s = await finishBlock(old, old.blocks[0], 'neu');
    s = await newSubject(s, 'Geschichte');
    const fresh = s.flashcards.at(-1);
    s = appReducer(s, { type: 'UPDATE_FLASHCARD', payload: { id: fresh.id, updates: calculateNextReview(fresh, 2) } });
    assert.equal(await send(snapshot(s)), 'ok');

    const stored = await load();
    assert.deepEqual(ids(stored.flashcards), ids(s.flashcards));

    // Gleicher Stand zweimal abgeglichen: keine Doppel.
    const same = mergeStates(snapshot(s), stored);
    assert.equal(same.flashcards.length, s.flashcards.length);
    assert.ok(unique(same.flashcards));

    // Ein Gerät mit nur dem alten Bestand bekommt die neuen Karten dazu, ohne die alten zu verdoppeln.
    const merged = mergeStates(snapshot(old), stored);
    assert.deepEqual([...ids(merged.flashcards)].sort(), [...ids(s.flashcards)].sort());

    // Weniger Fortschritt bei einer NEUEN Karte lehnt der Server weiter ab.
    assert.equal(await send({ ...snapshot(s), flashcards: s.flashcards.filter((c) => c.id !== fresh.id) }), 'stale');
  });
});
