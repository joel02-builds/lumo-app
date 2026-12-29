/**
 * Alles hängt am Fach (Sprint Datensicherheit Teil 5).
 *   AF-01  Notizen: ein Schlüssel je Fach, Block und Begriff; alte Schlüssel werden weder gelesen noch verändert
 *   AF-02  Ein Fach löschen nimmt genau seine Notizen mit
 *   AF-03  Notizen ohne Fach: beide alten Formen, dazu Fächer, die es nicht mehr gibt
 *   AF-04  Termin, Sprint-Modus und Lernstil je Fach; Fächer aus alten Ständen kennen ihren Termin nicht
 *   AF-05  Fach-Schutz auch ohne erledigten Block, auf allen Wegen, die eine Fach-Nummer vergeben
 *   AF-06  „Neu analysieren“ abgebrochen: Die erste Analyse bleibt
 *   AF-07  Backup: Notizen in beiden Formaten, Einspielen ganz oder gar nicht
 *   AF-08  200 zufällige Stände: Fachwechsel hin und zurück ändert kein Fach und keine Karte
 *   AF-09  In der echten App: Notizfelder, Einstellungen, Löschen, alte Datenformen (tests/random/)
 */
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { appReducer, createInitialState, SCREENS } from '../src/state/appReducer.js';
import { deleteNotesOf, hasOldNotes, loadNote, looseNotes, saveNote } from '../src/utils/notesStorage.js';
import { exportProject, importProject } from '../src/utils/projectExport.js';
import { exportAllData, unblockStorageWrites } from '../src/utils/storage.js';
import { applyMarks } from '../src/utils/deletions.js';
import { mergeStates } from '../src/utils/stateMerge.js';
import { guardedBlocksFor } from '../src/utils/projectGuard.js';
import { createTester } from './random/run.js';
import { OLD_FORMS } from './random/old-data.js';

const NAMES = ['localStorage', 'document', 'FileReader'];
const real = Object.fromEntries(NAMES.map((n) => [n, Object.getOwnPropertyDescriptor(globalThis, n)]));
const set = (name, value) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
let store; let room; let files;
beforeEach(() => {
  store = new Map(); room = Infinity; files = [];
  const size = () => [...store].reduce((n, [k, v]) => n + k.length + v.length, 0);
  set('localStorage', {
    getItem: (k) => store.get(k) ?? null, removeItem: (k) => store.delete(k), key: (i) => [...store.keys()][i] ?? null, get length() { return store.size; },
    setItem(k, v) { const old = store.get(k); store.set(k, String(v)); if (size() > room) { if (old === undefined) store.delete(k); else store.set(k, old); throw new DOMException('voll', 'QuotaExceededError'); } },
  });
  set('document', { createElement: () => ({ click() {} }), body: { appendChild() {}, removeChild() {} } });
  set('FileReader', class { readAsText(f) { f.text().then((t) => this.onload({ target: { result: t } })); } });
  URL.createObjectURL = (blob) => { files.push(blob); return 'blob:x'; }; URL.revokeObjectURL = () => {};
});
afterEach(() => { unblockStorageWrites(); for (const n of NAMES) if (real[n]) Object.defineProperty(globalThis, n, real[n]); else delete globalThis[n]; });

const block = (id, title, status = 'not-started') => ({ id, title, status, confidence: null, subject: 'biologie' });
const card = (id, projectId) => ({ id, projectId, blockId: 1, concept: 'K', question: `F ${id}?`, answer: 'A', status: 'review', fsrs: { reps: 3, stability: 30.5, difficulty: 4.2, due: '2027-01-10T08:00:00.000Z' } });
const saved = (id, blocks, extra = {}) => ({ id, topic: `Fach ${id}`, goalType: 'understand', blocks, recommendedOrder: blocks.map((b) => b.id), subject: 'biologie', subjectColor: null, examResult: null, examResultAskedAt: null, savedAt: '2026-12-01T08:00:00.000Z', ...extra });
const OLD_NOTES = { lumo_notes: '{"1":"Alt Block 1","2":"Alt Block 2"}', lumo_note_1_Zelle: 'Alt Karte', 'lumo_note_10_ATP_Synthese': 'Alt mit Strich' };
const putOld = () => { for (const [k, v] of Object.entries(OLD_NOTES)) store.set(k, v); };
const oldUntouched = () => { for (const [k, v] of Object.entries(OLD_NOTES)) assert.equal(store.get(k), v, k); };

describe('Notizen', () => {
  it('AF-01 gleiche Blocknummer und gleicher Begriff in zwei Fächern: zwei Notizen, alte Schlüssel unberührt', () => {
    putOld();
    const places = ['100', '200'].flatMap((projectId) => [{ projectId, blockId: 1 }, { projectId, blockId: 1, concept: 'Zelle' }, { projectId, blockId: 10, concept: 'ATP_Synthese' }]);
    for (const p of places) assert.equal(loadNote(p), '', 'eine alte Notiz erscheint in keinem Fach von selbst');
    places.forEach((p, i) => saveNote(p, `Notiz ${i}`));
    places.forEach((p, i) => assert.equal(loadNote(p), `Notiz ${i}`));
    oldUntouched(); assert.equal(store.get('lumo_note_fach_100_1_Zelle'), 'Notiz 1');
    saveNote(places[1], '   ');
    assert.equal(store.has('lumo_note_fach_100_1_Zelle'), false, 'leeren entfernt nur diese eine');
    assert.equal(loadNote(places[4]), 'Notiz 4');
  });

  it('AF-01b Fach ohne Nummer, sehr langer oder kaputter Begriff: kein Absturz, kein alter Schlüssel, passt ins Backup', () => {
    putOld();
    const long = 'x'.repeat(5000);
    for (const place of [{ blockId: 1, concept: 'Zelle' }, { projectId: null, blockId: 1 }, { projectId: '100', blockId: 1, concept: long }, { projectId: '100', blockId: 1, concept: 7 }, { projectId: '100', blockId: 1, concept: '' }]) {
      assert.equal(loadNote(place), ''); saveNote(place, 'Text'); assert.equal(loadNote(place), 'Text');
    }
    for (const key of store.keys()) assert.ok(key.length <= 'lumo_note_'.length + 200, key.slice(0, 40));
    oldUntouched();
    set('localStorage', { getItem() { throw new Error('gesperrt'); }, setItem() { throw new Error('gesperrt'); } });
    assert.equal(loadNote({ projectId: '1', blockId: 1 }), ''); saveNote({ projectId: '1', blockId: 1 }, 'x'); deleteNotesOf('1');
    assert.deepEqual(looseNotes([]), []); assert.equal(hasOldNotes(), false);
  });

  it('AF-02 Fach löschen: genau seine Notizen gehen, auch wenn eine andere Nummer genauso beginnt', () => {
    putOld();
    for (const projectId of ['17', '170']) { saveNote({ projectId, blockId: 1 }, `Block ${projectId}`); saveNote({ projectId, blockId: 1, concept: 'Zelle' }, `Karte ${projectId}`); }
    deleteNotesOf('17'); deleteNotesOf('17'); deleteNotesOf(null); deleteNotesOf('');
    assert.deepEqual([...store.keys()].filter((k) => k.startsWith('lumo_note_fach_')), ['lumo_note_fach_170_1', 'lumo_note_fach_170_1_Zelle']);
    oldUntouched();
  });

  it('AF-03 Notizen ohne Fach: alles, was kein vorhandenes Fach zeigt, und nur das', () => {
    putOld(); assert.equal(hasOldNotes(), true);
    saveNote({ projectId: '100', blockId: 1, concept: 'Da' }, 'gehört dazu'); saveNote({ projectId: '900', blockId: 2, concept: 'Weg_da' }, 'Fach ist weg'); saveNote({ projectId: '900', blockId: 2 }, 'Block im Fach, das weg ist');
    assert.deepEqual(looseNotes(['100']).map(({ block: b, concept, text }) => [b, concept, text]), [
      ['1', '', 'Alt Block 1'], ['1', 'Zelle', 'Alt Karte'], ['2', '', 'Alt Block 2'], ['2', '', 'Block im Fach, das weg ist'], ['2', 'Weg_da', 'Fach ist weg'], ['10', 'ATP_Synthese', 'Alt mit Strich']]);
    const keys = looseNotes(['100']).map((n) => n.key); assert.equal(new Set(keys).size, keys.length);
    for (const broken of ['{kaputt', '[1]', '"x"', 'null', '{"1":7,"2":" "}']) { store.clear(); store.set('lumo_notes', broken); assert.deepEqual(looseNotes([]), [], broken); assert.equal(hasOldNotes(), false); }
  });
});

describe('Termin, Sprint-Modus und Lernstil', () => {
  const A = saved('a', [block(1, 'A1')], { goalType: 'exam', goalDate: '2027-02-01', sprintMode: true, learningStyle: 'examples' });
  const B = saved('b', [block(1, 'B1')], { goalDate: '', sprintMode: false, learningStyle: null });
  const OLD = saved('alt', [block(1, 'Alt 1')], { goalType: 'exam' }); // wie vor Dezember 2026 gespeichert
  const open = (p, projects) => createInitialState({ projectName: p.topic, goalType: p.goalType, goalDate: p.goalDate, sprintMode: p.sprintMode, learningStyle: p.learningStyle, blocks: p.blocks, recommendedOrder: p.recommendedOrder, activeProjectId: p.id, projects });
  const own = ({ goalType, goalDate, sprintMode, learningStyle }) => [goalType, goalDate, sprintMode, learningStyle];
  const go = (s, id) => appReducer(appReducer(s, { type: 'SAVE_CURRENT_PROJECT' }), { type: 'LOAD_PROJECT', payload: id });

  it('AF-04 jedes Fach behält seine Werte, auch nach mehrmaligem Wechsel', () => {
    let s = open(A, [A, B]);
    for (let i = 0; i < 3; i++) { s = go(s, 'b'); assert.deepEqual(own(s), own(B)); s = go(s, 'a'); assert.deepEqual(own(s), own(A)); }
    assert.deepEqual(own(s.projects[1]), own(B));
  });

  it('AF-04b Fach aus einem alten Stand: kein fremder Termin, der Lernstil bleibt; das offene Fach nimmt seinen Termin mit', () => {
    const s = go(open(A, [A, OLD]), 'alt');
    assert.deepEqual(own(s), ['exam', '', false, 'examples']);
    assert.equal(s.projects[1], OLD, 'nichts wird nachgetragen, solange es nur geladen ist');
    assert.deepEqual(own(go(s, 'a')), own(A));
    const { goalDate, sprintMode, learningStyle, ...before } = A; // A steht im alten Stand ohne eigenen Termin; er steht nur am offenen Fach
    assert.deepEqual(own(go(open(A, [before, OLD]), 'alt').projects[0]), own(A));
  });

  it('AF-04c Fach löschen (Tipp oder Markierung) nimmt den Termin mit', () => {
    const s = open(A, [A, B]); const gone = appReducer(s, { type: 'DELETE_PROJECT', payload: 'a' });
    assert.deepEqual([gone.goalType, gone.goalDate, gone.sprintMode], [null, '', false]);
    const marks = { deletions: { subjects: { a: 1 } }, restoredAt: 0 };
    const { goalType, goalDate, sprintMode } = applyMarks({ projectName: 'Fach a', goalType: 'exam', goalDate: '2027-02-01', sprintMode: true, activeProjectId: 'a', blocks: A.blocks, projects: [A, B] }, marks);
    assert.deepEqual([goalType, goalDate, sprintMode], [null, '', false]);
  });

  it('AF-04d Abgleich: Ein Fach, das nur die andere Seite offen hat, kommt mit seinem Termin an', () => {
    const snapshot = (p, projects) => ({ projectName: p.topic, goalType: p.goalType, goalDate: p.goalDate, sprintMode: p.sprintMode, learningStyle: p.learningStyle, blocks: p.blocks, recommendedOrder: p.recommendedOrder, activeProjectId: p.id, projects, flashcards: [], sessionsTotal: 0 });
    const merged = mergeStates(snapshot(B, [B]), snapshot(A, []));
    const found = [...merged.projects, { id: merged.activeProjectId, goalDate: merged.goalDate, sprintMode: merged.sprintMode, learningStyle: merged.learningStyle, goalType: merged.goalType }].find((p) => p.id === 'a');
    assert.deepEqual(own(found), own(A));
  });
});

describe('Fach-Schutz', () => {
  const stored = saved('p1', [block(1, 'Alt 1'), block(2, 'Alt 2', 'in-progress')]);
  /** Alter Fehler: Die Nummer zeigt noch auf p1, vorne liegt anderes Material. */
  const device = (blocks = [block(1, 'Neu 1')]) => createInitialState({ projectName: 'Neu', blocks, recommendedOrder: [1], projects: [stored], activeProjectId: 'p1', flashcards: [card('c', 'p1')] });
  const actions = [{ type: 'SAVE_CURRENT_PROJECT' }, { type: 'START_BLOCK', blockId: 1 }, { type: 'CONFIRM_MATERIAL', material: 'x' }, { type: 'ADD_FLASHCARDS', payload: [{ id: 'neu', blockId: 1, blockTitle: 'Neu 1', concept: 'N', question: 'N?', answer: 'A' }] }];

  for (const action of actions) {
    it(`AF-05 ${action.type}: Das gespeicherte Fach bleibt, das neue Material bekommt eine eigene Nummer`, () => {
      const s = appReducer(device(), action);
      assert.notEqual(s.activeProjectId, 'p1'); assert.equal(s.projects[0], stored); assert.equal(s.flashcards[0].projectId, 'p1');
      assert.equal(guardedBlocksFor(device(), action), 0, 'keine Logzeile über erledigte Blöcke, es gibt keine');
      const again = appReducer(s, action); assert.equal(again.activeProjectId, s.activeProjectId, 'beim zweiten Mal keine weitere Nummer');
      const all = appReducer(again, { type: 'SAVE_CURRENT_PROJECT' }).projects; assert.deepEqual(all.map((p) => p.topic), ['Fach p1', 'Neu']); assert.equal(all[0], stored);
    });
  }

  it('AF-05b dasselbe Fach (ein gemeinsamer Block genügt) behält seine Nummer; ein leerer Arbeitsstand ersetzt nichts', () => {
    const s = appReducer(device([block(1, 'Alt 1', 'in-progress')]), { type: 'SAVE_CURRENT_PROJECT' });
    assert.equal(s.projects.length, 1); assert.equal(s.projects[0].blocks[0].status, 'in-progress');
    const empty = device([]); assert.equal(appReducer(empty, { type: 'SAVE_CURRENT_PROJECT' }), empty);
    const noBlocks = { ...device(), projects: [{ ...stored, blocks: [] }] }; // ein Fach ohne Blöcke hat nichts zu verlieren
    assert.equal(appReducer(noBlocks, { type: 'SAVE_CURRENT_PROJECT' }).projects.length, 1);
    for (const blocks of [undefined, null, [null]]) assert.equal(appReducer({ ...device(), projects: [{ ...stored, blocks }] }, { type: 'SAVE_CURRENT_PROJECT' }).activeProjectId, 'p1');
  });

  it('AF-06 „Neu analysieren“ abgebrochen: Die erste Analyse steht unter „Meine Fächer“ und übersteht „+ Neues Fach“', () => {
    const first = { ...device(), activeProjectId: 'p2', goalType: 'exam', goalDate: '2027-03-01' };
    const running = appReducer(first, { type: 'START_ANALYSIS', goalType: 'exam', goalDate: '2027-03-01', sprintMode: false });
    const left = appReducer(running, { type: 'ANALYSIS_CANCELLED', prev: { goalType: 'exam', goalDate: '2027-03-01', sprintMode: false } });
    assert.equal(left.screen, SCREENS.PROJECTS);
    const { projects } = appReducer(left, { type: 'START_NEW_PROJECT' });
    assert.deepEqual(projects.map((p) => [p.id, p.topic, p.blocks.length]), [['p1', 'Fach p1', 2], ['p2', 'Neu', 1]]);
    assert.equal(projects[1].goalDate, '2027-03-01');
    const none = appReducer({ ...running, blocks: [] }, { type: 'ANALYSIS_CANCELLED', prev: {} }); // neues Fach, noch nichts analysiert
    assert.deepEqual([none.screen, none.formFilled, none.projects], [SCREENS.ONBOARDING, true, [stored]], 'zurück ins Formular');
    const over = appReducer({ ...running, blocks: [] }, { type: 'ANALYSIS_CANCELLED', prev: {}, toOverview: true }); // über den Schriftzug
    assert.deepEqual([over.screen, over.formFilled, over.projects], [SCREENS.PROJECTS, false, [stored]]);
  });

  it('AF-06b allererstes Fach: „Neu analysieren“ verlassen oder gescheitert, zurück ins Formular, anderes Material: beide Fächer bleiben', () => {
    const analysed = (s, title) => appReducer(s, { type: 'ANALYSIS_SUCCESS', data: { subject: 'bio', blocks: [{ id: 1, title }] } });
    const start = (s, topic) => appReducer(appReducer(s, { type: 'SET_MATERIAL', topic, materialText: topic, files: [] }), { type: 'START_ANALYSIS', goalType: 'exam', goalDate: '2027-03-01' });
    const first = { ...analysed(start(createInitialState({}), 'Bio'), 'Zelle'), flashcards: [card('c', null)], blocksAnalyzedTotal: 4 };
    const again = appReducer(first, { type: 'START_ANALYSIS', goalType: 'exam', goalDate: '2027-03-01' });
    for (const leave of [{ type: 'ANALYSIS_CANCELLED', prev: { goalType: 'exam', goalDate: '2027-03-01' } }, { type: 'ANALYSIS_ERROR', message: 'x' }]) {
      const form = appReducer(again, leave); assert.deepEqual([form.screen, form.formFilled], [SCREENS.ONBOARDING, true]);
      const list = appReducer(form, { type: 'BACK_TO_STEP2' }); assert.deepEqual([list.screen, list.projects.map((p) => p.topic)], [SCREENS.PROJECTS, ['Bio']], 'aus dem Formular geht es zu den Fächern, die erste Analyse steht dort');
      const next = start(form, 'Chemie');
      assert.deepEqual([next.blocks, next.topic, next.activeProjectId], [[], 'Chemie', null], leave.type);
      const saved = appReducer(analysed(next, 'Atom'), { type: 'SAVE_CURRENT_PROJECT' });
      assert.deepEqual(saved.projects.map((p) => [p.topic, p.blocks[0].title, p.goalDate]), [['Bio', 'Zelle', '2027-03-01'], ['Chemie', 'Atom', '2027-03-01']], leave.type);
      assert.equal(saved.projects[0].id, first.activeProjectId); assert.notEqual(saved.projects[1].id, first.activeProjectId);
      assert.deepEqual([saved.flashcards, saved.blocksAnalyzedTotal], [first.flashcards, 4], 'Karten und Zähler bleiben');
    }
    // Dasselbe Material noch einmal („Neu analysieren“ selbst, „Jetzt loslegen“): Das Fach behält seine Nummer, nichts kommt dazu
    const same = analysed(again, 'Zelle neu'); assert.deepEqual([same.activeProjectId, same.projects], [first.activeProjectId, []]);
  });
});

describe('Backup', () => {
  const project = { projectName: 'Bio', blocks: [block(1, 'Zelle')], projects: [], flashcards: [card('c', 'a')], activeProjectId: 'a' };
  const json = async (i = -1) => JSON.parse(await files.at(i).text());
  const importing = (data) => importProject(new File([JSON.stringify(data)], 'b.json'));

  it('AF-07 beide Formate nehmen alte und neue Notizen mit und bringen sie zurück', async () => {
    putOld(); saveNote({ projectId: 'a', blockId: 1, concept: 'Zelle' }, 'Neu'); store.set('lumo_project', JSON.stringify(project)); store.set('lumo_cookie_consent', 'accepted');
    exportProject(); await exportAllData();
    const notes = { ...OLD_NOTES, lumo_note_fach_a_1_Zelle: 'Neu' };
    for (const i of [0, 1]) {
      const file = await json(i); assert.deepEqual(file.notes, notes);
      store.clear(); store.set('lumo_notes', '{"1":"Von hier","3":"Nur hier"}'); store.set('lumo_note_9_Rest', 'bleibt');
      assert.equal(await importing(file), true); unblockStorageWrites();
      assert.equal(loadNote({ projectId: 'a', blockId: 1, concept: 'Zelle' }), 'Neu'); assert.equal(store.get('lumo_note_1_Zelle'), 'Alt Karte');
      assert.deepEqual(JSON.parse(store.get('lumo_notes')), { 1: 'Alt Block 1', 2: 'Alt Block 2', 3: 'Nur hier' }, 'je Block gilt das Backup, der Rest bleibt');
      assert.equal(store.get('lumo_note_9_Rest'), 'bleibt'); assert.equal(store.has('lumo_cookie_consent'), false);
    }
  });

  it('AF-07b kaputte Blocknotizen in der Datei ändern die vorhandenen nicht', async () => {
    for (const bad of ['alt', '[1,2]', '"text"', '{"1":7}', '{kaputt', 'null', `{"1":"${'x'.repeat(200_001)}"}`]) {
      store.set('lumo_notes', '{"1":"da"}');
      assert.equal(await importing({ version: '1.0', project, notes: { lumo_notes: bad } }), true); unblockStorageWrites();
      assert.equal(store.get('lumo_notes'), '{"1":"da"}', bad.slice(0, 20));
    }
  });

  it('AF-07c Speicher voll, egal an welcher Stelle: alles bleibt, wie es war', async () => {
    const file = { version: '1.0', project: { ...project, projectName: 'Aus dem Backup', blocks: [block(1, 'y'.repeat(300))] }, streak: { days: 9, lastDate: 'x' }, notes: { lumo_note_fach_a_1: 'n'.repeat(200), lumo_note_1_Zelle: 'k'.repeat(200), lumo_notes: `{"1":"${'b'.repeat(200)}"}` } };
    let failed = 0; let worked = 0;
    for (let extra = 0; extra < 1600; extra += 25) {
      store.clear(); room = Infinity; putOld(); store.set('lumo_project', JSON.stringify(project)); store.set('lumo_streak', '{"days":1}'); store.set('lumo_project_rev', '1');
      const before = [...store].sort(); room = [...store].reduce((n, [k, v]) => n + k.length + v.length, 0) + extra;
      const ok = await importing(file).then(() => true, (err) => { assert.match(err.message, /konnte nicht gelesen werden/); return false; });
      unblockStorageWrites();
      if (ok) { worked += 1; assert.equal(JSON.parse(store.get('lumo_project')).projectName, 'Aus dem Backup'); assert.equal(store.get('lumo_note_1_Zelle'), 'k'.repeat(200)); }
      else { failed += 1; assert.deepEqual([...store].sort(), before, `${extra} Zeichen Platz`); }
    }
    assert.ok(failed > 20 && worked > 5, `${failed} gescheitert, ${worked} gelungen`);
  });
});

it('AF-08 200 zufällige Stände: Fachwechsel hin und zurück lässt jedes Fach und jede Karte, wie sie waren', () => {
  let seed = 5; const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647; const pick = (l) => l[Math.floor(r() * l.length)];
  for (let i = 0; i < 200; i++) {
    const projects = Array.from({ length: 2 + Math.floor(r() * 3) }, (_, k) => saved(`p${k}`, Array.from({ length: 1 + Math.floor(r() * 3) }, (_, b) => block(b + 1, `F${k} B${b}`, pick(['not-started', 'in-progress', 'completed']))),
      { goalType: pick(['exam', 'homework', 'understand']), goalDate: pick(['', '2027-02-01', '2027-03-15']), sprintMode: r() < 0.3, learningStyle: pick([null, 'examples', 'analogies']) }));
    const flashcards = projects.flatMap((p) => [card(`${p.id}-1`, p.id), { ...card(`${p.id}-2`), difficulty: 5.28 }]);
    let s = appReducer(createInitialState({ projects, flashcards, sessionsTotal: 2 }), { type: 'LOAD_PROJECT', payload: 'p0' });
    for (let n = 0; n < 6; n++) { const load = { type: 'LOAD_PROJECT', payload: pick(projects).id }; s = appReducer(appReducer(s, { type: 'SAVE_CURRENT_PROJECT' }), load); assert.deepEqual(appReducer(s, load), s); }
    s = appReducer(s, { type: 'SAVE_CURRENT_PROJECT' });
    assert.deepEqual(s.projects.map(({ savedAt, ...p }) => p), projects.map(({ savedAt, ...p }) => p), `Stand ${i}`);
    assert.equal(JSON.stringify(s.flashcards), JSON.stringify(flashcards)); assert.equal(s.sessionsTotal, 2);
  }
});

describe('AF-09 in der echten App', () => {
  let tester; let world; let u; let seed = 0;
  before(async () => { tester = await createTester(); });
  after(() => tester.stop());
  beforeEach(async () => { ({ world, u } = await tester.open()); });
  afterEach(() => { const { problems } = world; world.destroy(); assert.deepEqual(problems, []); });
  const run = (op, params = {}) => u.run({ op, seed: ++seed, ...params });
  const text = () => u.front.screen.text();
  const tap = async (want) => { const button = u.front.screen.find(want).at(-1); assert.ok(button, `Knopf ${want} in: ${text()}`); u.front.screen.press(button); await world.advance(400); };
  const settings = async () => { await tap('lumo'); await tap('Einstellungen öffnen'); };
  const notes = () => [...world.store].filter(([k]) => k.startsWith('lumo_note')).sort();
  const HINT = /Ältere Notizen findest du in den Einstellungen\./;

  it('alte Notizen: Hinweis am leeren Notizfeld, lesbar in den Einstellungen, unverändert gespeichert, nie auf dem Server', async () => {
    await run('alt', { form: 'zwei-faecher' }); await run('einwilligung', { an: true });
    const old = notes(); assert.equal(old.length, 2);
    await run('fragen', { b: 1, weiter: true }); await tap('Notizen öffnen');
    assert.match(text(), HINT); assert.doesNotMatch(text(), /Alte Blocknotiz/);
    await tap(/schließen/i); await run('notiz', { b: 1, text: 'Ganz neue Notiz', chat: true });
    assert.doesNotMatch(text(), HINT, 'mit eigener Notiz kein Hinweis');
    await settings(); await tap(/^Notizen ohne Fach/);
    assert.match(text(), /Block 1Alte Blocknotiz.*Block 1 · M1\.1aAlte Kartennotiz/); assert.doesNotMatch(text(), /Ganz neue Notiz/);
    await tap(/^Notizen ohne Fach/); assert.doesNotMatch(text(), /Alte Blocknotiz/);
    await world.advance(10000);
    assert.deepEqual(notes().filter(([k]) => !k.includes('_fach_')), old); assert.equal(notes().length, 3);
    const sent = JSON.stringify(tester.server.states()); assert.match(sent, /M1 Block 1/); assert.doesNotMatch(sent, /notiz|lumo_note/i);
  });

  it('ohne alte Notizen: kein Eintrag, kein Hinweis; ein gelöschtes Fach nimmt seine Notizen mit, sonst keine', async () => {
    await run('fach', { m: 1, n: 1, then: 'ansehen' }); await run('notiz', { b: 0, text: 'Notiz in Fach 1' });
    await run('fach', { m: 1, n: 1, then: 'ansehen' }); await run('fragen', { b: 0, weiter: true }); await tap('Notizen öffnen'); assert.doesNotMatch(text(), HINT);
    await run('notiz', { b: 0, text: 'Notiz in Fach 2', chat: true });
    await settings(); assert.doesNotMatch(text(), /Notizen ohne Fach/);
    assert.deepEqual(notes().map(([, v]) => v).sort(), ['Notiz in Fach 1', 'Notiz in Fach 2']);
    await tap('← Zurück'); await tap('Andere Fächer'); await tap('Projekt löschen');
    assert.match(text(), /„Fach M1 #\d\.“ wird mit Lernfortschritt, Karteikarten und Notizen dauerhaft gelöscht\./);
    await tap('Abbrechen'); assert.equal(notes().length, 2);
    await run('fachLoeschen', { i: 0 }); assert.equal(notes().length, 1);
    await world.advance(5000); await settings(); assert.doesNotMatch(text(), /Notizen ohne Fach/, 'die übrige Notiz gehört zu einem Fach');
  });

  for (const form of OLD_FORMS) {
    it(`alte Datenform „${form}“: Lernen, Wechseln, Notiz und „+ Neues Fach“ lassen Karten, alte Notizen und die anderen Fächer unberührt`, async () => {
      await run('alt', { form }); await world.advance(5000);
      const before = JSON.parse(world.store.get('lumo_project')); const old = notes();
      if (form === 'nur-karten') await run('fach', { m: 2, n: 1, then: 'ansehen' });
      await run('notiz', { b: 1, text: 'Neue Notiz' }); await run('pause'); await run('wechseln', { i: 1 }); await run('wechseln', { i: 0 }); await run('fach', { m: 3, n: 1, then: 'ansehen' }); await world.advance(5000);
      const now = JSON.parse(world.store.get('lumo_project'));
      assert.deepEqual(now.flashcards, before.flashcards);
      for (const p of before.projects) assert.deepEqual(now.projects.find((x) => x.id === p.id).blocks.map((b) => b.title), p.blocks.map((b) => b.title), p.topic);
      assert.deepEqual(notes().filter(([k]) => !k.includes('_fach_')), old); assert.equal(notes().length, 3);
      assert.equal(JSON.parse(world.idb.get('lumo_v2')).projects.length, now.projects.length);
    });
  }
});
