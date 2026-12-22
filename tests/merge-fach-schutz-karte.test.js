/**
 * Zusammenführung von #113 (Fach-Schutz) und #114 (Karte merkt sich ihr Fach): ein Test je gelöstem Konflikt.
 *   MK-appReducer    die ganze Kette auf einem betroffenen Gerät: altes Fach byte-gleich UND Karte mit projectId
 *   MK-projectGuard  die Logzeile kommt aus App.jsx, genau einmal, und nur wenn wirklich ein neues Fach entsteht
 *   MK-packageJson   die Testdateien beider Seiten laufen mit
 *   MK-CLAUDE        beide Regeln stehen in CLAUDE.md
 */
import { describe, it, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { appReducer, createInitialState } from '../src/state/appReducer.js';
import { newFlashcardId } from '../src/utils/flashcardId.js';
import { guardedBlocksFor, reportProjectGuard, __resetProjectGuardForTesting } from '../src/utils/projectGuard.js';
import { __resetReportStateForTesting } from '../src/utils/errorReport.js';

const realFetch = globalThis.fetch;
let sent; let clock = 1_800_000_000_000;
beforeEach(() => {
  sent = [];
  __resetProjectGuardForTesting();
  __resetReportStateForTesting();
  globalThis.fetch = async (url, init) => { sent.push({ url, body: JSON.parse(init.body) }); return new Response('{}'); };
  globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
  mock.method(Date, 'now', () => ++clock);
});
afterEach(() => { globalThis.fetch = realFetch; delete globalThis.localStorage; mock.restoreAll(); });
const flush = () => new Promise((r) => setTimeout(r, 10));

const block = (id, title, status = 'not-started') => ({ id, title, status, confidence: status === 'completed' ? 'sicher' : null, subject: 'x' });
const bio = { id: 'p-bio', topic: 'Biologie', goalType: 'understand', blocks: [block(1, 'Zelle', 'completed'), block(2, 'Membran')], recommendedOrder: [1, 2], subject: 'x', savedAt: '2026-12-01T08:00:00.000Z' };
const altCard = { id: '1-1', blockId: 1, blockTitle: 'Zelle', concept: 'Kern', question: 'Was ist der Kern?', answer: 'A', status: 'review', fsrs: { reps: 3, stability: 30.5, difficulty: 4.2, due: '2027-01-10T08:00:00.000Z' } };
/** Betroffenes Gerät: neues Material liegt im Arbeitsstand, activeProjectId zeigt noch auf Biologie. */
const device = () => createInitialState({ projectName: 'Geschichte', blocks: [block(1, 'Generalstände')], projects: [structuredClone(bio)], activeProjectId: 'p-bio', flashcards: [structuredClone(altCard)] });
const neu = () => [{ id: newFlashcardId(1, 0), blockId: 1, blockTitle: 'Generalstände', concept: 'Geldnot', question: 'Warum die Generalstände?', answer: 'A', status: 'new' }];
/** Wie dispatchGuarded in App.jsx. */
const dispatchGuarded = (state, action) => { reportProjectGuard(guardedBlocksFor(state, action)); return appReducer(state, action); };

describe('MK-appReducer', () => {
  for (const [name, first] of [['Material bestätigt', [{ type: 'CONFIRM_MATERIAL' }]], ['Karten ohne vorheriges Bestätigen', []]]) {
    it(`${name}: Biologie bleibt byte-gleich, die neue Karte trägt das neue Fach, der Reducer sendet nichts`, async () => {
      const start = device();
      const bioBefore = JSON.stringify(start.projects[0]);
      const cardBefore = JSON.stringify(start.flashcards[0]);
      let s = start;
      for (const action of [...first, { type: 'ADD_FLASHCARDS', payload: neu() }, { type: 'SAVE_CURRENT_PROJECT' }]) s = appReducer(s, action);
      await flush();
      assert.equal(sent.length, 0, 'keine Logzeile aus dem Reducer');
      assert.equal(JSON.stringify(s.projects.find((p) => p.id === 'p-bio')), bioBefore);
      assert.equal(JSON.stringify(s.flashcards[0]), cardBefore);
      assert.notEqual(s.activeProjectId, 'p-bio');
      assert.equal(s.flashcards[1].projectId, s.activeProjectId);
      assert.ok(s.projects.some((p) => p.id === s.flashcards[1].projectId), 'die Nummer der Karte ist ein gespeichertes Fach');
    });
  }
});

describe('MK-projectGuard', () => {
  it('Bestätigen und neue Karten melden sich über App.jsx genau einmal; ohne neue Karte gar nicht', async () => {
    const start = device();
    assert.equal(guardedBlocksFor(start, { type: 'CONFIRM_MATERIAL' }), 1);
    assert.equal(guardedBlocksFor(start, { type: 'ADD_FLASHCARDS', payload: neu() }), 1);
    const known = [structuredClone(altCard)];
    assert.equal(guardedBlocksFor(start, { type: 'ADD_FLASHCARDS', payload: known }), 0);
    assert.equal(appReducer(start, { type: 'ADD_FLASHCARDS', payload: known }).activeProjectId, 'p-bio', 'ohne neue Karte kein neues Fach');
    let s = dispatchGuarded(start, { type: 'CONFIRM_MATERIAL' });
    assert.equal(guardedBlocksFor(start, { type: 'ADD_FLASHCARDS', payload: neu(), projectId: 'p-anders' }), 0, 'verspätete Karten legen kein Fach an');
    s = dispatchGuarded(s, { type: 'ADD_FLASHCARDS', payload: neu() });
    await flush();
    assert.equal(sent.length, 1);
    assert.equal(s.flashcards[1].projectId, s.activeProjectId);
    const app = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
    for (const type of ['CONFIRM_MATERIAL', 'ADD_FLASHCARDS']) {
      assert.ok(app.includes(`dispatchGuarded({ type: '${type}'`), type);
      assert.equal(app.split(`dispatch({ type: '${type}'`).length - 1, 0, `${type} ohne Schutz-Meldung`);
    }
    const reducer = readFileSync(new URL('../src/state/appReducer.js', import.meta.url), 'utf8');
    assert.ok(!reducer.includes('reportProjectGuard'), 'keine Logzeile im Reducer');
  });
});

describe('MK-packageJson', () => {
  it('die Testdateien aus #113 und #114 stehen im Testbefehl', () => {
    const { scripts } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    for (const file of ['tests/project-overwrite-guard.test.js', 'tests/card-subject-id.test.js', 'tests/review-text.test.js', 'tests/merge-fach-schutz-karte.test.js']) {
      assert.ok(scripts.test.includes(file), file);
    }
  });
});

describe('MK-CLAUDE', () => {
  it('Fach-Schutz (mit allen vier Aktionen) und Karten-Fach sind beide beschrieben, ohne Konfliktreste', () => {
    const doc = readFileSync(new URL('../CLAUDE.md', import.meta.url), 'utf8');
    assert.match(doc, /- Overwrite guard .*CONFIRM_MATERIAL.*dispatchGuarded/);
    assert.match(doc, /- Card subject \(`projectId`/);
    assert.doesNotMatch(doc, /^(<<<<<<<|>>>>>>>)/m);
  });
});
