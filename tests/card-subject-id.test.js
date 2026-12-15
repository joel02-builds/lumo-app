/**
 * Neue Karten merken sich ihr Fach (docs/PLAN-KARTE-FACH.md, Schritt 1). Nur das Feld `projectId` an NEUEN
 * Karten; Anzeigen filtern noch nicht danach (Schritt 2). Alte Karten und alle Nummern bleiben unverändert.
 *
 *   KS-01  Neue Karten tragen die Nummer des aktiven Fachs; alte bleiben ohne Feld, byte-gleich
 *   KS-02  Fach-Nummer früh: Material bestätigen vergibt sie; auf dem Gerät mit dem alten Fehler gilt das neue Material als neues Fach
 *   KS-03  Zufällige Stände (alt/neu gemischt, zwei Fächer, gleiche Blocknummer, Wiederholen, Bewerten, Abgleich, Backup)
 *   KS-04  Grenze: Gewinnt beim Abgleich eine Kopie ohne Feld, bleibt die Karte erhalten (nur das Feld fehlt)
 */
import { describe, it, before, after, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { appReducer, createInitialState } from '../src/state/appReducer.js';
import { newFlashcardId } from '../src/utils/flashcardId.js';
import { parseBackup } from '../src/utils/backupFormat.js';
import { lostProgress } from '../server/progressGuard.js';
import { __resetReportStateForTesting } from '../src/utils/errorReport.js';

const u = (p) => new URL('../' + p, import.meta.url);
let tmp; let sync; const realLog = console.log; const realFetch = globalThis.fetch;
before(async () => {
  console.log = () => {};
  const code = readFileSync(u('src/utils/serverSync.js'), 'utf8')
    .replace("import.meta.env.VITE_API_URL || ''", "''")
    .replace("'./progress.js'", `'${u('src/utils/progress.js').href}'`)
    .replace("'./stateMerge.js'", `'${u('src/utils/stateMerge.js').href}'`);
  tmp = mkdtempSync(join(tmpdir(), 'lumo-ks-'));
  const file = join(tmp, 'serverSync.copy.mjs');
  writeFileSync(file, code);
  sync = await import(pathToFileURL(file).href);
});
after(() => { console.log = realLog; try { rmSync(tmp, { recursive: true, force: true }); } catch { /* Temp räumt das System */ } });
let clock = 1_800_000_000_000;
beforeEach(() => {
  __resetReportStateForTesting();
  globalThis.fetch = async () => new Response('{}');
  globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
  mock.method(Date, 'now', () => ++clock);
});
afterEach(() => { globalThis.fetch = realFetch; delete globalThis.localStorage; mock.restoreAll(); });

const clone = (x) => JSON.parse(JSON.stringify(x));
const rng = (seed) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const pick = (r, list) => list[Math.floor(r() * list.length)];
const block = (id, title, status = 'not-started') => ({ id, title, status, confidence: status === 'completed' ? 'sicher' : null, subject: 'x' });
const legacyCard = (i, blockId = 1) => ({ id: `${blockId}-${i}`, blockId, blockTitle: 'Alt', concept: 'Alt ' + i, question: 'Alte Frage ' + i + '?', answer: 'A', difficulty: 'leicht', status: 'review', reviewCount: 3, nextReview: '2027-01-10T08:00:00.000Z', lastReviewed: '2026-12-10T08:00:00.000Z', fsrs: { reps: 3, lapses: 0, state: 2, stability: 30.5 + i, difficulty: 4.2, due: '2027-01-10T08:00:00.000Z', last_review: '2026-12-10T08:00:00.000Z' } });
const fromModel = (blockId, title, n, tag) => Array.from({ length: n }, (_, i) => ({ id: newFlashcardId(blockId, i), blockId, blockTitle: title, concept: `${tag} Begriff ${i}`, question: `${tag} Frage ${i}?`, answer: 'A', hint: 'H', difficulty: 'leicht', status: 'new' }));
const fach = (id, topic, blocks) => ({ id, topic, goalType: 'understand', blocks, recommendedOrder: blocks.map((b) => b.id), subject: 'x', savedAt: '2026-12-01T08:00:00.000Z' });

describe('KS-01 neue Karten tragen ihr Fach', () => {
  it('Karten aus dem Block-Abschluss bekommen projectId des aktiven Fachs; die alten bleiben unverändert', () => {
    const legacy = [legacyCard(1), legacyCard(2)];
    const start = createInitialState({ projectName: 'Bio', blocks: [block(1, 'Zelle')], projects: [fach('p-bio', 'Bio', [block(1, 'Zelle')])], activeProjectId: 'p-bio', flashcards: legacy });
    const s = appReducer(start, { type: 'ADD_FLASHCARDS', payload: fromModel(1, 'Zelle', 3, 'N') });
    assert.equal(JSON.stringify(s.flashcards.slice(0, 2)), JSON.stringify(legacy), 'alte Karten byte-gleich, ohne projectId');
    assert.equal(s.flashcards.length, 5);
    assert.ok(s.flashcards.slice(2).every((c) => c.projectId === 'p-bio'));
  });

  it('ohne Fach-Nummer (Altbestand, nie „Meine Fächer“ geöffnet): wird in diesem Moment vergeben und im Stand gespeichert', () => {
    const s = appReducer(createInitialState({ projectName: 'Bio', blocks: [block(1, 'Zelle')], flashcards: [legacyCard(1)] }), { type: 'ADD_FLASHCARDS', payload: fromModel(1, 'Zelle', 2, 'N') });
    assert.ok(s.activeProjectId);
    assert.ok(s.flashcards.slice(1).every((c) => c.projectId === s.activeProjectId));
    assert.equal(s.flashcards[0].projectId, undefined);
  });

  it('keine neuen Karten (alles Doppel): Stand und Fach-Nummer bleiben, nichts wird vergeben', () => {
    const start = createInitialState({ projectName: 'Bio', blocks: [block(1, 'Zelle')], flashcards: [legacyCard(1)] });
    const s = appReducer(start, { type: 'ADD_FLASHCARDS', payload: [legacyCard(1)] });
    assert.equal(s.activeProjectId, null);
    assert.equal(JSON.stringify(s.flashcards), JSON.stringify(start.flashcards));
  });

  it('eine Karte, die schon eine projectId trägt, behält sie', () => {
    const start = createInitialState({ projectName: 'Bio', blocks: [block(1, 'Zelle')], activeProjectId: 'p-bio' });
    const s = appReducer(start, { type: 'ADD_FLASHCARDS', payload: [{ ...fromModel(1, 'Zelle', 1, 'N')[0], projectId: 'p-anders' }] });
    assert.equal(s.flashcards[0].projectId, 'p-anders');
  });
});

describe('KS-02 Fach-Nummer früh', () => {
  const analyse = (state, titles) => {
    let s = appReducer(state, { type: 'SET_MATERIAL', topic: 'Neu', materialText: 'neu', files: [] });
    s = appReducer(s, { type: 'START_ANALYSIS', goalType: 'understand' });
    s = appReducer(s, { type: 'ANALYSIS_SUCCESS', data: { subject: 'bio', blocks: titles.map((t, i) => ({ id: i + 1, title: t })) } });
    return appReducer(s, { type: 'CONFIRM_MATERIAL' });
  };

  it('erstes Fach: Material bestätigen vergibt die Nummer', () => {
    assert.ok(analyse(createInitialState({}), ['A', 'B']).activeProjectId);
  });

  it('Gerät mit dem alten Fehler: neues Material bekommt eine NEUE Nummer, das alte Fach bleibt unberührt', () => {
    const old = fach('p-bio', 'Bio', [block(1, 'Zelle', 'completed'), block(2, 'Membran')]);
    const start = createInitialState({ projectName: 'Bio', blocks: old.blocks, projects: [old], activeProjectId: 'p-bio', flashcards: [legacyCard(1)] });
    // alter Fehler: Arbeitsstand wurde durch neues Material ersetzt, activeProjectId zeigt noch auf p-bio
    const s = analyse({ ...start, blocks: [], recommendedOrder: [], topic: '' }, ['Neu A', 'Neu B']);
    assert.notEqual(s.activeProjectId, 'p-bio');
    assert.equal(JSON.stringify(s.projects[0]), JSON.stringify(old));
    const withCards = appReducer(s, { type: 'ADD_FLASHCARDS', payload: fromModel(1, 'Neu A', 2, 'N') });
    assert.ok(withCards.flashcards.slice(1).every((c) => c.projectId === s.activeProjectId && c.projectId !== 'p-bio'));
  });

  it('schon bestätigtes Material auf einem Gerät mit dem alten Fehler: auch beim Anlegen der Karten gilt eine neue Nummer', () => {
    const old = fach('p-bio', 'Bio', [block(1, 'Zelle', 'completed'), block(2, 'Membran')]);
    const start = createInitialState({ projectName: 'Geschichte', blocks: [block(1, 'Generalstände'), block(2, 'Bastille')], projects: [old], activeProjectId: 'p-bio' });
    const s = appReducer(start, { type: 'ADD_FLASHCARDS', payload: fromModel(1, 'Generalstände', 2, 'N') });
    assert.notEqual(s.activeProjectId, 'p-bio');
    assert.ok(s.flashcards.every((c) => c.projectId === s.activeProjectId));
    assert.equal(JSON.stringify(s.projects[0]), JSON.stringify(old));
    const again = appReducer(s, { type: 'ADD_FLASHCARDS', payload: fromModel(2, 'Bastille', 1, 'M') });
    assert.equal(again.flashcards[2].projectId, s.activeProjectId, 'zweiter Abschluss: dieselbe neue Nummer, kein weiterer Wechsel');
  });

  it('Neu analysieren ohne Fortschritt behält die Nummer (wie bisher)', () => {
    const p = fach('p-bio', 'Bio', [block(1, 'Zelle'), block(2, 'Membran')]);
    const start = createInitialState({ projectName: 'Bio', blocks: [], projects: [p], activeProjectId: 'p-bio' });
    assert.equal(analyse(start, ['Zelle', 'Membran']).activeProjectId, 'p-bio');
  });

  it('weiterlernen im selben Fach: Nummer bleibt bei Bestätigung und Speichern gleich', () => {
    const s = analyse(createInitialState({}), ['A']);
    const saved = appReducer(s, { type: 'SAVE_CURRENT_PROJECT' });
    assert.equal(saved.activeProjectId, s.activeProjectId);
    assert.equal(saved.projects[0].id, s.activeProjectId);
  });
});

describe('KS-03 zufällige Stände', () => {
  it('100 Stände: Eigenschaften der neuen Karten, Alt-Karten und FSRS byte-gleich, Abgleich und Backup verlieren nichts', () => {
    for (let seed = 1; seed <= 100; seed++) {
      const r = rng(seed);
      const label = `Startwert ${seed}`;
      const legacy = Array.from({ length: Math.floor(r() * 4) }, (_, i) => legacyCard(i + 1, 1 + Math.floor(r() * 2)));
      // zwei Fächer, beide mit Block 1 (gleiche Blocknummer!)
      const pa = fach('p-a', 'A', [block(1, 'Zelle', 'completed'), block(2, 'Membran')]);
      const pb = fach('p-b', 'B', [block(1, 'Revolution'), block(2, 'Bastille')]);
      let s = createInitialState({ projectName: 'A', blocks: pa.blocks, projects: [pa, pb], activeProjectId: 'p-a', flashcards: legacy });
      const expected = new Map(); // Karten-Nummer → erwartetes Fach
      const steps = 3 + Math.floor(r() * 5);
      for (let i = 0; i < steps; i++) {
        const target = pick(r, [pa, pb]);
        s = appReducer({ ...s, blocks: target.blocks, projects: s.projects }, { type: 'LOAD_PROJECT', payload: target.id });
        const b = pick(r, target.blocks);
        const cards = fromModel(b.id, b.title, 1 + Math.floor(r() * 5), `S${i}`); // Block wiederholen: gleiche Titel, neue Nummern
        const before = s.flashcards.length;
        s = appReducer(s, { type: 'ADD_FLASHCARDS', payload: cards });
        for (const c of s.flashcards.slice(before)) expected.set(c.id, target.id);
        // eine bestehende Karte bewerten (FSRS-Update)
        if (s.flashcards.length && r() < 0.6) {
          const c = pick(r, s.flashcards);
          s = appReducer(s, { type: 'UPDATE_FLASHCARD', payload: { id: c.id, updates: { status: 'review', fsrs: { ...(c.fsrs || {}), reps: ((c.fsrs?.reps) || 0) + 1, due: '2027-02-01T08:00:00.000Z' } } } });
        }
      }
      // 1. Alt-Karten: kein Feld; neue Karten: Fach wie erwartet, jede Nummer einmal
      const ids = s.flashcards.map((c) => c.id);
      assert.equal(new Set(ids).size, ids.length, `${label}: Nummern eindeutig`);
      for (const c of s.flashcards) {
        if (expected.has(c.id)) assert.equal(c.projectId, expected.get(c.id), `${label}: Fach der Karte ${c.id}`);
        else assert.equal('projectId' in c, false, `${label}: alte Karte ${c.id} hat kein projectId`);
      }
      // 2. Alt-Karten, die nicht bewertet wurden, sind byte-gleich (FSRS, Fälligkeit)
      const rated = new Set(s.flashcards.filter((c) => c.lastReviewed && c.lastReviewed !== '2026-12-10T08:00:00.000Z').map((c) => c.id));
      for (const l of legacy) if (!rated.has(l.id)) assert.equal(JSON.stringify(s.flashcards.find((c) => c.id === l.id)), JSON.stringify(l), `${label}: ${l.id} byte-gleich`);

      // 3. Sync-Rundlauf: Gerät 1 speichert, Server nimmt an, Gerät 2 (älterer Stand) gleicht ab – in beide Richtungen
      const snap = clone({ projectName: s.topic, blocks: s.blocks, recommendedOrder: s.recommendedOrder, projects: s.projects, activeProjectId: s.activeProjectId, flashcards: s.flashcards, sessionsTotal: 2, blocksAnalyzedTotal: 4 });
      const older = clone({ ...snap, flashcards: legacy, sessionsTotal: 2 });
      assert.equal(lostProgress(older, snap), null, `${label}: Server nimmt den neuen Stand an`);
      for (const [mine, theirs] of [[snap, older], [older, snap]]) {
        const merged = sync.mergeStates(clone(mine), clone(theirs));
        const mids = merged.flashcards.map((c) => c.id);
        assert.equal(new Set(mids).size, mids.length, `${label}: keine Doppel nach Abgleich`);
        for (const c of s.flashcards) {
          const m = merged.flashcards.find((x) => x.id === c.id);
          assert.ok(m, `${label}: Karte ${c.id} nach Abgleich da`);
          if (expected.has(c.id) && mine === snap) assert.equal(m.projectId, expected.get(c.id), `${label}: projectId nach Abgleich`);
        }
      }
      // 4. Backup exportieren und importieren: Feld bleibt
      const imported = parseBackup({ _lumoExport: true, _version: 2, projectData: snap }).project;
      assert.equal(JSON.stringify(imported.flashcards), JSON.stringify(snap.flashcards), `${label}: Backup`);
      // 5. Neustart (Speichern, Laden): Feld bleibt
      const reloaded = createInitialState(snap);
      assert.equal(JSON.stringify(reloaded.flashcards), JSON.stringify(s.flashcards), `${label}: Neustart`);
    }
  });
});

describe('KS-04 Grenze beim Abgleich', () => {
  it('gewinnt die Kopie ohne Feld (z. B. von einer älteren App-Version erzeugt), bleibt die Karte da, nur das Feld fehlt', () => {
    const withField = { ...fromModel(1, 'Zelle', 1, 'N')[0], projectId: 'p-a', fsrs: { reps: 1, due: '2027-01-01T00:00:00.000Z' }, lastReviewed: '2026-12-10T08:00:00.000Z' };
    const further = { ...withField, projectId: undefined, fsrs: { reps: 2, due: '2027-02-01T00:00:00.000Z' }, lastReviewed: '2026-12-12T08:00:00.000Z' };
    delete further.projectId;
    const snap = (card) => ({ projectName: 'A', blocks: [block(1, 'Zelle')], recommendedOrder: [1], projects: [], activeProjectId: 'p-a', flashcards: [card], sessionsTotal: 1 });
    const merged = sync.mergeStates(snap(withField), snap(further));
    assert.equal(merged.flashcards.length, 1);
    assert.equal(merged.flashcards[0].fsrs.reps, 2, 'die weitere Wiederholung gewinnt (FSRS unverändert)');
    // Dokumentiert die heutige Grenze: das Feld geht dabei verloren, die Karte wirkt dann wie eine alte Karte.
    assert.equal(merged.flashcards[0].projectId, undefined);
  });
});
