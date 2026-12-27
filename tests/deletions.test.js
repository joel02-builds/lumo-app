/**
 * Löschmarkierungen und die Reihenfolge der Sicherungen (src/utils/deletions.js, syncController.js, server/progressGuard.js).
 * Die sichtbaren Abläufe stehen als gezielte Fälle in tests/random/cases.js (Teil 3), Speicher und Neuladen in
 * load-path.test.js (LP-06 bis LP-08).
 *   LM-01  Form: nur Nummern und Zeiten, begrenzt, zweimal ausgeführt gleich; alte Stände bekommen kein neues Feld
 *   LM-02  Abgleich mit Server, anderem Tab und Speicher: Gelöschtes bleibt weg, der Rest byte-gleich (200 Zufallsstände)
 *   LM-03  Backup: gilt als neuer als jede Markierung bis dahin
 *   LM-04  Das gezeigte Fach wurde woanders gelöscht: eine Ebene zurück statt einer leeren Seite
 *   LM-05  Controller: immer nur eine Sicherung, eigener älterer Stand, abgelehnte und verlorene Antworten
 *   LM-06  Echte Routen: überholte Sicherung, alte App-Versionen, kaputte Angaben
 *   LM-07  „Serverdaten löschen“: eine Sicherung unterwegs legt danach nichts wieder an
 */
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { appReducer, createInitialState, initialState, SCREENS } from '../src/state/appReducer.js';
import { MAX_MARKS, addMark, applyMarks, asRestored, joinMarks, legacyId } from '../src/utils/deletions.js';
import { mergeStates } from '../src/utils/stateMerge.js';
import { resolveSnapshots } from '../src/utils/tabSync.js';
import { createSyncController, REPLACE_KEY, SENT_KEY } from '../src/utils/syncController.js';
import { lostProgress, planSave } from '../server/progressGuard.js';

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const appSource = read('src/App.jsx');
const from = appSource.indexOf('function buildSnapshot');
const buildSnapshot = new Function(`${appSource.slice(from, appSource.indexOf('\n}\n', from) + 2)}; return buildSnapshot;`)();
const clone = (v) => structuredClone(v);
const wire = (v) => JSON.parse(JSON.stringify(v)); // wie gespeichert oder gesendet
/** In kleinen Schritten: Hängt der Rechner kurz, kommen die Zeitgeber der App trotzdem vor dem Weiterlaufen des Tests dran. */
const wait = async (ms = 25) => { for (let t = 0; t < ms; t += 5) await new Promise((r) => { setTimeout(r, 5); }); };
const quiet = async (run) => { const log = console.log; console.log = () => {}; try { return await run(); } finally { console.log = log; } };

// ── Stände ────────────────────────────────────────────────────────────────────
const block = (id, title, status = 'not-started', extra = {}) => ({ id, title, content: `Inhalt ${title}`, status, confidence: null, ...extra });
const subject = (id, blocks) => ({ id, topic: `Fach ${id}`, goalType: 'understand', blocks, recommendedOrder: blocks.map((b) => b.id), savedAt: '2026-12-01T10:00:00.000Z' });
const card = (id, extra = {}) => ({ id, concept: `Begriff ${id}`, question: `Frage ${id}?`, answer: 'A', status: 'review', difficulty: 'leicht', blockId: 1, blockTitle: 'A1',
  fsrs: { due: '2026-12-30T08:00:00.000Z', stability: 9.51234, difficulty: 4.1, reps: 2, lapses: 0, state: 2 }, lastReviewed: '2026-12-10T08:00:00.000Z', ...extra });
/** Alte Formen: Zahl in difficulty, ohne Fach und Art, SM-2 aus der Zeit vor FSRS. */
const OLD = [card('1-0', { difficulty: 2.11810397 }), { id: '1-1', concept: 'SM2', question: 'q', answer: 'a', difficulty: 7.4, easeFactor: 2.5, interval: 6, repetitions: 2, nextReview: '2026-12-01T00:00:00.000Z', status: 'review', blockId: 1, blockTitle: 'A1' }];
const base = () => ({ ...buildSnapshot(initialState), projectName: 'Fach A', blocks: [block(1, 'A1', 'completed', { completedAt: '2026-12-10T08:00:00.000Z' })], recommendedOrder: [1], activeProjectId: 'A', sessionsTotal: 4,
  projects: [subject('A', [block(1, 'A1', 'completed', { completedAt: '2026-12-10T08:00:00.000Z' })]), subject('B', [block(1, 'B1', 'completed'), block(2, 'B2')]), subject('C', [block(1, 'C1')])],
  flashcards: [card('a', { projectId: 'A', aspect: 'verstehen' }), card('b', { projectId: 'B', blockTitle: 'B1' }), ...OLD] });

function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
/** Zufälliger Stand: 1–4 Fächer (auch aus gleichem Material), neue und alte Karten. */
function randomState(r) {
  const int = (n) => Math.floor(r() * n);
  const projects = Array.from({ length: 1 + int(4) }, (_, i) => subject(`f${i}`, Array.from({ length: 1 + int(3) }, (_, b) => {
    const done = r() < 0.5;
    return block(b + 1, `M${int(2)} Block ${b + 1}`, done ? 'completed' : 'not-started', done && r() < 0.7 ? { confidence: 'unsicher', completedAt: new Date(1.79e12 + int(1e9)).toISOString() } : {});
  })));
  const flashcards = [...OLD, ...Array.from({ length: int(12) }, (_, i) => card(`k${i}`, { projectId: r() < 0.8 ? `f${int(projects.length)}` : undefined, difficulty: r() < 0.2 ? 1 + r() * 9 : 'mittel',
    fsrs: { due: '2026-12-30T08:00:00.000Z', stability: r() * 30, difficulty: 1 + r() * 9, reps: int(5), lapses: 0, state: 2 } }))];
  const active = r() < 0.8 ? projects[int(projects.length)] : null;
  return wire({ ...buildSnapshot(initialState), projects, flashcards, sessionsTotal: int(9), ...(active ? { projectName: active.topic, blocks: active.blocks, recommendedOrder: active.recommendedOrder, activeProjectId: active.id } : {}) });
}
const act = (snapshot, ...actions) => wire(buildSnapshot(actions.reduce(appReducer, createInitialState(clone(snapshot)))));
const removeCard = (id) => ({ type: 'REMOVE_FLASHCARD', payload: id });
const removeSubject = (id) => ({ type: 'DELETE_PROJECT', payload: id });
const cardIds = (s) => s.flashcards.map((c) => c.id);
const subjectIds = (s) => s.projects.map((p) => p.id);

describe('LM-01 Form der Markierungen', () => {
  it('nur Nummern und Zeiten, keine Inhalte; erst nach dem ersten Löschen vorhanden', () => {
    assert.ok(!('deletions' in wire(buildSnapshot(createInitialState(base())))) && !('restoredAt' in wire(buildSnapshot(createInitialState(base())))));
    const s = act(base(), removeCard('a'), removeSubject('B'));
    assert.deepEqual(Object.keys(s.deletions).sort(), ['cards', 'subjects']);
    assert.deepEqual(Object.keys(s.deletions.cards), ['a']);
    assert.deepEqual(Object.keys(s.deletions.subjects), ['B']);
    for (const t of [s.deletions.cards.a, s.deletions.subjects.B]) assert.ok(Math.abs(Date.now() - t) < 60_000);
    assert.doesNotMatch(JSON.stringify(s.deletions), /Begriff|Frage|Fach|Inhalt/);
  });

  it('Reducer zweimal: gleich. Ohne Nummer: keine Markierung', () => {
    for (const action of [removeCard('a'), removeSubject('B'), removeSubject('A')]) {
      const once = appReducer(createInitialState(base()), action);
      assert.deepEqual(appReducer(once, action), once, action.payload);
    }
    for (const id of [null, undefined, '']) assert.equal(addMark({}, 'cards', id), null);
  });

  it('höchstens 200 Fächer und 1000 Karten, die ältesten fallen weg; Kaputtes wird übergangen', () => {
    const many = (n) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`x${i}`, i + 1]));
    const { deletions } = joinMarks({ deletions: { subjects: many(260), cards: many(1300) } });
    assert.equal(Object.keys(deletions.subjects).length, MAX_MARKS.subjects);
    assert.equal(Object.keys(deletions.cards).length, MAX_MARKS.cards);
    assert.ok(deletions.cards.x1299 && !deletions.cards.x299);
    const full = { deletions };
    assert.ok(addMark(full, 'cards', 'neu').cards.neu > 0, 'eine neue passt immer hinein');
    for (const broken of [null, 5, 'x', [], { cards: null }, { cards: [1, 2] }, { cards: { a: 'x', b: -1, c: NaN, d: null } }, { subjects: 'x' }]) {
      assert.deepEqual(joinMarks({ deletions: broken, restoredAt: 'x' }), { deletions: null, restoredAt: 0 });
      const s = { ...base(), deletions: broken };
      assert.deepEqual(cardIds(applyMarks(s, joinMarks(s))), ['a', 'b', '1-0', '1-1']);
    }
  });

  it('„constructor“ und „__proto__“ als Nummer treffen nichts Falsches', () => {
    const s = { ...base(), flashcards: [card('constructor'), card('toString')], projects: [subject('constructor', [block(1, 'X')])] };
    const marked = { deletions: { cards: { a: 5 }, subjects: { b: 5 } } };
    assert.deepEqual(cardIds(applyMarks(s, joinMarks(marked))), ['constructor', 'toString']);
    assert.deepEqual(subjectIds(applyMarks(s, joinMarks(marked))), ['constructor']);
  });

  it('eine Karte, die erst nach dem Löschen unter derselben alten Nummer entstand, bleibt', () => {
    const marks = joinMarks({ deletions: { cards: { '1-0': Date.parse('2026-12-20T10:00:00Z') } } });
    const s = { ...base(), flashcards: [card('1-0', { createdAt: '2026-12-21T10:00:00.000Z' })] };
    assert.deepEqual(cardIds(applyMarks(s, marks)), ['1-0']);
    assert.deepEqual(cardIds(applyMarks({ ...s, flashcards: [card('1-0', { createdAt: '2026-12-19T10:00:00.000Z' })] }, marks)), []);
  });
});

describe('LM-02 Abgleich', () => {
  const ways = {
    'mit dem Server': (a, b) => mergeStates(a, b),
    'mit einem anderen Tab': (a, b) => resolveSnapshots(a, b),
    'aus IndexedDB (HYDRATE)': (a, b) => wire(buildSnapshot(appReducer(createInitialState(clone(a)), { type: 'HYDRATE_FROM_STORAGE', payload: clone(b) }))),
    'aus einem anderen Tab (ADOPT)': (a, b) => wire(buildSnapshot(appReducer(createInitialState(clone(a)), { type: 'ADOPT_SNAPSHOT', payload: clone(b) }))),
  };
  for (const [name, way] of Object.entries(ways)) {
    it(`${name}: 200 Zufallsstände, in beide Richtungen`, () => quiet(() => {
      let removed = 0;
      for (let seed = 1; seed <= 200; seed++) {
        const r = rng(seed); const pick = (list) => list[Math.floor(r() * list.length)];
        const stand = randomState(r);
        const goneSubject = r() < 0.6 ? pick(stand.projects).id : null;
        const goneCard = r() < 0.8 ? pick(stand.flashcards).id : null;
        const cleaned = act(stand, ...(goneSubject ? [removeSubject(goneSubject)] : []), ...(goneCard ? [removeCard(goneCard)] : []));
        const kept = stand.flashcards.filter((c) => c.id !== goneCard && !(goneSubject && c.projectId === goneSubject));
        removed += stand.flashcards.length - kept.length;
        for (const [a, b] of [[cleaned, stand], [stand, cleaned]]) {
          const result = way(clone(a), clone(b));
          const label = `Startwert ${seed}`;
          assert.equal(JSON.stringify(result.flashcards), JSON.stringify(kept), label + ' Karten');
          assert.ok(!subjectIds(result).includes(goneSubject), label + ' Fach');
          assert.notEqual(result.activeProjectId, goneSubject ?? undefined, label);
          assert.deepEqual(subjectIds(result), subjectIds(stand).filter((id) => id !== goneSubject), label + ' Reihenfolge der Fächer');
          for (const p of result.projects) assert.deepEqual(p, stand.projects.find((x) => x.id === p.id), label + ' übrige Fächer');
          assert.equal(result.sessionsTotal, stand.sessionsTotal, label);
        }
      }
      assert.ok(removed > 200, 'es wurde wirklich etwas gelöscht');
    }));
  }

  it('Abgleich bleibt stabil: noch einmal mit derselben Seite ändert nichts', () => quiet(() => {
    for (let seed = 1; seed <= 200; seed++) {
      const r = rng(seed); const a = act(randomState(r), removeCard('1-0')); const b = randomState(r);
      const once = mergeStates(clone(a), clone(b));
      for (const again of [mergeStates(clone(once), clone(b)), mergeStates(clone(once), clone(a))]) assert.deepEqual(wire(again), wire(once), `Startwert ${seed}`);
      for (const side of [a, b]) assert.equal(lostProgress(applyMarks(side, joinMarks(once)), once), null, `Startwert ${seed}`);
    }
  }));

  it('Neueres gilt: Prüfungsdatum, Ergebnis eines wiederholten Blocks, Prüfungsergebnis', () => quiet(() => {
    const stand = { ...base(), goalType: 'exam', goalDate: '2027-01-20' };
    const done = (at, confidence) => [block(1, 'A1', 'completed', { completedAt: at, confidence })];
    const older = { ...stand, goalDate: '2027-01-10', blocks: done('2026-12-10T08:00:00.000Z', 'sicher'), blocksAnalyzedTotal: 40 };
    const newer = { ...stand, blocks: done('2026-12-20T08:00:00.000Z', 'unsicher'), examResult: 'gut', examResultAskedAt: '2026-12-21T08:00:00.000Z' };
    const merged = mergeStates(newer, older);
    assert.equal(merged.goalDate, '2027-01-20');
    assert.equal(merged.blocks[0].confidence, 'unsicher');
    assert.equal(merged.examResult, 'gut');
    assert.equal(merged.blocksAnalyzedTotal, 40, 'der Zähler gehört dem Server');
    // andersherum: Der Server kennt das jüngere Ergebnis
    assert.equal(mergeStates(older, newer).blocks[0].confidence, 'unsicher');
    assert.equal(mergeStates(older, newer).examResult, 'gut');
  }));

  it('gleiches Material in zwei Fächern: kein fremder Fortschritt, keines verschwindet', () => quiet(() => {
    const twin = (id, status) => subject(id, [block(1, 'Zelle', status), block(2, 'ATP', 'not-started')]);
    const local = { ...base(), blocks: twin('neu', 'not-started').blocks, activeProjectId: 'neu', projects: [twin('alt', 'completed')] };
    const server = { ...base(), blocks: twin('alt', 'completed').blocks, activeProjectId: 'alt', projects: [twin('alt', 'completed')] };
    for (const merged of [mergeStates(local, server), mergeStates(server, local)]) {
      const all = { [merged.activeProjectId]: merged.blocks, ...Object.fromEntries(merged.projects.map((p) => [p.id, p.blocks])) };
      assert.deepEqual(Object.keys(all).sort(), ['alt', 'neu']);
      assert.equal(all.alt[0].status, 'completed');
      assert.equal(all.neu[0].status, 'not-started');
    }
  }));

  it('ein Stand ohne Fach-Nummer (alte App): dasselbe Fach wird erkannt, ein anderes aus gleichem Material nicht', () => quiet(() => {
    const twin = (id, status) => subject(id, [block(1, 'Zelle', status), block(2, 'ATP', 'not-started')]);
    const open = { ...base(), blocks: twin('', 'not-started').blocks, activeProjectId: null, projects: [] };
    // Das einzige Fach mit diesen Blöcken: Der Fortschritt gehört dazu
    for (const [a, b] of [[open, { ...open, blocks: twin('', 'completed').blocks, activeProjectId: 'p' }], [{ ...open, activeProjectId: 'p' }, { ...open, blocks: twin('', 'completed').blocks }]]) {
      for (const merged of [mergeStates(a, b), mergeStates(b, a)]) assert.deepEqual([merged.blocks[0].status, merged.projects.length], ['completed', 0]);
    }
    // „alt“ steht auf beiden Seiten schon als eigenes Fach: Das frische ohne Nummer ist ein anderes
    const fresh = { ...open, projects: [twin('alt', 'completed')] };
    for (const other of [{ ...fresh, projectName: 'Neu', blocks: [] }, { ...fresh }]) {
      for (const merged of [mergeStates(fresh, other), mergeStates(other, fresh)]) {
        assert.equal(merged.projects.find((p) => p.id === 'alt').blocks[0].status, 'completed');
        for (const list of [merged.blocks, ...merged.projects.filter((p) => p.id !== 'alt').map((p) => p.blocks)]) assert.ok(list.every((b) => b.status === 'not-started'));
      }
    }
  }));

  it('ein Stand ohne Fach-Nummer und zwei Fächer aus gleichem Material: Es zählt der Name, dann die gemeinsamen erledigten Blöcke', () => quiet(() => {
    const twin = (id, topic, ...done) => ({ ...subject(id, [1, 2, 3].map((n) => block(n, `Teil ${n}`, done.includes(n) ? 'completed' : 'not-started'))), topic });
    const front = (p, projects = []) => ({ ...base(), projectName: p.topic, blocks: p.blocks, activeProjectId: p.id || null, projects, flashcards: [], sessionsTotal: 0 });
    // Alte App: Auf dem Server liegt ein Fach ohne Nummer, auf dem Gerät kam danach ein zweites aus demselben Material dazu
    const server = front(twin('', 'Bio', 1, 2));
    for (const name of ['Bio, zweiter Versuch', 'Bio']) {
      for (const id of ['neu', '']) { // auch das neue kann in der alten App noch ohne Nummer sein
        const local = front(twin(id, name), [twin('alt', 'Bio', 1)]);
        const merged = mergeStates(local, server);
        assert.deepEqual([merged.projectName, merged.blocks.map((b) => b.status)], [name, Array(3).fill('not-started')], `„${name}“ (${id || 'ohne Nummer'}) hat noch nichts gelernt`);
        assert.deepEqual(merged.projects.map((p) => [p.id, p.blocks.filter((b) => b.status === 'completed').length]), [['alt', 2]], 'der Fortschritt gehört zum ersten Fach');
      }
      const back = mergeStates(server, front(twin('neu', name), [twin('alt', 'Bio', 1)]));
      assert.deepEqual(back.projects.map((p) => [p.id, p.blocks.some((b) => b.status === 'completed')]), [['neu', false]]);
      assert.equal(back.blocks.filter((b) => b.status === 'completed').length, 2);
    }
  }));

  it('ein Fach hat seine Nummer, sobald es Blöcke hat; „Neu analysieren“ behält sie', () => {
    const analysed = (state) => appReducer(state, { type: 'ANALYSIS_SUCCESS', data: { subject: 'bio', blocks: [{ id: 1, title: 'Zelle' }] } });
    const first = analysed(createInitialState({}));
    assert.ok(first.activeProjectId);
    assert.equal(analysed(first).activeProjectId, first.activeProjectId);
    assert.equal(appReducer(first, { type: 'CONFIRM_MATERIAL' }).activeProjectId, first.activeProjectId);
    const next = analysed(appReducer(createInitialState(base()), { type: 'START_NEW_PROJECT' }));
    assert.ok(next.activeProjectId && !['A', 'B', 'C'].includes(next.activeProjectId));
  });
});

describe('LM-02b Zweitfach („-sync“) gelöscht', () => {
  it('passt Erledigtes der anderen Seite nicht ins Fach, bekommt es eine freie Nummer, nie die eines gelöschten Fachs', () => quiet(() => {
    const state = (title, extra) => ({ ...base(), blocks: [], activeProjectId: null, flashcards: [], projects: [subject('A', [block(1, 'A1', 'completed'), block(2, title, 'completed')])], ...extra });
    // Beide haben Fach A, die Seiten kennen aber verschiedene Blöcke 2 (nach „Neu analysieren“). Ein früheres Zweitfach ist gelöscht.
    const local = state('Neu', { deletions: { subjects: { 'A-sync': 5, 'A-sync-sync': 6 } } }); const server = state('Alt');
    const merged = mergeStates(clone(local), clone(server));
    assert.equal(lostProgress(server, merged), null, 'nichts Erledigtes fehlt');
    assert.ok(planSave(server, wire(merged), { sync: { by: 'x', seq: 1 } }).state, 'der Server nimmt es an, sonst lehnte er jede Sicherung ab');
    assert.equal(subjectIds(merged).length, 2); assert.ok(subjectIds(merged).every((id) => !merged.deletions.subjects[id]));
  }));
});

describe('LM-03 Backup', () => {
  it('vorher Gelöschtes aus dem Backup bleibt, auch gegen Server und anderen Tab; später Gelöschtes ist wieder weg', () => quiet(() => {
    const now = act(base(), removeCard('a'), removeSubject('B'));
    const restored = wire(asRestored({ ...base(), deletions: { cards: { b: 9e15 } } }, now));
    assert.ok(!('deletions' in restored), 'Markierungen aus der Datei zählen nicht');
    for (const s of [mergeStates(clone(restored), now), mergeStates(now, clone(restored)), resolveSnapshots(clone(restored), now), resolveSnapshots(now, clone(restored)), act(restored)]) {
      assert.deepEqual(cardIds(s).sort(), ['1-0', '1-1', 'a', 'b']);
      assert.deepEqual(subjectIds(s), ['A', 'B', 'C']);
      assert.equal(JSON.stringify(s.flashcards.filter((c) => /^1-/.test(c.id))), JSON.stringify(OLD), 'alte Karten byte-gleich');
    }
    const later = act(restored, removeCard('a'));
    assert.deepEqual(cardIds(mergeStates(later, restored)), ['b', '1-0', '1-1']);
    assert.deepEqual(cardIds(mergeStates(clone(restored), later)), ['b', '1-0', '1-1']);
  }));

  const other = { ...base(), sessionsTotal: 50, projects: [subject('Z', [block(1, 'Z1', 'completed')])], flashcards: [card('z', { projectId: 'Z' })] };
  it('das Backup ersetzt den Stand im anderen Tab ganz, statt sich mit ihm zu mischen', () => {
    const restored = wire(asRestored(base(), other));
    assert.equal(resolveSnapshots(restored, other), restored);
    assert.equal(resolveSnapshots(other, restored), restored);
  });

  it('Einwilligung erst nach dem Einspielen: Der Stand auf dem Server kommt dazu, und der Server nimmt das Ergebnis an', () => quiet(() => {
    const restored = wire(asRestored(base(), null));
    assert.deepEqual(planSave(other, restored, { sync: { by: 'x', seq: 1 } }), { reject: 'less_progress' }, 'ungemischt lehnt er ihn ab, bei jeder Sicherung');
    const merged = wire(mergeStates(clone(restored), clone(other)));
    assert.deepEqual([merged.activeProjectId, ...subjectIds(merged)].sort(), ['A', 'B', 'C', 'Z'], 'vorne oder in der Übersicht');
    assert.deepEqual(cardIds(merged).sort(), ['1-0', '1-1', 'a', 'b', 'z']);
    assert.deepEqual([merged.sessionsTotal, merged.restoredAt], [50, restored.restoredAt]);
    assert.ok(planSave(other, merged, { sync: { by: 'x', seq: 1 } }).state);
  }));

  it('Uhr zurückgestellt: Einspielen und Löschen zählen trotzdem als neuer', () => {
    const future = Date.now() + 9e8;
    const now = { ...base(), deletions: { cards: { a: future } } };
    const restored = asRestored(base(), now);
    assert.ok(restored.restoredAt >= future);
    assert.deepEqual(joinMarks(restored, now).deletions, null);
    assert.ok(addMark(restored, 'cards', 'a').cards.a > restored.restoredAt);
  });
});

describe('LM-04 Das gezeigte Fach wurde woanders gelöscht', () => {
  const adopt = (screen, payload, extra = {}) => appReducer({ ...createInitialState(base()), screen, ...extra }, { type: 'ADOPT_SNAPSHOT', payload });
  const without = act(base(), removeSubject('A'));
  const nothing = act(base(), removeSubject('A'), removeSubject('B'), removeSubject('C'));
  it('Übersicht, Lerneinheit und Prüfungsergebnis führen zu „Meine Fächer“, ohne Fach ins Onboarding', () => {
    for (const screen of [SCREENS.DASHBOARD, SCREENS.WELCOME_BACK, SCREENS.SESSION, SCREENS.WEAK_SPOTS, SCREENS.EXAM_RESULT]) {
      const s = adopt(screen, without, { currentBlockId: 1 });
      assert.equal(s.screen, SCREENS.PROJECTS, screen);
      assert.equal(s.currentBlockId, null);
      assert.deepEqual(s.blocks, []);
      const last = adopt(screen, nothing, { currentBlockId: 1 });
      assert.equal(last.screen, SCREENS.ONBOARDING);
      assert.equal(last.onboardingStep, 1);
    }
  });
  it('Ansichten ohne eigenes Fach bleiben, wo sie sind; ein laufender Block, den es noch gibt, auch', () => {
    for (const screen of [SCREENS.FLASHCARDS, SCREENS.PROJECTS, SCREENS.SETTINGS]) assert.equal(adopt(screen, without).screen, screen);
    const s = adopt(SCREENS.SESSION, act(base(), removeSubject('B')), { currentBlockId: 1 });
    assert.equal(s.screen, SCREENS.SESSION);
    assert.equal(s.currentBlockId, 1);
  });
  it('beschädigter Stand mit null statt Listen: Die Listen bleiben Listen', () => {
    const broken = { ...base(), projects: null, flashcards: null, recommendedOrder: null, subjectHistory: null };
    for (const type of ['HYDRATE_FROM_STORAGE', 'APPLY_SERVER_STATE', 'ADOPT_SNAPSHOT']) {
      for (const start of [createInitialState(null), createInitialState(base())]) {
        const s = appReducer(start, { type, payload: type === 'ADOPT_SNAPSHOT' ? { ...broken, blocks: null } : broken });
        for (const key of ['blocks', 'projects', 'flashcards', 'recommendedOrder', 'subjectHistory']) assert.ok(Array.isArray(s[key]), `${type}: ${key}`);
      }
    }
  });

  it('nur der laufende Block fehlt (neue Analyse woanders): zur Übersicht', () => {
    const other = { ...base(), blocks: [block(7, 'Neu')] };
    const s = adopt(SCREENS.SESSION, other, { currentBlockId: 1 });
    assert.equal(s.screen, SCREENS.DASHBOARD);
    assert.equal(s.currentBlockId, null);
  });
});

// ── Controller gegen einen Server mit der echten Annahme-Regel (planSave) ─────
function world({ local, server = null, slow = 0, storage, clock = () => Date.now() } = {}) {
  const store = storage ?? new Map();
  const w = { store, server, slow, errors: 0, applied: [], log: [], calm: true, mode: 'ok', inFlight: 0, most: 0 };
  const strip = ({ _sync, ...state }) => state;
  w.save = (snapshot) => { w.local = wire(snapshot); if (!w.full) store.set('lumo_project', JSON.stringify(w.local)); };
  w.save(local);
  w.open = () => {
    const local = () => JSON.parse(store.get('lumo_project'));
    w.local = local();
    const c = createSyncController({
      load: async () => { w.log.push('GET'); return w.mode === 'offline' ? null : { state: w.server && strip(w.server), sync: w.server?._sync }; },
      send: async (snapshot, { replace, sync }) => {
        w.log.push(replace ? 'REPLACE' : 'POST'); w.inFlight += 1; w.most = Math.max(w.most, w.inFlight);
        const sent = wire(snapshot);
        await wait(w.slow);
        w.inFlight -= 1;
        if (w.mode === 'held') return 'held';
        if (w.mode === 'offline') return 'fail';
        const plan = planSave(w.server, sent, { sync, replace });
        if (plan.reject) { w.log.push(plan.reject); return 'stale'; }
        w.server = wire(plan.state);
        return w.mode === 'answer-lost' ? 'fail' : 'ok';
      },
      merge: (a, b) => quiet2(() => mergeStates(a, b)), getSnapshot: () => w.local, canApply: () => w.calm,
      apply: (s) => { w.applied.push(s); w.save(s); c.save(w.local); }, allowed: () => true, onError: () => { w.errors += 1; },
      storage: { getItem: (k) => { if (w.blocked) throw new Error('gesperrt'); return store.get(k) ?? null; }, setItem: (k, v) => { if (w.blocked || w.full) throw new Error('voll'); store.set(k, v); }, removeItem: (k) => store.delete(k) },
      debounceMs: 1, retryMs: 0, now: clock,
    });
    w.sync = c;
    w.change = (snapshot) => { w.save(snapshot); c.save(w.local); };
    return w;
  };
  return w.open();
}
const quiet2 = (run) => { const log = console.log; console.log = () => {}; try { return run(); } finally { console.log = log; } };

describe('LM-05 Reihenfolge der Sicherungen', () => {
  it('langsamer Server: immer nur eine unterwegs, am Ende liegt der neueste Stand oben', async () => {
    const w = world({ local: base(), slow: 15 });
    await w.sync.connect(); await wait(5);
    for (const id of ['a', 'b', '1-0']) { w.sync.markReplace(); w.change(act(w.local, removeCard(id))); await wait(6); }
    await wait(80);
    assert.equal(w.most, 1);
    assert.deepEqual(cardIds(w.server), ['1-1']);
    assert.equal(w.store.get(REPLACE_KEY), undefined);
    assert.equal(w.errors, 0);
  });

  it('der Server hat nur einen eigenen älteren Stand: der hiesige gilt ganz, auch mitten in einer Lerneinheit', async () => {
    const w = world({ local: { ...base(), goalDate: '2027-01-10' } });
    await w.sync.connect(); await wait();
    w.mode = 'offline';
    w.sync.markReplace(); w.change({ ...act(w.local, removeSubject('B')), goalDate: '2027-02-02' }); await wait();
    w.store.delete(REPLACE_KEY); // schlimmster Fall: Auch die alte Kennzeichnung fehlt
    w.mode = 'ok'; w.calm = false; w.open(); w.log.length = 0;
    await w.sync.connect(); await wait();
    assert.deepEqual(w.applied, []);
    assert.deepEqual(w.log, ['GET', 'POST']);
    assert.deepEqual(subjectIds(w.server), ['A', 'C']);
    assert.equal(w.server.goalDate, '2027-02-02');
  });

  it('Antwort verloren: Die Sicherung ist angekommen, der nächste Start weiß es', async () => {
    const w = world({ local: base() });
    w.mode = 'answer-lost';
    await w.sync.connect(); await wait();
    assert.equal(w.errors, 1);
    w.mode = 'ok'; w.save(act(w.local, removeCard('a'))); w.open();
    await w.sync.connect(); await wait();
    assert.deepEqual(w.applied, []);
    assert.deepEqual(cardIds(w.server), ['b', '1-0', '1-1']);
  });

  it('localStorage war beim Senden voll: Der nächste Start hat einen älteren Stand und gleicht ab, statt zu gewinnen', async () => {
    const w = world({ local: base() });
    await w.sync.connect(); await wait();
    w.full = true;
    w.change({ ...base(), blocks: [...base().blocks, block(2, 'A2', 'completed', { completedAt: '2026-12-22T08:00:00.000Z' })], sessionsTotal: 5 }); await wait();
    assert.equal(w.server.blocks.length, 2);
    w.full = false; w.open(); await w.sync.connect(); await wait();
    assert.equal(w.local.blocks.length, 2, 'der Block vom Server ist wieder da');
    assert.equal(w.server.blocks.length, 2);
    assert.equal(w.server.sessionsTotal, 5);
  });

  it('anderer Browser-Stand auf dem Server (fremde Kennung) oder alter Stand ohne Nummer: abgleichen wie bisher', async () => {
    for (const _sync of [{ by: 'anderswo', seq: 5 }, undefined]) {
      const w = world({ local: base(), server: { ...base(), projects: [...base().projects, subject('D', [block(1, 'D1', 'completed')])], _sync } });
      await w.sync.connect(); await wait();
      assert.deepEqual(subjectIds(w.local), ['A', 'B', 'C', 'D']);
      assert.deepEqual(subjectIds(w.server), ['A', 'B', 'C', 'D']);
    }
  });

  it('kaputter Merker, gesperrter Speicher: kein Absturz, es wird abgeglichen', async () => {
    for (const broken of ['{', 'null', '5', '{"by":"","seq":1}', '{"by":"x","seq":-1}', '{"by":"x","seq":1e99}']) {
      const w = world({ local: base(), storage: new Map([[SENT_KEY, broken]]) });
      await w.sync.connect(); await wait();
      assert.deepEqual(cardIds(w.server), cardIds(base()), broken);
    }
    const w = world({ local: base() });
    w.blocked = true;
    await w.sync.connect(); await wait();
    w.change(act(w.local, removeCard('a'))); await wait();
    assert.deepEqual(cardIds(w.server), ['b', '1-0', '1-1'], 'die Markierung im Stand genügt');
    assert.equal(w.errors, 0);
  });

  it('Uhr zurückgestellt: Die Nummern steigen weiter, nichts bleibt hängen', async () => {
    let now = 5000;
    const w = world({ local: base(), clock: () => now });
    await w.sync.connect(); await wait();
    const first = w.server._sync.seq;
    now = 10;
    w.change({ ...base(), sessionsTotal: 9 }); await wait();
    assert.equal(w.server.sessionsTotal, 9);
    assert.ok(w.server._sync.seq > first);
    // auch wenn der Merker verloren ging und noch etwas zu ersetzen ist
    w.store.set(SENT_KEY, JSON.stringify({ by: w.server._sync.by, seq: 1 })); w.store.set(REPLACE_KEY, '1');
    w.save(act(w.local, removeCard('a'))); w.open(); w.log.length = 0;
    await w.sync.connect(); await wait(60);
    assert.deepEqual(w.log, ['REPLACE', 'outdated', 'GET', 'REPLACE']);
    assert.deepEqual(cardIds(w.server), ['b', '1-0', '1-1']);
    assert.deepEqual(w.applied, [], 'nicht gemischt');
    assert.equal(w.errors, 0);
  });

  it('ein anderer Tab war dazwischen weiter: 409, abgleichen, nichts geht verloren', async () => {
    const w = world({ local: base() });
    await w.sync.connect(); await wait();
    const { by, seq } = w.server._sync;
    w.server = { ...w.server, blocks: [...w.server.blocks, block(2, 'A2', 'completed')], _sync: { by, seq: seq + 50 } };
    w.store.set(SENT_KEY, JSON.stringify({ by, seq: seq + 50 }));
    w.log.length = 0;
    w.change({ ...w.local, sessionsTotal: 8 }); await wait(60);
    assert.deepEqual(w.log.slice(0, 3), ['POST', 'less_progress', 'GET']);
    assert.equal(w.server.blocks.length, 2);
    assert.equal(w.server.sessionsTotal, 8);
    assert.equal(w.errors, 0);
  });

  it('Serverdaten werden gerade gelöscht („held“): kein Fehlerhinweis, danach wird neu entschieden', async () => {
    const w = world({ local: base() });
    w.mode = 'held';
    await w.sync.connect(); await wait(5);
    assert.equal(w.server, null);
    w.mode = 'ok'; await wait();
    assert.deepEqual(cardIds(w.server), cardIds(base()));
    assert.equal(w.errors, 0);
  });
});

describe('LM-06 Echte Routen (eigene Datenbank)', () => {
  let server; let url; let dir; let cookie = null;
  before(async () => {
    dir = mkdtempSync(join(tmpdir(), 'lumo-marken-db-'));
    process.env.DB_PATH = dir; // muss vor dem Import des Servers stehen
    process.env.ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY || 'test-key-deletions';
    process.env.NODE_ENV = 'test';
    const { app } = await import('../server/index.js');
    server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
    url = `http://127.0.0.1:${server.address().port}`;
  });
  after(async () => { await new Promise((r) => server.close(r)); try { rmSync(dir, { recursive: true, force: true }); } catch { /* Windows hält die Datei noch */ } });

  const call = async (method, path, body) => {
    const res = await fetch(url + path, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}) }, body: body && JSON.stringify(body) });
    cookie = res.headers.get('set-cookie')?.split(';')[0] || cookie;
    return { status: res.status, body: await res.json() };
  };
  const send = (state, sync, path = '/api/state') => call('POST', path, { state, sync });
  const stored = async () => (await call('GET', '/api/state')).body;
  const fresh = async (state, sync) => { cookie = null; await stored(); assert.deepEqual((await send(state, sync)).body, { ok: true }); };
  const mine = (seq) => ({ by: 'ich', seq });

  it('überholte Sicherung: 409 „outdated“, auf beiden Wegen; andere Kennung darf', async () => {
    await fresh(base(), mine(20));
    const newest = act(base(), removeCard('a'));
    assert.deepEqual((await send(newest, mine(30))).body, { ok: true });
    for (const path of ['/api/state', '/api/state/replace']) {
      const late = await send(base(), mine(21), path);
      assert.equal(late.status, 409);
      assert.deepEqual(late.body, { error: 'Auf dem Server liegt ein neuerer Lernstand.', code: 'outdated' });
    }
    assert.deepEqual(cardIds((await stored()).state), ['b', '1-0', '1-1']);
    assert.deepEqual((await stored()).sync, mine(30));
    assert.deepEqual((await send(newest, { by: 'anderer', seq: 1 })).body, { ok: true });
  });

  it('ein Stand, der das Gelöschte noch enthält, bringt es nicht zurück; Rest byte-gleich', async () => {
    await fresh(act(base(), removeCard('a'), removeSubject('B')), mine(1));
    assert.deepEqual((await send(base(), mine(2))).body, { ok: true });
    const { state } = await stored();
    assert.deepEqual(cardIds(state), ['1-0', '1-1']);
    assert.deepEqual(subjectIds(state), ['A', 'C']);
    assert.equal(JSON.stringify(state.flashcards), JSON.stringify(OLD));
  });

  it('alte App-Version (ohne Nummer und Markierungen): Antworten wie bisher, Markierungen bleiben auf dem Server', async () => {
    await fresh(base());
    assert.deepEqual(Object.keys(await stored()), ['state'], 'kein neues Feld in der Antwort');
    assert.deepEqual((await stored()).state, { ...wire(base()), blocksAnalyzedTotal: 0 });
    assert.deepEqual((await send(act(base(), removeCard('a')), mine(3))).body, { ok: true });
    // Die alte Version schickt ihren Stand, in dem die Karte noch steht.
    assert.deepEqual((await send(base())).body, { ok: true });
    const after = await stored();
    assert.deepEqual(cardIds(after.state), ['b', '1-0', '1-1']);
    assert.ok(after.state.deletions.cards.a > 0);
    assert.equal(after.sync, undefined, 'von diesem Stand weiß kein neuer Browser, dass er ihn schon kennt');
    assert.equal((await send({ ...base(), blocks: [], projects: [], activeProjectId: null })).status, 409, 'weniger Fortschritt lehnt der Server weiter ab');
  });

  it('alte App-Version spielt ein Backup ein: Was darin steht, bleibt', async () => {
    await fresh(act(base(), removeCard('a'), removeSubject('B')), mine(1));
    assert.deepEqual((await send(base(), undefined, '/api/state/replace')).body, { ok: true });
    assert.deepEqual(cardIds((await stored()).state), cardIds(base()));
    assert.deepEqual(subjectIds((await stored()).state), ['A', 'B', 'C']);
  });

  it('neue App-Version spielt ein Backup ein: ersetzt den Stand, ältere Markierungen verfallen', async () => {
    const now = act(base(), removeCard('a'));
    await fresh(now, mine(1));
    assert.deepEqual((await send(asRestored(base(), now), mine(2), '/api/state/replace')).body, { ok: true });
    const { state } = await stored();
    assert.deepEqual(cardIds(state), cardIds(base()));
    assert.equal(state.deletions, undefined);
  });

  it('kaputte Nummern und eingeschmuggelte Felder werden übergangen', async () => {
    await fresh(base(), mine(9));
    for (const sync of ['x', 5, null, [], {}, { by: 5, seq: 1 }, { by: '', seq: 1 }, { by: 'x'.repeat(65), seq: 1 }, { by: 'x', seq: '9' }, { by: 'x', seq: 1.5 }, { by: 'x', seq: -1 }]) {
      assert.deepEqual((await send(base(), sync)).body, { ok: true }, JSON.stringify(sync));
      assert.equal((await stored()).sync, undefined);
    }
    await send({ ...base(), _sync: { by: 'ich', seq: 9e15 } });
    const { state, sync } = await stored();
    assert.equal(sync, undefined);
    assert.ok(!('_sync' in state));
  });

  it('überlange Nummern zählen nicht: Der gespeicherte Stand wächst nicht mit jeder Anfrage; die längsten echten passen', async () => {
    await fresh(base(), mine(1));
    const size = async () => JSON.stringify((await stored()).state).length;
    const before = await size();
    for (let i = 0; i < 8; i += 1) assert.deepEqual((await send({ ...base(), deletions: { cards: { [`${i}`.repeat(200_000)]: Date.now() }, subjects: { [`f${i}`.repeat(100_000)]: Date.now() } } }, mine(2 + i))).body, { ok: true });
    assert.equal(await size(), before);
    const longest = [`12-${'a'.repeat(36)}`, '1798069094222-sync-sync-sync-sync'];
    await send({ ...base(), deletions: { cards: Object.fromEntries(longest.map((id) => [id, Date.now()])) } }, mine(20));
    assert.deepEqual(Object.keys((await stored()).state.deletions.cards).sort(), longest.sort());
  });

  it('„Serverdaten löschen“ entfernt auch Markierungen und Nummer', async () => {
    await fresh(act(base(), removeCard('a')), mine(1));
    assert.deepEqual((await call('DELETE', '/api/state')).body, { ok: true });
    cookie = null;
    assert.deepEqual(await stored(), { state: null });
  });
});

describe('LM-07 „Serverdaten löschen“ und eine Sicherung unterwegs', () => {
  /** serverSync.js mit eigenem Zustand laden (import.meta.env gibt es nur im Browser-Build). */
  let n = 0;
  const loadSync = () => import('data:text/javascript;base64,' + Buffer.from(read('src/utils/serverSync.js')
    .replace("import.meta.env.VITE_API_URL || ''", "''").replace("from './stateMerge.js'", `from '${new URL('../src/utils/stateMerge.js', import.meta.url).href}'`) + `\n// ${++n}`).toString('base64'));
  const withFetch = async (run) => { const real = globalThis.fetch; try { await run(); } finally { globalThis.fetch = real; } };

  it('erst kommt die Sicherung an, dann wird gelöscht; währenddessen geht nichts Neues hinaus', () => withFetch(async () => {
    const log = [];
    globalThis.fetch = async (path, { method }) => { log.push(`${method} los`); await wait(15); log.push(`${method} da`); return { ok: true, status: 200, json: async () => ({ ok: true }) }; };
    const sync = await loadSync();
    const first = sync.sendServerState({ a: 1 });
    const deleted = sync.deleteServerState();
    const second = sync.sendServerState({ a: 2 });
    assert.deepEqual([await first, await deleted, await second], ['ok', { ok: true }, 'held']);
    assert.deepEqual(log, ['POST los', 'POST da', 'DELETE los', 'DELETE da']);
    assert.equal(await sync.sendServerState({ a: 3 }), 'ok', 'danach geht es normal weiter');
  }));

  it('Löschen scheitert (offline): Fehler wie bisher, danach wird wieder gesichert', () => withFetch(async () => {
    globalThis.fetch = async () => { throw new TypeError('offline'); };
    const sync = await loadSync();
    assert.equal(await sync.sendServerState({ a: 1 }), 'fail');
    assert.equal(await sync.deleteServerState(), null);
    globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({ ok: true }) });
    assert.equal(await sync.sendServerState({ a: 2 }), 'ok');
  }));
});

describe('LM-13 Fächer aus der Zeit ohne Nummer', () => {
  const block = (id, title, extra = {}) => ({ id, title, status: 'not-started', ...extra });
  const old = (extra = {}) => ({ projectName: 'Alt', blocks: [block(1, 'M1', { status: 'completed', completedAt: '2026-11-20T10:00:00.000Z' }), block(2, 'M2')], projects: [], flashcards: [], sessionsTotal: 1, ...extra });
  const id = legacyId(old());

  it('die Nummer hängt nur an Name und Blöcken, nicht am Fortschritt, und ist im Stand und im Reducer dieselbe', () => {
    assert.match(id, /^alt-[0-9a-z]{6,12}$/);
    const { projectName, ...work } = old({ blocks: [block(1, 'M1'), block(2, 'M2', { status: 'completed' })] });
    assert.equal(legacyId({ ...work, topic: projectName }), id);
    for (const other of [old({ projectName: 'Anders' }), old({ blocks: [block(1, 'M1'), block(2, 'M3')] }), old({ blocks: [block(1, 'M1')] })]) assert.notEqual(legacyId(other), id);
    for (const none of [null, {}, { blocks: null }, { blocks: [null] }]) assert.equal(legacyId(none), null);
  });
  it('der Reducer vergibt sie genau einmal; ein Fach mit Nummer behält seine', () => {
    const state = createInitialState(old()); const once = appReducer(state, { type: 'SAVE_CURRENT_PROJECT' });
    assert.deepEqual([once.activeProjectId, once.projects.map((p) => p.id)], [id, [id]]);
    assert.deepEqual(appReducer(once, { type: 'SAVE_CURRENT_PROJECT' }).projects.map((p) => p.id), [id]);
    assert.equal(appReducer(createInitialState(old({ activeProjectId: '1764000000000' })), { type: 'SAVE_CURRENT_PROJECT' }).activeProjectId, '1764000000000');
  });
  it('auf dem Server liegt es noch ohne Nummer: Nach dem Löschen bleibt es auch dort weg', () => {
    const deletions = { subjects: { [id]: Date.parse('2026-12-27T10:00:00Z') } }; const mine = { projectName: '', blocks: [], projects: [], flashcards: [], sessionsTotal: 1, deletions };
    for (const merged of [mergeStates(mine, old()), mergeStates(old(), mine)]) assert.deepEqual([merged.blocks, merged.projectName], [[], '']);
    assert.deepEqual(applyMarks(old({ activeProjectId: 'x' }), joinMarks(mine)).blocks.length, 2, 'ein Fach mit eigener Nummer ist ein anderes');
  });
  it('bei vorgehender Uhr erledigt, dann gelöscht: Die Markierung liegt nie vor dem Block, ein Backup danach gilt trotzdem', () => {
    const future = new Date(Date.now() + 400 * 86400_000).toISOString(); const ahead = old({ blocks: [block(1, 'M1', { status: 'completed', completedAt: future }), block(2, 'M2')] });
    let state = appReducer(createInitialState(ahead), { type: 'SAVE_CURRENT_PROJECT' }); state = appReducer(state, { type: 'DELETE_PROJECT', payload: id });
    assert.equal(state.deletions.subjects[id], Date.parse(future)); assert.deepEqual(applyMarks(ahead, joinMarks(state)).blocks, []);
    assert.deepEqual(addMark(state, 'subjects', id), state.deletions, 'zweimal: dieselbe'); assert.deepEqual(appReducer(state, { type: 'DELETE_PROJECT', payload: id }).deletions, state.deletions);
    const restored = asRestored(ahead, state); assert.equal(applyMarks(restored, joinMarks(state, restored)).blocks.length, 2);
    assert.equal(planSave({ ...ahead, blocks: [], deletions: state.deletions }, restored, { replace: true }).state.blocks.length, 2);
  });
  it('eine alte App-Version ersetzt den Stand auf dem Server bewusst durch dieses Fach: Dann soll es das geben', () => {
    const before = { blocks: [], projects: [], flashcards: [], deletions: { subjects: { [id]: Date.now(), y: 5 } } };
    const plan = planSave(before, old(), { replace: true }); const { state } = plan;
    assert.equal(plan.reject, undefined); assert.equal(state.blocks.length, 2); assert.deepEqual(Object.keys(state.deletions.subjects), ['y']);
  });
});
