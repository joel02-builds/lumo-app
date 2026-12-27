/**
 * Speichern und Laden über den ECHTEN Weg (Gegenprüfung 22.12.2026, Befund 1 und 5):
 * saveProjectSync/saveProjectAsync → loadProjectSync → createInitialState → loadProjectAsync → HYDRATE_FROM_STORAGE.
 * Nachgestellt sind nur die Browser-Speicher (localStorage, IndexedDB); buildSnapshot kommt aus App.jsx.
 *   LP-01  Nur noch Karten oder Zähler im Stand: bleibt erhalten (vorher galt er als leer und wurde überschrieben)
 *   LP-02  Neuladen, bevor IndexedDB geschrieben ist: Gelöschtes kommt nicht zurück
 *   LP-03  Der Merker schadet nie: ohne ihn, bei leerem oder älterem localStorage gilt IndexedDB wie bisher
 *   LP-05  Pause nach den Karten: Der Merker am Block überlebt das Neuladen
 *   LP-04  Alte Kartenformen und 200 Zufallsstände byte-gleich, Reducer zweimal gleich
 *   LP-06  IndexedDB nicht lesbar: Der Stand dort wird nicht ersetzt, der nächste Start führt beide zusammen
 *   LP-07  localStorage voll: Was nur in IndexedDB steht, gilt beim nächsten Start (auch Gelöschtes)
 *   LP-08  Backup einspielen: beide Speicher, auch wenn einer nicht mitmacht
 *   LP-09  IndexedDB antwortet gar nicht: Nach einer kurzen Frist geht es ohne sie weiter, wie bei LP-06
 *   LP-10  Beide Speicher fielen nacheinander aus, dieselbe Karte in beiden Hälften bewertet: Jede Bewertung zählt genau einmal
 *   LP-11  IndexedDB war beim Start nicht lesbar und geht wieder, dann läuft localStorage voll: Es wird dort gesichert, nichts geht verloren
 *   LP-12  Zwei verschiedene Stände ohne Vermerk (ältere App-Version, Seite zu früh geschlossen): Der weitere gilt, im Zweifel beide
 *   LP-13  Der Speicher antwortet erst, wenn schon ein neues Fach entsteht: Formular und Analyse laufen weiter, kein Fach ersetzt das andere
 *   LP-14  Altes Fach ohne Nummer, gelöscht, während IndexedDB nicht lesbar ist: Es kommt nicht zurück und verdrängt kein neues
 */
import { describe, it, beforeEach, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { appReducer, createInitialState, SCREENS } from '../src/state/appReducer.js';
import { newRoundId } from '../src/utils/ratingJournal.js';
import { calculateNextReview } from '../src/utils/fsrs.js';

const appSource = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const from = appSource.indexOf('function buildSnapshot');
const buildSnapshot = new Function(`${appSource.slice(from, appSource.indexOf('\n}\n', from) + 2)}; return buildSnapshot;`)();

const realLs = globalThis.localStorage; const realIdb = globalThis.indexedDB;
let ls, idb;
beforeEach(() => {
  ls = new Map(); idb = new Map(); ls.full = false; idb.broken = null;
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, writable: true, value: {
    getItem: (k) => ls.get(k) ?? null, removeItem: (k) => ls.delete(k),
    setItem(k, v) { if (ls.full === true || (ls.full === 'nur das Buch passt' && k === 'lumo_project') || (ls.full === 'nichts Größeres' && String(v).length > (ls.get(k) ?? '').length)) throw new DOMException('voll', 'QuotaExceededError'); ls.set(k, String(v)); },
  } });
  const later = (run) => { const req = {}; setTimeout(() => { req.result = run(); req.onsuccess?.({ target: req }); }, 1); return req; };
  const fail = () => { const req = {}; setTimeout(() => req.onerror?.({ target: { error: new Error('nicht lesbar') } }), 1); return req; };
  const objectStore = () => ({
    get: (k) => (idb.broken === 'get' ? fail() : idb.broken === 'haengt' ? {} : later(() => (idb.has(k) ? structuredClone(idb.get(k)) : undefined))),
    put: (v, k) => { const copy = structuredClone(v); return idb.broken === 'haengt' ? {} : later(() => { idb.set(k, copy); }); },
  });
  globalThis.indexedDB = { open: () => (idb.broken === 'open' ? fail() : idb.broken === 'haengt-schon-beim-oeffnen' ? {} : later(() => ({ close() {}, transaction: () => ({ objectStore }) }))) };
});
after(() => {
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, writable: true, value: realLs });
  globalThis.indexedDB = realIdb;
});

let visit = 0;
/** Ein Seitenaufruf, Reihenfolge wie in App.jsx: Start aus localStorage, IndexedDB lesen, Speicher-Effekt, Übernahme. `early`: vor der Antwort von IndexedDB. */
async function open(early) {
  const store = await import(`../src/utils/storage.js?besuch=${++visit}`);
  const page = { store, state: createInitialState(store.loadProjectSync()) };
  page.startScreen = page.state.screen;
  const reading = store.loadProjectAsync();
  page.saveLocal = () => { page.snapshot = buildSnapshot(page.state); store.noteRatings(page.state.ratingLog); return store.saveProjectSync(page.snapshot); };
  page.saveIdb = () => store.saveProjectAsync(page.snapshot); // in der App 300 ms später
  page.dispatch = (action) => { const old = page.state; page.state = appReducer(old, action); if (page.state !== old) page.saveLocal(); };
  page.saveLocal();
  early?.(page);
  page.loaded = await reading;
  if (page.loaded) page.dispatch({ type: 'HYDRATE_FROM_STORAGE', payload: page.loaded });
  return page;
}

const block = (id, title, status = 'completed') => ({ id, title, subject: 'bio', content: 'x', status, confidence: null });
const subject = (id, blocks) => ({ id, topic: `Fach ${id}`, goalType: 'understand', blocks, recommendedOrder: blocks.map((b) => b.id), savedAt: '2026-12-01T10:00:00.000Z' });
const card = (id, extra = {}) => ({ id, concept: `K${id}`, question: `F${id}?`, answer: 'A', hint: 'H', difficulty: 'leicht', status: 'review', blockId: 1, blockTitle: 'A1',
  fsrs: { due: '2026-12-30T08:00:00.000Z', stability: 9.51234, difficulty: 4.1, reps: 3, lapses: 0, state: 2 }, lastReviewed: '2026-12-10T08:00:00.000Z', ...extra });
const OLD = [card('1-1', { difficulty: 2.11810397 }), { id: '1-2', concept: 'SM2', question: 'q', answer: 'a', difficulty: 7.4, easeFactor: 2.5, interval: 6, repetitions: 2, nextReview: '2026-12-01T00:00:00.000Z', status: 'review', blockId: 1, blockTitle: 'A1' }];
const saved = (extra = {}) => ({ projectName: 'Fach A', goalType: 'understand', blocks: [block(1, 'A1')], recommendedOrder: [1], projects: [subject('A', [block(1, 'A1')])],
  activeProjectId: 'A', sessionsTotal: 3, blocksAnalyzedTotal: 5, flashcards: [card('a', { projectId: 'A', aspect: 'verstehen' }), ...OLD], ...extra });
const seed = (data) => { ls.set('lumo_project', JSON.stringify(data)); idb.set('lumo_v2', structuredClone(data)); };
const twoSubjects = (extra) => saved({ projects: [subject('A', [block(1, 'A1')]), subject('B', [block(1, 'B1')])], ...extra });
const ids = (page) => page.state.flashcards.map((c) => c.id);

describe('LP-01 Stand ohne Blöcke und Fächer', () => {
  it('letztes Fach gelöscht, neu geladen: Karten ohne Fach und Zähler bleiben, auch beim dritten Start', async () => {
    seed(saved());
    let page = await open();
    page.dispatch({ type: 'DELETE_PROJECT', payload: 'A' });
    await page.saveIdb();
    for (let i = 0; i < 2; i++) {
      page = await open();
      assert.equal(JSON.stringify(page.state.flashcards), JSON.stringify(OLD));
      assert.equal(page.state.sessionsTotal, 3);
      assert.equal(page.state.blocksAnalyzedTotal, 5);
      assert.equal(page.state.screen, SCREENS.ONBOARDING); // kein Fach mehr: ein neues anlegen, wie bisher
      await page.saveIdb();
      assert.equal(idb.get('lumo_v2').flashcards.length, 2);
    }
  });
  it('localStorage verloren, IndexedDB hat nur noch Karten: sie kommen zurück', async () => {
    seed(saved({ blocks: [], projects: [], activeProjectId: null, flashcards: OLD }));
    ls.clear();
    const page = await open();
    assert.equal(JSON.stringify(page.state.flashcards), JSON.stringify(OLD));
    assert.equal(page.state.sessionsTotal, 3);
    assert.equal(page.state.screen, SCREENS.ONBOARDING);
  });
  it('nur Zähler: bleiben', async () => {
    seed(saved({ blocks: [], projects: [], activeProjectId: null, flashcards: [] }));
    assert.equal((await open()).state.sessionsTotal, 3);
  });
  it('Neustarter ohne irgendetwas: Onboarding, nichts geladen, auch beim zweiten Besuch', async () => {
    let page = await open();
    assert.equal(page.startScreen, SCREENS.ONBOARDING);
    await page.saveIdb();
    page = await open();
    assert.equal(page.store.loadProjectSync(), null);
    assert.equal(page.loaded, null);
    assert.equal(page.state.screen, SCREENS.ONBOARDING);
    assert.equal(page.state.onboardingStep, 1);
  });
});

describe('LP-02 Neuladen, bevor IndexedDB geschrieben ist', () => {
  for (const [name, action, check] of [
    ['wiederholte Karte', { type: 'REMOVE_FLASHCARD', payload: 'a' }, (p) => assert.deepEqual(ids(p), ['1-1', '1-2'])],
    ['nie wiederholte Karte', { type: 'REMOVE_FLASHCARD', payload: '1-2' }, (p) => assert.deepEqual(ids(p), ['a', '1-1'])],
    ['Fach', { type: 'DELETE_PROJECT', payload: 'B' }, (p) => assert.deepEqual(p.state.projects.map((x) => x.id), ['A'])],
    ['aktives Fach', { type: 'DELETE_PROJECT', payload: 'A' }, (p) => { assert.deepEqual(p.state.projects.map((x) => x.id), ['B']); assert.deepEqual(ids(p), ['1-1', '1-2']); }],
  ]) {
    it(`${name} gelöscht: kommt nicht zurück, und IndexedDB zieht nach`, async () => {
      seed(twoSubjects());
      let page = await open();
      await page.saveIdb();
      page.dispatch(action); // kein saveIdb: die Seite ist vorher weg
      page = await open();
      check(page);
      await page.saveIdb();
      assert.equal(ls.has('lumo_idb_behind'), false, 'beide Speicher gleich: Merker ist weg');
      page = await open();
      check(page);
    });
  }
  it('letztes Fach gelöscht: Fach weg, Altkarten da', async () => {
    seed(saved());
    let page = await open();
    page.dispatch({ type: 'DELETE_PROJECT', payload: 'A' });
    page = await open();
    assert.deepEqual(page.state.projects, []);
    assert.equal(JSON.stringify(page.state.flashcards), JSON.stringify(OLD));
  });
});

describe('LP-03 IndexedDB gilt weiter, wenn localStorage nicht der neuere Stand ist', () => {
  it('Stand ohne Merker (alte App-Version): IndexedDB mit mehr Fortschritt wird übernommen wie bisher', async () => {
    seed(saved({ sessionsTotal: 1 }));
    idb.set('lumo_v2', saved({ sessionsTotal: 9 }));
    assert.equal((await open()).state.sessionsTotal, 9);
  });
  it('localStorage leer, Seite sofort wieder geschlossen (vor dem Lesen von IndexedDB): nichts geht verloren', async () => {
    seed(saved());
    ls.clear();
    const store = await import(`../src/utils/storage.js?besuch=${++visit}`);
    store.saveProjectSync(buildSnapshot(createInitialState(store.loadProjectSync())));
    assert.equal((await open()).state.flashcards.length, 3);
  });
  it('älteres localStorage, Seite sofort wieder geschlossen: der neuere IndexedDB-Stand gewinnt weiter', async () => {
    seed(saved({ sessionsTotal: 1 }));
    idb.set('lumo_v2', saved({ sessionsTotal: 9 }));
    const store = await import(`../src/utils/storage.js?besuch=${++visit}`);
    store.saveProjectSync(buildSnapshot(createInitialState(store.loadProjectSync())));
    assert.equal((await open()).state.sessionsTotal, 9);
  });
  it('localStorage voll: der alte Stand dort gilt nicht als neuer', async () => {
    seed(saved());
    let page = await open();
    page.dispatch({ type: 'SET_LEARNING_STYLE', learningStyle: 'examples' }); // geschrieben, IndexedDB noch offen
    ls.full = true;
    page.dispatch({ type: 'ADD_FLASHCARDS', payload: [{ id: 'neu', concept: 'Neu', question: 'Neu?', blockId: 1, blockTitle: 'A1' }] });
    await page.saveIdb();
    ls.full = false;
    page = await open();
    assert.ok(ids(page).includes('neu'));
  });
  it('IndexedDB beim ersten Besuch nicht lesbar: der ältere localStorage-Stand gilt danach nicht als neuer', async () => {
    for (const broken of ['open', 'get']) {
      ls.clear();
      seed(saved({ sessionsTotal: 1 }));
      idb.set('lumo_v2', saved({ sessionsTotal: 9 }));
      idb.broken = broken;
      const page = await open();
      page.dispatch({ type: 'SET_LEARNING_STYLE', learningStyle: 'examples' });
      assert.equal(ls.has('lumo_idb_behind'), false, broken);
      idb.broken = null;
      assert.equal((await open()).state.sessionsTotal, 9, broken);
    }
  });
  it('Backup-Import schreibt beide Speicher, auch wenn davor schon gespeichert wurde', async () => {
    seed(saved());
    const page = await open();
    page.dispatch({ type: 'SET_LEARNING_STYLE', learningStyle: 'examples' });
    await page.store.saveProjectAsync(saved({ sessionsTotal: 42 }));
    assert.equal(JSON.parse(ls.get('lumo_project')).sessionsTotal, 42);
    assert.equal((await open()).state.sessionsTotal, 42);
  });
  it('späteres Speichern während des Schreibens: der Merker bleibt, bis der letzte Stand in IndexedDB steht', async () => {
    seed(twoSubjects());
    let page = await open();
    page.dispatch({ type: 'SET_LEARNING_STYLE', learningStyle: 'examples' });
    const writing = page.saveIdb();
    page.dispatch({ type: 'DELETE_PROJECT', payload: 'B' });
    await writing; // schreibt zuletzt auch localStorage: Der neuere Stand dort muss bleiben
    page = await open();
    assert.deepEqual(page.state.projects.map((x) => x.id), ['A']);
  });
});

describe('LP-04 Karten unverändert', () => {
  it('200 Zufallsstände: jede Karte byte-gleich nach Speichern und zwei Neustarts, mit und ohne IndexedDB-Schreiben', async () => {
    const rng = (n) => () => (n = (n * 16807) % 2147483647) / 2147483647;
    let onlyCards = 0;
    for (let n = 1; n <= 200; n++) {
      const r = rng(n); const pick = (list) => list[Math.floor(r() * list.length)];
      const cards = Array.from({ length: 1 + Math.floor(r() * 6) }, (_, i) => JSON.parse(JSON.stringify(card(`k${i}`, {
        projectId: pick([undefined, 'A', 'weg']), aspect: pick([undefined, 'verstehen', 'anwenden']), difficulty: pick(['leicht', 'schwer', 1 + r() * 9]), status: pick(['new', 'review', 'mastered']),
        fsrs: { due: `2026-12-1${Math.floor(r() * 9)}T08:00:00.000Z`, stability: r() * 40, difficulty: 1 + r() * 9, reps: Math.floor(r() * 9), lapses: 0, state: 2 } }))));
      const empty = r() < 0.5; if (empty) onlyCards++;
      ls.clear(); idb.clear();
      seed(saved({ flashcards: cards, ...(empty ? { blocks: [], projects: [], activeProjectId: null } : {}) }));
      for (let i = 0; i < 2; i++) {
        const page = await open();
        if (r() < 0.5) await page.saveIdb();
        assert.equal(JSON.stringify(page.state.flashcards), JSON.stringify(cards), `Startwert ${n}`);
      }
    }
    assert.ok(onlyCards > 50 && onlyCards < 150);
  });
  it('HYDRATE_FROM_STORAGE zweimal: gleiches Ergebnis', () => {
    for (const payload of [saved(), saved({ blocks: [], projects: [], activeProjectId: null, flashcards: OLD })]) {
      const once = appReducer(createInitialState(null), { type: 'HYDRATE_FROM_STORAGE', payload });
      assert.deepEqual(appReducer(once, { type: 'HYDRATE_FROM_STORAGE', payload }), once);
      assert.equal(JSON.stringify(once.flashcards), JSON.stringify(payload.flashcards));
    }
  });
});

describe('LP-06 IndexedDB nicht lesbar', () => {
  const stand = (status, extra) => saved({ blocks: [block(1, 'A1'), block(2, 'A2', status)], projects: [subject('A', [block(1, 'A1'), block(2, 'A2', status)])], ...extra });
  for (const broken of ['open', 'get']) {
    it(`Fehler beim Lesen („${broken}“): Der neuere Stand dort bleibt, der nächste Start führt beide zusammen`, async () => {
      seed(stand('not-started'));
      idb.set('lumo_v2', stand('completed', { sessionsTotal: 4 }));
      idb.broken = broken;
      let page = await open();
      assert.equal(page.state.blocks[1].status, 'not-started', 'die Seite kennt nur localStorage');
      page.dispatch({ type: 'REMOVE_FLASHCARD', payload: 'a' });
      idb.broken = null; // wieder erreichbar, aber diese Seite weiß nicht, was dort steht
      await page.saveIdb();
      assert.equal(idb.get('lumo_v2').blocks[1].status, 'completed', 'nicht überschrieben');
      for (let i = 0; i < 2; i++) {
        page = await open();
        assert.equal(page.state.blocks[1].status, 'completed');
        assert.equal(page.state.sessionsTotal, 4);
        assert.equal(JSON.stringify(page.state.flashcards), JSON.stringify(OLD), 'gelöscht bleibt gelöscht, der Rest byte-gleich');
        await page.saveIdb();
        assert.equal(ls.has('lumo_idb_unread'), false);
        assert.equal(idb.get('lumo_v2').flashcards.length, 2);
      }
    });
  }
  it('inzwischen ein Backup eingespielt: Es ersetzt den Stand dort ganz, statt sich mit ihm zu mischen', async () => {
    seed(stand('not-started', { restoredAt: Date.now() }));
    idb.set('lumo_v2', stand('completed', { sessionsTotal: 9 }));
    ls.set('lumo_idb_unread', '1');
    const page = await open();
    assert.deepEqual([page.state.blocks[1].status, page.state.sessionsTotal], ['not-started', 3]);
    await page.saveIdb();
    assert.deepEqual([idb.get('lumo_v2').blocks[1].status, idb.get('lumo_v2').sessionsTotal], ['not-started', 3]);
  });
  it('nur kurz gestört: Der zweite Versuch liest, nichts wird vermerkt', async () => {
    seed(stand('not-started'));
    idb.set('lumo_v2', stand('completed', { sessionsTotal: 4 }));
    idb.broken = 'get';
    setTimeout(() => { idb.broken = null; }, 50);
    const page = await open();
    assert.equal(page.state.blocks[1].status, 'completed');
    assert.equal(ls.has('lumo_idb_unread'), false);
  });
  it('gar keine IndexedDB: Die App arbeitet mit localStorage, über mehrere Besuche', async () => {
    seed(saved()); idb.clear(); idb.broken = 'open';
    for (const action of [{ type: 'REMOVE_FLASHCARD', payload: 'a' }, { type: 'SET_LEARNING_STYLE', learningStyle: 'examples' }]) {
      const page = await open();
      page.dispatch(action);
      assert.equal(await page.saveIdb(), false, 'meldet, dass IndexedDB nicht geht');
    }
    const page = await open();
    assert.deepEqual(ids(page), ['1-1', '1-2']);
    assert.equal(page.state.learningStyle, 'examples');
  });
  it('Speichern, solange IndexedDB noch gelesen wird, ersetzt dort nichts', async () => {
    seed(saved({ sessionsTotal: 1 }));
    idb.set('lumo_v2', saved({ sessionsTotal: 9 }));
    const store = await import(`../src/utils/storage.js?besuch=${++visit}`);
    const old = buildSnapshot(createInitialState(store.loadProjectSync()));
    const reading = store.loadProjectAsync();
    store.saveProjectSync(old);
    const early = store.saveProjectAsync(old);
    const loaded = await reading;
    assert.equal(loaded.sessionsTotal, 9);
    store.saveProjectSync(buildSnapshot(createInitialState(loaded))); // die App übernimmt ihn sofort
    await early;
    assert.equal(idb.get('lumo_v2').sessionsTotal, 9);
  });
});

describe('LP-07 localStorage voll', () => {
  it('gelöscht, als localStorage voll war: bleibt gelöscht, alte Karten byte-gleich; danach geht es normal weiter', async () => {
    seed(twoSubjects());
    let page = await open();
    await page.saveIdb();
    ls.full = true;
    page.dispatch({ type: 'REMOVE_FLASHCARD', payload: 'a' });
    page.dispatch({ type: 'DELETE_PROJECT', payload: 'B' });
    await page.saveIdb();
    const check = () => {
      assert.deepEqual(page.state.projects.map((x) => x.id), ['A']);
      assert.equal(JSON.stringify(page.state.flashcards), JSON.stringify(OLD));
      assert.ok(!('_newerThanLs' in page.state));
    };
    for (let i = 0; i < 2; i++) { page = await open(); check(); await page.saveIdb(); }
    ls.full = false;
    page = await open(); check();
    page.dispatch({ type: 'SET_LEARNING_STYLE', learningStyle: 'examples' });
    page = await open(); check(); // IndexedDB noch nicht geschrieben: Jetzt ist localStorage wieder der neuere
    assert.equal(page.state.learningStyle, 'examples');
    await page.saveIdb();
    assert.ok(!('_newerThanLs' in idb.get('lumo_v2')));
  });
  it('IndexedDB antwortet erst, wenn die Sitzung schon läuft, und dort ist ein anderes Fach offen: Sie bleibt in ihrem Fach', async () => {
    const start = twoSubjects({ blocks: [block(1, 'B1', 'not-started')], projectName: 'Fach B', activeProjectId: 'B', projects: [subject('A', [block(1, 'A1', 'not-started')]), subject('B', [block(1, 'B1', 'not-started')])], sprintMode: true });
    const newer = (extra) => ({ ...start, projectName: 'Fach A', activeProjectId: 'A', blocks: [block(1, 'A1', 'not-started'), block(2, 'A2')], sessionsTotal: 7, sprintMode: false, _newerThanLs: true, ...extra });
    seed(start); idb.set('lumo_v2', newer());
    let page = await open((early) => early.dispatch({ type: 'START_BLOCK', blockId: 1 }));
    assert.deepEqual([page.state.screen, page.state.currentBlockId, page.state.activeProjectId, page.state.topic, page.state.blocks[0].title], [SCREENS.SESSION, 1, 'B', 'Fach B', 'B1']);
    assert.equal(page.state.sessionsTotal, 7, 'alles andere kommt aus IndexedDB'); assert.deepEqual(page.state.projects.find((p) => p.id === 'A').blocks.map((b) => b.title), ['A1', 'A2']);
    page.dispatch({ type: 'BLOCK_FINISHED', blockId: 1, status: 'sicher' }); page.dispatch({ type: 'SAVE_CURRENT_PROJECT' });
    assert.deepEqual(page.state.projects.map((p) => [p.id, p.blocks[0].status]).sort(), [['A', 'not-started'], ['B', 'completed']]);
    // In IndexedDB ist das Fach der Sitzung inzwischen gelöscht: Sie endet, statt im anderen Fach weiterzulaufen.
    ls.clear(); seed(start); idb.set('lumo_v2', newer({ projects: [subject('A', [block(1, 'A1', 'not-started')])], deletions: { subjects: { B: Date.now() }, cards: {} } }));
    page = await open((early) => early.dispatch({ type: 'START_BLOCK', blockId: 1 }));
    assert.deepEqual([page.state.screen, page.state.currentBlockId, page.state.activeProjectId], [SCREENS.DASHBOARD, null, 'A']);
    // Dasselbe Fach: alles wie bisher
    ls.clear(); seed(start); idb.set('lumo_v2', { ...start, sessionsTotal: 8, _newerThanLs: true });
    page = await open((early) => early.dispatch({ type: 'START_BLOCK', blockId: 1 }));
    assert.deepEqual([page.state.screen, page.state.currentBlockId, page.state.activeProjectId, page.state.sessionsTotal], [SCREENS.SESSION, 1, 'B', 8]);
  });
  it('das Backup enthält den Stand dieser Seite, nicht den alten aus localStorage', async () => {
    seed(saved());
    const page = await open();
    assert.equal(page.store.unsavedProject(), null, 'gespeichert: nichts Besonderes');
    ls.full = true;
    page.dispatch({ type: 'REMOVE_FLASHCARD', payload: 'a' });
    assert.deepEqual(page.store.unsavedProject().flashcards.map((c) => c.id), ['1-1', '1-2']);
  });
});

describe('LP-08 Backup einspielen', () => {
  it('schreibt beide Speicher, auch während die App selbst nichts schreiben darf', async () => {
    seed(saved());
    let page = await open();
    page.store.blockStorageWrites();
    await page.store.replaceProject(saved({ sessionsTotal: 42 }));
    page.dispatch({ type: 'REMOVE_FLASHCARD', payload: 'a' }); // z. B. eine späte Antwort vor dem Neuladen
    await page.saveIdb();
    for (const stored of [JSON.parse(ls.get('lumo_project')), idb.get('lumo_v2')]) assert.equal(JSON.stringify(stored), JSON.stringify(saved({ sessionsTotal: 42 })));
    page = await open();
    assert.equal(page.state.sessionsTotal, 42);
    assert.equal(page.state.flashcards.length, 3);
  });
  it('IndexedDB geht gerade nicht: Beim nächsten Start gilt trotzdem das Backup', async () => {
    seed(saved({ sessionsTotal: 50 }));
    const page = await open();
    idb.broken = 'open';
    await page.store.replaceProject(saved({ sessionsTotal: 2 }));
    idb.broken = null;
    assert.equal((await open()).state.sessionsTotal, 2);
  });
  it('localStorage voll: wirft, der alte Stand bleibt', async () => {
    seed(saved());
    const page = await open();
    ls.full = true;
    await assert.rejects(page.store.replaceProject(saved({ sessionsTotal: 2 })));
    ls.full = false;
    assert.equal((await open()).state.sessionsTotal, 3);
  });
});

describe('LP-09 IndexedDB antwortet nie', () => {
  /** Zeit im Zeitraffer, bis `work` fertig ist. Mehr als `limit` ms wartet niemand auf den Speicher. */
  async function hurry(work, limit = 6000) {
    let result; let done = false; work.then((r) => { done = true; result = r; }, (e) => { done = true; result = e; });
    for (let t = 0; t <= limit && !done; t += 50) { mock.timers.tick(50); for (let i = 0; i < 20; i += 1) await null; await new Promise(setImmediate); }
    assert.ok(done, `nach ${limit} ms noch keine Antwort`); return result;
  }
  const timed = (name, run) => it(name, async () => { mock.timers.enable({ apis: ['setTimeout'] }); try { await run(); } finally { mock.timers.reset(); } });
  for (const how of ['haengt', 'haengt-schon-beim-oeffnen']) {
    timed(`Neues danach überlebt den nächsten Start („${how}“)`, async () => {
      seed(saved()); idb.broken = how;
      let page = await hurry(open());
      page.dispatch({ type: 'REMOVE_FLASHCARD', payload: 'a' }); page.dispatch({ type: 'SET_LEARNING_STYLE', learningStyle: 'examples' });
      page.dispatch({ type: 'ADOPT_SNAPSHOT', payload: { ...page.snapshot, projects: [...page.state.projects, subject('NEU', [block(1, 'N1', 'not-started')])] } });
      assert.equal(await hurry(page.saveIdb()), false, 'meldet, dass IndexedDB nicht geht');
      idb.broken = null; // beim nächsten Start antwortet sie wieder, mit dem alten Stand
      for (let i = 0; i < 2; i++) {
        page = await hurry(open());
        assert.deepEqual([page.state.projects.map((p) => p.id), ids(page), page.state.learningStyle], [['A', 'NEU'], ['1-1', '1-2'], 'examples']);
        await hurry(page.saveIdb()); assert.equal(ls.has('lumo_idb_unread'), false);
      }
    });
  }
  timed('Backup einspielen und Backup sichern warten nicht für immer', async () => {
    seed(saved({ sessionsTotal: 50 })); const page = await hurry(open());
    idb.broken = 'haengt';
    await hurry(page.store.replaceProject(saved({ sessionsTotal: 2 })));
    assert.deepEqual((await hurry(page.store.getStorageStatus())).layer, 'localStorage');
    idb.broken = null;
    assert.equal((await hurry(open())).state.sessionsTotal, 2);
  });
  timed('localStorage voll und IndexedDB hängt: Speichern meldet den Fehler, statt still zu warten', async () => {
    seed(saved()); const page = await hurry(open()); await hurry(page.saveIdb());
    idb.broken = 'haengt'; ls.full = true; page.dispatch({ type: 'REMOVE_FLASHCARD', payload: 'a' });
    assert.equal(await hurry(page.saveIdb()), false);
  });
  timed('gelernt, während sie beim Start hängt und localStorage voll ist: Sobald die App nicht mehr wartet, sichert sie sofort', async () => {
    seed(saved()); idb.broken = 'haengt-schon-beim-oeffnen'; let saving;
    await hurry(open((page) => { idb.broken = null; ls.full = true; // nur die erste Frage bleibt ohne Antwort
      page.dispatch({ type: 'REMOVE_FLASHCARD', payload: 'a' }); saving = page.saveIdb(); }));
    assert.equal(await hurry(saving, 250), true, 'der Stand steht bis dahin nirgends'); // vier Zugriffe, der Zeitraffer springt je 50 ms
    ls.full = false; assert.deepEqual(ids(await hurry(open())), ['1-1', '1-2']);
  });
});

describe('LP-06b beide Stände zusammenführen: die offene Kartenrunde', () => {
  const round = (id, reps) => ({ id, projectId: 'A', blockId: 1, blockTitle: 'A1', ratings: { Ka: { q: 2, at: Date.parse('2026-12-20T08:00:00.000Z'), card: 'a', reps } } });
  const repsOf = (page) => page.state.flashcards.find((c) => c.id === 'a').fsrs.reps;
  const start = async () => { const page = await open(); page.dispatch({ type: 'APPLY_LEFT_ROUNDS', now: Date.parse('2026-12-21T08:00:00.000Z') }); return page; };
  it('IndexedDB ist weiter, die Runde liegt nur in localStorage: Die Bewertung zählt, einmal', async () => {
    seed(saved({ pendingRounds: [round('r', 3)] })); idb.set('lumo_v2', saved({ sessionsTotal: 9 })); ls.set('lumo_idb_unread', '1');
    let page = await start(); assert.deepEqual([page.state.sessionsTotal, repsOf(page), page.state.pendingRounds], [9, 4, []]);
    await page.saveIdb(); page = await start(); assert.equal(repsOf(page), 4);
  });
  it('auf einer Seite schon angewendet, auf der anderen noch offen: zählt nicht doppelt', async () => {
    const done = saved().flashcards.map((c) => (c.id === 'a' ? { ...c, fsrs: { ...c.fsrs, reps: 4 }, lastReviewed: '2026-12-20T08:00:00.000Z' } : c));
    for (const [local, stored] of [[saved({ flashcards: done }), saved({ pendingRounds: [round('r', 3)] })], [saved({ pendingRounds: [round('r', 3)] }), saved({ flashcards: done, sessionsTotal: 9 })]]) {
      seed(local); idb.set('lumo_v2', stored); ls.set('lumo_idb_unread', '1');
      const page = await start(); assert.deepEqual([repsOf(page), page.state.pendingRounds], [4, []]);
    }
  });
});

describe('LP-14 ein altes Fach ohne Nummer wird gelöscht, während IndexedDB nicht lesbar ist', () => {
  const material = (done) => [block(1, 'M1', done ? 'completed' : 'not-started'), block(2, 'M2', 'not-started')];
  /** Stand aus der Zeit vor den Fach-Nummern: nur der Arbeitsstand, in beiden Speichern gleich. */
  const old = () => { const { activeProjectId, ...rest } = saved({ blocks: material(true), projects: [], flashcards: [] }); return rest; };
  const topics = (page) => [page.state.topic, ...page.state.projects.map((p) => p.topic)];
  const remove = (page) => { page.dispatch({ type: 'SAVE_CURRENT_PROJECT' }); const { id } = page.state.projects.find((p) => p.topic === old().projectName); page.dispatch({ type: 'START_NEW_PROJECT' }); return () => page.dispatch({ type: 'DELETE_PROJECT', payload: id }); };
  const make = (page, topic) => { page.dispatch({ type: 'SET_MATERIAL', topic, materialText: 'Text', files: [] }); page.dispatch({ type: 'START_ANALYSIS', goalType: 'understand', goalDate: '', sprintMode: false }); page.dispatch({ type: 'ANALYSIS_SUCCESS', data: { blocks: material(false), recommendedOrder: [1, 2], subject: 'bio' } }); page.dispatch({ type: 'CONFIRM_MATERIAL' }); page.dispatch({ type: 'SAVE_CURRENT_PROJECT' }); };

  for (const how of ['open', 'get']) {
    it(`es kommt nicht zurück und verdrängt kein neues Fach aus demselben Material („${how}“)`, async () => {
      seed(old()); idb.broken = how; const page = await open(); const gone = remove(page); make(page, 'Neu'); gone(); await page.saveIdb(); idb.broken = null;
      for (let i = 0; i < 2; i += 1) {
        const later = await open(); assert.deepEqual([...new Set(topics(later))].filter(Boolean), ['Neu'], `Start ${i + 1}`);
        assert.equal(later.state.blocks.filter((b) => b.status === 'completed').length, 0, 'im neuen Fach ist noch nichts erledigt'); await later.saveIdb();
      }
    });
  }
  it('auch ohne neues Fach bleibt es gelöscht', async () => {
    seed(old()); idb.broken = 'open'; const page = await open(); remove(page)(); await page.saveIdb(); idb.broken = null;
    assert.deepEqual(topics(await open()).filter(Boolean), []);
  });
  for (const isNew of [false, true]) {
    it(`der Block wurde bei vorgehender Uhr erledigt, er liegt also in der Zukunft: gelöscht ist gelöscht${isNew ? ', auch neben einem neuen Fach aus demselben Material' : ''}`, async () => {
      const ahead = old(); ahead.blocks[0].completedAt = new Date(Date.now() + 3 * 86400_000).toISOString();
      seed(ahead); idb.broken = 'open'; const page = await open(); const gone = remove(page); if (isNew) make(page, 'Neu'); gone(); await page.saveIdb(); idb.broken = null;
      for (let i = 0; i < 2; i += 1) {
        const later = await open(); assert.deepEqual([...new Set(topics(later))].filter(Boolean), isNew ? ['Neu'] : [], `Start ${i + 1}`);
        assert.equal(later.state.blocks.filter((b) => b.status === 'completed').length, 0); await later.saveIdb();
      }
    });
  }
  it('dort wurde danach noch gelernt (alte App-Version): Dann bleibt es', async () => {
    seed(old()); idb.broken = 'open'; const page = await open(); remove(page)(); await page.saveIdb(); idb.broken = null;
    idb.get('lumo_v2').blocks[1] = { ...block(2, 'M2', 'completed'), completedAt: new Date(Date.now() + 60_000).toISOString() };
    assert.deepEqual((await open()).state.blocks.map((b) => b.status), ['completed', 'completed']);
  });
});

describe('LP-10 beide Speicher fielen nacheinander aus: Jede Bewertung zählt genau einmal', () => {
  const KEY = 'lumo_idb_unread';
  const tick = () => { const t = Date.now(); while (Date.now() === t); }; // zwei Tipps fallen nie auf dieselbe Millisekunde
  const start = async (early) => { const page = await open(early); page.dispatch({ type: 'APPLY_LEFT_ROUNDS', now: Date.now() }); return page; };
  const repsOf = (page, id = 'a') => page.state.flashcards.find((c) => c.id === id).fsrs.reps;
  const rate = (page, q = 2, id = 'a') => { tick(); page.dispatch({ type: 'UPDATE_FLASHCARD', payload: { id, updates: calculateNextReview(page.state.flashcards.find((c) => c.id === id), q), quality: q } }); };
  const tap = (page, round, quality = 2, concept = 'Ka') => { tick(); page.dispatch({ type: 'RATE_CARD', round, concept, quality, at: Date.now() }); };
  const learning = (extra) => saved({ blocks: [block(1, 'A1', 'in-progress')], projects: [subject('A', [block(1, 'A1', 'in-progress')])], ...extra });
  const inSession = (page) => { page.dispatch({ type: 'START_BLOCK', blockId: 1 }); return newRoundId(); };
  const finish = (page, round) => { tick(); page.dispatch({ type: 'APPLY_ROUND', round, now: Date.now() }); };
  /** Erste Hälfte: localStorage ist voll, der neueste Stand steht nur in IndexedDB. Danach ist IndexedDB nicht lesbar. */
  async function firstHalf(work, how = 'open') { const page = await start(); await page.saveIdb(); ls.full = true; await work(page); await page.saveIdb(); ls.full = false; idb.broken = how; return page; }
  /** Wieder alles lesbar: Das Ergebnis bleibt auch nach zwei weiteren Starts dasselbe, und Buch führt dann niemand mehr. */
  async function settled(reps, id = 'a') {
    idb.broken = null;
    for (let i = 0; i < 3; i += 1) { const page = await start(); assert.equal(repsOf(page, id), reps, `Start ${i + 1}`); assert.deepEqual(page.state.pendingRounds, []); await page.saveIdb(); assert.equal(ls.has(KEY), false); }
    for (const stored of [idb.get('lumo_v2'), JSON.parse(ls.get('lumo_project'))]) for (const k of ['_newerThanLs', '_counted', '_doneSeen', 'ratingLog', 'pendingRounds']) assert.equal(stored[k], undefined, k);
  }

  for (const how of ['open', 'get']) {
    it(`dieselbe Karteikarte in beiden Hälften („${how}“)`, async () => {
      seed(saved()); await firstHalf((page) => rate(page), how);
      const page = await start(); assert.equal(repsOf(page), 3, 'diese Seite kennt die erste Bewertung nicht'); rate(page, 3); rate(page, 0);
      assert.equal(await page.saveIdb(), false); await settled(6);
    });
  }
  it('eine alte SM-2-Karte in beiden Hälften: umgestellt und beide Bewertungen gezählt', async () => {
    seed(saved()); await firstHalf((page) => rate(page, 2, '1-2')); rate(await start(), 2, '1-2'); await settled(4, '1-2');
  });
  it('das Ergebnis ist dasselbe, als hätte eine einzige Seite beides gerechnet', async () => {
    seed(saved()); await firstHalf((page) => rate(page, 3)); rate(await start(), 0); idb.broken = null;
    const { fsrs } = (await start()).state.flashcards.find((c) => c.id === 'a');
    const inOne = [3, 0].reduce((c, q) => ({ ...c, ...calculateNextReview(c, q) }), saved().flashcards[0]).fsrs;
    for (const k of ['reps', 'lapses', 'state']) assert.equal(fsrs[k], inOne[k], k);
    for (const k of ['stability', 'difficulty']) assert.ok(Math.abs(fsrs[k] - inOne[k]) < 0.01, k);
  });
  it('Lernkarten: In jeder Hälfte eine Runde, die zweite bleibt offen (Absturz)', async () => {
    seed(learning()); await firstHalf((page) => { const r = inSession(page); tap(page, r); finish(page, r); });
    const page = await start(); tap(page, `frühere-Seite-${inSession(page)}`, 3); // endet hier
    await settled(5);
  });
  it('die zweite Hälfte dauert zwei Seiten, die zweite holt die offene Runde der ersten nach', async () => {
    seed(learning()); await firstHalf((page) => rate(page));
    let page = await start(); rate(page); tap(page, `frühere-Seite-${inSession(page)}`, 3);
    page = await start(); assert.equal(repsOf(page), 5); rate(page); await settled(7);
  });
  it('die Runde war offen, als localStorage voll wurde: Beide Hälften holen sie nach, sie zählt einmal', async () => {
    for (const again of [false, true]) {
      ls.clear(); idb.clear(); idb.broken = null; seed(learning());
      let page = await start(); const r = `frühere-Seite-${inSession(page)}`; tap(page, r, 1); await page.saveIdb();
      ls.full = true; if (again) tap(page, r, 3); // im selben Durchgang noch einmal: Die letzte zählt
      finish(page, r); await page.saveIdb(); ls.full = false; idb.broken = 'open';
      page = await start(); assert.equal(repsOf(page), 4, 'nachgeholt'); rate(page); await settled(5);
    }
  });
  it('die Runde war offen und ist es in IndexedDB noch: Sie zählt einmal, und danach auch die zweite Hälfte', async () => {
    seed(learning()); let page = await start(); const r = `frühere-Seite-${inSession(page)}`; tap(page, r, 1); await page.saveIdb();
    ls.full = true; tap(page, r, 3); await page.saveIdb(); ls.full = false; idb.broken = 'open';
    page = await start(); assert.equal(repsOf(page), 4); rate(page); await settled(5);
  });
  it('localStorage ist beim Zusammenführen noch voll, und die Seite endet mittendrin: Es zählt trotzdem einmal', async () => {
    const round = (page) => { const r = inSession(page); tap(page, r); finish(page, r); };
    for (const [n, work] of [[5, (page) => rate(page)], [5, round], [6, (page) => { rate(page); round(page); }], [6, (page) => { round(page); rate(page); }]]) {
      ls.clear(); idb.clear(); idb.broken = null; seed(learning()); await firstHalf((page) => rate(page)); work(await start());
      const kept = ls.get(KEY); idb.broken = null; ls.full = true;
      let page = await start(); assert.equal(repsOf(page), n); await page.saveIdb(); assert.equal(ls.has(KEY), false);
      ls.set(KEY, kept); // IndexedDB war geschrieben, der Vermerk noch nicht entfernt
      page = await start(); assert.equal(repsOf(page), n); rate(page); await page.saveIdb(); ls.full = false; await settled(n + 1);
    }
  });
  describe('localStorage nimmt den Stand nicht mehr auf, das kleine Buch aber schon', () => {
    const round = (page, q = 2) => { const r = inSession(page); tap(page, r, q); finish(page, r); };
    const without = (id) => { const data = learning(); return { ...data, flashcards: data.flashcards.filter((c) => c.id !== id) }; };
    // Die Karte a entstand, als IndexedDB schon nicht lesbar war: Dort fehlt sie, oder dort steht noch gar nichts.
    const stores = { 'dort fehlt die Karte': () => without('a'), 'dort ist sie älter': () => learning(), 'dort steht nichts': () => null };
    for (const [name, there] of Object.entries(stores)) {
      it(`Die Bewertung zählt nach dem Neuladen, genau einmal (IndexedDB: ${name})`, async () => {
        const works = [[1, (page) => rate(page)], [2, (page) => { rate(page); rate(page, 0); }], [1, round], [2, (page) => { round(page); rate(page); }], [2, (page) => { rate(page); round(page); }],
          [1, (page) => tap(page, `frühere-Seite-${inSession(page)}`)], [2, (page) => { const r = `frühere-Seite-${inSession(page)}`; tap(page, r); rate(page); }]];
        for (const [n, work] of works) for (const full of ['nur das Buch passt', false]) for (const how of [null, 'open']) {
          ls.clear(); idb.clear(); ls.full = false; idb.broken = 'open';
          ls.set('lumo_project', JSON.stringify(learning())); ls.set(KEY, '[]'); if (there()) idb.set('lumo_v2', there());
          // Eine offene Runde steht nur im Stand, nicht im Buch. Nimmt localStorage ihn nicht auf, steht ihr Tipp wirklich nirgends.
          let page = await start(); const isOpen = /frühere/.test(String(work)); if (isOpen) ls.full = false; else ls.full = full; work(page);
          ls.full = false; idb.broken = how; page = await start(); assert.equal(repsOf(page), 3 + n, `${work} ${full} ${how}`);
          rate(page); await settled(4 + n);
        }
      });
    }
    it('Die Runde steht dort noch offen, abgerechnet und weitergelernt ist nur im Buch', async () => {
      for (const again of [false, true]) for (const how of [null, 'open']) {
        ls.clear(); idb.clear(); ls.full = false; idb.broken = 'open'; ls.set('lumo_project', JSON.stringify(learning())); ls.set(KEY, '[]'); idb.set('lumo_v2', without('a'));
        let page = await start(); const r = inSession(page); tap(page, r, 1);
        ls.full = 'nur das Buch passt'; if (again) tap(page, r, 3); finish(page, r); rate(page);
        ls.full = false; idb.broken = how; page = await start(); assert.equal(repsOf(page), 5); rate(page); await settled(6);
      }
    });
    it('Nach einem eingespielten Backup gilt das alte Buch nicht mehr, auch wenn IndexedDB dabei nicht geht', async () => {
      idb.broken = 'open'; ls.set('lumo_project', JSON.stringify(learning())); ls.set(KEY, '[]'); idb.set('lumo_v2', without('a'));
      const page = await start(); ls.full = 'nur das Buch passt'; rate(page); ls.full = false;
      await page.store.replaceProject({ ...learning(), restoredAt: new Date().toISOString() }); await settled(3);
    });
  });
  it('nur IndexedDB war gestört, localStorage hat alles: nichts zählt doppelt', async () => {
    seed(learning()); idb.broken = 'open'; let page = await start(); rate(page); rate(page);
    const r = inSession(page); tap(page, r); finish(page, r); page = await start(); rate(page); await settled(7);
  });
  it('IndexedDB ist danach leer: localStorage zählt, einmal', async () => {
    seed(saved()); idb.broken = 'open'; rate(await start()); idb.clear(); await settled(4);
  });
  it('bewertet, bevor IndexedDB geantwortet hat: zählt zusätzlich zu dem, was nur dort steht', async () => {
    for (const full of [false, true]) {
      ls.clear(); idb.clear(); idb.broken = null; ls.full = false; seed(saved()); await firstHalf((page) => rate(page)); idb.broken = null; ls.full = full;
      const page = await start((early) => rate(early)); assert.equal(repsOf(page), 5, full ? 'localStorage weiter voll' : 'localStorage geht wieder');
      await page.saveIdb(); ls.full = false; await settled(5);
    }
  });
  it('… auch wenn die Seite vor der Antwort schon wieder zu ist', async () => {
    seed(saved()); await firstHalf((page) => rate(page)); idb.broken = null;
    const store = await import(`../src/utils/storage.js?besuch=${++visit}`); const page = { state: createInitialState(store.loadProjectSync()) };
    store.loadProjectAsync(); page.dispatch = (action) => { page.state = appReducer(page.state, action); }; rate(page);
    store.noteRatings(page.state.ratingLog); store.saveProjectSync(buildSnapshot(page.state)); await settled(5);
  });
  it('… auch ein Tipp in einer Runde, die noch offen ist; was sonst nur in IndexedDB steht, bleibt', async () => {
    for (const settings of [false, true]) {
      ls.clear(); idb.clear(); idb.broken = null; seed(learning({ learningStyle: 'analogies' }));
      await firstHalf((page) => (settings ? page.dispatch({ type: 'SET_LEARNING_STYLE', learningStyle: 'examples' }) : rate(page))); idb.broken = null; const newest = structuredClone(idb.get('lumo_v2'));
      const store = await import(`../src/utils/storage.js?besuch=${++visit}`); const page = { state: createInitialState(store.loadProjectSync()) };
      store.loadProjectAsync(); page.dispatch = (action) => { page.state = appReducer(page.state, action); }; tap(page, `frühere-Seite-${inSession(page)}`, 1);
      store.noteRatings(page.state.ratingLog); store.saveProjectSync(buildSnapshot(page.state));
      assert.equal(ls.has(KEY), false, 'nichts weist auf eine zweite Hälfte hin'); const reps = settings ? 4 : 5;
      const next = await start(); assert.equal(repsOf(next), reps); assert.equal(next.state.learningStyle, newest.learningStyle ?? next.state.learningStyle); if (settings) assert.equal(newest.learningStyle, 'examples'); await next.saveIdb(); await settled(reps);
    }
  });
  it('die Runde läuft schon, wenn IndexedDB antwortet: Sie steht einmal da und zählt einmal', async () => {
    for (const second of [false, true]) {
      ls.clear(); idb.clear(); idb.broken = null; seed(learning()); await firstHalf((page) => rate(page)); if (second) rate(await start()); idb.broken = null; let r;
      const page = await start((early) => { r = inSession(early); tap(early, r); });
      assert.deepEqual(page.state.pendingRounds.map((x) => x.id), [r]); finish(page, r); assert.equal(repsOf(page), second ? 6 : 5); await page.saveIdb(); await settled(second ? 6 : 5);
    }
  });
  it('im gesunden Betrieb wirft eine frühe Bewertung niemanden aus der Ansicht', async () => {
    seed(saved()); const page = await start((early) => { early.dispatch({ type: 'VIEW_FLASHCARDS' }); rate(early); });
    assert.deepEqual([page.state.screen, repsOf(page)], [SCREENS.FLASHCARDS, 4]); await page.saveIdb(); await settled(4);
  });
  it('ein abgelöster Tab arbeitet ohne Neuladen weiter, nachdem der andere zusammengeführt hat', async () => {
    seed(saved()); await firstHalf((page) => rate(page)); const old = await start(); rate(old);
    idb.broken = null; const other = await start(); assert.equal(repsOf(other), 5); await other.saveIdb();
    rate(old); assert.equal(repsOf(old), 5); assert.equal(await old.saveIdb(), false); await settled(6);
  });
  it('die Runde eines abgelösten Tabs: Der andere holt sie nach, dann endet sie im ersten. Sie zählt einmal, eine zweite Karte darin auch', async () => {
    for (const how of ['auch der zweite Tab liest IndexedDB nicht', 'der zweite Tab führt zusammen']) {
      ls.clear(); idb.clear(); idb.broken = 'open'; seed(learning({ flashcards: [card('a', { projectId: 'A' }), card('b', { projectId: 'A' })] }));
      const old = await start(); const r = `andere-Seite-${inSession(old)}`; tap(old, r);
      if (how.startsWith('der')) idb.broken = null;
      const other = await start(); assert.equal(repsOf(other), 4, 'nachgeholt'); await other.saveIdb();
      tap(old, r, 3, 'Kb'); finish(old, r); assert.deepEqual([repsOf(old), repsOf(old, 'b')], [4, 4], how); await old.saveIdb();
      await settled(4); await settled(4, 'b');
    }
  });
  it('Absturz mitten in der Runde, und die Karte ist schon wiederholt, bevor IndexedDB geantwortet hat: Beides zählt', async () => {
    for (const how of [null, 'open']) {
      ls.clear(); idb.clear(); idb.broken = null; seed(learning()); let page = await start(); tap(page, `frühere-Seite-${inSession(page)}`, 1); await page.saveIdb(); idb.broken = how;
      page = await start((early) => rate(early)); assert.equal(repsOf(page), 5, `IndexedDB ${how ? 'nicht lesbar' : 'langsam'}`); await page.saveIdb(); await settled(5);
    }
  });
  it('die Uhr geht in der zweiten Hälfte nach oder vor: Beide Bewertungen zählen', async () => {
    for (const shift of [-40, 40]) {
      ls.clear(); idb.clear(); idb.broken = null; seed(learning()); await firstHalf((page) => rate(page));
      const realNow = Date.now; mock.timers.enable({ apis: ['Date'], now: realNow() + shift * 86_400_000 });
      try { const page = await start(); mock.timers.tick(5); page.dispatch({ type: 'UPDATE_FLASHCARD', payload: { id: 'a', updates: calculateNextReview(page.state.flashcards[0], 2), quality: 2 } }); } finally { mock.timers.reset(); }
      await settled(5);
    }
  });
  it('in jeder Hälfte blieb eine Runde offen, danach wurde die Uhr zurückgestellt: Beide zählen, obwohl die Tipps jetzt in der Zukunft liegen', async () => {
    for (const shift of [-1 / 24, -3, -400]) for (const how of ['open', 'get']) {
      ls.clear(); idb.clear(); idb.broken = null; seed(learning()); await firstHalf((page) => tap(page, `frühere-Seite-${inSession(page)}`, 1), how);
      const second = await start(); assert.equal(repsOf(second), 3, 'diese Seite kennt die erste Runde nicht'); tap(second, `frühere-Seite-${inSession(second)}`, 3);
      mock.timers.enable({ apis: ['Date'], now: Date.now() + shift * 86_400_000 });
      try { await settled(5); } finally { mock.timers.reset(); }
    }
  });
  it('gelöschte Karte, gelöschtes Fach: Eine Bewertung aus der anderen Hälfte bringt nichts zurück', async () => {
    seed(saved()); await firstHalf((page) => page.dispatch({ type: 'REMOVE_FLASHCARD', payload: 'a' })); rate(await start()); idb.broken = null;
    for (let i = 0; i < 2; i += 1) { const page = await start(); assert.deepEqual(ids(page), ['1-1', '1-2']); await page.saveIdb(); }
  });
  it('kaputte Kartenliste in einem der beiden Stände: Der andere kommt trotzdem an', async () => {
    for (const broken of [{ a: 1 }, 'x', null, [null, 5, {}]]) for (const where of ['localStorage', 'IndexedDB']) {
      ls.clear(); idb.clear(); idb.broken = null; seed(saved()); await firstHalf((page) => rate(page)); idb.broken = null; ls.set(KEY, '[]');
      if (where === 'IndexedDB') idb.get('lumo_v2').flashcards = broken; else ls.set('lumo_project', JSON.stringify(saved({ flashcards: broken })));
      const page = await start(); assert.deepEqual([repsOf(page), page.state.blocks[0].title], [where === 'IndexedDB' ? 3 : 4, 'A1'], `${JSON.stringify(broken)} in ${where}`);
    }
  });
  it('IndexedDB geht in diesem Browser nie: Das Buch wächst nicht ohne Ende', async () => {
    seed(saved()); idb.broken = 'open'; const page = await start(); const { card, q } = { card: 'a', q: 2 };
    page.store.noteRatings(Array.from({ length: 1500 }, (_, i) => ({ card, q, at: i })));
    const book = JSON.parse(ls.get(KEY)); assert.deepEqual([book.length, book[0].at, book.at(-1).at], [1000, 500, 1499], 'die neuesten bleiben');
  });
  it('das Buch wird nie überschrieben, und Kaputtes darin stört nicht', async () => {
    for (const junk of ['1', '{', 'null', '{"a":1}', '[null,1,{"card":"a"},{"card":"a","q":"x","at":1}]']) {
      ls.clear(); idb.clear(); idb.broken = null; seed(saved()); await firstHalf((page) => rate(page)); ls.set(KEY, junk);
      let page = await start(); rate(page); const book = ls.get(KEY); page = await start(); assert.equal(ls.get(KEY), book, 'ein weiterer Start lässt es stehen'); await settled(5);
    }
  });

  describe('LP-11 IndexedDB war beim Start nicht lesbar und geht wieder, dann läuft localStorage voll', () => {
    /** Diese Seite konnte IndexedDB nicht lesen und lernt mit localStorage weiter. Dann geht IndexedDB wieder, und localStorage ist voll. */
    async function recovered(how = 'open', before = () => {}) { idb.broken = how; const page = await start(); before(page); await page.saveIdb(); idb.broken = null; ls.full = true; return page; }
    const saves = async (page, message) => assert.equal(await page.saveIdb(), true, message ?? 'gesichert, also auch kein Hinweis');
    /** Der nächste Start, localStorage ist noch voll. Danach geht wieder alles. */
    async function next(reps, id = 'a') { ls.full = true; const page = await start(); assert.equal(repsOf(page, id), reps, 'nächster Start'); await page.saveIdb(); ls.full = false; await settled(reps, id); }

    for (const how of ['open', 'get']) {
      it(`Karteikarten bewertet, mehrmals gesichert („${how}“)`, async () => {
        seed(saved()); const page = await recovered(how); rate(page); await saves(page); rate(page, 0); rate(page, 3); await saves(page); await saves(page); await next(6);
      });
    }
    it('dieselbe Karte schon in der ersten Hälfte und vor dem vollen Speicher bewertet: alles zählt einmal', async () => {
      seed(saved()); await firstHalf((page) => rate(page)); const page = await recovered('open', (early) => rate(early));
      rate(page); await saves(page); assert.equal(repsOf(page), 5, 'die Seite selbst lernt mit ihrem Stand weiter'); rate(page); await saves(page); await next(7);
    });
    it('eine Runde: mitten darin geschlossen, zu Ende gebracht, und zwischen zwei Sicherungen weitergetippt', async () => {
      for (const how of ['offen', 'zu Ende', 'dazwischen gesichert']) {
        ls.clear(); idb.clear(); ls.full = false; seed(learning()); await firstHalf((page) => rate(page)); const page = await recovered();
        const r = `${how === 'offen' ? 'frühere-Seite-' : ''}${inSession(page)}`; tap(page, r, 1); if (how !== 'zu Ende') await saves(page); tap(page, r, 3); if (how !== 'offen') finish(page, r); await saves(page); await next(5);
      }
    });
    it('was nur in IndexedDB steht, bleibt dort; was hier neu ist oder gelöscht wird, kommt dazu', async () => {
      seed(learning()); await firstHalf((page) => page.dispatch({ type: 'ADD_FLASHCARDS', payload: [{ id: 'neu', blockId: 1, blockTitle: 'A1', concept: 'Neu', question: 'Nur dort?', answer: 'x' }] }));
      assert.equal(idb.get('lumo_v2').flashcards.length, 4); const page = await recovered();
      page.dispatch({ type: 'REMOVE_FLASHCARD', payload: 'a' }); page.dispatch({ type: 'BLOCK_FINISHED', blockId: 1, status: 'sicher' }); await saves(page); ls.full = false;
      for (let i = 0; i < 2; i += 1) { const later = await start(); assert.deepEqual([later.state.flashcards.map((c) => c.question), later.state.sessionsTotal], [['F1-1?', 'q', 'Nur dort?'], 4]); await later.saveIdb(); }
    });
    it('localStorage geht wieder, IndexedDB fällt wieder aus: Es zählt weiter alles einmal', async () => {
      for (const order of [['ls'], ['idb'], ['idb', 'ls'], ['ls', 'idb'], ['ls', 'voll']]) {
        ls.clear(); idb.clear(); idb.broken = null; ls.full = false; seed(saved()); await firstHalf((page) => rate(page)); const page = await recovered(); rate(page); await saves(page); let reps = 5;
        for (const what of order) { if (what === 'idb') idb.broken = 'open'; else ls.full = what === 'voll'; rate(page); reps += 1; await page.saveIdb(); }
        if (ls.full && idb.broken) { idb.broken = null; await saves(page, 'sobald IndexedDB wieder geht'); } // so lange stand es nirgends, die App sagt es
        await (ls.full ? next : settled)(reps);
      }
    });
    it('beide gehen gerade nicht: Die App erfährt es, und der nächste Versuch holt alles nach', async () => {
      seed(saved()); const page = await recovered(); idb.broken = 'get'; rate(page); assert.equal(await page.saveIdb(), false); assert.equal(idb.get('lumo_v2').flashcards[0].fsrs.reps, 3);
      idb.broken = null; await saves(page, 'ohne neue Änderung'); await next(4);
    });
    it('eine laufende Runde steht offen in IndexedDB und gilt dort nicht als schon gezählt', async () => {
      seed(learning()); await firstHalf((page) => rate(page)); const page = await recovered(); const r = inSession(page); tap(page, r, 1); await saves(page);
      const { pendingRounds: [open], flashcards } = idb.get('lumo_v2'); assert.deepEqual([open.id, open.ratings.Ka.reps, flashcards[0].fsrs.reps], [r, 4, 4]);
      idb.get('lumo_v2').pendingRounds[0].id = `frühere-Seite-${r}`; await next(5); // Absturz: Für den nächsten Start ist es eine fremde Runde
    });
    it('Uhr zurückgestellt: Der nachgeholte Tipp bekommt nie dieselbe Uhrzeit wie der gerade gefallene, beide zählen', async () => {
      for (const again of [false, true]) {
        ls.clear(); idb.clear(); idb.broken = null; ls.full = false; seed(learning()); const first = await start(); tap(first, `frühere-Seite-${inSession(first)}`, 1); await first.saveIdb();
        mock.timers.enable({ apis: ['Date'], now: Date.now() - 3 * 86_400_000 });
        try {
          const page = await recovered(); mock.timers.tick(5000); const r = inSession(page); page.dispatch({ type: 'RATE_CARD', round: r, concept: 'Ka', quality: 2, at: Date.now() }); await saves(page);
          if (again) { page.dispatch({ type: 'RATE_CARD', round: r, concept: 'Ka', quality: 3, at: Date.now() }); await saves(page); }
          idb.get('lumo_v2').pendingRounds[0].id = `frühere-Seite-${r}`; // Absturz
        } finally { mock.timers.reset(); }
        await next(5);
      }
    });
    it('in localStorage passt der Stand noch, aber weder Merker noch Buch: Auch dann geht nichts verloren', async () => {
      seed(saved()); await firstHalf((page) => rate(page)); ls.full = 'nichts Größeres'; const page = await start();
      ls.set('lumo_project', ls.get('lumo_project').padEnd(4000)); idb.broken = null; rate(page); assert.equal(JSON.parse(ls.get('lumo_project')).flashcards[0].fsrs.reps, 4); assert.equal(ls.has(KEY), false);
      await saves(page); await next(5);
    });
    it('das Backup enthält beide Hälften', async () => {
      seed(saved()); await firstHalf((page) => rate(page)); const page = await recovered(); rate(page); await saves(page);
      for (const full of [true, false]) { ls.full = full; rate(page); const backup = page.store.unsavedProject(); assert.equal(backup.flashcards[0].fsrs.reps, full ? 6 : 7); for (const k of ['_newerThanLs', '_counted']) assert.equal(k in backup, false, k); }
    });
    it('Kaputtes in IndexedDB hält die Sicherung nicht auf', async () => {
      for (const broken of [{}, 'x', 7, [], { flashcards: { a: 1 } }, { flashcards: [null, 5], blocks: 'x', projects: [null], pendingRounds: 3, _counted: 'x', deletions: 5 }]) {
        ls.clear(); idb.clear(); idb.broken = null; ls.full = false; seed(saved()); const page = await recovered(); idb.set('lumo_v2', broken); rate(page); await saves(page, JSON.stringify(broken)); await next(4);
      }
    });
    it('zwei Sicherungen überholen sich, und währenddessen wird weiter bewertet', async () => {
      seed(saved()); await firstHalf((page) => rate(page)); const page = await recovered(); rate(page);
      const first = page.saveIdb(); rate(page); const second = page.saveIdb(); rate(page); await Promise.all([first, second]); await saves(page); await next(7);
    });
    it('IndexedDB ist inzwischen leer: Der Stand dieser Seite steht danach dort', async () => {
      seed(saved()); const page = await recovered(); idb.clear(); rate(page); await saves(page); await next(4);
    });
    it('die Uhr wird zwischen Bewertung und Sicherung zurückgestellt: zählt einmal', async () => {
      seed(saved()); const page = await recovered(); rate(page); const realNow = Date.now;
      mock.timers.enable({ apis: ['Date'], now: realNow() - 86_400_000 }); try { await saves(page); await saves(page); } finally { mock.timers.reset(); }
      rate(page); await saves(page); await next(5);
    });
  });
});

describe('LP-12 verschiedene Stände, und kein Vermerk sagt, welcher der neuere ist', () => {
  // So übernimmt die App den Stand einer älteren Version: IndexedDB hing dort eine Weile, das Neueste steht nur in localStorage.
  const two = (second, extra) => [{ ...block(1, 'A1'), confidence: 'unsicher', ...extra }, block(2, 'A2', second)];
  const stable = async (check) => { for (let i = 0; i < 3; i += 1) { const page = await open(); check(page.state); await page.saveIdb(); assert.deepEqual(plain(idb.get('lumo_v2')), JSON.parse(ls.get('lumo_project')), 'danach steht überall dasselbe'); } };
  const plain = ({ _newerThanLs, _counted, _doneSeen, ...data }) => JSON.parse(JSON.stringify(data));
  const subjectOf = (state, id) => (state.activeProjectId === id && state.blocks.length ? state : state.projects.find((p) => p.id === id));
  it('localStorage hat mehr Sitzungen: Der erledigte Block bleibt erledigt, obwohl in IndexedDB noch das offene Fach steht', async () => {
    seed(saved({ blocks: [], recommendedOrder: [], activeProjectId: null, projectName: '', projects: [subject('A', two('completed', { confidence: 'sicher' }))], sessionsTotal: 2 }));
    idb.set('lumo_v2', saved({ blocks: two('not-started'), projects: [], sessionsTotal: 1 }));
    await stable((s) => { assert.deepEqual(subjectOf(s, 'A').blocks.map((b) => [b.status, b.confidence]), [['completed', 'sicher'], ['completed', null]]); assert.equal(s.sessionsTotal, 2); });
  });
  it('… und was dort gelöscht wurde, bleibt gelöscht', async () => {
    seed(saved({ sessionsTotal: 4 })); idb.set('lumo_v2', twoSubjects({ sessionsTotal: 3, flashcards: [...saved().flashcards, card('weg', { projectId: 'B' })] }));
    await stable((s) => { assert.deepEqual(s.projects.map((p) => p.id), ['A']); assert.equal(JSON.stringify(s.flashcards), JSON.stringify(saved().flashcards)); });
  });
  it('gleich viele Sitzungen, nur localStorage kennt das neue Fach mit weniger Blöcken: Beide Fächer bleiben', async () => {
    const big = [block(1, 'A1'), block(2, 'A2', 'not-started'), block(3, 'A3', 'not-started')]; const fresh = [block(1, 'N1', 'not-started')];
    seed(saved({ projectName: 'Fach N', blocks: fresh, activeProjectId: 'N', projects: [subject('A', big)] }));
    idb.set('lumo_v2', saved({ blocks: big, projects: [subject('A', big)] }));
    await stable((s) => { assert.deepEqual(subjectOf(s, 'N').blocks.map((b) => b.title), ['N1']); assert.equal(subjectOf(s, 'A').blocks.length, 3); });
  });
  it('gleich viele Sitzungen, in jedem steht eine andere Bewertung: Beide zählen, einmal', async () => {
    const more = (id) => saved().flashcards.map((c) => (c.id === id ? { ...c, ...(c.fsrs ? { fsrs: { ...c.fsrs, reps: 4 } } : { repetitions: 3, reps: 3 }) } : c));
    seed(saved({ flashcards: more('a') })); idb.set('lumo_v2', saved({ flashcards: more('1-1') }));
    await stable((s) => assert.deepEqual(['a', '1-1'].map((id) => s.flashcards.find((c) => c.id === id).fsrs.reps), [4, 4]));
  });
  // Die alte Version sicherte immer zuerst in localStorage. Ohne Vermerk kann dort nur dann das Ältere stehen, wenn es für den Stand zu voll war.
  const result = (confidence, day, more) => saved({ blocks: two('not-started', { confidence, completedAt: `2026-12-${day}T10:00:00.000Z` }), ...more });
  const shown = (s) => subjectOf(s, 'A').blocks[0].confidence;
  it('derselbe Block in beiden, IndexedDB hing dort: Das Ergebnis aus localStorage gilt, egal was die Daten sagen', async () => {
    for (const [older, newer] of [['unsicher', 'sicher'], ['sicher', 'unsicher']]) for (const [before, after] of [['20', '17'], ['17', '20'], ['20', '20']]) {
      const where = `${older} am ${before}., dann ${newer} am ${after}.`;
      ls.clear(); idb.clear(); seed(result(newer, after)); idb.set('lumo_v2', result(older, before)); await stable((s) => assert.equal(shown(s), newer, where));
      // … auch wenn dort eine Karte mehr steht, die hier schon gelöscht ist: Dann ist IndexedDB die Grundlage
      ls.clear(); idb.clear(); seed(result(newer, after)); idb.set('lumo_v2', result(older, before, { flashcards: [...saved().flashcards, card('weg', { fsrs: { ...card('x').fsrs, reps: 9 } })] })); await stable((s) => assert.equal(shown(s), newer, `${where}, Karte`));
    }
  });
  it('… war localStorage zu voll für den Stand, gilt das spätere: Dann steht das Neue nur in IndexedDB', async () => {
    const big = { recommendedOrder: [], projects: [subject('A', two('not-started')), subject('B', [{ ...block(1, 'B1'), content: 'x'.repeat(2_600_000) }])] };
    for (const [older, newer] of [['unsicher', 'sicher'], ['sicher', 'unsicher']]) {
      ls.clear(); idb.clear(); seed(result(older, '17')); idb.set('lumo_v2', result(newer, '20', big));
      const page = await open(); assert.equal(shown(page.state), newer);
    }
  });
  it('die Seite ging zu, bevor IndexedDB geantwortet hat: Gelöschtes bleibt gelöscht, die Prüfungsnote bleibt', async () => {
    seed(twoSubjects());
    const store = await import(`../src/utils/storage.js?besuch=${++visit}`);
    let state = createInitialState(store.loadProjectSync()); store.loadProjectAsync(); // die Antwort kommt nie an
    for (const action of [{ type: 'DELETE_PROJECT', payload: 'B' }, { type: 'SET_EXAM_RESULT', payload: 'Gut' }]) { state = appReducer(state, action); store.saveProjectSync(buildSnapshot(state)); }
    const wanted = state.examResult; assert.ok(wanted);
    await stable((s) => { assert.deepEqual(s.projects.map((p) => p.id), ['A']); assert.equal(s.examResult, wanted); });
  });
  it('beide gleich (der gesunde Fall): nichts zu übernehmen, auch mit alten Merkern im Stand', async () => {
    for (const extra of [{}, { _counted: ['r a'] }, { _doneSeen: ['1|A1|x'] }, { _migratedAt: '2026-12-01T00:00:00.000Z' }]) {
      ls.clear(); seed(saved()); idb.set('lumo_v2', { ...saved(), ...extra });
      const page = await open(); assert.equal(page.loaded, null); assert.equal(page.state.screen, page.startScreen);
    }
  });
});

describe('LP-13 der Speicher antwortet erst, wenn schon ein neues Fach entsteht', () => {
  const done = () => [{ ...block(1, 'A1'), confidence: 'sicher' }, block(2, 'A2', 'not-started')];
  const own = (extra) => saved({ blocks: done(), projects: [subject('A', done())], ...extra });
  const NEW = { type: 'SET_MATERIAL', topic: 'Fach N', materialText: 'Text', files: [] };
  const START = { type: 'START_ANALYSIS', goalType: 'exam', goalDate: '2027-02-01', sprintMode: false };
  const ANSWER = { type: 'ANALYSIS_SUCCESS', data: { subject: 'bio', blocks: [{ id: 1, title: 'N1', content: 'x' }], recommendedOrder: [1] } };
  const form = (page) => page.dispatch({ type: 'START_NEW_PROJECT' });
  const analysing = (page) => { form(page); page.dispatch(NEW); page.dispatch(START); };
  /** Die Analyse wird fertig, dann geht es zur Übersicht: Fach A ist unberührt, das neue steht daneben. */
  function finish(page, where) {
    page.dispatch(ANSWER); page.dispatch({ type: 'SAVE_CURRENT_PROJECT' });
    const a = page.state.projects.find((p) => p.id === 'A'); const fresh = page.state.projects.filter((p) => p.id !== 'A');
    assert.deepEqual(a?.blocks.map((b) => [b.title, b.status]), [['A1', 'completed'], ['A2', 'not-started']], where);
    assert.deepEqual(fresh.map((p) => [p.topic, p.goalDate, p.blocks.map((b) => b.title)]), [['Fach N', '2027-02-01', ['N1']]], where);
    assert.equal(page.state.flashcards.length, 3, where);
  }
  const cases = {
    'beide Speicher gleich': () => seed(own()),
    'localStorage ging verloren': () => { seed(own()); ls.clear(); },
    'IndexedDB ist nachweislich neuer': () => { seed(saved({ sessionsTotal: 1 })); idb.set('lumo_v2', { ...own(), _newerThanLs: true }); },
    'IndexedDB ist neuer, dort ist ein anderes Fach offen': () => { seed(own()); idb.set('lumo_v2', { ...own({ projectName: 'Fach B', activeProjectId: 'B', blocks: [block(1, 'B1')], projects: [subject('A', done())] }), _newerThanLs: true }); },
    'IndexedDB ist leer': () => { seed(own()); idb.clear(); },
    'IndexedDB war davor nicht lesbar': () => { seed(own()); ls.set('lumo_idb_unread', '1'); },
  };
  for (const [name, prepare] of Object.entries(cases)) {
    it(`${name}: im Formular und während der Analyse bleibt alles stehen, und beide Fächer bleiben`, async () => {
      for (const early of [form, (page) => { form(page); page.dispatch(NEW); }, analysing]) {
        ls.clear(); idb.clear(); prepare();
        if (!ls.has('lumo_project') && early !== analysing) continue; // ohne Fach auf dem Gerät ist das Formular nur das Onboarding: Dort erscheint der gefundene Stand
        let before; const page = await open((p) => { early(p); before = p.state; });
        for (const key of ['screen', 'onboardingStep', 'topic', 'materialText', 'goalType', 'goalDate']) assert.equal(page.state[key], before[key], `${name}: ${key}`);
        assert.deepEqual(page.state.blocks, [], name);
        if (early === form) page.dispatch(NEW); if (early !== analysing) page.dispatch(START);
        if (name.includes('anderes Fach')) { assert.ok(page.state.projects.some((p) => p.id === 'B')); page.state = { ...page.state, projects: page.state.projects.filter((p) => p.id !== 'B') }; }
        finish(page, name);
      }
    });
  }
  it('IndexedDB ist neuer, und das neue Fach ist schon fertig, wenn sie antwortet: Es bleibt, und die Sitzung darin läuft weiter', async () => {
    seed(saved({ sessionsTotal: 1 })); idb.set('lumo_v2', { ...own(), _newerThanLs: true });
    let id; const page = await open((p) => { analysing(p); p.dispatch(ANSWER); p.dispatch({ type: 'START_BLOCK', blockId: 1 }); id = p.state.activeProjectId; });
    assert.deepEqual([page.state.screen, page.state.activeProjectId, page.state.blocks.map((b) => b.title)], ['session', id, ['N1']]);
    assert.deepEqual(page.state.projects.find((p) => p.id === 'A').blocks.map((b) => b.status), ['completed', 'not-started']);
    await page.saveIdb(); const next = await open(); assert.deepEqual(next.state.projects.map((p) => p.id).concat(next.state.activeProjectId).filter((x, i, l) => l.indexOf(x) === i).sort(), ['A', id].sort());
  });
});

describe('LP-05 Pause nach den Karten (cardsDone)', () => {
  const paused = (page) => page.state.blocks[0].cardsDone;
  const learning = () => saved({ blocks: [block(1, 'A1', 'in-progress')], projects: [subject('A', [block(1, 'A1', 'in-progress')])] });
  it('bleibt beim Neuladen, sofort und nach dem Schreiben von IndexedDB', async () => {
    seed(learning());
    let page = await open();
    page.dispatch({ type: 'CARDS_DONE', blockId: 1 });
    page = await open(); // IndexedDB ist noch nicht geschrieben
    assert.equal(paused(page), true);
    await page.saveIdb();
    page = await open();
    assert.equal(paused(page), true);
    assert.equal(JSON.stringify(page.state.flashcards), JSON.stringify(learning().flashcards));
    page.dispatch({ type: 'BLOCK_FINISHED', blockId: 1, status: 'sicher' });
    page = await open();
    assert.equal(page.state.blocks[0].status, 'completed');
    assert.equal('cardsDone' in page.state.blocks[0], false);
  });
  it('alte Stände ohne das Feld laden unverändert', async () => {
    seed(learning());
    const page = await open();
    assert.equal(JSON.stringify(page.state.blocks), JSON.stringify(learning().blocks));
  });
});
