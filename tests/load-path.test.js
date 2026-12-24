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
 */
import { describe, it, beforeEach, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { appReducer, createInitialState, SCREENS } from '../src/state/appReducer.js';

const appSource = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const from = appSource.indexOf('function buildSnapshot');
const buildSnapshot = new Function(`${appSource.slice(from, appSource.indexOf('\n}\n', from) + 2)}; return buildSnapshot;`)();

const realLs = globalThis.localStorage; const realIdb = globalThis.indexedDB;
let ls, idb;
beforeEach(() => {
  ls = new Map(); idb = new Map(); ls.full = false; idb.broken = null;
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, writable: true, value: {
    getItem: (k) => ls.get(k) ?? null, removeItem: (k) => ls.delete(k),
    setItem(k, v) { if (ls.full) throw new DOMException('voll', 'QuotaExceededError'); ls.set(k, String(v)); },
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
/** Ein Seitenaufruf, Reihenfolge wie in App.jsx: Start aus localStorage, IndexedDB lesen, Speicher-Effekt, Übernahme. */
async function open() {
  const store = await import(`../src/utils/storage.js?besuch=${++visit}`);
  const page = { store, state: createInitialState(store.loadProjectSync()) };
  page.startScreen = page.state.screen;
  const reading = store.loadProjectAsync();
  page.saveLocal = () => { page.snapshot = buildSnapshot(page.state); return store.saveProjectSync(page.snapshot); };
  page.saveIdb = () => store.saveProjectAsync(page.snapshot); // in der App 300 ms später
  page.dispatch = (action) => { const old = page.state; page.state = appReducer(old, action); if (page.state !== old) page.saveLocal(); };
  page.saveLocal();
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
