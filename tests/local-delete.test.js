/**
 * Daten auf diesem Gerät löschen (Teil D)
 *
 *   LD-01  IndexedDB: ok / keine IDB / Fehler / blockiert (Zeitgrenze)
 *   LD-02  localStorage: alle lumo_*-Schlüssel (beide Notiz-Schemata, Streak, Zustimmung, Merker), fremde Schlüssel bleiben
 *   LD-03  Erfolg: alles weg, Schreiben bleibt gesperrt (Neustart folgt), sessionStorage leer
 *   LD-04  IDB blockiert: NICHTS weiter gelöscht (kein halber Zustand), Schreiben wieder frei
 *   LD-05  Schlüssel lässt sich nicht löschen: Hinweis mit Namen, Schreiben wieder frei, Rest ist weg
 *   LD-06  Während des Löschens schreibt die App nichts (saveProjectSync/Async), danach wieder normal
 *   LD-07  Andere Tabs: start → Schreiben aus, done → neu laden, failed → Schreiben wieder an
 *   LD-08  Oberfläche: zweistufig, Backup-Angebot vorher, Server-Option nur mit Zustimmung, scheitert der Server → lokal nichts gelöscht
 *   LD-09  Verdrahtung: Einstellungen, App-Schreibsperre, IDB schließt bei versionchange, Datenschutztext
 */
import { it, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { deleteIndexedDb, clearPrefixedKeys, deleteLocalData, listenForLocalDelete, serverDeleteConfirmed } from '../src/utils/localDataDelete.js';
import { areStorageWritesBlocked, unblockStorageWrites, saveProjectSync, saveProjectAsync } from '../src/utils/storage.js';

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
after(() => unblockStorageWrites());

function mem(initial = {}, { failOn = [] } = {}) {
  const m = new Map(Object.entries(initial));
  return {
    m,
    get length() { return m.size; },
    key: (i) => [...m.keys()][i] ?? null,
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem(k) { if (failOn.includes(k)) throw new DOMException('gesperrt', 'SecurityError'); m.delete(k); },
    clear: () => m.clear(),
  };
}
const fakeIdb = (mode) => ({
  calls: [],
  deleteDatabase(name) {
    this.calls.push(name);
    const req = {};
    setTimeout(() => {
      if (mode === 'ok') req.onsuccess?.();
      else if (mode === 'error') req.onerror?.();
      else req.onblocked?.(); // blockiert: kein Ende
    }, 5);
    return req;
  },
});
const FILLED = () => ({
  lumo_project: '{}', lumo_note_1_Zelle: 'n', lumo_notes: '{"1":"x"}', lumo_streak: '{}', lumo_cookie_consent: 'accepted',
  lumo_onboarding_done: '1', lumo_project_rev: 'r', lumo_import_pending: '1', lumo_persist_asked_at: '1', fremd_schluessel: 'bleibt',
});

it('LD-01 IndexedDB', async () => {
  assert.equal(await deleteIndexedDb(fakeIdb('ok'), 'lumo_db', 500), 'ok');
  assert.equal(await deleteIndexedDb(fakeIdb('error'), 'lumo_db', 500), 'error');
  assert.equal(await deleteIndexedDb(fakeIdb('blocked'), 'lumo_db', 60), 'blocked');
  assert.equal(await deleteIndexedDb(null), 'none');
  const idb = fakeIdb('ok'); await deleteIndexedDb(idb); assert.deepEqual(idb.calls, ['lumo_db']);
  assert.equal(await deleteIndexedDb({ deleteDatabase() { throw new Error('x'); } }, 'lumo_db', 500), 'error');
});

it('LD-02 alle lumo_*-Schlüssel, fremde bleiben', () => {
  const s = mem(FILLED());
  const r = clearPrefixedKeys(s);
  assert.equal(r.failed.length, 0);
  assert.deepEqual([...s.m.keys()], ['fremd_schluessel']);
  assert.equal(r.removed, 9);
});

it('LD-03 Erfolg', async () => {
  const ls = mem(FILLED()); const ss = mem({ lumo_storage_warn_dismissed: '1', anderes: '1' });
  const res = await deleteLocalData({ storage: ls, session: ss, idb: fakeIdb('ok'), timeoutMs: 500 });
  assert.deepEqual(res, { ok: true, failed: [] });
  assert.deepEqual([...ls.m.keys()], ['fremd_schluessel']);
  assert.equal(ss.m.size, 0);
  assert.equal(areStorageWritesBlocked(), true, 'bleibt gesperrt bis zum Neustart');
  unblockStorageWrites();
});

it('LD-04 blockierte IDB: kein halber Zustand', async () => {
  const ls = mem(FILLED());
  const res = await deleteLocalData({ storage: ls, session: mem({ a: 1 }), idb: fakeIdb('blocked'), timeoutMs: 40 });
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'indexeddb-blocked');
  assert.deepEqual(res.failed, ['IndexedDB']);
  assert.equal(ls.m.size, Object.keys(FILLED()).length, 'localStorage unberührt');
  assert.equal(areStorageWritesBlocked(), false);
  const err = await deleteLocalData({ storage: ls, session: mem(), idb: fakeIdb('error'), timeoutMs: 100 });
  assert.equal(err.reason, 'indexeddb-error');
  assert.equal(ls.m.size, Object.keys(FILLED()).length);
});

it('LD-05 ein Schlüssel hängt', async () => {
  const ls = mem(FILLED(), { failOn: ['lumo_streak'] });
  const res = await deleteLocalData({ storage: ls, session: mem(), idb: fakeIdb('ok'), timeoutMs: 100 });
  assert.equal(res.ok, false);
  assert.match(res.failed[0], /localStorage: lumo_streak/);
  assert.deepEqual([...ls.m.keys()].sort(), ['fremd_schluessel', 'lumo_streak']);
  assert.equal(areStorageWritesBlocked(), false, 'Schreiben wieder frei');
});

it('LD-06 beim Löschen wird nichts zurückgeschrieben', async () => {
  const saved = globalThis.localStorage;
  const ls = mem(); globalThis.localStorage = ls;
  try {
    assert.equal(saveProjectSync({ a: 1 }), true); assert.equal(ls.m.has('lumo_project'), true);
    ls.m.clear();
    const { blockStorageWrites } = await import('../src/utils/storage.js');
    blockStorageWrites();
    assert.equal(saveProjectSync({ a: 2 }), true);
    assert.equal(await saveProjectAsync({ a: 2 }), true);
    assert.equal(ls.m.size, 0, 'nichts geschrieben');
    unblockStorageWrites();
    assert.equal(saveProjectSync({ a: 3 }), true); assert.equal(ls.m.has('lumo_project'), true);
  } finally { globalThis.localStorage = saved; unblockStorageWrites(); }
});

it('LD-07 andere Tabs', async () => {
  const events = [];
  const off = listenForLocalDelete({ onStart: () => events.push('start'), onDone: () => events.push('done'), onFailed: () => events.push('failed') });
  await deleteLocalData({ storage: mem(FILLED()), session: mem(), idb: fakeIdb('ok'), timeoutMs: 100 });
  await new Promise((r) => setTimeout(r, 80));
  unblockStorageWrites();
  await deleteLocalData({ storage: mem(FILLED()), session: mem(), idb: fakeIdb('blocked'), timeoutMs: 30 });
  await new Promise((r) => setTimeout(r, 80));
  off();
  assert.deepEqual(events, ['start', 'done', 'start', 'failed']);
});

it('LD-08 Oberfläche', () => {
  const ui = read('src/components/LocalDataDelete.jsx');
  assert.ok(ui.includes('Vorher ein Backup sichern?'));
  assert.ok(ui.includes('Erst Backup sichern'));
  assert.ok(ui.includes('Wirklich alles auf diesem Gerät löschen? Das lässt sich nicht rückgängig machen.'));
  assert.match(ui, /Ja, löschen/);
  assert.match(ui, /\{consent && \(/, 'Server-Option nur mit Zustimmung');
  assert.match(ui, /Auch meine Serverdaten löschen/);
  const run = ui.slice(ui.indexOf('async function run()'), ui.indexOf('if (step === 0)'));
  assert.ok(run.indexOf('deleteServerState()') < run.indexOf('deleteLocalData()'), 'erst Server, dann lokal');
  assert.match(run, /Auf diesem Gerät wurde nichts gelöscht\./);
  assert.match(run, /serverDeleteConfirmed\(await deleteServerState\(\)\)/, 'nur { ok: true } zählt');
  assert.match(ui, /serverFailed \? 'Nochmal versuchen' : 'Ja, löschen'/);
  assert.match(ui, /<Icon name="trash"/, 'Icon statt Emoji');
  assert.doesNotMatch(ui, /🗑|rgba\(196/, 'keine feste Farbe, kein Emoji (Dusk-Modus)');
  assert.doesNotMatch(ui, /--red|#fff\b|color: 'white'|#D4A843/);
  assert.match(ui, /minHeight: '44px'/);
  // zwei Stufen: „Weiter“ führt zu Stufe 2, gelöscht wird nur dort
  assert.match(ui, /onClick=\{\(\) => setStep\(2\)\}/);
  assert.equal((ui.match(/onClick=\{run\}/g) || []).length, 1);
});

it('LD-12 mit Zustimmung ist „Auch meine Serverdaten löschen“ vorausgewählt, mit Grund, und lässt sich abwählen', async () => {
  const { createTester } = await import('./random/run.js'); const tester = await createTester();
  try {
    for (const untick of [false, true]) {
      const { world, u } = await tester.open();
      try {
        await u.run({ op: 'einwilligung', an: true }); await u.run({ op: 'fach', m: 1, n: 1, then: 'ansehen' }); await world.advance(8000);
        assert.equal(tester.server.states().length, 1);
        const s = () => u.front.screen; const tap = async (label, ms = 400) => { s().press(s().find(label).at(-1)); await world.advance(ms); };
        const box = () => s().fields().find((f) => f.type === 'checkbox'); const uncheck = async () => { const b = box(); b.checked = false; s().press(b); await world.advance(100); };
        await tap('Einstellungen öffnen'); await tap(/^Daten auf diesem Gerät löschen/); await tap('Weiter');
        assert.equal(box().checked, true); assert.match(s().text(), /Auch meine Serverdaten löschen.*Sonst kommt alles vom Server zurück, sobald du wieder zustimmst\./);
        if (untick) { await uncheck(); assert.equal(box().checked, false); }
        await tap('Abbrechen'); await tap(/^Daten auf diesem Gerät löschen/); await tap('Weiter'); assert.equal(box().checked, true, 'nach „Abbrechen“ wieder wie am Anfang');
        if (untick) await uncheck();
        await tap('Ja, löschen', 9000);
        assert.equal(world.local()?.blocks?.length ?? 0, 0); assert.equal(tester.server.states().length, untick ? 1 : 0);
        await u.run({ op: 'einwilligung', an: true }); await world.advance(20000);
        assert.equal(JSON.stringify(world.local() ?? {}).includes('M1 Block 1'), untick, 'nach erneuter Zustimmung');
      } finally { world.destroy(); }
    }
  } finally { await tester.stop(); }
});

it('LD-10 Serverantwort: nur { ok: true } bestätigt (null, { ok: false }, 200 ohne ok, Text → nicht)', () => {
  assert.equal(serverDeleteConfirmed({ ok: true }), true);
  for (const bad of [null, undefined, { ok: false }, {}, { ok: 'true' }, { ok: 1 }, 'ok', true, 0]) assert.equal(serverDeleteConfirmed(bad), false);
});

it('LD-11 Tastatur: Fokus folgt der Stufe (nicht auf <body> fallen lassen)', () => {
  const ui = read('src/components/LocalDataDelete.jsx');
  assert.match(ui, /useEffect\(\(\) => \{[\s\S]*?target\.focus\(\)[\s\S]*?\}, \[step\]\);/);
  assert.match(ui, /if \(step === 3 \|\| step === 4\) return;/, 'während des Löschens kein Fokus-Sprung');
  assert.match(ui, /step === 2 \? buttons\[buttons\.length - 1\]/, 'Stufe 2: Fokus auf „Abbrechen“, nie auf „Ja, löschen“');
  assert.equal((ui.match(/ref=\{rootRef\}/g) || []).length, 2, 'Knopf (Stufe 0) und Gruppe (Stufe 1–2)');
});

it('LD-09 Verdrahtung', () => {
  assert.match(read('src/screens/SettingsScreen.jsx'), /<LocalDataDelete \/>/);
  const app = read('src/App.jsx');
  assert.match(app, /useEffect\(\(\) => listenForLocalDelete\(\{ onDone: \(\) => window\.location\.reload\(\) \}\), \[\]\);/);
  const effect = app.slice(app.indexOf('if (areStorageWritesBlocked()) return;'));
  assert.ok(effect.indexOf('areStorageWritesBlocked') < effect.indexOf('buildSnapshot(state)'));
  assert.match(read('src/utils/storage.js'), /db\.onversionchange = \(\) => db\.close\(\);/);
  assert.match(read('src/screens/LegalScreen.jsx'), /Einstellungen → „Daten auf diesem Gerät löschen“/);
});
