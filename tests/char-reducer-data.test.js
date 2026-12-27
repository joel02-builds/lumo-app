/**
 * Charakterisierungstests: Reducer-Pfade, die Lerndaten verändern (Testlücken-Lauf, 2026-12)
 *
 * ZWECK: Heutiges Verhalten festhalten (kein Soll-Verhalten). „BEFUND" = sieht aus wie ein Fehler, wird hier
 * nur dokumentiert und NICHT behoben.
 *
 *   CR-01  HYDRATE_FROM_STORAGE: Start im Onboarding übernimmt, sonst nur bei MEHR Blöcken (BEFUND: gleiche Blockzahl,
 *          aber mehr Fortschritt wird verworfen)
 *   CR-02  HYDRATE_FROM_STORAGE: leere Listen im Payload ersetzen vorhandene Daten (truthy-Prüfung)
 *   CR-03  ADOPT_SNAPSHOT: übernimmt nur Datenfelder, nie Bildschirm; fehlende Felder bleiben
 *   CR-04  ADD_FLASHCARDS: Duplikate, BEFUND: Karten ohne id (nur die erste kommt durch)
 *   CR-05  UPDATE_FLASHCARD(S_BATCH): Überschreib-Regeln (fsrs: null, doppelte ids, lastReviewed)
 *   CR-06  BLOCK_FINISHED: Idempotenz, BEFUND: unbekannte Block-id zählt trotzdem eine Sitzung
 *   CR-07  Projektwechsel/Löschen/Neustart: Karteikarten und Zähler bleiben, Projekt-Felder gehen verloren (bekannt, Punkt 5)
 *   CR-08  createInitialState mit alten/lückenhaften Daten
 *   CR-09  Alte Karten (numerisches difficulty) laufen unverändert durch alle Karten-Aktionen
 */
import { describe, it, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { appReducer, initialState, createInitialState, SCREENS } from '../src/state/appReducer.js';

const NOW = Date.parse('2026-12-01T10:00:00.000Z');
beforeEach(() => mock.timers.enable({ apis: ['Date'], now: NOW }));
afterEach(() => mock.timers.reset());

const block = (id, status = 'not-started', extra = {}) => ({ id, title: 'B' + id, status, confidence: null, ...extra });
const learning = (over = {}) => ({
  ...initialState, screen: SCREENS.DASHBOARD, topic: 'Bio', blocks: [block(1, 'completed', { confidence: 'sicher' }), block(2)],
  recommendedOrder: [1, 2], sessionsTotal: 1, blocksAnalyzedTotal: 2, ...over,
});

describe('CR-01 HYDRATE_FROM_STORAGE: wann wird übernommen?', () => {
  const payload = (blocks, extra = {}) => ({ projectName: 'Aus Speicher', blocks, recommendedOrder: blocks.map((b) => b.id), ...extra });

  it('Onboarding-Schritt 1: übernimmt und springt auf „Willkommen zurück"', () => {
    const s = appReducer(initialState, { type: 'HYDRATE_FROM_STORAGE', payload: payload([block(1)]) });
    assert.equal(s.screen, 'welcome-back');
    assert.equal(s.topic, 'Aus Speicher');
    assert.equal(s.blocks.length, 1);
  });

  it('nur Projekte, keine Blöcke: Bildschirm „projects"', () => {
    const s = appReducer(initialState, { type: 'HYDRATE_FROM_STORAGE', payload: { projects: [{ id: 'p', blocks: [] }] } });
    assert.equal(s.screen, 'projects');
    assert.deepEqual(s.projects, [{ id: 'p', blocks: [] }]);
  });

  it('weder Blöcke noch Projekte: nichts passiert (gleiches Objekt)', () => {
    assert.equal(appReducer(initialState, { type: 'HYDRATE_FROM_STORAGE', payload: { blocks: [], projects: [] } }), initialState);
    assert.equal(appReducer(initialState, { type: 'HYDRATE_FROM_STORAGE', payload: {} }), initialState);
  });

  it('außerhalb des Onboardings: MEHR Blöcke → übernommen', () => {
    const s0 = learning();
    const s = appReducer(s0, { type: 'HYDRATE_FROM_STORAGE', payload: payload([block(1), block(2), block(3)]) });
    assert.equal(s.blocks.length, 3);
    assert.equal(s.screen, 'welcome-back', 'springt auch hier auf „Willkommen zurück"');
  });

  it('Teil 6 (F009 Variante A): außerhalb des Onboardings: GLEICH viele Blöcke, aber mehr Fortschritt → übernommen', () => {
    const s0 = learning({ blocks: [block(1), block(2)], sessionsTotal: 0, blocksAnalyzedTotal: 0 }); // lokal nichts erledigt
    const fremd = payload([block(1, 'completed', { confidence: 'sicher' }), block(2, 'completed', { confidence: 'sicher' })]);
    const s = appReducer(s0, { type: 'HYDRATE_FROM_STORAGE', payload: fremd });
    assert.deepEqual(s.blocks.map((b) => b.status), ['completed', 'completed']);
  });

  it('Teil 6: späte Server-Antwort während des Lernens – laufende Sitzung bleibt, Karten des laufenden Stands gehen nicht verloren', () => {
    const live = learning({ screen: SCREENS.SESSION, blocks: [block(1), block(2)], sessionsTotal: 0, blocksAnalyzedTotal: 0, flashcards: [{ id: 'k', fsrs: { reps: 7 } }, { id: 'neu', fsrs: { reps: 1 } }] });
    const fremd = payload([block(1, 'completed', { confidence: 'sicher' }), block(2)], { flashcards: [{ id: 'k', fsrs: { reps: 2 } }] });
    const s = appReducer(live, { type: 'HYDRATE_FROM_STORAGE', payload: fremd });
    assert.equal(s.screen, SCREENS.SESSION, 'keine Umschaltung mitten in der Sitzung');
    assert.equal(s.blocks[0].status, 'completed', 'Fortschritt vom Server kommt an');
    assert.equal(s.flashcards.find((c) => c.id === 'k').fsrs.reps, 7, 'Wiederholungen des laufenden Stands bleiben');
    assert.ok(s.flashcards.some((c) => c.id === 'neu'), 'neue Karte des laufenden Stands bleibt');
  });

  it('Teil 6: Stand ist weiter als der Payload (Nutzer hat inzwischen gelernt) → Payload wird abgelehnt', () => {
    const live = learning({ screen: SCREENS.SESSION, blocks: [block(1, 'completed', { confidence: 'sicher' }), block(2, 'completed', { confidence: 'sicher' })] });
    const alt = payload([block(1, 'completed', { confidence: 'sicher' }), block(2)], { blocksAnalyzedTotal: 2, sessionsTotal: 1 });
    assert.equal(appReducer(live, { type: 'HYDRATE_FROM_STORAGE', payload: alt }), live);
  });

  it('Teil 6: GLEICH viele Blöcke, GLEICHER Fortschritt → nichts passiert; unbekannte Karten im Payload → übernommen', () => {
    const s0 = learning();
    assert.equal(appReducer(s0, { type: 'HYDRATE_FROM_STORAGE', payload: { ...s0, blocks: s0.blocks.map((b) => ({ ...b })) } }), s0);
    const mitKarte = { ...s0, flashcards: [{ id: 'neu', fsrs: { reps: 0 } }] };
    assert.equal(appReducer(s0, { type: 'HYDRATE_FROM_STORAGE', payload: mitKarte }).flashcards.length, 1);
  });

  it('BEFUND: außerhalb des Onboardings: WENIGER Blöcke → verworfen, auch wenn sie weiter sind', () => {
    const s0 = learning();
    const s = appReducer(s0, { type: 'HYDRATE_FROM_STORAGE', payload: payload([block(1, 'completed')]) });
    assert.equal(s, s0);
  });

  it('das Material ist schon abgeschickt (Schritt 3): Es bleibt stehen, das Fach aus dem Speicher kommt in die Übersicht (vorher BEFUND: mitten herausgeholt, die Analyse landete auf dem alten Fach)', () => {
    const s0 = { ...initialState, onboardingStep: 3, topic: 'Neu' };
    const s = appReducer(s0, { type: 'HYDRATE_FROM_STORAGE', payload: payload([block(1)]) });
    assert.deepEqual([s.screen, s.onboardingStep, s.topic, s.blocks, s.activeProjectId], ['onboarding', 3, 'Neu', [], null]);
    assert.deepEqual(s.projects.map((p) => p.blocks), [[block(1)]]);
  });

  it('zweimal hintereinander: zweites Mal ohne Wirkung (gleiche Blockzahl)', () => {
    const a = appReducer(initialState, { type: 'HYDRATE_FROM_STORAGE', payload: payload([block(1)]) });
    const b = appReducer(a, { type: 'HYDRATE_FROM_STORAGE', payload: payload([block(1)]) });
    assert.equal(b, a);
  });
});

describe('CR-02 HYDRATE_FROM_STORAGE: Felder, die fehlen oder leer sind', () => {
  it('fehlende Felder behalten den bisherigen Wert (|| statt Existenzprüfung)', () => {
    const s0 = { ...initialState, topic: 'Alt', goalType: 'exam', blocksAnalyzedTotal: 5, sessionsTotal: 4, flashcards: [{ id: 'k1' }] };
    const s = appReducer(s0, { type: 'HYDRATE_FROM_STORAGE', payload: { blocks: [block(1)] } });
    assert.equal(s.topic, 'Alt');
    assert.equal(s.goalType, 'exam');
    assert.equal(s.blocksAnalyzedTotal, 5);
    assert.equal(s.sessionsTotal, 4);
    assert.deepEqual(s.flashcards, [{ id: 'k1' }]);
  });

  it('Zähler 0 im Payload überschreiben einen höheren lokalen Wert nicht (0 ist falsy)', () => {
    const s0 = { ...initialState, blocksAnalyzedTotal: 5, sessionsTotal: 4 };
    const s = appReducer(s0, { type: 'HYDRATE_FROM_STORAGE', payload: { blocks: [block(1)], blocksAnalyzedTotal: 0, sessionsTotal: 0 } });
    assert.equal(s.blocksAnalyzedTotal, 5);
    assert.equal(s.sessionsTotal, 4);
  });

  it('BEFUND: leeres flashcards-Array im Payload ersetzt vorhandene Karten ([] ist truthy)', () => {
    const s0 = { ...initialState, flashcards: [{ id: 'k1' }, { id: 'k2' }] };
    const s = appReducer(s0, { type: 'HYDRATE_FROM_STORAGE', payload: { blocks: [block(1)], flashcards: [] } });
    assert.deepEqual(s.flashcards, [], 'Karten im Arbeitsspeicher werden durch die (leere) gespeicherte Liste ersetzt');
  });

  it('ein Payload mit WENIGER Karten ersetzt ebenfalls ohne Zusammenführen', () => {
    const s0 = { ...initialState, flashcards: [{ id: 'k1' }, { id: 'k2' }] };
    const s = appReducer(s0, { type: 'HYDRATE_FROM_STORAGE', payload: { blocks: [block(1)], flashcards: [{ id: 'k1' }] } });
    assert.deepEqual(s.flashcards, [{ id: 'k1' }]);
  });
});

describe('CR-03 ADOPT_SNAPSHOT (Tab-Abgleich)', () => {
  it('übernimmt Daten, lässt Bildschirm, Block und Onboarding-Schritt in Ruhe', () => {
    const s0 = learning({ screen: SCREENS.SESSION, currentBlockId: 2 });
    const s = appReducer(s0, { type: 'ADOPT_SNAPSHOT', payload: { blocks: [block(1, 'completed'), block(2, 'completed')], sessionsTotal: 2 } });
    assert.equal(s.screen, SCREENS.SESSION);
    assert.equal(s.currentBlockId, 2);
    assert.equal(s.blocks[1].status, 'completed');
    assert.equal(s.sessionsTotal, 2);
  });

  it('fehlende Felder (undefined) bleiben; null und [] überschreiben', () => {
    const s0 = learning({ flashcards: [{ id: 'k' }], goalType: 'exam' });
    const keep = appReducer(s0, { type: 'ADOPT_SNAPSHOT', payload: { projectName: 'Neu' } });
    assert.equal(keep.topic, 'Neu');
    assert.deepEqual(keep.flashcards, [{ id: 'k' }]);
    const wipe = appReducer(s0, { type: 'ADOPT_SNAPSHOT', payload: { flashcards: [], goalType: null } });
    assert.deepEqual(wipe.flashcards, []);
    assert.equal(wipe.goalType, null);
  });

  it('kein Objekt → unverändert; zweimal = einmal', () => {
    const s0 = learning();
    for (const bad of [null, undefined, 'x', 3]) assert.equal(appReducer(s0, { type: 'ADOPT_SNAPSHOT', payload: bad }), s0);
    const p = { blocks: [block(9)] };
    const a = appReducer(s0, { type: 'ADOPT_SNAPSHOT', payload: p });
    assert.deepEqual(appReducer(a, { type: 'ADOPT_SNAPSHOT', payload: p }), a);
  });
});

describe('CR-04 ADD_FLASHCARDS', () => {
  const add = (state, cards) => appReducer(state, { type: 'ADD_FLASHCARDS', payload: cards });

  it('bekannte ids werden nicht doppelt angelegt, erste Stelle im Payload gewinnt', () => {
    const s = add({ ...initialState, flashcards: [{ id: 'a', concept: 'alt' }] }, [{ id: 'a', concept: 'neu' }, { id: 'b', concept: '1' }, { id: 'b', concept: '2' }]);
    assert.deepEqual(s.flashcards.map((c) => [c.id, c.concept]), [['a', 'alt'], ['b', '1']]);
  });

  it('BEFUND: Karten ohne id – nur die erste kommt durch, alle weiteren gelten als Duplikat', () => {
    const s = add(initialState, [{ concept: 'x' }, { concept: 'y' }, { concept: 'z' }]);
    assert.deepEqual(s.flashcards.map((c) => c.concept), ['x']);
  });

  it('BEFUND: hat eine gespeicherte Karte keine id, werden neue Karten ohne id verworfen', () => {
    const s = add({ ...initialState, flashcards: [{ concept: 'alt' }] }, [{ concept: 'neu' }]);
    assert.equal(s.flashcards.length, 1);
  });

  it('numerische und Text-ids sind verschieden (1 ≠ "1")', () => {
    const s = add({ ...initialState, flashcards: [{ id: 1 }] }, [{ id: '1' }]);
    assert.equal(s.flashcards.length, 2);
  });

  it('leere Liste: neues State-Objekt mit gleichem Inhalt, bestehende Karten unverändert', () => {
    const s0 = { ...initialState, flashcards: [{ id: 'a' }] };
    assert.deepEqual(add(s0, []).flashcards, [{ id: 'a' }]);
  });
});

describe('CR-05 UPDATE_FLASHCARD / UPDATE_FLASHCARDS_BATCH', () => {
  const base = () => ({
    ...initialState,
    flashcards: [
      { id: 'a', concept: 'A', difficulty: 4.93, status: 'learning', fsrs: { state: 2, stability: 3.1 } },
      { id: 'b', concept: 'B', difficulty: 'schwer', status: 'new' },
    ],
  });

  it('einzeln: führt zusammen, setzt lastReviewed, lässt andere Karten und Zahl-difficulty in Ruhe', () => {
    const s = appReducer(base(), { type: 'UPDATE_FLASHCARD', payload: { id: 'a', updates: { status: 'review' } } });
    assert.equal(s.flashcards[0].status, 'review');
    assert.equal(s.flashcards[0].difficulty, 4.93, 'altes numerisches difficulty bleibt');
    assert.equal(s.flashcards[0].lastReviewed, new Date(NOW).toISOString());
    assert.deepEqual(s.flashcards[1], base().flashcards[1]);
  });

  it('unbekannte id → exakt derselbe State', () => {
    const s0 = base();
    assert.equal(appReducer(s0, { type: 'UPDATE_FLASHCARD', payload: { id: 'zzz', updates: { status: 'x' } } }), s0);
  });

  it('fsrs: null (Notfall-Plan) überschreibt den bisherigen FSRS-Block', () => {
    const s = appReducer(base(), { type: 'UPDATE_FLASHCARD', payload: { id: 'a', updates: { fsrs: null, _algorithm: 'fallback' } } });
    assert.equal(s.flashcards[0].fsrs, null);
  });

  it('jede Änderung (auch eine reine Bearbeitung) setzt lastReviewed neu', () => {
    const s = appReducer(base(), { type: 'UPDATE_FLASHCARD', payload: { id: 'b', updates: { concept: 'B2' } } });
    assert.equal(s.flashcards[1].lastReviewed, new Date(NOW).toISOString());
  });

  it('Batch: mehrere Karten, ein Lauf; Reihenfolge der Karten bleibt', () => {
    const s = appReducer(base(), { type: 'UPDATE_FLASHCARDS_BATCH', payload: [{ id: 'b', updates: { status: 'review' } }, { id: 'a', updates: { status: 'mastered' } }] });
    assert.deepEqual(s.flashcards.map((c) => [c.id, c.status]), [['a', 'mastered'], ['b', 'review']]);
  });

  it('Batch: doppelte id im Payload → die LETZTE Änderung gewinnt, die frühere geht verloren', () => {
    const s = appReducer(base(), { type: 'UPDATE_FLASHCARDS_BATCH', payload: [{ id: 'a', updates: { status: 'learning', note: 1 } }, { id: 'a', updates: { status: 'review' } }] });
    assert.equal(s.flashcards[0].status, 'review');
    assert.equal('note' in s.flashcards[0], false);
  });

  it('Batch: leer, undefined, unbekannte ids → State unverändert (ohne Treffer: Karten gleich)', () => {
    const s0 = base();
    assert.equal(appReducer(s0, { type: 'UPDATE_FLASHCARDS_BATCH', payload: [] }), s0);
    assert.equal(appReducer(s0, { type: 'UPDATE_FLASHCARDS_BATCH', payload: undefined }), s0);
    const s = appReducer(s0, { type: 'UPDATE_FLASHCARDS_BATCH', payload: [{ id: 'nix', updates: { status: 'x' } }] });
    assert.deepEqual(s.flashcards, s0.flashcards);
  });

  it('REMOVE_FLASHCARD: nur die Karte mit der id', () => {
    const s = appReducer(base(), { type: 'REMOVE_FLASHCARD', payload: 'a' });
    assert.deepEqual(s.flashcards.map((c) => c.id), ['b']);
  });
});

describe('CR-06 BLOCK_FINISHED', () => {
  const fin = (state, blockId, extra = {}) => appReducer(state, { type: 'BLOCK_FINISHED', blockId, status: 'unsicher', ...extra });

  it('erster Abschluss: Status, Auswertung, Zähler +1; zweiter Aufruf zählt nicht nochmal', () => {
    const a = fin(learning(), 2, { goodPoints: ['g'], uncertainPoints: ['u'], selfRating: 'sicher' });
    assert.equal(a.sessionsTotal, 2);
    assert.equal(a.blocks[1].status, 'completed');
    assert.equal(a.blocks[1].confidence, 'unsicher');
    assert.equal(a.blocks[1].selfRating, 'sicher');
    assert.equal(a.blocks[1].completedAt, new Date(NOW).toISOString());
    const b = fin(a, 2);
    assert.equal(b.sessionsTotal, 2);
  });

  it('zweiter Aufruf überschreibt die Auswertung (confidence, Punkte, selfRating) – nur der Zähler ist idempotent', () => {
    const a = fin(learning(), 2, { status: 'sicher', goodPoints: ['g'], selfRating: 'sicher' });
    const b = appReducer(a, { type: 'BLOCK_FINISHED', blockId: 2, status: 'grosse_luecken' });
    assert.equal(b.blocks[1].confidence, 'grosse_luecken');
    assert.deepEqual(b.blocks[1].goodPoints, []);
    assert.equal(b.blocks[1].selfRating, null);
  });

  it('BEFUND: unbekannte Block-id → keine Blockänderung, aber sessionsTotal +1', () => {
    const s0 = learning();
    const s = fin(s0, 999);
    assert.deepEqual(s.blocks, s0.blocks);
    assert.equal(s.sessionsTotal, s0.sessionsTotal + 1);
  });

  it('sessionsTotal fehlt (alter Stand) → startet bei 1', () => {
    const s = fin({ ...learning(), sessionsTotal: undefined }, 2);
    assert.equal(s.sessionsTotal, 1);
  });

  it('START_BLOCK: setzt nur not-started auf in-progress, lässt completed in Ruhe', () => {
    const s = appReducer(learning(), { type: 'START_BLOCK', blockId: 1 });
    assert.equal(s.blocks[0].status, 'completed');
    const t = appReducer(learning(), { type: 'START_BLOCK', blockId: 2 });
    assert.equal(t.blocks[1].status, 'in-progress');
    assert.equal(t.screen, SCREENS.SESSION);
  });
});

describe('CR-07 Projekt wechseln, löschen, neu starten', () => {
  const withProject = () => {
    const s = appReducer(learning({ goalType: 'exam', goalDate: '2027-01-15', sprintMode: true, learningStyle: 'examples', flashcards: [{ id: 'k' }] }), { type: 'SAVE_CURRENT_PROJECT' });
    return s;
  };

  it('SAVE_CURRENT_PROJECT speichert Blöcke, Ziel, Farbe, Prüfungsergebnis, dazu goalDate, sprintMode, learningStyle (vorher Punkt 5 der Bekannten Fehler)', () => {
    const s = withProject();
    const p = s.projects[0];
    assert.equal(p.topic, 'Bio');
    assert.equal(p.goalType, 'exam');
    assert.equal(p.blocks.length, 2);
    assert.equal(p.goalDate, '2027-01-15');
    assert.equal(p.sprintMode, true);
    assert.equal(p.learningStyle, 'examples');
    assert.equal(s.activeProjectId, p.id);
  });

  it('erneutes Speichern ersetzt dasselbe Projekt (kein zweites)', () => {
    const s = appReducer(withProject(), { type: 'SAVE_CURRENT_PROJECT' });
    assert.equal(s.projects.length, 1);
  });

  it('LOAD_PROJECT: Blöcke, Ziel, goalDate, sprintMode und learningStyle kommen zurück, nichts bleibt vom vorigen Fach', () => {
    const s0 = withProject();
    const other = { ...s0, blocks: [block(7)], goalDate: '2030-01-01', sprintMode: false, learningStyle: 'analogies', activeProjectId: null };
    const s = appReducer(other, { type: 'LOAD_PROJECT', payload: s0.projects[0].id });
    assert.equal(s.blocks.length, 2);
    assert.equal(s.goalDate, '2027-01-15');
    assert.equal(s.sprintMode, true);
    assert.equal(s.learningStyle, 'examples');
    assert.equal(s.screen, SCREENS.WELCOME_BACK);
  });

  it('LOAD_PROJECT mit unbekannter id → unverändert', () => {
    const s0 = withProject();
    assert.equal(appReducer(s0, { type: 'LOAD_PROJECT', payload: 'nix' }), s0);
  });

  it('DELETE_PROJECT des aktiven Projekts leert den Arbeitsstand, Karteikarten und Zähler bleiben', () => {
    const s0 = withProject();
    const s = appReducer(s0, { type: 'DELETE_PROJECT', payload: s0.activeProjectId });
    assert.deepEqual(s.projects, []);
    assert.deepEqual(s.blocks, []);
    assert.deepEqual(s.flashcards, [{ id: 'k' }], 'Karten gehören keinem Projekt und überleben das Löschen');
    assert.equal(s.sessionsTotal, 1);
  });

  it('DELETE_PROJECT eines anderen Projekts lässt den Arbeitsstand in Ruhe', () => {
    const s0 = { ...withProject(), activeProjectId: 'anderes' };
    const s = appReducer(s0, { type: 'DELETE_PROJECT', payload: s0.projects[0].id });
    assert.deepEqual(s.projects, []);
    assert.equal(s.blocks.length, 2);
  });

  it('START_NEW_PROJECT behält Projekte, Zähler, Karteikarten; alles andere zurück auf Anfang', () => {
    const s0 = withProject();
    const s = appReducer(s0, { type: 'START_NEW_PROJECT' });
    assert.equal(s.projects.length, 1);
    assert.equal(s.blocksAnalyzedTotal, 2);
    assert.equal(s.sessionsTotal, 1);
    assert.deepEqual(s.flashcards, [{ id: 'k' }]);
    assert.deepEqual(s.blocks, []);
    assert.equal(s.goalDate, '');
    assert.equal(s.screen, SCREENS.ONBOARDING);
  });
});

describe('CR-08 createInitialState mit Altdaten', () => {
  it('kein gespeicherter Stand → Anfangszustand', () => {
    assert.equal(createInitialState(null), initialState);
    assert.equal(createInitialState(undefined), initialState);
  });

  it('Stand mit Blöcken → „Willkommen zurück"; Namen werden von projectName/materialName übersetzt', () => {
    const s = createInitialState({ projectName: 'Bio', materialName: 'skript.pdf', blocks: [block(1)] });
    assert.equal(s.screen, SCREENS.WELCOME_BACK);
    assert.equal(s.topic, 'Bio');
    assert.equal(s.fileName, 'skript.pdf');
  });

  it('nur Projekte, keine Blöcke → Projektübersicht; gar nichts → Onboarding', () => {
    assert.equal(createInitialState({ projects: [{ id: 'p' }] }).screen, SCREENS.PROJECTS);
    assert.equal(createInitialState({ blocks: [] }).screen, SCREENS.ONBOARDING);
  });

  it('sehr alter Stand ohne die neueren Felder bekommt Standardwerte', () => {
    const s = createInitialState({ blocks: [block(1)] });
    assert.equal(s.sessionsTotal, 0);
    assert.equal(s.blocksAnalyzedTotal, 0);
    assert.deepEqual(s.flashcards, []);
    assert.deepEqual(s.subjectHistory, []);
    assert.equal(s.goalDate, '');
    assert.equal(s.sprintMode, false);
    assert.equal(s.learningStyle, null);
    assert.equal(s.examResult, null);
  });

  // Bis Dezember 2026 reichte der Reducer den kaputten Wert weiter, und die App zeigte bei jedem Start die Fehlerseite (broken-lists.test.js).
  it('blocks als Text/Objekt (kaputt) → gilt nicht als „hat Blöcke", sondern als leere Liste', () => {
    for (const broken of ['kaputt', { a: 1 }, 5]) {
      const s = createInitialState({ blocks: broken });
      assert.equal(s.screen, SCREENS.ONBOARDING);
      assert.deepEqual(s.blocks, []);
    }
  });
});

describe('CR-09 Alte Karten laufen unverändert durch', () => {
  it('numerisches difficulty, SM-2-Felder und fehlende id-Felder bleiben nach Hydration, Hinzufügen und Update erhalten', () => {
    const alt = { id: 'alt', concept: 'Membran', difficulty: 4.93, easeFactor: 2.1, interval: 6, repetitions: 3, nextReview: '2026-12-02T10:00:00.000Z' };
    let s = createInitialState({ blocks: [block(1)], flashcards: [alt] });
    s = appReducer(s, { type: 'ADD_FLASHCARDS', payload: [{ id: 'neu', concept: 'N', difficulty: 'leicht' }] });
    s = appReducer(s, { type: 'UPDATE_FLASHCARD', payload: { id: 'neu', updates: { status: 'review' } } });
    assert.deepEqual(s.flashcards[0], alt, 'die alte Karte ist Feld für Feld gleich');
    assert.equal(s.flashcards[1].difficulty, 'leicht');
  });
});
