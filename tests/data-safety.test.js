/**
 * Daten-Sicherheit (Prüfbericht 2026-12-03, Nr. 6, 7, 9, 10)
 *
 *   DS-01  Blöcke-Zähler: SERVER_BLOCKS_TOTAL übernimmt den Server-Wert, ignoriert Unsinn, zweimal = einmal
 *   DS-02  Einstellungen zeigen den Server-Wert nur nach Zustimmung, mit dem Satz zu Neu-Analysen
 *   DS-03  Backup-Import erst nach Bestätigung, ruhiger Text, Ausweg „Erst Backup sichern“ und „Abbrechen“
 *   DS-04  Import schreibt Projekt + Markierung „neuester Stand“ (localStorage) und versucht IndexedDB
 *   DS-05  Start mit Markierung: kein IDB-Abgleich, kein Server-Abgleich, Markierung wird entfernt
 *   DS-06  Speichern gescheitert (localStorage UND IndexedDB): ruhiger Hinweis, einmal je Ausfall, mit Backup-Ausweg
 *   DS-07  Backup aus dem Arbeitsspeicher hat dasselbe Format wie der normale Export
 *   DS-08  Der Hinweis stimmt immer: Die App versucht es von selbst weiter und nimmt ihn weg, sobald der Stand gesichert ist (echte App)
 *   DS-09  Bei vollem localStorage steht jede Änderung sofort in IndexedDB, nicht erst 300 ms später (echte App)
 *   DS-10  War IndexedDB beim Start nicht lesbar, enthält das Backup trotzdem beide Hälften, oder Lumo sagt, dass etwas fehlen kann (echte App)
 */
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { appReducer, initialState } from '../src/state/appReducer.js';
import { createTester } from './random/run.js';

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

function memoryStorage({ failWrites = false } = {}) {
  const store = new Map();
  return {
    store,
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { if (failWrites) throw new DOMException('voll', 'QuotaExceededError'); store.set(k, String(v)); },
    removeItem: (k) => store.delete(k),
    key: (i) => [...store.keys()][i] ?? null,
    get length() { return store.size; },
  };
}

it('DS-01 Server-Wert übernehmen', () => {
  const s0 = { ...initialState, blocksAnalyzedTotal: 3 };
  const s1 = appReducer(s0, { type: 'SERVER_BLOCKS_TOTAL', total: 6 });
  assert.equal(s1.blocksAnalyzedTotal, 6);
  assert.equal(appReducer(s1, { type: 'SERVER_BLOCKS_TOTAL', total: 6 }), s1, 'zweimal ausgeführt: gleicher State');
  for (const bad of [undefined, null, -1, 2.5, '7']) assert.equal(appReducer(s1, { type: 'SERVER_BLOCKS_TOTAL', total: bad }), s1, String(bad));
  assert.match(read('src/App.jsx'), /onServerState: \(s\) => dispatch\(\{ type: 'SERVER_BLOCKS_TOTAL', total: s\.blocksAnalyzedTotal \}\)/);
});

it('DS-01b „Blöcke analysiert“ steigt genau einmal je Analyse, auch über „Jetzt starten“', () => {
  const blocks = [1, 2, 3].map((id) => ({ id, title: `T${id}` }));
  const analysed = (s) => appReducer(s, { type: 'ANALYSIS_SUCCESS', data: { blocks, recommendedOrder: [1, 2, 3], subject: 'bio' } });
  const view = analysed({ ...initialState, blocksAnalyzedTotal: 4, files: [] });
  assert.equal(view.blocksAnalyzedTotal, 4, 'erst wenn das Material genommen wird');
  const go = { type: 'START_BLOCK', blockId: 1 };
  const direct = appReducer(view, go);
  assert.equal(direct.blocksAnalyzedTotal, 7);
  assert.equal(JSON.stringify(appReducer(view, go)), JSON.stringify(direct), 'zweimal ausgeführt: gleich');
  const later = [{ type: 'RETURN_TO_DASHBOARD' }, go, { type: 'RETURN_TO_DASHBOARD' }, { type: 'START_BLOCK', blockId: 2 }].reduce(appReducer, direct);
  assert.equal(later.blocksAnalyzedTotal, 7, 'weitere Blöcke zählen nicht noch einmal');
  const list = [{ type: 'CONFIRM_MATERIAL' }, go].reduce(appReducer, view);
  assert.equal(list.blocksAnalyzedTotal, 7, 'erst Übersicht, dann Start: auch nur einmal');
  assert.equal(appReducer(analysed({ ...direct, files: [] }), go).blocksAnalyzedTotal, 10, 'neue Analyse zählt wieder');
  assert.equal(appReducer(direct, { type: 'SERVER_BLOCKS_TOTAL', total: 5 }).blocksAnalyzedTotal, 5, 'der Server-Wert behält Vorrang');
});

it('DS-02 Einstellungen: Server-Wert nur mit Zustimmung', () => {
  const s = read('src/screens/SettingsScreen.jsx');
  const effect = s.slice(s.indexOf('useEffect(() => {'), s.indexOf('const shownBlocksTotal'));
  assert.ok(effect.indexOf("consent !== 'accepted'") < effect.indexOf('loadServerState()'), 'erst Zustimmung prüfen');
  assert.match(s, /\{shownBlocksTotal\} \{shownBlocksTotal === 1 \? 'Block' : 'Blöcke'\} analysiert/);
  assert.match(s, /' – auch Neu-Analysen zählen mit\.'/);
});

it('DS-03 Import nur nach Bestätigung', () => {
  const s = read('src/screens/SettingsScreen.jsx');
  assert.match(s, /label: 'Backup importieren',[\s\S]{0,120}action: \(\) => setConfirmImport\(true\)/);
  assert.ok(s.includes('Das ersetzt deinen aktuellen Stand auf diesem Gerät. Vorher ein Backup sichern?'));
  assert.equal((s.match(/importRef\.current\?\.click\(\)/g) || []).length, 1, 'Dateiauswahl nur aus der Bestätigung');
  const box = s.slice(s.indexOf('{confirmImport && ('), s.indexOf('{message && ('));
  assert.match(box, /setConfirmImport\(false\); importRef\.current\?\.click\(\)/);
  assert.match(box, /Erst Backup sichern/);
  assert.match(box, /Abbrechen/);
  assert.doesNotMatch(box, /--red|#fff\b|color: 'white'/);
});

it('DS-04 Import markiert sich als neuester Stand', async () => {
  const ls = memoryStorage();
  const saved = { localStorage: globalThis.localStorage, FileReader: globalThis.FileReader };
  globalThis.localStorage = ls;
  globalThis.FileReader = class { readAsText(f) { f.text().then((t) => this.onload({ target: { result: t } })); } };
  try {
    const { importProject } = await import('../src/utils/projectExport.js');
    const project = { projectName: 'Alt', blocks: [{ id: 1 }], flashcards: [{ id: 'f', difficulty: 4.93, fsrs: { due: '2026-11-02T08:00:00.000Z' } }] };
    await importProject(new File([JSON.stringify({ version: '1.0', project })], 'b.json'));
    const { restoredAt, ...stored } = JSON.parse(ls.getItem('lumo_project')); // Zeit des Einspielens, siehe deletions.js
    assert.deepEqual(stored, project);
    assert.ok(restoredAt > 0);
    assert.match(ls.getItem('lumo_import_pending'), /^\d+$/);
  } finally {
    (await import('../src/utils/storage.js')).unblockStorageWrites(); // nach einem Import lädt die App neu
    globalThis.localStorage = saved.localStorage; globalThis.FileReader = saved.FileReader;
  }
  // auch IndexedDB (load-path.test.js LP-08 prüft das Verhalten)
  assert.match(read('src/utils/projectExport.js'), /await replaceProject\(asRestored\(backup\.project, /);
});

it('DS-05 Start mit Markierung überschreibt den Import nicht', () => {
  const app = read('src/App.jsx');
  const init = app.slice(app.indexOf('if (!idbHydrated.current) {'), app.indexOf('const status = await getStorageStatus()'));
  assert.match(init, /const importPending = .*localStorage\.getItem\(IMPORT_PENDING_KEY\)/);
  assert.match(init, /if \(importPending\) \{ try \{ localStorage\.removeItem\(IMPORT_PENDING_KEY\)/);
  assert.match(init, /if \(!importPending\) \{\n\s*try \{\n\s*const idbData = await loadProjectAsync\(\);/);
  // Server: der Import ersetzt den Stand dort (eigener Pfad), statt mit ihm gemischt zu werden
  assert.match(init, /if \(importPending\) syncRef\.current\.markReplace\(\{ force: true \}\);/);
});

it('DS-06 Hinweis, wenn nichts gespeichert werden kann', async () => {
  const saved = globalThis.localStorage;
  globalThis.localStorage = memoryStorage({ failWrites: true });
  try {
    const { saveProjectSync } = await import('../src/utils/storage.js');
    assert.equal(saveProjectSync({ blocks: [] }), false);
    globalThis.localStorage = memoryStorage();
    assert.equal(saveProjectSync({ blocks: [] }), true);
  } finally { globalThis.localStorage = saved; }
  const app = read('src/App.jsx');
  assert.match(app, /lastLocalSaveOkRef\.current = saveProject\(snapshot\) !== false;/);
  assert.match(app, /if \(!idbOk && !lastLocalSaveOkRef\.current && !storageBlockedShownRef\.current\) \{\n\s*storageBlockedShownRef\.current = true;/);
  const notice = read('src/components/StorageBlockedNotice.jsx');
  assert.ok(notice.includes('Lumo kann gerade nichts auf diesem Gerät speichern. Dein Stand geht beim Schließen verloren.'));
  assert.match(notice, /Backup sichern/);
  assert.doesNotMatch(notice, /--red|⚠|role="alert"/);
});

it('DS-07 Backup aus dem Arbeitsspeicher, gleiches Format', async () => {
  let blob = null;
  const saved = { localStorage: globalThis.localStorage, document: globalThis.document, create: URL.createObjectURL, revoke: URL.revokeObjectURL };
  globalThis.localStorage = memoryStorage({ failWrites: true });
  globalThis.document = { createElement: () => ({ click() {} }), body: { appendChild() {}, removeChild() {} } };
  URL.createObjectURL = (b) => { blob = b; return 'blob:x'; };
  URL.revokeObjectURL = () => {};
  try {
    const { downloadBackup } = await import('../src/utils/projectExport.js');
    const project = { projectName: 'Im Speicher', blocks: [{ id: 1 }] };
    assert.equal(downloadBackup(project), true);
    const data = JSON.parse(await blob.text());
    assert.deepEqual(Object.keys(data), ['version', 'exportedAt', 'project', 'streak', 'notes']);
    assert.deepEqual(data.project, project);
  } finally {
    Object.assign(globalThis, { localStorage: saved.localStorage, document: saved.document });
    URL.createObjectURL = saved.create; URL.revokeObjectURL = saved.revoke;
  }
});

describe('Echte App mit gestörten Gerätespeichern', { concurrency: false }, () => {
  let tester; // einer für alle: Je Prozess geht nur ein Server
  before(async () => { tester = await createTester(); });
  after(() => tester.stop());

  describe('DS-08 „Lumo kann gerade nichts speichern“ stimmt immer', () => {
    let world, u;
    before(async () => { ({ world, u } = await tester.open()); });
    after(() => { world.destroy(); assert.deepEqual(world.problems, []); });

    let seed = 0;
    const run = (op, params = {}) => u.run({ op, seed: ++seed, ...params });
    const stores = (local, idb) => { world.net.local = local; world.net.idb = idb; };
    const isShown = () => u.front.screen.has('Backup sichern');
    const done = (key) => JSON.parse((key === 'IndexedDB' ? world.idb.get('lumo_v2') : world.store.get('lumo_project')) ?? '{}').blocks?.filter((b) => b.status === 'completed').length ?? 0;
    const finish = (b) => run('pruefen', { b, qs: [2, 2], unsicher: false });

    it('kommt beim Ausfall und geht, sobald gesichert ist, auch ohne weitere Änderung', async () => {
      await run('fach', { m: 1, n: 3, then: 'ansehen' }); await world.advance(3000); assert.equal(isShown(), false);
      stores('voll', 'gesperrt'); await finish(0); await world.advance(2000);
      assert.equal(isShown(), true); assert.equal(done('IndexedDB'), 0);
      stores('voll', 'ok'); await world.advance(6000);
      assert.equal(isShown(), false); assert.equal(done('IndexedDB'), 1);
    });
    it('kommt beim nächsten Ausfall wieder, auch wenn nur localStorage sich erholt', async () => {
      stores('voll', 'haengt'); await finish(1); await world.advance(5000);
      assert.equal(isShown(), true); assert.equal(done('localStorage'), 0);
      stores('ok', 'haengt'); await world.advance(10000);
      assert.equal(isShown(), false); assert.equal(done('localStorage'), 2);
    });
    it('mit „Verstanden“ weggetippt bleibt er in diesem Ausfall weg, und gesichert wird trotzdem', async () => {
      stores('voll', 'gesperrt'); await finish(2); await world.advance(2000); assert.equal(isShown(), true);
      const { screen } = u.front; screen.press(screen.find('Verstanden').at(-1)); await world.advance(20000); assert.equal(isShown(), false);
      const { writes } = world; stores('ok', 'ok'); await world.advance(6000);
      assert.equal(done('localStorage'), 3); assert.equal(done('IndexedDB'), 3);
      await world.advance(60000); assert.ok(world.writes - writes <= 2, 'danach ist Ruhe'); // kein Speichern im Kreis
    });
  });

  describe('DS-09 Voller localStorage: Geht die Seite gleich nach dem Tipp zu, ist nichts weg', () => {
    let world, u;
    before(async () => { ({ world, u } = await tester.open()); });
    after(() => { world.destroy(); assert.deepEqual(world.problems, []); });

    let seed = 0;
    const run = (op, params = {}) => u.run({ op, seed: ++seed, ...params });
    /** Ein Tipp, 60 ms später ist die Seite weg und wird neu geöffnet. */
    const tapAndLeave = async (label) => {
      const { screen } = u.front; const button = screen.find(label).at(-1); assert.ok(button, label);
      screen.press(button); await world.advance(60); u.front.load({ crash: true }); await world.advance(3000);
    };
    const cards = () => world.local().flashcards;
    const reps = () => cards().reduce((n, c) => n + (c.fsrs?.reps ?? 0), 0);

    it('eine gelöschte Karteikarte kommt nicht zurück', async () => {
      await run('fach', { m: 1, n: 1, then: 'ansehen' }); await run('pruefen', { b: 0, qs: [2, 2], unsicher: true }); await world.advance(10000);
      world.net.local = 'voll'; const before = cards().length; assert.ok(before >= 2);
      const { screen } = u.front; const press = async (want) => { screen.press(screen.find(want).at(-1)); await world.advance(500); };
      await press('lumo'); await press(/Karten? .*(fällig|warte)/); await press('Karte löschen');
      await tapAndLeave('Löschen'); assert.equal(cards().length, before - 1);
    });
    it('eine Bewertung zählt', async () => {
      const { screen } = u.front; const press = async (want) => { screen.press(screen.find(want).at(-1)); await world.advance(500); };
      const before = reps(); await press('lumo'); await press(/Karten? .*(fällig|warte)/);
      screen.press(u.front.page.document.body.find((e) => /Tippe zum Aufdecken/.test(e.textContent)).at(-1)); await world.advance(500);
      await tapAndLeave(/^Mittel/); assert.equal(reps(), before + 1);
    });
  });

  describe('DS-10 Backup, während diese Seite nur die Hälfte kennt: IndexedDB war beim Start nicht lesbar', () => {
    const HALF = /Backup gespeichert\. Lumo konnte gerade nicht alles auf diesem Gerät lesen\./; const RELOAD = /Fehlt dir etwas, lade Lumo neu und sichere noch einmal\./;
    const reps = (project) => project.flashcards.reduce((n, c) => n + (c.fsrs?.reps ?? 0), 0);
    /** Eine Bewertung steht nur in IndexedDB, eine zweite nur in localStorage. */
    async function halves(idb) {
      const { world, u } = await tester.open(); let seed = 0; const run = (op, params = {}) => u.run({ op, seed: ++seed, ...params });
      const stored = () => reps(JSON.parse(world.store.get('lumo_project'))); const text = () => u.front.screen.text(); const file = () => reps(JSON.parse(world.downloads.at(-1)).project);
      const tap = async (want, ms = 400) => { const b = u.front.screen.find(want)[0]; assert.ok(b, `Knopf ${want}: ${text()}`); u.front.screen.press(b); await world.advance(ms); };
      await run('fach', { m: 1, n: 2, then: 'ansehen' }); await run('pruefen', { b: 0, qs: [2, 2], unsicher: true }); await world.advance(20000); u.sync();
      world.net.local = 'voll'; await run('karteikarten', { n: 1, q: 2 }); assert.deepEqual([stored(), reps(JSON.parse(world.idb.get('lumo_v2')))], [0, 1]);
      world.net.local = 'ok'; world.net.idb = idb; u.front.load(); await world.advance(idb === 'haengt' ? 6000 : 3000); await run('karteikarten', { n: 1, q: 2 });
      assert.equal(stored(), 1, 'die Seite kennt nur ihre Hälfte'); await tap('lumo'); await tap('Einstellungen öffnen');
      return { world, u, tap, text, file, stored, end() { world.destroy(); assert.deepEqual(world.problems, []); } };
    }

    for (const button of ['Backup exportieren', 'Erst Backup sichern']) {
      it(`„${button}“: Geht IndexedDB wieder, ist beides darin`, async () => {
        const { world, u, tap, text, file, stored, end } = await halves('lesefehler'); world.net.idb = 'ok';
        if (button === 'Erst Backup sichern') { await tap(/^Daten auf diesem Gerät löschen/); await tap(button); } else await tap(/^Backup exportieren/);
        assert.equal(file(), 2); assert.match(text(), /Backup gespeichert\./); assert.doesNotMatch(text(), HALF);
        u.front.load(); await world.advance(3000); assert.equal(stored(), 2, 'der nächste Start hat auch beides'); end();
      });
    }
    for (const idb of ['lesefehler', 'haengt']) {
      it(`IndexedDB geht weiter nicht („${idb}“): Lumo sagt, dass etwas fehlen kann, und der Rat hilft`, async () => {
        const { world, u, tap, text, file, end } = await halves(idb); await tap(/^Backup exportieren/, 5000);
        assert.equal(file(), 1); assert.match(text(), HALF); assert.match(text(), RELOAD);
        world.net.idb = 'ok'; u.front.load(); await world.advance(3000); await tap('lumo'); await tap('Einstellungen öffnen'); await tap(/^Backup exportieren/);
        assert.equal(file(), 2); assert.doesNotMatch(text(), HALF); end();
      });
    }
    it('beide Speicher gehen nicht: kein Rat zum Neuladen, dabei ginge der Stand dieser Seite verloren', async () => {
      const { world, u, tap, text, file, end } = await halves('lesefehler'); world.net.local = 'voll'; world.localFailed = true;
      await tap('← Zurück'); await u.run({ op: 'karteikarten', seed: 99, n: 1, q: 2 }); await world.advance(6000); assert.match(text(), /Dein Stand geht beim Schließen verloren\./);
      await tap('Backup sichern'); assert.equal(file(), 2, 'der Stand dieser Seite'); assert.match(text(), HALF); assert.doesNotMatch(text(), RELOAD);
      await tap('Verstanden'); await tap('lumo'); await tap('Einstellungen öffnen'); await tap(/^Backup exportieren/); assert.match(text(), HALF); assert.doesNotMatch(text(), RELOAD);
      world.net.idb = 'ok'; world.net.local = 'ok'; await world.advance(6000); end();
    });
    it('lässt sich die Datei nicht anlegen, steht dort nicht „gespeichert“', async () => {
      const { saveBackup } = await import('../src/utils/projectExport.js');
      assert.equal(await saveBackup(() => false), 'Das Backup ließ sich gerade nicht speichern. Versuch es gleich nochmal.');
    });
  });
});
