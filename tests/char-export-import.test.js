/**
 * Charakterisierungstests: Backup, Export und Import (Testlücken-Lauf, 2026-12)
 *
 * ZWECK: Heutiges Verhalten festhalten. „BEFUND" = sieht aus wie ein Fehler, wird hier NICHT behoben.
 * Es gibt zwei Backup-Formate:
 *   v1  { version, exportedAt, project, streak, notes }          → projectExport.js (Einstellungen)
 *   v2  { _lumoExport, _version, projectData, streak }           → storage.js exportAllData (Speicher-Warnung)
 *
 *   CE-01  v1-Export: Form, Notizen-Auswahl, leerer Stand
 *   CE-02  v1-Import: Prüfungen, was geschrieben wird (Form des Projekts und Notiz-Schlüssel werden seit Teil 5 geprüft, siehe tests/data-errors.test.js)
 *   CE-03  Ein v2-Backup (Speicher-Warnung) lässt sich in den Einstellungen importieren (Teil 5); importFromFile (v2) nimmt kein v1 und hat keinen Aufrufer
 *   CE-04  v2-Export/-Import (storage.js): Randfälle ohne IndexedDB
 *   CE-05  Fortschrittsbericht (Text): BEFUND: zählt mit Feldern, die es nicht gibt (Punkt 1 der Bekannten Fehler)
 *   CE-06  Laden: loadProjectSync/loadProjectAsync mit Altdaten und kaputtem Inhalt
 */
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';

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

// Browser-Teile, die die Export-/Import-Funktionen anfassen
let ls; let blobs; let saved;
beforeEach(() => {
  ls = memoryStorage(); blobs = [];
  saved = { localStorage: globalThis.localStorage, document: globalThis.document, FileReader: globalThis.FileReader, create: URL.createObjectURL, revoke: URL.revokeObjectURL };
  globalThis.localStorage = ls;
  globalThis.document = { createElement: () => ({ click() {} }), body: { appendChild() {}, removeChild() {} } };
  URL.createObjectURL = (b) => { blobs.push(b); return 'blob:x'; };
  URL.revokeObjectURL = () => {};
  globalThis.FileReader = class {
    readAsText(f) { f.text().then((t) => this.onload({ target: { result: t } })).catch(() => this.onerror?.()); }
  };
});
afterEach(async () => {
  (await loadStorage()).unblockStorageWrites(); // nach einem Import lädt die App neu, bis dahin schreibt sie nichts
  Object.assign(globalThis, { localStorage: saved.localStorage, document: saved.document, FileReader: saved.FileReader });
  URL.createObjectURL = saved.create; URL.revokeObjectURL = saved.revoke;
});

const lastBlobJson = async () => JSON.parse(await blobs.at(-1).text());
const fileOf = (obj) => new File([typeof obj === 'string' ? obj : JSON.stringify(obj)], 'b.json', { type: 'application/json' });

const ALT = {
  projectName: 'Bio', goalType: 'exam',
  blocks: [{ id: 1, title: 'Zelle', status: 'completed', confidence: 'sicher' }, { id: 2, title: 'ATP', status: 'not-started' }],
  flashcards: [{ id: 'alt', concept: 'Membran', difficulty: 4.93, easeFactor: 2.1, interval: 6, repetitions: 3 }, { id: 'neu', concept: 'ATP', difficulty: 'leicht', fsrs: { reps: 2, state: 2 } }],
  sessionsTotal: 1,
};

/** Eingespielt ist genau der Stand aus der Datei, dazu nur die Zeit des Einspielens (deletions.js). */
const importedProject = () => {
  const { restoredAt, ...project } = JSON.parse(ls.getItem('lumo_project'));
  assert.ok(Math.abs(Date.now() - restoredAt) < 60_000, 'Zeit des Einspielens');
  return project;
};

const loadExport = () => import('../src/utils/projectExport.js');
const loadStorage = () => import('../src/utils/storage.js');

describe('CE-01 v1-Export', () => {
  it('Form und Reihenfolge der Schlüssel; Projekt unverändert; Streak aus localStorage', async () => {
    const { exportProject } = await loadExport();
    ls.setItem('lumo_project', JSON.stringify(ALT));
    ls.setItem('lumo_streak', JSON.stringify({ days: 4, lastDate: 'Mon Dec 01 2026' }));
    assert.equal(exportProject(), true);
    const data = await lastBlobJson();
    assert.deepEqual(Object.keys(data), ['version', 'exportedAt', 'project', 'streak', 'notes']);
    assert.equal(data.version, '1.0');
    assert.deepEqual(data.project, ALT);
    assert.deepEqual(data.streak, { days: 4, lastDate: 'Mon Dec 01 2026' });
  });

  it('Notizen: Schlüssel mit Präfix lumo_note_ und das ältere „lumo_notes" (fehlte vorher, Punkt 4 der Bekannten Fehler), sonst nichts', async () => {
    const { exportProject } = await loadExport();
    ls.setItem('lumo_project', JSON.stringify(ALT));
    ls.setItem('lumo_note_1_Zelle', 'Meine Notiz');
    ls.setItem('lumo_notes', JSON.stringify({ a: 'b' }));
    ls.setItem('lumo_cookie_consent', 'accepted');
    exportProject();
    const data = await lastBlobJson();
    assert.deepEqual(data.notes, { lumo_note_1_Zelle: 'Meine Notiz', lumo_notes: '{"a":"b"}' });
  });

  it('kein Projekt gespeichert → Datei mit project: null (Export meldet trotzdem true)', async () => {
    const { exportProject } = await loadExport();
    assert.equal(exportProject(), true);
    assert.equal((await lastBlobJson()).project, null);
  });

  it('kaputtes JSON in lumo_project → exportProject gibt false zurück, es wird keine Datei erzeugt', async () => {
    const { exportProject } = await loadExport();
    ls.setItem('lumo_project', '{kaputt');
    assert.equal(exportProject(), false);
    assert.equal(blobs.length, 0);
  });

  it('kaputter Streak: nichts Schlimmes, Projekt wird trotzdem gesichert, streak: null', async () => {
    const { exportProject } = await loadExport();
    ls.setItem('lumo_project', JSON.stringify(ALT));
    ls.setItem('lumo_streak', 'kein json');
    assert.equal(exportProject(), true);
    const data = await lastBlobJson();
    assert.equal(data.streak, null);
    assert.deepEqual(data.project, ALT);
  });

  it('downloadBackup mit Stand aus dem Arbeitsspeicher, localStorage gesperrt (wirft beim Lesen)', async () => {
    const { downloadBackup } = await loadExport();
    globalThis.localStorage = { getItem() { throw new Error('gesperrt'); }, key() { throw new Error('gesperrt'); }, get length() { throw new Error('gesperrt'); } };
    assert.equal(downloadBackup(ALT), true);
    const data = await lastBlobJson();
    assert.deepEqual(data.project, ALT);
    assert.deepEqual(data.notes, {});
    assert.equal(data.streak, null);
  });
});

describe('CE-02 v1-Import', () => {
  it('Rundlauf: Projekt, Streak, Notizen kommen zurück; Markierung „neuester Stand" wird gesetzt', async () => {
    const { exportProject, importProject } = await loadExport();
    ls.setItem('lumo_project', JSON.stringify(ALT));
    ls.setItem('lumo_streak', JSON.stringify({ days: 2, lastDate: 'x' }));
    ls.setItem('lumo_note_1_Zelle', 'N');
    exportProject();
    const text = await blobs.at(-1).text();
    ls.store.clear();
    assert.equal(await importProject(fileOf(text)), true);
    assert.deepEqual(importedProject(), ALT);
    assert.deepEqual(JSON.parse(ls.getItem('lumo_streak')), { days: 2, lastDate: 'x' });
    assert.equal(ls.getItem('lumo_note_1_Zelle'), 'N');
    assert.match(ls.getItem('lumo_import_pending'), /^\d+$/);
  });

  it('ohne version oder ohne project → „Ungültige Backup-Datei."; nichts wird geschrieben', async () => {
    const { importProject } = await loadExport();
    ls.setItem('lumo_project', 'ORIGINAL');
    await assert.rejects(importProject(fileOf({ project: ALT })), /Ungültige Backup-Datei\./);
    await assert.rejects(importProject(fileOf({ version: '1.0' })), /Ungültige Backup-Datei\./);
    await assert.rejects(importProject(fileOf({ version: '1.0', project: null })), /Ungültige Backup-Datei\./);
    assert.equal(ls.getItem('lumo_project'), 'ORIGINAL');
    assert.equal(ls.getItem('lumo_import_pending'), null);
  });

  it('kein JSON → „Datei konnte nicht gelesen werden."; Datei mit null → „Ungültige Backup-Datei." (Teil 5)', async () => {
    const { importProject } = await loadExport();
    await assert.rejects(importProject(fileOf('das ist kein json')), /Datei konnte nicht gelesen werden\./);
    await assert.rejects(importProject(fileOf('null')), /Ungültige Backup-Datei\./);
  });

  it('Teil 5: Das Projekt wird auf Form geprüft – {}, Text oder Zahl ersetzen den gespeicherten Stand nicht mehr', async () => {
    const { importProject } = await loadExport();
    ls.setItem('lumo_project', JSON.stringify(ALT));
    await assert.rejects(importProject(fileOf({ version: '1.0', project: {} })), /Ungültige Backup-Datei\./);
    await assert.rejects(importProject(fileOf({ version: 'x', project: 'irgendwas' })), /Ungültige Backup-Datei\./);
    assert.deepEqual(JSON.parse(ls.getItem('lumo_project')), ALT);
    assert.equal(ls.getItem('lumo_import_pending'), null);
  });

  it('Teil 5: „notes" schreibt nur lumo_note_… – lumo_cookie_consent und lumo_project bleiben unberührt', async () => {
    const { importProject } = await loadExport();
    await importProject(fileOf({ version: '1.0', project: ALT, notes: { lumo_cookie_consent: 'accepted', lumo_project: 'ÜBERSCHRIEBEN', lumo_note_1_Zelle: 'N' } }));
    assert.equal(ls.getItem('lumo_cookie_consent'), null);
    assert.deepEqual(importedProject(), ALT);
    assert.equal(ls.getItem('lumo_note_1_Zelle'), 'N');
  });

  it('Streak aus der Datei überschreibt den vorhandenen, auch wenn er kleiner ist (kein Zusammenführen)', async () => {
    const { importProject } = await loadExport();
    ls.setItem('lumo_streak', JSON.stringify({ days: 30, lastDate: 'heute' }));
    await importProject(fileOf({ version: '1.0', project: ALT, streak: { days: 1, lastDate: 'alt' } }));
    assert.equal(JSON.parse(ls.getItem('lumo_streak')).days, 1);
  });

  it('Datei ohne streak/notes lässt vorhandene lokale Werte in Ruhe', async () => {
    const { importProject } = await loadExport();
    ls.setItem('lumo_streak', JSON.stringify({ days: 30, lastDate: 'heute' }));
    ls.setItem('lumo_note_x', 'bleibt');
    await importProject(fileOf({ version: '1.0', project: ALT }));
    assert.equal(JSON.parse(ls.getItem('lumo_streak')).days, 30);
    assert.equal(ls.getItem('lumo_note_x'), 'bleibt');
  });

  it('localStorage voll: Import schlägt ruhig fehl, Fehlermeldung ist die allgemeine', async () => {
    const { importProject } = await loadExport();
    globalThis.localStorage = memoryStorage({ failWrites: true });
    await assert.rejects(importProject(fileOf({ version: '1.0', project: ALT })), /Datei konnte nicht gelesen werden\./);
  });

  it('Altstand mit numerischem difficulty und SM-2-Feldern bleibt beim Import unverändert', async () => {
    const { importProject } = await loadExport();
    await importProject(fileOf({ version: '1.0', project: ALT }));
    assert.deepEqual(JSON.parse(ls.getItem('lumo_project')).flashcards, ALT.flashcards);
  });
});

describe('CE-03 zwei Formate', () => {
  it('Backup aus der Speicher-Warnung (v2) wird seit Teil 5 von „Backup importieren" in den Einstellungen angenommen', async () => {
    const { exportAllData } = await loadStorage();
    const { importProject } = await loadExport();
    ls.setItem('lumo_project', JSON.stringify(ALT));
    await exportAllData();
    const v2 = await lastBlobJson();
    assert.equal(v2._lumoExport, true);
    assert.equal('version' in v2, false);
    assert.equal(await importProject(fileOf(v2)), true);
    assert.deepEqual(importedProject(), ALT);
  });

  it('Backup aus den Einstellungen (v1) wird von importFromFile (v2) abgelehnt; importFromFile hat in der App keinen Aufrufer', async () => {
    const { exportProject } = await loadExport();
    const { importFromFile } = await loadStorage();
    ls.setItem('lumo_project', JSON.stringify(ALT));
    exportProject();
    const v1 = await lastBlobJson();
    await assert.rejects(importFromFile(fileOf(v1)), /Keine gültige Lumo-Backup-Datei\./);
  });
});

describe('CE-04 v2-Export/-Import ohne IndexedDB', () => {
  it('Export nimmt localStorage, wenn IndexedDB fehlt; Form und Streak', async () => {
    const { exportAllData } = await loadStorage();
    ls.setItem('lumo_project', JSON.stringify(ALT));
    ls.setItem('lumo_streak', JSON.stringify({ days: 2, lastDate: 'x' }));
    await exportAllData();
    const data = await lastBlobJson();
    assert.deepEqual(Object.keys(data), ['_lumoExport', '_version', '_exportedAt', '_appVersion', 'projectData', 'streak']);
    assert.equal(data._version, 2);
    assert.deepEqual(data.projectData, ALT);
    assert.deepEqual(data.streak, { days: 2, lastDate: 'x' });
  });

  it('Export ohne Daten → Fehler „Keine Daten zum Exportieren gefunden."; kaputter Inhalt ebenso', async () => {
    const { exportAllData } = await loadStorage();
    await assert.rejects(exportAllData(), /Keine Daten zum Exportieren gefunden\./);
    ls.setItem('lumo_project', '{kaputt');
    await assert.rejects(exportAllData(), /Keine Daten zum Exportieren gefunden\./);
    assert.equal(blobs.length, 0);
  });

  it('v2-Export enthält die Notizen wie v1 (fehlten vorher: BEFUND, klein)', async () => {
    const { exportAllData } = await loadStorage();
    ls.setItem('lumo_project', JSON.stringify(ALT));
    ls.setItem('lumo_note_1_Zelle', 'Meine Notiz');
    await exportAllData();
    const data = await lastBlobJson();
    assert.deepEqual(data.notes, { lumo_note_1_Zelle: 'Meine Notiz' });
  });

  it('importFromFile: Prüfungen und Ergebnis; schreibt Projekt in localStorage, setzt NICHT die Markierung „neuester Stand"', async () => {
    const { importFromFile } = await loadStorage();
    await assert.rejects(importFromFile(fileOf({ projectData: ALT })), /Keine gültige Lumo-Backup-Datei\./);
    await assert.rejects(importFromFile(fileOf({ _lumoExport: true })), /Backup enthält keine Projektdaten\./);
    await assert.rejects(importFromFile(fileOf('kein json')), /Backup-Datei konnte nicht gelesen werden/);
    const data = await importFromFile(fileOf({ _lumoExport: true, projectData: ALT, streak: { days: 3, lastDate: 'x' } }));
    assert.deepEqual(data, ALT);
    assert.deepEqual(JSON.parse(ls.getItem('lumo_project')), ALT);
    assert.equal(JSON.parse(ls.getItem('lumo_streak')).days, 3);
    assert.equal(ls.getItem('lumo_import_pending'), null, 'BEFUND (klein): ohne Markierung könnte der Start den Import durch Server-/IDB-Stand überschreiben – im UI wird die Funktion aber nicht genutzt');
  });

  it('saveProjectAsync ohne IndexedDB: localStorage wird trotzdem beschrieben, Rückgabe false', async () => {
    const { saveProjectAsync } = await loadStorage();
    assert.equal(await saveProjectAsync(ALT), false);
    assert.deepEqual(JSON.parse(ls.getItem('lumo_project')), ALT);
  });
});

describe('CE-05 Fortschrittsbericht (Text)', () => {
  const run = async (project, streak) => {
    const { exportProgressReport } = await loadExport();
    if (project) ls.setItem('lumo_project', JSON.stringify(project));
    if (streak) ls.setItem('lumo_streak', JSON.stringify(streak));
    const res = exportProgressReport();
    const text = blobs.length ? await blobs.at(-1).text() : null;
    return { res, text };
  };

  it('kein Projekt → { success: false, reason }, keine Datei', async () => {
    const { res, text } = await run(null);
    assert.deepEqual(res, { success: false, reason: 'Kein Lernprojekt gefunden.' });
    assert.equal(text, null);
  });

  it('erledigte Blöcke (status "completed") zählen (früher: „0 von 2", 0 %)', async () => {
    const { res, text } = await run({ topic: 'Bio', goalType: 'exam', blocks: ALT.blocks });
    const done = ALT.blocks.filter((x) => x.status === 'completed').length;
    assert.ok(done > 0, 'Voraussetzung: das Beispiel hat einen erledigten Block');
    assert.equal(res.success, true);
    assert.match(text, new RegExp(`${done} von 2 Blöcken abgeschlossen`));
    assert.match(text, /Prüfung bestehen/);
  });

  it('„Thema" kommt aus projectName (früher: immer „Mein Thema")', async () => {
    const { text } = await run({ projectName: 'Biologie', blocks: [] });
    assert.match(text, /Thema:   Biologie/);
  });

  it('alte Felder (completed / completionCount) zählen weiter', async () => {
    const { text } = await run({ topic: 'X', blocks: [{ title: 'A', completed: true }, { title: 'B', completionCount: 2 }, { title: 'C' }] });
    assert.match(text, /2 von 3 Blöcken abgeschlossen/);
    assert.match(text, /✓  A/);
    assert.match(text, /○  C/);
    assert.match(text, /67%/);
  });

  it('Streak von 1 Tag: Zeile „1 Tag am Stück"', async () => {
    assert.match((await run({ topic: 'X', blocks: [] }, { days: 1 })).text, /1 Tag am Stück/);
  });

  it('altes Ziel „essay" → „Hausarbeit schreiben"', async () => {
    assert.match((await run({ goalType: 'essay', blocks: [] })).text, /Hausarbeit schreiben/);
  });
});

describe('CE-06 Laden mit Altdaten', () => {
  it('loadProjectSync: leer oder kaputt → null, Projekte und Altdaten kommen zurück', async () => {
    const { loadProjectSync } = await loadStorage();
    assert.equal(loadProjectSync(), null);
    ls.setItem('lumo_project', JSON.stringify({ blocks: [] }));
    assert.equal(loadProjectSync(), null);
    ls.setItem('lumo_project', '{kaputt');
    assert.equal(loadProjectSync(), null);
    ls.setItem('lumo_project', 'null');
    assert.equal(loadProjectSync(), null);
    ls.setItem('lumo_project', JSON.stringify({ projects: [{ id: 'p' }] }));
    assert.deepEqual(loadProjectSync(), { projects: [{ id: 'p' }] });
    ls.setItem('lumo_project', JSON.stringify(ALT));
    assert.deepEqual(loadProjectSync(), ALT);
  });

  it('Ein Stand mit nur Karteikarten (keine Blöcke, keine Projekte) wird geladen (vorher BEFUND: galt als leer)', async () => {
    const { loadProjectSync } = await loadStorage();
    const onlyCards = { flashcards: ALT.flashcards, sessionsTotal: 9 };
    ls.setItem('lumo_project', JSON.stringify(onlyCards));
    assert.deepEqual(loadProjectSync(), onlyCards);
  });

  it('loadProjectAsync ohne IndexedDB: nichts zu übernehmen, mit localStorage hat die Seite schon angefangen (tests/load-path.test.js LP-13)', async () => {
    const { loadProjectAsync } = await loadStorage();
    ls.setItem('lumo_project', JSON.stringify(ALT));
    assert.equal(await loadProjectAsync(), null);
    assert.deepEqual(JSON.parse(ls.getItem('lumo_project')), ALT);
    ls.setItem('lumo_project', JSON.stringify({ blocks: [] }));
    assert.equal(await loadProjectAsync(), null);
  });

  it('saveProjectSync/Async: lokal voll → false', async () => {
    const { saveProjectSync } = await loadStorage();
    globalThis.localStorage = memoryStorage({ failWrites: true });
    assert.equal(saveProjectSync(ALT), false);
  });
});
