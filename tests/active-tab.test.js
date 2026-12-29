/**
 * Nur ein aktiver Tab (src/utils/activeTab.js, Sprint Datensicherheit Teil 4).
 *   AT-01 bis AT-04  der Baustein allein: Jede „Seite“ ist eine eigene Kopie des Moduls, sie teilen sich localStorage.
 *   AT-05 bis AT-13  die echte App in zwei Tabs, echter Server, KI nachgestellt (tests/random/). `zwei-schreiber` meldet
 *                    der nachgestellte Browser bei jedem Schreiben (localStorage, IndexedDB, Server) eines abgelösten Tabs.
 */
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createTester } from './random/run.js';
import { OLD_FORMS } from './random/old-data.js';
import { numberOf, repsOf, TAKE_OVER } from './random/steps.js';

const KEY = 'lumo_active_tab';
const NAMES = ['localStorage', 'window', 'document'];
const real = Object.fromEntries(NAMES.map((n) => [n, Object.getOwnPropertyDescriptor(globalThis, n)]));
const set = (name, value) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });

describe('Baustein', () => {
  let store, mode, reloads, listeners, copy = 0;
  beforeEach(() => {
    store = new Map(); mode = 'ok'; reloads = 0; listeners = [];
    const check = (write) => { if (mode === 'gesperrt' || (write && mode === 'voll')) throw new DOMException('nein', 'QuotaExceededError'); };
    set('localStorage', { getItem: (k) => { check(); return store.get(k) ?? null; }, setItem: (k, v) => { check(true); store.set(k, String(v)); }, removeItem: (k) => { check(); if (mode !== 'klemmt') store.delete(k); } });
    const target = { addEventListener: (type, fn) => listeners.push([type, fn]), removeEventListener: (type, fn) => { listeners = listeners.filter((l) => l[1] !== fn); } };
    set('window', { ...target, location: { reload() { reloads += 1; } } });
    set('document', { ...target, visibilityState: 'visible' });
  });
  after(() => { for (const n of NAMES) if (real[n]) Object.defineProperty(globalThis, n, real[n]); else delete globalThis[n]; });
  /** Eine neu geöffnete Seite. */
  const page = async () => { const m = await import(`../src/utils/activeTab.js?seite=${++copy}`); m.claimTab(); return m; };
  const fire = (type, event = {}) => listeners.filter((l) => l[0] === type).forEach((l) => l[1](event));

  it('AT-01 der zuletzt geöffnete Tab ist aktiv, der ältere bleibt abgelöst, auch wenn der Eintrag verschwindet', async () => {
    const one = await page(); assert.equal(one.isActiveTab(), true);
    const two = await page(); assert.deepEqual([one.isActiveTab(), two.isActiveTab()], [false, true]);
    store.delete(KEY);
    assert.deepEqual([one.isActiveTab(), two.isActiveTab()], [false, true], 'nur „Hier weitermachen“ macht ihn wieder aktiv');
    const three = await page(); assert.deepEqual([one, two, three].map((p) => p.isActiveTab()), [false, false, true]);
  });

  it('AT-02 „Hier weitermachen“: ohne Änderung geht es sofort weiter, sonst wird neu geladen und bis dahin nichts geschrieben', async () => {
    const one = await page(); one.markChanged();
    const two = await page();
    assert.equal(one.isActiveTab(), false);
    one.continueHere();
    assert.deepEqual([one.isActiveTab(), two.isActiveTab(), reloads], [true, false, 0]);
    two.continueHere(); two.markChanged();
    assert.equal(one.isActiveTab(), false);
    one.continueHere();
    assert.deepEqual([one.isActiveTab(), two.isActiveTab(), reloads], [false, true, 1]);
    one.markChanged(); assert.equal(two.isActiveTab(), true, 'ein abgelöster Tab nimmt sich den Eintrag nicht zurück');
  });

  it('AT-03 niemand wird ausgesperrt: gesperrter oder voller Speicher, Eintrag lässt sich nicht ersetzen', async () => {
    mode = 'gesperrt';
    const one = await page(); const two = await page();
    assert.deepEqual([one.isActiveTab(), two.isActiveTab()], [true, true], 'gesperrt: beide wie vorher');
    mode = 'voll'; store.clear();
    const three = await page(); const four = await page();
    assert.deepEqual([three.isActiveTab(), four.isActiveTab(), store.has(KEY)], [true, true, false], 'voll und noch kein Eintrag');
    mode = 'ok'; const five = await page(); assert.equal(three.isActiveTab(), false);
    mode = 'klemmt'; const set2 = localStorage.setItem; localStorage.setItem = () => { throw new Error('nein'); };
    const six = await page();
    assert.equal(six.isActiveTab(), true, 'der fremde Eintrag bleibt stehen und zählt für die neue Seite nicht');
    localStorage.setItem = set2; assert.equal(five.isActiveTab(), true);
    assert.equal(reloads, 0);
  });

  it('AT-03b der Eintrag ist immer gleich lang: Er lässt sich auch in einem vollen Speicher ersetzen', async () => {
    const lengths = new Set();
    for (let i = 0; i < 300; i++) { const p = await page(); lengths.add(store.get(KEY).length); p.markChanged(); lengths.add(store.get(KEY).length); }
    assert.deepEqual([...lengths], [17]);
  });

  it('AT-04 ein eingefrorener Tab ohne storage-Ereignis merkt es beim nächsten Schreiben und beim Zurückkommen', async () => {
    const one = await page(); const seen = []; const stop = one.watchActiveTab((active) => seen.push(active));
    await page(); assert.deepEqual(seen, [true]);
    assert.equal(one.isActiveTab(), false); assert.deepEqual(seen, [true, false], 'das Fragen selbst meldet den Wechsel');
    stop();
    const two = await page(); const again = []; two.watchActiveTab((active) => again.push(active)); await page();
    fire('storage', { key: 'lumo_project' }); assert.deepEqual(again, [true], 'andere Schlüssel sind egal');
    fire('focus'); assert.equal(again.at(-1), false);
    two.continueHere(); assert.equal(again.at(-1), true);
    await page(); fire('storage', { key: KEY }); assert.equal(again.at(-1), false);
  });
});

// Ganze Seiten nur mit === vergleichen: assert.equal druckte sie im Fehlerfall aus und liefe dabei aus dem Speicher.
describe('Echte App in zwei Tabs', { concurrency: false }, () => {
  let tester, world, u;
  before(async () => { tester = await createTester(); });
  after(() => tester.stop());
  beforeEach(async () => { ({ world, u } = await tester.open()); });
  afterEach(() => { const strays = world.problems.filter((p) => p.rule !== 'notiz-verloren'); world.destroy(); assert.deepEqual(strays, []); });

  let seed = 0;
  const run = (op, params = {}) => u.run({ op, seed: ++seed, ...params });
  const project = () => JSON.parse(world.store.get('lumo_project'));
  const text = (tab) => tab.screen.text();
  const notice = (tab) => tab.screen.has(TAKE_OVER);
  const go = (tab) => { u.front = tab; tab.focus(); };
  const takeOver = async (tab) => { go(tab); tab.screen.press(tab.screen.find(TAKE_OVER)[0]); await world.advance(2500); };
  const reps = () => project().flashcards.map(repsOf);
  /** Fach mit einem erledigten Block und drei Karteikarten. */
  const learned = async (consent = false) => { await run('einwilligung', { an: consent }); await run('fach', { m: 1, n: 2, then: 'ansehen' }); await run('pruefen', { b: 0, qs: [2, 2], unsicher: true }); await world.advance(20000); u.sync(); };

  it('AT-05 der ältere Tab sagt ruhig, was los ist, und schreibt nichts mehr (auch nicht, was schon geplant war)', async () => {
    await learned(true);
    const [one] = world.tabs;
    await run('fach', { m: 2, n: 1, then: 'ansehen', cut: 12 }); // IndexedDB (300 ms) und Server (2 s) stehen noch aus
    const two = u.openTab(); await world.advance(30000);
    assert.ok(notice(one)); assert.ok(!notice(two));
    assert.match(text(one), /Du hast Lumo in einem anderen Tab geöffnet\..*Dein Stand ist gespeichert\. ?Hier weitermachen/);
    assert.doesNotMatch(text(one), /Karteikarten|Fach M/, 'nichts anderes ist zu sehen');
    assert.deepEqual(one.screen.buttons().map((b) => b.label), [TAKE_OVER], 'ein klarer Schritt');
  });

  it('AT-06 Bewertungen mitten in der Runde: nach dem Wechsel genau einmal gezählt, auch nach dem Rückweg', async () => {
    await learned();
    const [one] = world.tabs; const before = reps();
    await run('karte', { b: 0, q: 1 });
    assert.equal(project().pendingRounds.length, 1); assert.deepEqual(reps(), before, 'die Runde läuft noch');
    const two = u.openTab(); await world.advance(2500);
    const counted = reps(); assert.equal(counted.reduce((a, b) => a + b, 0), before.reduce((a, b) => a + b, 0) + 1);
    assert.equal(project().pendingRounds, undefined);
    await run('karteikarten', { n: 1, q: 2 }); const after = reps(); assert.notDeepEqual(after, counted, 'Tab 2 ändert wirklich etwas');
    const old = one.page; await takeOver(one);
    assert.ok(one.page !== old, 'neu geladen, denn Tab 2 ist weiter und hat die Runde schon gezählt');
    assert.ok(!notice(one)); assert.ok(notice(two));
    await world.advance(30000); assert.deepEqual(reps(), after);
  });

  it('AT-06b mitten in der Runde den zweiten Tab nur geöffnet: Im ersten geht es bei derselben Karte weiter, gezählt wird einmal', async () => {
    await learned(true);
    const [one] = world.tabs; const before = reps(); const sum = (list) => list.reduce((a, b) => a + b, 0);
    await run('karte', { b: 0, q: 1 }); const old = one.page; const place = text(one);
    const two = u.openTab(); await world.advance(8000); // holt die Runde nach, sichert sie auch auf dem Server
    assert.equal(sum(reps()), sum(before) + 1); assert.equal(project().pendingRounds, undefined);
    two.close(); await takeOver(one); await world.advance(8000);
    assert.ok(one.page === old, 'ohne Neuladen'); assert.ok(text(one) === place, 'dieselbe Stelle der Runde');
    await run('stoebern', { knoepfe: [/^Pause/, 30000] }); // verlässt die Karten: Die Runde ist zu Ende
    assert.equal(project().pendingRounds, undefined); assert.equal(sum(reps()), sum(before) + 1, 'genau einmal');
    const [onServer] = tester.server.states(); assert.equal(JSON.stringify(onServer.flashcards), JSON.stringify(project().flashcards), 'auch auf dem Server');
    u.sync({ final: true });
  });

  it('AT-07 zweiter Tab nur versehentlich geöffnet: Die laufende Analyse im ersten geht nicht verloren', async () => {
    await learned();
    const [one] = world.tabs; const old = one.page; world.net.mode = 'langsam';
    const calls = () => world.requests.filter((r) => r.path === '/api/analyze').length;
    await run('fach', { m: 3, n: 2, then: 'nichts', cut: 4 }); // bricht nach „Jetzt loslegen“ ab: Die Antwort steht noch aus
    assert.equal(calls(), 2); assert.doesNotMatch(text(one), /M3 Block/);
    const two = u.openTab(); await world.advance(300);
    two.close(); await takeOver(one); world.net.mode = 'ok'; await world.advance(30000);
    assert.ok(one.page === old, 'ohne Neuladen');
    assert.equal(calls(), 2, 'kein zweiter KI-Aufruf');
    assert.deepEqual(project().blocks.map((b) => b.title), ['M3 Block 1', 'M3 Block 2'], 'die Antwort ist angekommen und gespeichert');
    assert.equal(numberOf(project().projectName), 2);
    assert.equal(JSON.stringify(JSON.parse(world.idb.get('lumo_v2')).blocks), JSON.stringify(project().blocks), 'auch in IndexedDB');
  });

  it('AT-07b der zweite Tab holt die laufende Analyse ab, egal wann er aufgeht: Das Fach entsteht genau einmal, und der erste kennt es danach', async () => {
    for (const wait of [0, 400, 1200, 2400, 3000, 3300, 3600, 4200]) {
      if (wait) { world.destroy(); ({ world, u } = await tester.open()); }
      await learned();
      const [one] = world.tabs; tester.server.ai.hold = true;
      await run('fach', { m: 3, n: 2, then: 'nichts', cut: 4 }); assert.equal(project().blocks.length, 0, 'die Antwort steht noch aus');
      tester.server.ai.release(); await world.advance(wait);
      const two = u.openTab(); await world.advance(20000);
      assert.deepEqual(project().blocks.map((b) => b.title), ['M3 Block 1', 'M3 Block 2'], `nach ${wait} ms`);
      two.close(); await takeOver(one); await world.advance(20000);
      assert.deepEqual(project().blocks.map((b) => b.title), ['M3 Block 1', 'M3 Block 2'], `nach ${wait} ms, wieder im ersten`);
      assert.equal(project().projects.filter((p) => numberOf(p.topic) === 2 && p.id !== project().activeProjectId).length, 0, 'kein zweites Mal');
      assert.equal(world.requests.filter((r) => r.path === '/api/analyze').length, 2, 'kein zweiter KI-Aufruf');
      assert.equal(JSON.stringify(JSON.parse(world.idb.get('lumo_v2')).blocks), JSON.stringify(project().blocks), 'auch in IndexedDB');
      assert.doesNotMatch(text(one), /leider nicht mehr da/);
    }
  });

  it('AT-07c zweiter Tab nur geöffnet, der Server zählt mehr Blöcke: Der angefangene Text im ersten bleibt', async () => {
    await run('einwilligung', { an: true }); await run('fach', { m: 1, n: 1, then: 'neu' }); await world.advance(8000); // „Neu analysieren“ zählt nur der Server
    const [one] = world.tabs; await run('stoebern', { knoepfe: ['lumo', 'Andere Fächer', '+ Neues Fach', 2000] });
    const field = () => one.screen.fields().filter((f) => f.localName === 'textarea').at(-1);
    one.screen.type(field(), 'Mein angefangener Text'); await world.advance(5000);
    const old = one.page; const counted = project().blocksAnalyzedTotal;
    u.openTab(); await world.advance(8000);
    assert.ok(project().blocksAnalyzedTotal > counted, 'der zweite Tab kennt den Zähler des Servers');
    await takeOver(one); await world.advance(5000);
    assert.ok(one.page === old, 'ohne Neuladen'); assert.equal(field()?.value, 'Mein angefangener Text');
    await world.advance(20000); u.sync({ final: true });
  });

  it('AT-07d dasselbe mit Einwilligung, und der zweite Tab geht zu, bevor die Analyse fertig ist: Der erste holt sie selbst ab', async () => {
    await run('einwilligung', { an: true }); await run('fach', { m: 1, n: 1, then: 'neu' }); await world.advance(8000);
    const [one] = world.tabs; const old = one.page; tester.server.ai.hold = true;
    await run('fach', { m: 3, n: 2, then: 'nichts', cut: 3 });
    assert.equal(world.requests.filter((r) => r.path === '/api/analyze').length, 3); assert.equal(project().blocks.length, 0, 'die Antwort steht noch aus');
    const two = u.openTab(); await world.advance(30000); two.close(); tester.server.ai.release();
    await takeOver(one); await world.advance(30000);
    assert.ok(one.page === old, 'ohne Neuladen');
    assert.deepEqual(project().blocks.map((b) => b.title), ['M3 Block 1', 'M3 Block 2']);
    u.sync({ final: true });
  });

  it('AT-08 ein Tab im Hintergrund übernimmt erst, wenn man ihn ansieht', async () => {
    await learned();
    const [one] = world.tabs; const owner = world.owner;
    const two = u.openTab({ hinten: true }); await world.advance(20000);
    assert.ok(world.owner === owner); assert.ok(!notice(one));
    const before = JSON.stringify(project().flashcards); await run('karteikarten', { n: 1, q: 2 }); const now = JSON.stringify(project().flashcards);
    assert.notEqual(now, before);
    go(two); await world.advance(2500);
    assert.ok(world.owner === two.page); assert.ok(notice(one)); assert.ok(!notice(two));
    assert.equal(JSON.stringify(project().flashcards), now, 'er liest erst jetzt und hat deshalb den neuesten Stand');
  });

  it('AT-09 gesperrter Speicher: Beide Tabs bleiben bedienbar, kein Hinweis', async () => {
    world.net.local = 'gesperrt'; world.net.idb = 'gesperrt'; world.locked = true;
    const [one] = world.tabs; one.load(); await world.advance(2500);
    const two = u.openTab(); await world.advance(2500);
    for (const tab of [one, two]) { go(tab); await world.advance(100); assert.ok(!notice(tab)); assert.ok(await u.reach()); }
  });

  it('AT-10 localStorage voll: Übernahme klappt, und zurück im ersten Tab gilt der Stand des zweiten', async () => {
    await learned();
    const [one] = world.tabs; world.net.local = 'voll'; world.localFailed = true;
    const two = u.openTab(); await world.advance(2500);
    assert.ok(notice(one)); assert.ok(world.owner === two.page);
    await run('karteLoeschen'); await world.advance(2500);
    const left = JSON.parse(world.idb.get('lumo_v2')).flashcards.length; assert.equal(left, 2);
    const old = one.page; await takeOver(one); assert.ok(one.page !== old, 'neu geladen, obwohl localStorage noch den alten Stand hat');
    world.net.local = 'ok'; await run('karteikarten', { n: 1, q: 2 }); await world.advance(2500);
    assert.equal(project().flashcards.length, 2, 'die gelöschte Karte bleibt weg');
  });

  it('AT-10b der erste Tab konnte IndexedDB nicht lesen und ist mitten in einer Runde, der zweite legt beide Hälften zusammen: Zurück im ersten fehlt nichts', async () => {
    await learned();
    const [one] = world.tabs; const sum = () => reps().reduce((a, b) => a + b, 0); const before = sum();
    world.net.local = 'voll'; await run('karteikarten', { n: 1, q: 2 }); assert.equal(sum(), before, 'steht nur in IndexedDB');
    world.net.local = 'ok'; world.net.idb = 'lesefehler'; one.load(); await world.advance(2500); await run('karte', { b: 0, q: 1 });
    world.net.idb = 'traege'; u.openTab(); for (let i = 0; i < 200 && sum() === before; i += 1) await world.advance(50);
    assert.equal(sum(), before + 2, 'zusammengelegt'); assert.ok(world.store.has('lumo_idb_behind'), 'nach IndexedDB ist das noch unterwegs');
    const old = one.page; await takeOver(one); assert.ok(one.page !== old, 'neu geladen: Er baut auf einem überholten Stand auf');
    await world.advance(5000); await run('karteikarten', { n: 1, q: 2 }); await world.advance(5000);
    world.net.idb = 'ok'; one.load(); await world.advance(5000); assert.equal(sum(), before + 3);
  });

  it('AT-11 „Daten auf diesem Gerät löschen“ im zweiten Tab: Der erste bringt nichts zurück und drängt sich nicht vor', async () => {
    await learned();
    const [one] = world.tabs; const two = u.openTab(); await world.advance(2500);
    const tap = async (want, ms = 400) => { const b = two.screen.find(want)[0]; assert.ok(b, `Knopf ${want}`); two.screen.press(b); await world.advance(ms); };
    const old = one.page; await tap('lumo'); await tap('Einstellungen öffnen'); await tap(/^Daten auf diesem Gerät löschen/);
    for (let i = 0; i < 4 && !/gelöscht\.|Gelöscht/.test(text(two)); i++) { const b = two.screen.buttons().find((x) => !x.disabled && /löschen|Weiter|ohne Backup/i.test(x.label) && !/Serverdaten|Abbrechen/.test(x.label)); assert.ok(b, text(two)); two.screen.press(b); await world.advance(300); }
    await world.advance(5000);
    assert.ok(one.page === old, 'ein abgelöster Tab lädt nicht neu, sonst übernähme er dabei');
    assert.ok(world.owner === two.page); assert.ok(notice(one));
    assert.ok(!world.store.has('lumo_project') || project().flashcards.length === 0, 'nichts ist zurück');
    await takeOver(one); assert.ok(!notice(one)); assert.doesNotMatch(text(one), /M1 Block/);
    await world.advance(20000); assert.equal((project()?.flashcards ?? []).length, 0);
  });

  it('AT-12 Backup-Auswahl noch offen, während ein anderer Tab übernimmt: nichts wird ersetzt', async () => {
    await learned(); await run('backup'); const backup = u.backup.text;
    await run('karteikarten', { n: 2, q: 2 });
    const [one] = world.tabs;
    await run('importieren', { form: 'neu', cut: 3 });
    const field = one.page.document.body.find((e) => e.attrs.type === 'file' || e.type === 'file').at(-1); assert.ok(field, 'Dateiauswahl');
    u.openTab(); await world.advance(2500); const stored = world.store.get('lumo_project');
    one.screen.change(field, { files: [{ name: 'backup.json', text: backup, size: backup.length }] }); await world.advance(5000);
    assert.equal(world.store.get('lumo_project'), stored);
    assert.equal(world.store.has('lumo_import_pending'), false);
  });

  for (const form of OLD_FORMS) {
    it(`AT-13 alte Datenform „${form}“: Zweiter Tab und Rückweg ändern den Stand nicht`, async () => {
      await run('alt', { form }); await world.advance(5000);
      const [one] = world.tabs; const stored = world.store.get('lumo_project');
      u.openTab(); await world.advance(5000);
      assert.equal(world.store.get('lumo_project'), stored);
      const old = one.page; await takeOver(one); await world.advance(5000);
      assert.ok(one.page === old, 'nichts geändert, also ohne Neuladen');
      assert.equal(world.store.get('lumo_project'), stored);
      assert.doesNotMatch(stored, /lumo_active_tab|"content"\s*:\s*"[a-z0-9]{8}"/);
    });
  }

  it('AT-14 der Hinweis nutzt vorhandene Bausteine und kein Rot', () => {
    const source = readFileSync(new URL('../src/components/InactiveTabNotice.jsx', import.meta.url), 'utf8');
    assert.match(source, /className="screen"/); assert.match(source, /<Button onClick=\{onContinue\}>Hier weitermachen<\/Button>/);
    assert.doesNotMatch(source, /--red|#[0-9a-f]{3,6}\b|100vh/i);
  });
});
