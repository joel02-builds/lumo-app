/**
 * Datenfehler (Teil 5): Backup-Import, Serverdaten löschen, leere Blockeinträge, Verweigerung
 *
 *   DE-01  Backup v1 und v2 (echte Fixtures, mit dem Export-Code der App erzeugt) werden importiert
 *   DE-02  Form wird geprüft, bevor etwas geschrieben wird; neuere Formate ruhig abgelehnt
 *   DE-03  Notizen: nur lumo_note_…, keine fremden Schlüssel (Einwilligung, Projekt)
 *   DE-04  Leere Einträge (null) in Blöcken/Projekten/Karten: Import bereinigt, nichts stürzt ab
 *   DE-05  „Serverdaten gelöscht“ nur bei Bestätigung des Servers, sonst ruhiger Fehler mit „Nochmal versuchen“
 *   DE-06  RENDER-PERSISTENCE nennt die Freigrenze 60
 *   DE-07  Verweigerte KI-Antwort: ruhiges 422 statt 500 (generate-cards, analyze)
 */
import { describe, it, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { countProgress } from '../src/utils/progress.js';
import { getRecommendedBlock } from '../src/utils/blockProgress.js';
import { parseBackup, BACKUP_INVALID_ERROR, BACKUP_NEWER_ERROR } from '../src/utils/backupFormat.js';
import { fetchAnalysis } from './helpers/fetchAnalysis.js';

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const fixture = (name) => JSON.parse(read('tests/fixtures/' + name));

// ── Browser-Teile wie in char-export-import.test.js ───────────────────────────
function memoryStorage() {
  const store = new Map();
  return {
    store,
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: (k) => store.delete(k),
    key: (i) => [...store.keys()][i] ?? null,
    get length() { return store.size; },
  };
}
let ls; let saved;
beforeEach(() => {
  ls = memoryStorage();
  saved = { localStorage: globalThis.localStorage, FileReader: globalThis.FileReader };
  globalThis.localStorage = ls;
  globalThis.FileReader = class {
    readAsText(f) { f.text().then((t) => this.onload({ target: { result: t } })).catch(() => this.onerror?.()); }
  };
});
afterEach(() => { unblockStorageWrites(); Object.assign(globalThis, saved); }); // nach einem Import lädt die App neu
const fileOf = (obj) => new File([typeof obj === 'string' ? obj : JSON.stringify(obj)], 'b.json', { type: 'application/json' });
const { importProject } = await import('../src/utils/projectExport.js');
const { unblockStorageWrites } = await import('../src/utils/storage.js');
/** Eingespielt ist genau der Stand aus der Datei, dazu nur die Zeit des Einspielens (deletions.js). */
const importedProject = () => {
  const { restoredAt, ...project } = JSON.parse(ls.getItem('lumo_project'));
  assert.ok(Math.abs(Date.now() - restoredAt) < 60_000, 'Zeit des Einspielens');
  return project;
};

describe('Backup-Import', () => {
  it('DE-01 v1 und v2 (echte Fixtures) werden vollständig importiert', async () => {
    const v1 = fixture('backup-v1.json');
    const v2 = fixture('backup-v2.json');
    assert.equal(v1.version, '1.0');
    assert.equal(v2._lumoExport, true);
    assert.equal(v2._version, 2);

    assert.equal(await importProject(fileOf(v1)), true);
    assert.deepEqual(importedProject(), v1.project, 'Stand unverändert (auch Karten mit alter Zahl in difficulty)');
    assert.deepEqual(JSON.parse(ls.getItem('lumo_streak')), v1.streak);
    assert.equal(ls.getItem('lumo_note_1_Zellmembran'), 'Merke: selektiv permeabel.');
    assert.equal(ls.getItem('lumo_note_3_Mitochondrien'), 'ATP-Synthese – nochmal ansehen.');
    assert.match(ls.getItem('lumo_import_pending'), /^\d+$/);

    ls.store.clear();
    assert.equal(await importProject(fileOf(v2)), true);
    assert.deepEqual(importedProject(), v2.projectData);
    assert.deepEqual(JSON.parse(ls.getItem('lumo_streak')), v2.streak);
    assert.match(ls.getItem('lumo_import_pending'), /^\d+$/, 'v2 setzt wie v1 die Markierung „neuester Stand“');
    // beide Dateien stammen vom selben Stand: dasselbe Projekt kommt heraus
    assert.deepEqual(v1.project, v2.projectData);
    // FSRS-Daten der Karten bleiben unverändert
    assert.deepEqual(JSON.parse(ls.getItem('lumo_project')).flashcards[0].fsrs, v2.projectData.flashcards[0].fsrs);
  });

  it('DE-02 Form wird geprüft, bevor etwas geschrieben wird', async () => {
    const v1 = fixture('backup-v1.json');
    ls.setItem('lumo_project', 'ORIGINAL');
    const bad = [
      ['kein Objekt', 'null'], ['Liste', '[]'], ['Zahl', '5'], ['ohne Format', { project: v1.project }],
      ['project leer', { version: '1.0', project: {} }],
      ['project Text', { version: '1.0', project: 'irgendwas' }],
      ['project Liste', { version: '1.0', project: [] }],
      ['blocks kein Array', { version: '1.0', project: { blocks: 'x' } }],
      ['flashcards kein Array', { version: '1.0', project: { blocks: [], flashcards: {} } }],
      ['v2 ohne Daten', { _lumoExport: true, _version: 2 }],
      ['v2 projectData leer', { _lumoExport: true, _version: 2, projectData: {} }],
    ];
    for (const [name, data] of bad) {
      await assert.rejects(importProject(fileOf(data)), new RegExp(BACKUP_INVALID_ERROR.replace('.', '\\.')), name);
    }
    await assert.rejects(importProject(fileOf('das ist kein json')), /Datei konnte nicht gelesen werden\./);
    assert.equal(ls.getItem('lumo_project'), 'ORIGINAL', 'nichts wurde überschrieben');
    assert.equal(ls.getItem('lumo_import_pending'), null);
    // neuere Formate
    await assert.rejects(importProject(fileOf({ ...v1, version: '2.0' })), (e) => e.message === BACKUP_NEWER_ERROR);
    await assert.rejects(importProject(fileOf({ _lumoExport: true, _version: 3, projectData: v1.project })), (e) => e.message === BACKUP_NEWER_ERROR);
    assert.equal(ls.getItem('lumo_project'), 'ORIGINAL');
    // leerer, aber echter Stand (frischer Nutzer) ist gültig
    assert.equal(await importProject(fileOf({ version: '1.0', project: { blocks: [] } })), true);
  });

  it('DE-03 Notizen: nur lumo_note_…', async () => {
    const v1 = fixture('backup-v1.json');
    await importProject(fileOf({
      ...v1,
      notes: { lumo_cookie_consent: 'accepted', lumo_project: 'ÜBERSCHRIEBEN', lumo_streak: '{}', lumo_note_9_ok: 'bleibt', lumo_note_x: 5, '__proto__': 'x', 'lumo_notes': 'alt' },
    }));
    assert.equal(ls.getItem('lumo_cookie_consent'), null, 'Einwilligung kommt nie aus einer Datei');
    assert.deepEqual(importedProject(), v1.project, 'notes überschreibt das Projekt nicht');
    assert.deepEqual(JSON.parse(ls.getItem('lumo_streak')), v1.streak);
    assert.equal(ls.getItem('lumo_note_9_ok'), 'bleibt');
    assert.equal(ls.getItem('lumo_note_x'), null, 'Wert ist kein Text');
    assert.equal(ls.getItem('lumo_notes'), null);
    const parsed = parseBackup({ ...v1, notes: { lumo_note_a: 'x'.repeat(200_001), lumo_note_b: 'ok' } });
    assert.deepEqual(Object.keys(parsed.notes), ['lumo_note_b']);
    assert.equal(parsed.skippedNotes, 1);
  });

  it('DE-04 leere Einträge werden beim Import entfernt, sonst bleibt alles unverändert', () => {
    const v1 = fixture('backup-v1.json');
    const dirty = structuredClone(v1);
    dirty.project.blocks.splice(1, 0, null);
    dirty.project.flashcards.push(null, 'text');
    dirty.project.projects[0].blocks.push(null);
    dirty.project.projects.push(null);
    const { project } = parseBackup(dirty);
    assert.deepEqual(project, v1.project, 'nach dem Entfernen der leeren Einträge identisch mit dem sauberen Stand');
    // sauberer Stand bleibt wertgleich
    assert.deepEqual(parseBackup(v1).project, v1.project);
  });
});

describe('Leere Blockeinträge', () => {
  it('DE-04b countProgress, getRecommendedBlock und der Abgleich stürzen nicht ab', async () => {
    const dirty = {
      blocks: [null, { id: 1, status: 'completed', confidence: 'sicher' }, undefined, { id: 2, status: 'not-started' }],
      projects: [null, { blocks: [null, { status: 'completed' }] }, { id: 'x' }],
      blocksAnalyzedTotal: 2, sessionsTotal: 1, flashcards: [null, { fsrs: { reps: 2 } }],
    };
    // 1 abgeschlossener Block (10) + 1 sicher (5) + Projekt: 1 abgeschlossen (10) + 2×3 + 1×2 + 2 Wiederholungen
    assert.equal(countProgress(dirty), 10 + 5 + 10 + 6 + 2 + 2);
    assert.equal(countProgress({ blocks: [null], projects: [null] }), 0);
    // gleicher Wert wie der saubere Stand (leere Einträge zählen einfach nicht)
    const clean = { ...dirty, blocks: dirty.blocks.filter(Boolean), projects: [{ blocks: [{ status: 'completed' }] }], flashcards: [{ fsrs: { reps: 2 } }] };
    assert.equal(countProgress(dirty), countProgress(clean));

    assert.deepEqual(getRecommendedBlock([null, { id: 2, status: 'not-started' }], [1, 2]), { id: 2, status: 'not-started' });
    assert.deepEqual(getRecommendedBlock([undefined, { id: 5, status: 'in-progress' }], [5]), { id: 5, status: 'in-progress' });
    assert.equal(getRecommendedBlock(null, null), undefined);
    assert.equal(getRecommendedBlock([null, null], [1]), undefined);
    assert.equal(getRecommendedBlock([{ id: 1, status: 'completed' }], undefined), undefined);

    // mergeStates liegt in serverSync.js (nutzt import.meta.env) → in einer Kopie laden wie in den Char-Tests
    const src = read('src/utils/serverSync.js').replace("import.meta.env.VITE_API_URL || ''", "''").replace("from './progress.js'", `from '${new URL('../src/utils/progress.js', import.meta.url).href}'`).replace("from './stateMerge.js'", `from '${new URL('../src/utils/stateMerge.js', import.meta.url).href}'`);
    const { mergeStates } = await import('data:text/javascript;base64,' + Buffer.from(src).toString('base64'));
    const local = { blocks: [null, { status: 'completed' }], projects: [null] };
    const server = { blocks: [{ status: 'completed' }, { status: 'completed' }, null], projects: [{ blocks: [null] }] };
    assert.equal(mergeStates(local, server), server, 'Server hat mehr Fortschritt');
    assert.equal(mergeStates(server, local).blocks.length, 3, 'lokaler Stand gewinnt unverändert, kein Absturz');
  });
});

describe('Serverdaten löschen', () => {
  it('DE-05 nur bei Bestätigung „gelöscht“; sonst ruhiger Fehler mit „Nochmal versuchen“', () => {
    const src = read('src/screens/SettingsScreen.jsx');
    const fn = src.slice(src.indexOf('async function handleDeleteServerData'), src.indexOf('const SETTINGS_ITEMS'));
    assert.match(fn, /deleted = result\?\.ok === true;/, 'Server muss { ok: true } melden');
    // „gelöscht“ und das Zurücksetzen der Einwilligung stehen nur im Erfolgszweig
    const success = fn.slice(fn.indexOf('if (deleted) {'), fn.indexOf('} else {'));
    assert.match(success, /removeItem\('lumo_cookie_consent'\)/);
    assert.match(success, /Serverdaten gelöscht\./);
    const failure = fn.slice(fn.indexOf('} else {'));
    assert.doesNotMatch(failure, /lumo_cookie_consent|Serverdaten gelöscht\./);
    assert.match(failure, /konnten gerade nicht gelöscht werden\. Es wurde nichts verändert\. Versuch es gleich nochmal\./);
    assert.match(failure, /setDeleteServerFailed\(true\)/);
    assert.match(src, /deleteServerFailed \? 'Nochmal versuchen' : 'Ja, löschen'/);
    assert.doesNotMatch(failure, /Fehler|fehlgeschlagen|!/, 'ruhig, ohne Ausrufezeichen');
  });

  it('DE-05b was deleteServerState liefert: Erfolg { ok: true }, alles andere ist kein Erfolg', async () => {
    const src = read('src/utils/serverSync.js').replace("import.meta.env.VITE_API_URL || ''", "''").replace("from './progress.js'", `from '${new URL('../src/utils/progress.js', import.meta.url).href}'`).replace("from './stateMerge.js'", `from '${new URL('../src/utils/stateMerge.js', import.meta.url).href}'`);
    const { deleteServerState } = await import('data:text/javascript;base64,' + Buffer.from(src).toString('base64') + '#' + Date.now());
    const real = globalThis.fetch;
    const answer = (status, body) => async () => new Response(body === undefined ? null : JSON.stringify(body), { status });
    try {
      const ok = (r) => r?.ok === true;
      globalThis.fetch = answer(200, { ok: true }); assert.equal(ok(await deleteServerState()), true);
      globalThis.fetch = answer(200, { ok: false }); assert.equal(ok(await deleteServerState()), false, 'Server meldet Fehler in der Datenbank');
      globalThis.fetch = answer(500, { error: 'x' }); assert.equal(ok(await deleteServerState()), false);
      globalThis.fetch = answer(204); assert.equal(ok(await deleteServerState()), false);
      globalThis.fetch = async () => { throw new TypeError('offline'); }; assert.equal(ok(await deleteServerState()), false);
    } finally { globalThis.fetch = real; }
  });
});

it('DE-06 RENDER-PERSISTENCE nennt 60 Blöcke, nicht 20', () => {
  const doc = read('docs/RENDER-PERSISTENCE.md');
  assert.match(doc, /Limit von 60 Blöcken/);
  assert.doesNotMatch(doc, /Limit von 20 Blöcken/);
});

// ── Verweigerte KI-Antwort ────────────────────────────────────────────────────
describe('Verweigerung', () => {
  let server; let port; const mock = { next: null };
  before(async () => {
    process.env.ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY || 'test-key-de-x001';
    const mod = await import('../server/index.js');
    mod.__setClientForTesting({
      messages: { stream() { return { async finalMessage() { return mock.next; } }; } },
    });
    server = await new Promise((r) => { const s = mod.app.listen(0, '127.0.0.1', () => r(s)); });
    port = server.address().port;
  });
  after(() => new Promise((r) => server?.close(r)));

  const post = (path, body) => fetchAnalysis(`http://127.0.0.1:${port}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, json: await r.json() }));
  const REFUSAL = { stop_reason: 'refusal', usage: { input_tokens: 800, output_tokens: 0 }, content: [] };

  it('DE-07 generate-cards und analyze: 422 mit ruhigem Text, kein 500', async () => {
    mock.next = REFUSAL;
    const cards = await post('/api/generate-cards', { blockTitle: 'Zelle', blockContent: 'Die Zelle ist wichtig.', difficulty: 'mittel', mood: 'good' });
    assert.equal(cards.status, 422);
    const ana = await post('/api/analyze', { topic: 'Biologie', materialText: 'Die Zelle ist wichtig.' });
    assert.equal(ana.status, 422);
    for (const r of [cards, ana]) {
      assert.equal(r.json.error, 'Mit diesem Text kann ich gerade nicht arbeiten. Versuch einen anderen Abschnitt oder formuliere ihn in eigenen Worten.');
      assert.doesNotMatch(r.json.error, /!|verboten|Verstoß|unzulässig/);
    }
  });

  it('DE-07b andere leere Antworten bleiben, was sie waren (500, allgemeine Meldung)', async () => {
    mock.next = { stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 0 }, content: [] };
    const r = await post('/api/analyze', { topic: 'Biologie', materialText: 'Die Zelle ist wichtig.' });
    assert.equal(r.status, 500);
    assert.match(r.json.error, /kleines Problem/);
  });
});
