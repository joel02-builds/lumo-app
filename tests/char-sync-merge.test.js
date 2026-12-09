/**
 * Charakterisierungstests: Abgleich mit dem Server auf dem Gerät (serverSync.js, progress.js)
 * (Testlücken-Lauf, 2026-12)
 *
 * ZWECK: Heutiges Verhalten festhalten. „BEFUND" = sieht aus wie ein Fehler, wird hier NICHT behoben.
 *
 *   CS-01  countProgress: Gewichtung, Altstände, BEFUND: kaputte Einträge in blocks lassen es abstürzen
 *   CS-02  mergeStates: Wer gewinnt? (mehr Fortschritt, Gleichstand, ein Seite leer)
 *   CS-03  mergeStates: Verhalten, das Daten kosten kann (Gewinner ersetzt ALLES, nichts wird feldweise gemischt)
 *   CS-04  Streak-Zusammenführung (höhere Tage gewinnen, Form des Streak-Objekts)
 *   CS-05  Netzwerkseite: syncToServer entfernt Material, Fehler → false, loadServerState offline → null
 *   CS-06  scheduleSyncToServer: 2 s Entprellung, nur der letzte Stand wird gesendet, onError bei Fehlschlag
 *   CS-07  syncStreak gibt das Streak-Objekt zurück (BEFUND: App.jsx erwartet eine Zahl, bekannter Punkt 10)
 *
 * serverSync.js liest `import.meta.env` (Vite) und lässt sich in Node nicht direkt laden. Der Test lädt deshalb eine
 * Kopie des Quelltextes, in der nur diese eine Zeile und der Import-Pfad ersetzt sind. Die Logik bleibt Wort für Wort gleich.
 */
import { describe, it, before, after, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { countProgress, cardReps } from '../src/utils/progress.js';

const SRC = new URL('../src/utils/serverSync.js', import.meta.url);
const PROGRESS_URL = new URL('../src/utils/progress.js', import.meta.url).href;

let tmp;
let sync;
before(async () => {
  const code = readFileSync(SRC, 'utf8')
    .replace("import.meta.env.VITE_API_URL || ''", "''")
    .replace("'./progress.js'", `'${PROGRESS_URL}'`)
    .replace("'./stateMerge.js'", `'${new URL('../src/utils/stateMerge.js', import.meta.url).href}'`);
  assert.ok(!code.includes('import.meta'), 'Kopie enthält kein import.meta mehr (sonst hat sich serverSync.js geändert)');
  tmp = mkdtempSync(join(tmpdir(), 'lumo-sync-'));
  const file = join(tmp, 'serverSync.copy.mjs');
  writeFileSync(file, code);
  sync = await import(pathToFileURL(file).href);
});
after(() => { try { rmSync(tmp, { recursive: true, force: true }); } catch { /* Temp räumt das System */ } });

// console.log aus mergeStates ("[Sync] …") leise stellen
let logs;
beforeEach(() => { logs = []; mock.method(console, 'log', (...a) => logs.push(a.join(' '))); });
afterEach(() => mock.restoreAll());

const done = (id, extra = {}) => ({ id, status: 'completed', confidence: null, ...extra });
const open = (id) => ({ id, status: 'not-started', confidence: null });

describe('CS-01 countProgress', () => {
  it('Gewichtung: fertig 10, „sicher" +5, Projekt-Blöcke 10, Analysen 3, Sitzungen 2, Karten-Wiederholungen 1', () => {
    assert.equal(countProgress({ blocks: [done(1, { confidence: 'sicher' }), open(2)] }), 15);
    assert.equal(countProgress({ projects: [{ blocks: [done(1), done(2), open(3)] }] }), 20);
    assert.equal(countProgress({ blocksAnalyzedTotal: 4, sessionsTotal: 3 }), 12 + 6);
    assert.equal(countProgress({ flashcards: [{ fsrs: { reps: 3 } }, { reps: 2 }, {}] }), 5);
  });

  it('leer, null, undefined → 0', () => {
    assert.equal(countProgress(null), 0);
    assert.equal(countProgress(undefined), 0);
    assert.equal(countProgress({}), 0);
  });

  it('Nicht-Listen werden übersprungen (blocks als Text)', () => {
    assert.equal(countProgress({ blocks: 'kaputt', projects: 'x', flashcards: 5 }), 0);
  });

  it('Teil 5: ein null-Eintrag in blocks oder projects zählt nicht, statt countProgress abstürzen zu lassen', () => {
    assert.equal(countProgress({ blocks: [done(1), null] }), countProgress({ blocks: [done(1)] }));
    assert.equal(countProgress({ projects: [null] }), 0);
  });

  it('cardReps: fsrs.reps hat Vorrang vor reps; negativ/NaN/Text → 0', () => {
    assert.equal(cardReps({ fsrs: { reps: 4 }, reps: 9 }), 4);
    assert.equal(cardReps({ reps: 2 }), 2);
    for (const bad of [{ fsrs: { reps: -1 } }, { fsrs: { reps: NaN } }, { reps: '3' }, null, undefined]) assert.equal(cardReps(bad), 0);
  });

  it('Karten-Wiederholungen zählen mit: eine Karte mit 5 Wiederholungen schlägt einen fertigen Block (10 vs. 5)? Nein – 5 < 10', () => {
    assert.ok(countProgress({ flashcards: [{ fsrs: { reps: 5 } }] }) < countProgress({ blocks: [done(1)] }));
  });
});

describe('CS-02 mergeStates: wer gewinnt', () => {
  const lokal = { topic: 'lokal', blocks: [done(1)] };
  const server = { topic: 'server', blocks: [done(1), done(2)] };

  it('eine Seite fehlt → die andere, unverändert (gleiches Objekt)', () => {
    assert.equal(sync.mergeStates(lokal, null), lokal);
    assert.equal(sync.mergeStates(null, server), server);
    assert.equal(sync.mergeStates(undefined, undefined), undefined);
  });

  it('Server hat strikt mehr Fortschritt → Server-Stand (gleiches Objekt)', () => {
    assert.equal(sync.mergeStates(lokal, server), server);
  });

  it('Lokal hat mehr → lokaler Stand (Kopie mit zusammengeführtem Streak)', () => {
    const r = sync.mergeStates(server, lokal);
    assert.equal(r.topic, 'server');
    assert.equal(r.blocks.length, 2);
  });

  it('Gleichstand → lokal gewinnt', () => {
    const a = { topic: 'a', blocks: [done(1)] };
    const b = { topic: 'b', blocks: [done(9)] };
    assert.equal(sync.mergeStates(a, b).topic, 'a');
  });

  it('Fortschritt zählt nur Menge, nicht Aktualität: älterer Stand mit mehr erledigten Blöcken schlägt den neueren', () => {
    const neuer = { savedAt: '2026-12-05', blocks: [done(1)] };
    const aelter = { savedAt: '2026-11-01', blocks: [done(1), done(2), done(3)] };
    assert.equal(sync.mergeStates(neuer, aelter), aelter);
  });

  it('beide leer → lokal', () => {
    const l = { topic: 'l' };
    assert.equal(sync.mergeStates(l, { topic: 's' }).topic, 'l');
  });

  it('Teil 5: kaputter Eintrag in blocks (null) lässt mergeStates nicht mehr abstürzen', () => {
    const server = { blocks: [done(1)] };
    assert.equal(sync.mergeStates({ blocks: [null] }, server), server);
  });
});

describe('CS-03 mergeStates: Gewinner ersetzt alles, es wird nicht feldweise gemischt', () => {
  it('Teil 6 (F009 Variante A): Server gewinnt, lokale Karten, die der Server nicht kennt, bleiben erhalten', () => {
    const lokal = { blocks: [done(1)], flashcards: [{ id: 'nur-lokal', fsrs: { reps: 2 } }] };
    const server = { blocks: [done(1), done(2)], flashcards: [] };
    const r = sync.mergeStates(lokal, server);
    assert.deepEqual(r.blocks, server.blocks, 'Blöcke kommen vom Gewinner');
    assert.deepEqual(r.flashcards, [{ id: 'nur-lokal', fsrs: { reps: 2 } }]);
    assert.deepEqual(server.flashcards, [], 'Eingabe bleibt unverändert');
  });

  it('Teil 6: Lokal gewinnt, Server-Karten, die lokal fehlen, werden ergänzt', () => {
    const lokal = { blocks: [done(1), done(2)], flashcards: [] };
    const server = { blocks: [done(1)], flashcards: [{ id: 'nur-server', fsrs: { reps: 1 } }] };
    assert.deepEqual(sync.mergeStates(lokal, server).flashcards, [{ id: 'nur-server', fsrs: { reps: 1 } }]);
  });

  it('Teil 6: Der Server-Stand bleibt dieselbe Instanz, wenn es nichts zu ergänzen gibt', () => {
    const server = { blocks: [done(1), done(2)], flashcards: [{ id: 'k', fsrs: { reps: 2 } }] };
    assert.equal(sync.mergeStates({ blocks: [], flashcards: [{ id: 'k', fsrs: { reps: 1 } }] }, server), server);
  });

  it('Lokal gewinnt: Server-Zähler (sessionsTotal) werden nicht übernommen', () => {
    const lokal = { blocks: [done(1), done(2)], sessionsTotal: 1 };
    const server = { blocks: [done(1)], sessionsTotal: 3 };
    assert.equal(sync.mergeStates(lokal, server).sessionsTotal, 1);
  });

  it('Der Gewinner nach Zählung kann bei Karten kippen: 3 Wiederholungen auf Gerät A, 1 fertiger Block auf Gerät B – Karten ohne id lassen sich nicht zuordnen', () => {
    const a = { flashcards: [{ fsrs: { reps: 3 } }] }; // 3 Punkte
    const b = { blocks: [done(1)] };                    // 10 Punkte
    assert.equal(sync.mergeStates(a, b), b);
  });

  it('Teil 6: Karte mit id von Gerät A (3 Wiederholungen) geht beim Sieg von Gerät B nicht mehr verloren', () => {
    const a = { flashcards: [{ id: 'k', fsrs: { reps: 3 } }] };
    const b = { blocks: [done(1)] };
    const r = sync.mergeStates(a, b);
    assert.deepEqual(r.flashcards, [{ id: 'k', fsrs: { reps: 3 } }]);
    assert.deepEqual(r.blocks, b.blocks);
  });

  it('console.log-Hinweise je Entscheidung', () => {
    sync.mergeStates({ blocks: [] }, { blocks: [done(1)] });
    sync.mergeStates({ blocks: [done(1)] }, { blocks: [] });
    assert.match(logs[0], /Server gewinnt/);
    assert.match(logs[1], /Lokal gewinnt/);
  });
});

describe('CS-04 Streak-Zusammenführung', () => {
  const l = (days) => ({ blocks: [done(1)], streak: { days, lastDate: 'x' } });
  const s = (days) => ({ blocks: [done(1)], streak: { days, lastDate: 'y' } });

  it('höhere Tage gewinnen, bei Gleichstand lokal', () => {
    assert.equal(sync.mergeStates(l(5), s(3)).streak.lastDate, 'x');
    assert.equal(sync.mergeStates(l(3), s(5)).streak.lastDate, 'y');
    assert.equal(sync.mergeStates(l(4), s(4)).streak.lastDate, 'x');
  });

  it('nur eine Seite hat einen Streak → der wird übernommen; keiner → undefined', () => {
    assert.equal(sync.mergeStates({ blocks: [done(1)] }, s(2)).streak.days, 2);
    assert.equal(sync.mergeStates(l(2), { blocks: [done(1)] }).streak.days, 2);
    assert.equal(sync.mergeStates({ blocks: [done(1)] }, { blocks: [done(1)] }).streak, undefined);
  });

  it('Streak ohne days zählt als 0', () => {
    const r = sync.mergeStates({ blocks: [done(1)], streak: { lastDate: 'x' } }, s(1));
    assert.equal(r.streak.lastDate, 'y');
  });

  it('nur bei „Lokal gewinnt/Gleichstand" wird gemischt; gewinnt der Server, kommt sein Streak unverändert mit – auch wenn lokal ein längerer existiert', () => {
    const lokal = { blocks: [done(1)], streak: { days: 9, lastDate: 'x' } };
    const server = { blocks: [done(1), done(2)], streak: { days: 2, lastDate: 'y' } };
    assert.equal(sync.mergeStates(lokal, server).streak.days, 2);
  });
});

describe('CS-05 Netzwerkseite (fetch ersetzt)', () => {
  const realFetch = globalThis.fetch;
  let calls;
  const answer = (res) => { calls = []; globalThis.fetch = async (url, opts) => { calls.push({ url, opts }); if (res instanceof Error) throw res; return res; }; };
  const ok = (body) => ({ ok: true, json: async () => body });
  after(() => { globalThis.fetch = realFetch; });

  it('syncToServer: sendet ohne materialText/fileBase64, mit Cookie, als POST /api/state; ok → true', async () => {
    answer(ok({ ok: true }));
    const r = await sync.syncToServer({ topic: 'T', materialText: 'GEHEIM', fileBase64: 'AAAA', blocks: [] });
    assert.equal(r, true);
    assert.equal(calls[0].url, '/api/state');
    assert.equal(calls[0].opts.method, 'POST');
    assert.equal(calls[0].opts.credentials, 'include');
    const sent = JSON.parse(calls[0].opts.body);
    assert.deepEqual(Object.keys(sent), ['state']);
    assert.equal('materialText' in sent.state, false);
    assert.equal('fileBase64' in sent.state, false);
    assert.equal(sent.state.topic, 'T');
  });

  it('syncToServer: sendet auch files (mit base64/Text) mit, wenn sie im State liegen – nur die Felder fileBase64/materialText auf oberster Ebene werden entfernt', async () => {
    answer(ok({ ok: true }));
    await sync.syncToServer({ files: [{ name: 'a.pdf', base64: 'AAAA', text: 'abc' }] });
    const sent = JSON.parse(calls[0].opts.body);
    assert.equal(sent.state.files[0].base64, 'AAAA', 'BEFUND (klein): files wandern mit; der Server entfernt sie nicht selbst – er wirft nur materialText/fileBase64 raus');
  });

  it('syncToServer: HTTP-Fehler (413, 429, 500), Netzwerkfehler, {ok:false} → false', async () => {
    answer({ ok: false, status: 413, json: async () => ({}) });
    assert.equal(await sync.syncToServer({}), false);
    answer(new TypeError('Failed to fetch'));
    assert.equal(await sync.syncToServer({}), false);
    answer(ok({ ok: false }));
    assert.equal(await sync.syncToServer({}), false);
    answer(ok({}));
    assert.equal(await sync.syncToServer({}), false);
  });

  it('syncToServer ok → getLastSyncedAt gesetzt', async () => {
    answer(ok({ ok: true }));
    await sync.syncToServer({});
    assert.equal(typeof sync.getLastSyncedAt(), 'number');
  });

  it('loadServerState: Antwort durchreichen; Fehler/Offline → null', async () => {
    answer(ok({ state: { blocks: [] }, streak: null }));
    assert.deepEqual(await sync.loadServerState(), { state: { blocks: [] }, streak: null });
    assert.equal(calls[0].url, '/api/state');
    answer(new TypeError('offline'));
    assert.equal(await sync.loadServerState(), null);
    answer({ ok: false, status: 401, json: async () => ({}) });
    assert.equal(await sync.loadServerState(), null);
  });

  it('deleteServerState: DELETE /api/state; Fehler → null (kein Absturz)', async () => {
    answer(ok({ ok: true }));
    assert.deepEqual(await sync.deleteServerState(), { ok: true });
    assert.equal(calls[0].opts.method, 'DELETE');
    answer(new TypeError('offline'));
    assert.equal(await sync.deleteServerState(), null);
  });

  it('Antwort ist kein JSON → null statt Absturz', async () => {
    answer({ ok: true, json: async () => { throw new SyntaxError('bad'); } });
    assert.equal(await sync.loadServerState(), null);
  });
});

describe('CS-06 scheduleSyncToServer', () => {
  const realFetch = globalThis.fetch;
  const flush = () => new Promise((r) => setImmediate(r));
  let bodies;
  beforeEach(() => {
    bodies = [];
    mock.timers.enable({ apis: ['setTimeout'] });
    globalThis.fetch = async (url, opts) => { bodies.push(JSON.parse(opts.body)); return { ok: true, json: async () => ({ ok: true }) }; };
  });
  afterEach(() => { mock.timers.reset(); globalThis.fetch = realFetch; });

  it('nach 2 s genau ein Aufruf mit dem letzten Stand; vorher nichts', async () => {
    sync.scheduleSyncToServer({ n: 1 });
    mock.timers.tick(1999);
    await flush();
    assert.equal(bodies.length, 0);
    sync.scheduleSyncToServer({ n: 2 }); // setzt die Uhr zurück
    mock.timers.tick(1999);
    await flush();
    assert.equal(bodies.length, 0, 'wieder bei 0 gestartet');
    mock.timers.tick(1);
    await flush();
    assert.deepEqual(bodies.map((b) => b.state.n), [2], 'nur der letzte Stand');
  });

  it('Fehlschlag → onError genau einmal; Erfolg → onError nie', async () => {
    let errors = 0;
    globalThis.fetch = async () => ({ ok: false, status: 500, json: async () => ({}) });
    sync.scheduleSyncToServer({}, () => { errors += 1; });
    mock.timers.tick(2000);
    await flush();
    assert.equal(errors, 1);
    globalThis.fetch = async () => ({ ok: true, json: async () => ({ ok: true }) });
    sync.scheduleSyncToServer({}, () => { errors += 1; });
    mock.timers.tick(2000);
    await flush();
    assert.equal(errors, 1);
  });

  it('BEFUND (klein): Die Entprellung ist modulweit – ein zweiter Aufruf mit anderem onError ersetzt den ersten ganz', async () => {
    let a = 0; let b = 0;
    globalThis.fetch = async () => ({ ok: false, json: async () => ({}) });
    sync.scheduleSyncToServer({}, () => { a += 1; });
    sync.scheduleSyncToServer({}, () => { b += 1; });
    mock.timers.tick(2000);
    await flush();
    assert.deepEqual([a, b], [0, 1]);
  });
});

describe('CS-07 syncStreak', () => {
  const realFetch = globalThis.fetch;
  after(() => { globalThis.fetch = realFetch; });

  it('gibt das Streak-OBJEKT zurück (App.jsx prüft typeof === "number", Punkt 10 der Bekannten Fehler)', async () => {
    globalThis.fetch = async () => ({ ok: true, json: async () => ({ streak: { days: 4, lastDate: 'Mon Dec 01 2026' } }) });
    const r = await sync.syncStreak();
    assert.equal(typeof r, 'object');
    assert.equal(r.days, 4);
    assert.equal(typeof r === 'number', false);
  });

  it('Fehler → null; Antwort ohne streak → null', async () => {
    globalThis.fetch = async () => { throw new TypeError('offline'); };
    assert.equal(await sync.syncStreak(), null);
    globalThis.fetch = async () => ({ ok: true, json: async () => ({}) });
    assert.equal(await sync.syncStreak(), null);
  });
});
