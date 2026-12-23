/**
 * Schutz vor Überschreiben beim Speichern eines Fachs (docs/PLAN-KARTE-FACH.md, Schritt 0).
 * Altes Problem: Nach neuem Material zeigte activeProjectId noch auf das alte Fach; „Meine Fächer“ ersetzte
 * es dann durch das neue und der erledigte Fortschritt war weg. Jetzt wird als neues Fach abgelegt.
 *
 *   PG-01  Der alte Fehlerweg: altes Fach bleibt byte-gleich, das neue wird ein eigenes
 *   PG-02  Normales Weiterlernen: speichern wie bisher (gleiche Nummer). Ein Fach ohne Fortschritt ist ebenso geschützt
 *   PG-03  Leerer Arbeitsstand ersetzt nichts
 *   PG-04  100 zufällige Stände: nichts geht verloren, Karten und FSRS byte-gleich, Nummern eindeutig
 *   PG-05  Logzeile: kommt aus App.jsx (Reducer ohne Netzwerk), nur feste Wörter und eine Zahl, einmal je Seitenaufruf
 */
import { describe, it, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { appReducer, createInitialState } from '../src/state/appReducer.js';
import { readFileSync } from 'node:fs';
import { __resetReportStateForTesting, setReportScreen } from '../src/utils/errorReport.js';
import { guardedBlocksFor, reportProjectGuard, __resetProjectGuardForTesting } from '../src/utils/projectGuard.js';

const clone = (x) => JSON.parse(JSON.stringify(x));
const rng = (seed) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const pick = (r, list) => list[Math.floor(r() * list.length)];

const realFetch = globalThis.fetch;
let sent;
let clock = 1_800_000_000_000;
beforeEach(() => {
  sent = [];
  __resetReportStateForTesting();
  __resetProjectGuardForTesting();
  globalThis.fetch = async (url, opts) => { sent.push({ url, body: JSON.parse(opts.body) }); return new Response('{}'); };
  globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
  mock.method(Date, 'now', () => ++clock);
});
afterEach(() => { globalThis.fetch = realFetch; delete globalThis.localStorage; mock.restoreAll(); });

const block = (id, title, status = 'not-started') => ({ id, title, status, confidence: status === 'completed' ? 'sicher' : null, subject: 'biologie' });
const card = (id) => ({ id, blockId: 1, blockTitle: 'Zelle', concept: 'K', question: 'F?', answer: 'A', status: 'review', nextReview: '2027-01-10T08:00:00.000Z', lastReviewed: '2026-12-10T08:00:00.000Z', fsrs: { reps: 3, lapses: 0, state: 2, stability: 30.5, difficulty: 4.2, due: '2027-01-10T08:00:00.000Z' } });
const oldProject = () => ({ id: 'p-bio', topic: 'GEHEIMTHEMA', goalType: 'understand', blocks: [block(1, 'Zelle', 'completed'), block(2, 'Membran')], recommendedOrder: [1, 2], subject: 'biologie', savedAt: '2026-12-01T08:00:00.000Z' });
/** Gerät mit dem alten Fehler: activeProjectId zeigt auf p-bio, im Arbeitsstand liegt schon neues Material. */
const buggyDevice = () => createInitialState({
  projectName: 'Neues Thema', blocks: [block(1, 'Zelle'), block(2, 'Neu B')], recommendedOrder: [1, 2],
  projects: [oldProject()], activeProjectId: 'p-bio', flashcards: [card('1-1'), card('1-2')], sessionsTotal: 1,
});

describe('PG-01 der alte Fehlerweg', () => {
  it('altes Fach bleibt byte-gleich, das neue Material wird ein eigenes Fach mit neuer Nummer', () => {
    const start = buggyDevice();
    const before = JSON.stringify(start.projects[0]);
    const s = appReducer(start, { type: 'SAVE_CURRENT_PROJECT' });
    assert.equal(s.projects.length, 2);
    assert.equal(JSON.stringify(s.projects.find((p) => p.id === 'p-bio')), before);
    const neu = s.projects.find((p) => p.id !== 'p-bio');
    assert.equal(neu.topic, 'Neues Thema');
    assert.deepEqual(neu.blocks, start.blocks);
    assert.equal(s.activeProjectId, neu.id);
    assert.equal(JSON.stringify(s.flashcards), JSON.stringify(start.flashcards));
  });

  it('gleiches Material (gleiche Titel, nichts erledigt) überschreibt ebenfalls nichts', () => {
    const start = buggyDevice();
    const s = appReducer({ ...start, blocks: [block(1, 'Zelle'), block(2, 'Membran')] }, { type: 'SAVE_CURRENT_PROJECT' });
    assert.equal(s.projects.length, 2);
    assert.equal(s.projects.find((p) => p.id === 'p-bio').blocks[0].status, 'completed');
  });

  it('zweimal speichern: kein dritter Eintrag (das neue Fach wird jetzt an seiner Nummer aktualisiert)', () => {
    const once = appReducer(buggyDevice(), { type: 'SAVE_CURRENT_PROJECT' });
    const twice = appReducer(once, { type: 'SAVE_CURRENT_PROJECT' });
    assert.equal(twice.projects.length, 2);
    assert.equal(twice.activeProjectId, once.activeProjectId);
  });

  it('Nummer des neuen Fachs kollidiert nie mit einer vorhandenen', () => {
    const start = buggyDevice();
    const clash = String(clock + 1);
    const s = appReducer({ ...start, projects: [...start.projects, { ...oldProject(), id: clash, blocks: [block(1, 'X')] }] }, { type: 'SAVE_CURRENT_PROJECT' });
    const ids = s.projects.map((p) => p.id);
    assert.equal(new Set(ids).size, ids.length);
  });
});

describe('PG-02 normaler Weg bleibt wie bisher', () => {
  it('Weiterlernen (mehr erledigte Blöcke): gleiche Nummer, kein zweiter Eintrag', () => {
    const start = createInitialState({ projectName: 'GEHEIMTHEMA', blocks: [block(1, 'Zelle', 'completed'), block(2, 'Membran', 'completed')], projects: [oldProject()], activeProjectId: 'p-bio' });
    const s = appReducer(start, { type: 'SAVE_CURRENT_PROJECT' });
    assert.equal(s.projects.length, 1);
    assert.equal(s.projects[0].id, 'p-bio');
    assert.equal(s.projects[0].blocks[1].status, 'completed');
    assert.equal(guardedBlocksFor(start, { type: 'SAVE_CURRENT_PROJECT' }), 0, 'keine Logzeile');
  });

  it('Block wiederholen (START_BLOCK auf erledigtem Block), pausieren, „Meine Fächer“: gleiche Nummer, kein zweites Fach', () => {
    const start = createInitialState({ projectName: 'GEHEIMTHEMA', blocks: oldProject().blocks, projects: [oldProject()], activeProjectId: 'p-bio' });
    let s = appReducer(start, { type: 'START_BLOCK', blockId: 1 });
    assert.equal(s.blocks[0].status, 'completed', 'Wiederholen stuft nie herunter');
    s = appReducer(s, { type: 'SAVE_CURRENT_PROJECT' });
    assert.equal(s.projects.length, 1);
    assert.equal(s.activeProjectId, 'p-bio');
    assert.equal(guardedBlocksFor(start, { type: 'SAVE_CURRENT_PROJECT' }), 0);
  });

  it('gespeichertes Fach ohne erledigten Block bleibt neben anderem Material stehen (wurde vorher ersetzt)', () => {
    const p = { ...oldProject(), blocks: [block(1, 'Zelle'), block(2, 'Membran')] };
    const s = appReducer(createInitialState({ projectName: 'Anders', blocks: [block(1, 'Neu')], projects: [p], activeProjectId: 'p-bio' }), { type: 'SAVE_CURRENT_PROJECT' });
    assert.deepEqual(s.projects[0], p);
    assert.equal(s.projects.length, 2);
    assert.equal(s.projects[1].topic, 'Anders');
    assert.equal(s.activeProjectId, s.projects[1].id);
  });

  it('erstes Speichern ohne Nummer: legt ein Fach an', () => {
    const s = appReducer(createInitialState({ projectName: 'Neu', blocks: [block(1, 'A')] }), { type: 'SAVE_CURRENT_PROJECT' });
    assert.equal(s.projects.length, 1);
    assert.equal(s.activeProjectId, s.projects[0].id);
  });
});

describe('PG-03 leerer Arbeitsstand', () => {
  it('ersetzt kein Fach mit Fortschritt (Stand bleibt unverändert)', () => {
    const start = { ...buggyDevice(), blocks: [], recommendedOrder: [] };
    assert.equal(appReducer(start, { type: 'SAVE_CURRENT_PROJECT' }), start);
  });
});

describe('PG-04 zufällige Stände: nichts geht verloren', () => {
  const key = (b) => `${b.id}|${b.title}`;
  const completed = (s) => new Set([s.blocks, ...s.projects.map((p) => p.blocks)].flat().filter((b) => b?.status === 'completed').map(key));
  for (const format of ['alt', 'neu']) {
    it(`Format ${format}: 100 Stände × (Fehlerweg | normal)`, () => {
      for (let seed = 1; seed <= 100; seed++) {
        const r = rng(seed);
        const n = 1 + Math.floor(r() * 4);
        const stored = Array.from({ length: n }, (_, i) => block(i + 1, 'T' + (i + 1), pick(r, ['not-started', 'in-progress', 'completed'])));
        const cards = Array.from({ length: Math.floor(r() * 5) }, (_, i) => (format === 'alt'
          ? { id: '1-' + i, concept: 'K', blockId: 1, difficulty: 2.5, repetitions: 3, nextReview: '2026-12-20T08:00:00.000Z' }
          : { ...card('1-' + i), fsrs: { ...card('x').fsrs, reps: Math.floor(r() * 9), stability: r() * 30 } }));
        const other = { id: 'p-chem', topic: 'Chemie', blocks: [block(1, 'Atome', 'completed')], recommendedOrder: [1] };
        const mine = { id: 'p-bio', topic: 'Bio', blocks: stored, recommendedOrder: stored.map((b) => b.id) };
        const fehlerweg = r() < 0.5;
        // Fehlerweg: Arbeitsstand = neues Material (nichts erledigt). Normal: derselbe Stand, evtl. weiter gelernt.
        const working = fehlerweg
          ? [block(1, 'T1'), block(2, 'Neu')]
          : stored.map((b) => (r() < 0.5 ? { ...b, status: 'completed', confidence: 'sicher' } : b));
        const start = createInitialState({ projectName: 'Bio', blocks: working, projects: [other, mine], activeProjectId: 'p-bio', flashcards: cards, sessionsTotal: 2 });
        const before = clone(start);
        const label = `Startwert ${seed} (${format}, ${fehlerweg ? 'Fehlerweg' : 'normal'})`;

        const s = appReducer(start, { type: 'SAVE_CURRENT_PROJECT' });
        for (const k of completed(before)) assert.ok(completed(s).has(k), `${label}: erledigter Block ${k} verloren`);
        assert.equal(JSON.stringify(s.flashcards), JSON.stringify(before.flashcards), `${label}: Karten`);
        assert.equal(JSON.stringify(s.projects.find((p) => p.id === 'p-chem')), JSON.stringify(before.projects[0]), `${label}: fremdes Fach`);
        const ids = s.projects.map((p) => p.id);
        assert.equal(new Set(ids).size, ids.length, `${label}: Nummern eindeutig`);
        assert.equal(s.sessionsTotal, before.sessionsTotal, label);
        assert.equal(JSON.stringify(start), JSON.stringify(before), `${label}: Eingabe nicht verändert`);
        // Läuft die Aktion zweimal, ändert sich nichts mehr.
        assert.equal(JSON.stringify(appReducer(s, { type: 'SAVE_CURRENT_PROJECT' }).projects.length), JSON.stringify(s.projects.length), `${label}: zweimal`);
      }
    });
  }
});

describe('PG-05 Logzeile (App.jsx, nicht im Reducer)', () => {
  const flush = () => new Promise((r) => setTimeout(r, 10));
  const save = { type: 'SAVE_CURRENT_PROJECT' };
  /** Wie dispatchGuarded in App.jsx. */
  const dispatchGuarded = (state, action) => { reportProjectGuard(guardedBlocksFor(state, action)); return appReducer(state, action); };

  it('der Reducer selbst sendet nichts (auch wenn der Schutz greift)', async () => {
    const start = buggyDevice();
    const s = appReducer(start, save);
    appReducer(start, { type: 'RESET_TO_ONBOARDING' });
    await flush();
    assert.equal(s.projects.length, 2, 'Schutz hat gegriffen');
    assert.equal(sent.length, 0);
  });

  it('die Zahl stimmt mit dem Reducer überein: Speichern, Zurücksetzen, leerer Stand, ohne Fach-Nummer', () => {
    const start = buggyDevice();
    assert.equal(guardedBlocksFor(start, save), 1);
    assert.equal(guardedBlocksFor(start, { type: 'RESET_TO_ONBOARDING' }), 1);
    assert.equal(appReducer(start, { type: 'RESET_TO_ONBOARDING' }).projects.length, 2);
    assert.equal(guardedBlocksFor({ ...start, blocks: [] }, save), 0);
    assert.equal(guardedBlocksFor({ ...start, activeProjectId: null }, save), 0);
    assert.equal(guardedBlocksFor(start, { type: 'VIEW_PROJECTS' }), 0);
  });

  it('genau einmal je Seitenaufruf, auch mit anderem Screen und anderer Zahl; feste Wörter, keine Namen', async () => {
    const start = { ...buggyDevice(), fileName: 'Geheim-Skript.pdf' };
    setReportScreen('projects');
    dispatchGuarded(start, save);
    setReportScreen('session');
    reportProjectGuard(2);
    dispatchGuarded(start, { type: 'RESET_TO_ONBOARDING' });
    await flush();
    assert.equal(sent.length, 1);
    const { url, body } = sent[0];
    assert.equal(url, '/api/client-error');
    assert.deepEqual(Object.keys(body).sort(), ['message', 'screen', 'type']);
    assert.match(body.message, /^Fach-Schutz: \d+ erledigte Blöcke nicht überschrieben, neues Fach angelegt$/);
    const all = JSON.stringify(sent);
    for (const secret of ['GEHEIMTHEMA', 'Neues Thema', 'Zelle', 'Membran', 'Geheim-Skript']) assert.ok(!all.includes(secret), secret);
    __resetProjectGuardForTesting();
    __resetReportStateForTesting();
    dispatchGuarded(start, save); // nächster Seitenaufruf
    await flush();
    assert.equal(sent.length, 2);
  });

  it('App.jsx: jeder dieser Dispatches läuft über dispatchGuarded', () => {
    const app = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
    for (const type of ['SAVE_CURRENT_PROJECT', 'RESET_TO_ONBOARDING']) {
      assert.ok(app.includes(`dispatchGuarded({ type: '${type}'`), type);
      assert.equal(app.split(`dispatch({ type: '${type}'`).length - 1, 0, `${type} ohne Schutz-Meldung`);
    }
    assert.match(app, /reportProjectGuard\(guardedBlocksFor\(stateRef\.current, action\)\);\s*dispatch\(action\)/);
  });
});
