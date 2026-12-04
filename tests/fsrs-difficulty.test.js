/**
 * Karteikarten: FSRS überschreibt die Anzeige-Schwierigkeit nicht mehr (Prüfbericht 2026-12-03, Nr. 1)
 *
 *   FD-01  Gleiche Bewertungsfolge → identische FSRS-Werte, Fälligkeiten, Intervalle, Status wie VOR
 *          der Änderung (Referenz tests/fixtures/fsrs-golden.json, mit dem alten Code erzeugt).
 *          Alte Karte (difficulty als Zahl), neue Karte (Text), SM-2-Altkarte.
 *   FD-02  difficulty bleibt unverändert: Text bleibt Text, eine alte Zahl wird nicht zurückgeschrieben
 *   FD-03  Anzeige übersetzt Zahlen in leicht/mittel/schwer, ohne die Karte zu ändern
 *   FD-04  Sortierung nach Schwierigkeit: schwer, mittel, leicht – auch mit alten Zahlenwerten
 *   FD-05  Karteikarten-Screen nutzt die Übersetzung für Abzeichen und Sortierung
 *   FD-06  Backup: Export → Import liefert exakt dieselben Karten (auch alte Zahlenwerte)
 */
import { it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { calculateNextReview } from '../src/utils/fsrs.js';
import { displayDifficulty, difficultyRank } from '../src/utils/cardDifficulty.js';

const golden = JSON.parse(readFileSync(new URL('./fixtures/fsrs-golden.json', import.meta.url), 'utf8'));
const { START, SEQUENCE, STEP_MS } = golden;

// Dieselben Ausgangskarten wie beim Erzeugen der Referenz
const fixtures = () => [
  { id: 'neu-1', concept: 'Zellkern', difficulty: 'leicht', status: 'new', reviewCount: 0, createdAt: '2026-11-01T10:00:00.000Z' },
  { id: 'alt-1', concept: 'Membran', difficulty: 4.93, stability: 3.1, status: 'learning', interval: 1, _algorithm: 'fsrs6',
    nextReview: '2026-11-02T08:00:00.000Z', lastReview: '2026-11-01T08:00:00.000Z',
    fsrs: { due: '2026-11-02T08:00:00.000Z', stability: 3.1, difficulty: 4.93, elapsed_days: 0, scheduled_days: 1, reps: 2, lapses: 0, learning_steps: 0, state: 2, last_review: '2026-11-01T08:00:00.000Z' } },
  { id: 'sm2-1', concept: 'ATP', difficulty: 'mittel', easeFactor: 2.5, interval: 6, repetitions: 3, nextReview: '2026-11-02T08:00:00.000Z', lastReview: '2026-10-27T08:00:00.000Z' },
];

function replay() {
  const out = {};
  for (const start of fixtures()) {
    let card = start; const states = [];
    mock.timers.enable({ apis: ['Date'], now: START });
    SEQUENCE.forEach((q, i) => {
      mock.timers.setTime(START + i * STEP_MS);
      card = { ...card, ...calculateNextReview(card, q) };
      states.push(JSON.parse(JSON.stringify({ fsrs: card.fsrs, nextReview: card.nextReview, lastReview: card.lastReview, interval: card.interval, stability: card.stability, status: card.status, difficulty: card.difficulty })));
    });
    mock.timers.reset();
    out[start.id] = states;
  }
  return out;
}

it('FD-01 identische FSRS-Werte und Fälligkeiten wie vor der Änderung', () => {
  const now = replay();
  for (const id of Object.keys(golden.result)) {
    golden.result[id].forEach((before, i) => {
      const after = now[id][i];
      const { difficulty: _a, ...restBefore } = before;
      const { difficulty: _b, ...restAfter } = after;
      assert.deepEqual(restAfter, restBefore, `${id}, Bewertung ${i + 1}`);
    });
  }
});

it('FD-02 difficulty wird nicht mehr überschrieben', () => {
  const now = replay();
  assert.ok(now['neu-1'].every((s) => s.difficulty === 'leicht'));
  assert.ok(now['sm2-1'].every((s) => s.difficulty === 'mittel'));
  assert.ok(now['alt-1'].every((s) => s.difficulty === 4.93), 'alte Zahl bleibt, wie sie war');
  // Vorher (Referenz) stand dort die FSRS-Zahl
  assert.equal(typeof golden.result['neu-1'][0].difficulty, 'number');
  const upd = calculateNextReview({ id: 'x', difficulty: 'schwer' }, 2);
  assert.ok(!('difficulty' in upd));
  assert.equal(typeof upd.fsrs.difficulty, 'number');
});

it('FD-03 Anzeige übersetzt, ohne zu schreiben', () => {
  const card = Object.freeze({ difficulty: 2.11810397 });
  assert.equal(displayDifficulty(card), 'leicht');
  assert.equal(displayDifficulty({ difficulty: 4.93 }), 'mittel');
  assert.equal(displayDifficulty({ difficulty: 8.3 }), 'schwer');
  assert.equal(displayDifficulty({ difficulty: '7.6' }), 'schwer');
  for (const t of ['leicht', 'mittel', 'schwer']) assert.equal(displayDifficulty({ difficulty: t }), t);
  assert.equal(displayDifficulty({}), 'mittel');
  assert.equal(displayDifficulty(null), 'mittel');
  assert.equal(card.difficulty, 2.11810397);
});

it('FD-04 Sortierung nach Schwierigkeit', () => {
  const cards = [{ id: 'a', difficulty: 'leicht' }, { id: 'b', difficulty: 8.4 }, { id: 'c', difficulty: 'mittel' }, { id: 'd', difficulty: 'schwer' }, { id: 'e', difficulty: 2.1 }];
  const sorted = [...cards].sort((x, y) => difficultyRank(x) - difficultyRank(y)).map((c) => c.id);
  assert.deepEqual(sorted, ['b', 'd', 'c', 'a', 'e']);
});

it('FD-05 Karteikarten-Screen nutzt die Übersetzung', () => {
  const s = readFileSync(new URL('../src/screens/FlashcardScreen.jsx', import.meta.url), 'utf8');
  assert.doesNotMatch(s, /\[card\.difficulty\]|\{card\.difficulty\}|order\[a\.difficulty\]/);
  assert.match(s, /DIFFICULTY_COLORS\[displayDifficulty\(card\)\]/);
  assert.match(s, /sort\(\(a, b\) => difficultyRank\(a\) - difficultyRank\(b\)\)/);
});

it('FD-06 Backup: Export und Import ändern keine Karte', async () => {
  const store = new Map();
  const ls = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k), key: (i) => [...store.keys()][i] ?? null, get length() { return store.size; } };
  const project = { projectName: 'Bio', blocks: [{ id: 1, status: 'completed' }], flashcards: [...fixtures(), { ...fixtures()[0], ...{ id: 'neu-2' } }] };
  store.set('lumo_project', JSON.stringify(project));
  let blob = null;
  const saved = { localStorage: globalThis.localStorage, document: globalThis.document, FileReader: globalThis.FileReader, create: URL.createObjectURL, revoke: URL.revokeObjectURL };
  globalThis.localStorage = ls;
  globalThis.document = { createElement: () => ({ click() {} }), body: { appendChild() {}, removeChild() {} } };
  URL.createObjectURL = (b) => { blob = b; return 'blob:x'; };
  URL.revokeObjectURL = () => {};
  globalThis.FileReader = class { readAsText(f) { f.text().then((t) => this.onload({ target: { result: t } })); } };
  try {
    const { exportProject, importProject } = await import('../src/utils/projectExport.js');
    assert.equal(exportProject(), true);
    const text = await blob.text();
    store.clear();
    await importProject(new File([text], 'b.json', { type: 'application/json' }));
    assert.deepEqual(JSON.parse(store.get('lumo_project')).flashcards, project.flashcards);
  } finally {
    Object.assign(globalThis, { localStorage: saved.localStorage, document: saved.document, FileReader: saved.FileReader });
    URL.createObjectURL = saved.create; URL.revokeObjectURL = saved.revoke;
  }
});
