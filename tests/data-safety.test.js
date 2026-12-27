/**
 * Daten-Sicherheit (Prüfbericht 2026-12-03, Nr. 6, 7, 9, 10)
 *
 *   DS-01  Blöcke-Zähler: SERVER_BLOCKS_TOTAL übernimmt den Server-Wert, ignoriert Unsinn, zweimal = einmal
 *   DS-02  Einstellungen zeigen den Server-Wert nur nach Zustimmung, mit dem Satz zu Neu-Analysen
 *   DS-03  Backup-Import erst nach Bestätigung, ruhiger Text, Ausweg „Erst Backup sichern“ und „Abbrechen“
 *   DS-04  Import schreibt Projekt + Markierung „neuester Stand“ (localStorage) und versucht IndexedDB
 *   DS-05  Start mit Markierung: kein IDB-Abgleich, kein Server-Abgleich, Markierung wird entfernt
 *   DS-06  Speichern gescheitert (localStorage UND IndexedDB): ruhiger Hinweis, einmal, mit Backup-Ausweg
 *   DS-07  Backup aus dem Arbeitsspeicher hat dasselbe Format wie der normale Export
 */
import { it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { appReducer, initialState } from '../src/state/appReducer.js';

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
