/**
 * „Onboarding neu starten“: Das aktuelle Fach darf weder durch das Zurücksetzen noch durch neues Material
 * etwas verlieren (Fortschritt, Karten, Fälligkeiten, FSRS-Werte, Sitzungen).
 *
 *   RS-01  Zurücksetzen legt das Fach unverändert ab und leert die Fach-Felder; Einwilligung bleibt
 *   RS-02  Zufällige Stände (altes und neues Format) × gleiches/anderes Material: nichts geht verloren
 *   RS-03  Abgleich: Ein neues Fach mit gleichen Blocktiteln wird nicht „erledigt“
 *   RS-04  Wege zurück (Analyse abbrechen, Zurück) verlieren nichts
 *   RS-05  Einstellungen-Text und Intro nach dem Zurücksetzen
 */
import { describe, it, before, after, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { appReducer, createInitialState, SCREENS } from '../src/state/appReducer.js';
import { keepProgress } from '../src/utils/stateMerge.js';
import { lostProgress } from '../server/progressGuard.js';

const u = (p) => new URL('../' + p, import.meta.url);
let tmp; let sync; const realLog = console.log;
const store = new Map();
before(async () => {
  console.log = () => {};
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
  const code = readFileSync(u('src/utils/serverSync.js'), 'utf8')
    .replace("import.meta.env.VITE_API_URL || ''", "''")
    .replace("'./progress.js'", `'${u('src/utils/progress.js').href}'`)
    .replace("'./stateMerge.js'", `'${u('src/utils/stateMerge.js').href}'`);
  tmp = mkdtempSync(join(tmpdir(), 'lumo-reset-'));
  const file = join(tmp, 'serverSync.copy.mjs');
  writeFileSync(file, code);
  sync = await import(pathToFileURL(file).href);
});
after(() => { console.log = realLog; delete globalThis.localStorage; try { rmSync(tmp, { recursive: true, force: true }); } catch { /* Temp räumt das System */ } });
// Fach-IDs sind die Uhrzeit in Millisekunden. In der App liegt zwischen zwei Fächern die Materialeingabe,
// im Test nicht – darum zählt die Uhr hier bei jedem Aufruf weiter.
let clock = 1_800_000_000_000;
beforeEach(() => { mock.method(Date, 'now', () => ++clock); });
beforeEach(() => { store.clear(); store.set('lumo_cookie_consent', 'accepted'); store.set('lumo_onboarding_done', '1'); });

const clone = (x) => JSON.parse(JSON.stringify(x));
/** Wie buildSnapshot in App.jsx: die gespeicherten Felder. */
const snapshot = (s) => clone({
  projectName: s.topic, materialName: s.fileName, goalType: s.goalType, goalDate: s.goalDate, sprintMode: s.sprintMode,
  blocks: s.blocks, recommendedOrder: s.recommendedOrder, subjectColor: s.subjectColor, learningStyle: s.learningStyle,
  subjectHistory: s.subjectHistory, projects: s.projects, activeProjectId: s.activeProjectId, examResult: s.examResult,
  examResultAskedAt: s.examResultAskedAt, blocksAnalyzedTotal: s.blocksAnalyzedTotal, sessionsTotal: s.sessionsTotal, flashcards: s.flashcards,
});

// Einfacher Zufall mit festem Startwert, damit ein Fehlschlag wiederholbar ist.
const rng = (seed) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const pickFrom = (r, list) => list[Math.floor(r() * list.length)];

/** Gespeicherter Stand, altes Format (ohne projects/activeProjectId, SM-2-Karten) oder neues (FSRS). */
function saved(r, format) {
  const n = 1 + Math.floor(r() * 4);
  const blocks = Array.from({ length: n }, (_, i) => {
    const status = i === 0 ? 'completed' : pickFrom(r, ['not-started', 'in-progress', 'completed']);
    const b = { id: i + 1, title: 'Titel ' + (i + 1), status, confidence: status === 'completed' ? pickFrom(r, ['sicher', 'unsicher', 'grosse_luecken']) : null };
    if (format === 'neu') Object.assign(b, { subject: 'biologie', goodPoints: ['g'], uncertainPoints: ['u'], cards: [{ id: 'c1', concept: 'K' }] });
    if (format === 'neu' && status === 'completed') b.completedAt = '2026-12-01T10:00:00.000Z';
    return b;
  });
  const flashcards = Array.from({ length: Math.floor(r() * 5) }, (_, i) => (format === 'alt'
    ? { id: '1-' + i, concept: 'K' + i, blockId: 1, difficulty: 2.5, repetitions: Math.floor(r() * 6), interval: 6, easeFactor: 2.5, nextReview: '2026-12-20T08:00:00.000Z' }
    : { id: '1-' + i, concept: 'K' + i, blockId: 1, difficulty: 'leicht', nextReview: '2026-12-20T08:00:00.000Z', lastReviewed: '2026-12-10T08:00:00.000Z',
      fsrs: { reps: Math.floor(r() * 9), state: 2, stability: r() * 30, difficulty: 1 + r() * 9, lapses: 0, due: '2026-12-20T08:00:00.000Z' } }));
  const base = { projectName: 'Bio', goalType: 'understand', blocks, recommendedOrder: blocks.map((b) => b.id), flashcards, sessionsTotal: blocks.filter((b) => b.status === 'completed').length };
  if (format === 'alt') return base;
  const other = { id: 'p-chemie', topic: 'Chemie', goalType: 'exam', blocks: [{ id: 1, title: 'Atome', status: 'completed', confidence: 'sicher' }], recommendedOrder: [1], savedAt: '2026-11-01T00:00:00.000Z' };
  const own = r() < 0.5;
  const mine = { id: 'p-bio', topic: 'Bio', blocks: blocks.map((b) => ({ ...b, status: 'not-started' })), recommendedOrder: base.recommendedOrder }; // veralteter Schnappschuss
  return { ...base, projects: own ? [other, mine] : [other], activeProjectId: own ? 'p-bio' : null, learningStyle: 'examples', subjectHistory: ['biologie'], subjectColor: '#60a5fa', blocksAnalyzedTotal: n };
}

const analyse = (state, titles) => {
  let s = appReducer(state, { type: 'SET_MATERIAL', topic: '', materialText: 'neu', files: [] });
  s = appReducer(s, { type: 'START_ANALYSIS', goalType: 'understand' });
  s = appReducer(s, { type: 'ANALYSIS_SUCCESS', data: { subject: 'biologie', blocks: titles.map((t, i) => ({ id: i + 1, title: t })) } });
  return appReducer(s, { type: 'CONFIRM_MATERIAL' });
};
const done = (s) => [s.blocks, ...(s.projects || []).map((p) => p.blocks)].flat().filter((b) => b?.status === 'completed').map((b) => `${b.id}|${b.title}`);

describe('RS-01 Zurücksetzen', () => {
  it('legt das aktuelle Fach unverändert ab, leert die Fach-Felder, behält Karten, Zähler und Einwilligung', () => {
    const before_ = createInitialState(saved(rng(7), 'neu'));
    const state = { ...before_, goalDate: '2027-01-10', sprintMode: true, currentBlockId: 1 };
    const next = appReducer(state, { type: 'RESET_TO_ONBOARDING' });

    assert.equal(next.screen, SCREENS.ONBOARDING);
    assert.equal(next.onboardingStep, 1);
    assert.deepEqual([next.blocks, next.recommendedOrder, next.topic, next.activeProjectId, next.goalDate, next.currentBlockId], [[], [], '', null, '', null]);
    const entry = next.projects.find((p) => p.topic === 'Bio');
    assert.deepEqual(entry.blocks, state.blocks);
    assert.deepEqual(next.flashcards, state.flashcards);
    assert.equal(next.sessionsTotal, state.sessionsTotal);
    assert.equal(next.blocksAnalyzedTotal, state.blocksAnalyzedTotal);
    assert.equal(next.learningStyle, state.learningStyle);
    assert.deepEqual(next.subjectHistory, state.subjectHistory);
    assert.equal(store.get('lumo_cookie_consent'), 'accepted');
    assert.equal(store.has('lumo_onboarding_done'), false);
  });

  it('zweimal ausgeführt: keine doppelten Fächer', () => {
    const once = appReducer(createInitialState(saved(rng(3), 'alt')), { type: 'RESET_TO_ONBOARDING' });
    const twice = appReducer(once, { type: 'RESET_TO_ONBOARDING' });
    assert.deepEqual(twice.projects, once.projects);
  });

  it('ohne Blöcke entsteht kein leeres Fach', () => {
    const next = appReducer(createInitialState({ projects: [] }), { type: 'RESET_TO_ONBOARDING' });
    assert.deepEqual(next.projects, []);
  });
});

describe('RS-02 nichts geht verloren', () => {
  for (const format of ['alt', 'neu']) {
    for (const material of ['gleich', 'anders']) {
      it(`Format ${format}, ${material}es Material: 100 zufällige Stände`, () => {
        for (let seed = 1; seed <= 100; seed++) {
          const start = createInitialState(saved(rng(seed), format));
          const titles = material === 'gleich' ? start.blocks.map((b) => b.title) : ['Neu A', 'Neu B'];

          const reset = appReducer(start, { type: 'RESET_TO_ONBOARDING' });
          let after_ = analyse(reset, titles);
          after_ = appReducer(after_, { type: 'SAVE_CURRENT_PROJECT' });
          after_ = createInitialState(snapshot(after_)); // Neustart

          const label = `Startwert ${seed}`;
          assert.deepEqual(after_.flashcards, clone(start.flashcards), label + ' Karten');
          const oldId = start.activeProjectId;
          const entry = after_.projects.find((p) => p.topic === 'Bio' && (!oldId || p.id === oldId));
          assert.deepEqual(entry.blocks, clone(start.blocks), label + ' altes Fach');
          assert.equal(after_.sessionsTotal, start.sessionsTotal, label);
          assert.equal(after_.projects.length, reset.projects.length + 1, label + ' neues Fach ist ein eigenes');
          assert.notEqual(after_.activeProjectId, entry.id, label);
          assert.ok(after_.blocks.every((b) => b.status === 'not-started'), label);
          assert.equal(lostProgress(snapshot(start), snapshot(reset)), null, label + ' Server nimmt das Zurücksetzen an');
          assert.equal(lostProgress(snapshot(start), snapshot(after_)), null, label + ' Server nimmt das Ergebnis an');
        }
      });
    }
  }
});

describe('RS-03 Abgleich mit gleichen Blocktiteln', () => {
  const Z = (status) => ({ id: 1, title: 'Zelle', status });
  const two = { blocks: [Z('not-started')], projects: [{ id: 'p', blocks: [Z('completed')] }], activeProjectId: null };

  it('zwei gleiche Stände: das neue Fach bleibt „nicht gestartet“', () => {
    assert.deepEqual(keepProgress(clone(two), clone(two)).blocks, two.blocks);
    assert.deepEqual(sync.mergeStates(clone(two), clone(two)).blocks, two.blocks);
  });

  it('nach Zurücksetzen und gleichem Material, gegen den eigenen und den alten Server-Stand', () => {
    const start = createInitialState(saved(rng(11), 'neu'));
    const after_ = analyse(appReducer(start, { type: 'RESET_TO_ONBOARDING' }), start.blocks.map((b) => b.title));
    for (const server of [snapshot(after_), snapshot(start)]) {
      const merged = sync.mergeStates(snapshot(after_), server);
      assert.equal(lostProgress(server, merged), null);
    }
    assert.ok(sync.mergeStates(snapshot(after_), snapshot(after_)).blocks.every((b) => b.status === 'not-started'));
  });

  it('Gegenprobe: fehlt der erledigte Block ganz, wird er weiterhin ergänzt', () => {
    const local = { blocks: [Z('not-started')], projects: [] };
    const server = { blocks: [Z('completed')], projects: [] };
    assert.equal(keepProgress(local, server).blocks[0].status, 'completed');
  });

  it('Gegenprobe: ist er auf der anderen Seite in beiden Fächern erledigt, wird das zweite ergänzt', () => {
    const server = { blocks: [Z('completed')], projects: [{ id: 'p', blocks: [Z('completed')] }], activeProjectId: null };
    assert.equal(keepProgress(clone(two), server).blocks[0].status, 'completed');
  });
});

describe('RS-04 Wege zurück', () => {
  it('Analyse abbrechen und „Zurück“ nach dem Zurücksetzen verlieren nichts', () => {
    const start = createInitialState(saved(rng(5), 'alt'));
    const reset = appReducer(start, { type: 'RESET_TO_ONBOARDING' });
    let s = appReducer(reset, { type: 'SET_MATERIAL', topic: '', materialText: 'neu', files: [] });
    s = appReducer(s, { type: 'START_ANALYSIS', goalType: 'understand' });
    const form = appReducer(s, { type: 'ANALYSIS_CANCELLED', prev: {} });
    assert.deepEqual([form.screen, form.formFilled, form.materialText], [SCREENS.ONBOARDING, true, 'neu']);
    for (const next of [appReducer(form, { type: 'BACK_TO_STEP2' }), appReducer(s, { type: 'ANALYSIS_CANCELLED', prev: {}, toOverview: true }), appReducer(reset, { type: 'BACK_TO_STEP2' })]) {
      assert.equal(next.screen, SCREENS.PROJECTS);
      assert.deepEqual(done(next), done(start));
      assert.deepEqual(next.flashcards, start.flashcards);
    }
  });
});

describe('RS-05 Oberfläche', () => {
  const read = (p) => readFileSync(u(p), 'utf8');
  it('Einstellungen sagen, wo das Fach bleibt', () => {
    assert.match(read('src/screens/SettingsScreen.jsx'), /unter „Meine Fächer“/);
  });
  it('das Intro läuft nach dem Zurücksetzen wieder, obwohl es gespeicherte Fächer gibt', () => {
    const app = read('src/App.jsx');
    assert.match(app, /skipIntro=\{\(state\.projects\.length > 0 && !replayIntro\) \|\| state\.formFilled \|\| Boolean\(interrupted\)\}/);
    assert.match(app, /setReplayIntro\(true\);\s*dispatchGuarded\(\{ type: 'RESET_TO_ONBOARDING' \}\)/);
  });
});
