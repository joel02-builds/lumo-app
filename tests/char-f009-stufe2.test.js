/**
 * F009 Stufe 2 (Abgleich mit dem Server): Zwei-Clients-Szenarien als Charakterisierung (Teil 2 des Testlücken-Laufs, 2026-12)
 *
 * WICHTIG ZUM VERSTÄNDNIS: Die Identität auf dem Server ist ein Cookie PRO BROWSER (anonyme Sitzung, kein Login).
 * „Zwei Clients, ein Server-Stand" gibt es deshalb nur, wenn beide dasselbe Cookie haben (zwei Tabs, Browser-Tab + installierte
 * App im selben Profil) – und genau dort teilen sie sich auch localStorage/IndexedDB, wofür Stufe 1 (tabSync.js) schon da ist.
 * Zwei GERÄTE haben zwei verschiedene Server-Nutzer und sehen sich nie (siehe tests/session-security.test.js, Nr. 13).
 *
 * Diese Datei spielt deshalb den Start eines Clients (Logik aus App.jsx) und das Speichern gegen den ECHTEN Server-Speicher
 * (server/db.js) nach – mit dem echten Reducer und dem echten mergeStates. Sie zeigt, wo Fortschritt verloren geht,
 * WENN Server-Stand und lokaler Stand auseinanderlaufen (egal wodurch: Tabs mit abgelaufenem Speicher, Wiederherstellung,
 * später: Konten). Bekannte Lücken stehen als zweite Fassung mit „SOLL" und sind übersprungen (.skip); mit
 * LUMO_RUN_KNOWN_GAPS=1 laufen sie und schlagen heute fehl.
 *
 *   F2-01  Wiederherstellung: lokaler Speicher leer, Server hat den Stand → kommt zurück (funktioniert)
 *   F2-02  Server hat MEHR Blöcke → wird übernommen (funktioniert)
 *   F2-03  gleich viele Blöcke, Server hat mehr Fortschritt → wird übernommen (Teil 6, Variante A; vorher verworfen und überschrieben)
 *   F2-04  LÜCKE: gleich viel Fortschritt, verschiedene Blöcke → letzter Schreiber gewinnt, der andere Fortschritt geht verloren
 *   F2-05  Karten werden je Karte gemischt, keine Seite verliert Wiederholungen (Teil 6, Variante A; vorher LÜCKE)
 *   F2-06  Lokal hat mehr Fortschritt → Server wird aktualisiert (funktioniert)
 *   F2-07  Veralteter Mount-Speicherlauf: schließt der Tab vor dem zweiten Speichern, bleibt der alte Stand auf dem Server
 *   F2-08  Import eines älteren Backups überschreibt den Server-Stand (gewollt: „neuester Stand")
 *   F2-09  Einwilligung zurückgenommen / Daten löschen: Zähler und Stand, neue Identität
 *   F2-10  buildSnapshot-Spiegel stimmt mit App.jsx überein (sonst sind die Szenarien nicht aussagekräftig)
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const GAP = process.env.LUMO_RUN_KNOWN_GAPS
  ? {}
  : { skip: 'Bekannte Lücke F009 Stufe 2: so soll es werden, so ist es heute nicht. Mit LUMO_RUN_KNOWN_GAPS=1 laufen lassen.' };

let work; let syncCopy; let results;

before(() => {
  work = mkdtempSync(join(tmpdir(), 'lumo-f009-'));
  // serverSync.js lädt sich in Node nicht direkt (import.meta.env) → Kopie mit zwei ersetzten Stellen (siehe char-sync-merge.test.js)
  const code = readFileSync(join(ROOT, 'src/utils/serverSync.js'), 'utf8')
    .replace("import.meta.env.VITE_API_URL || ''", "''")
    .replace("'./progress.js'", `'${pathToFileURL(join(ROOT, 'src/utils/progress.js')).href}'`)
    .replace("'./stateMerge.js'", `'${pathToFileURL(join(ROOT, 'src/utils/stateMerge.js')).href}'`);
  assert.ok(!code.includes('import.meta'));
  syncCopy = join(work, 'serverSync.copy.mjs');
  writeFileSync(syncCopy, code);

  const dbDir = mkdtempSync(join(work, 'db-'));
  const script = `
    const dbm = await import(${JSON.stringify(pathToFileURL(join(ROOT, 'server/db.js')).href)});
    const { appReducer, createInitialState } = await import(${JSON.stringify(pathToFileURL(join(ROOT, 'src/state/appReducer.js')).href)});
    const { mergeStates } = await import(${JSON.stringify(pathToFileURL(syncCopy).href)});
    const { lostProgress } = await import(${JSON.stringify(pathToFileURL(join(ROOT, 'server/progressGuard.js')).href)});
    console.log = () => {}; // mergeStates schreibt Hinweise
    if (dbm.initDB() !== true) throw new Error('DB');

    const B = (id, status = 'not-started', confidence = null) => ({ id, title: 'B' + id, status, confidence });
    const snap = (blocks, extra = {}) => ({ projectName: 'Bio', materialName: '', goalType: 'exam', goalDate: '', sprintMode: false, blocks,
      recommendedOrder: blocks.map((b) => b.id), subjectColor: null, learningStyle: null, subjectHistory: [], projects: [], activeProjectId: null,
      examResult: null, examResultAskedAt: null, blocksAnalyzedTotal: 3, sessionsTotal: 0, flashcards: [], ...extra });
    // Spiegel von buildSnapshot in src/App.jsx (wird in F2-10 gegen den Quelltext geprüft)
    const buildSnapshot = (s) => ({ projectName: s.topic, materialName: s.fileName, goalType: s.goalType, goalDate: s.goalDate, sprintMode: s.sprintMode,
      blocks: s.blocks, recommendedOrder: s.recommendedOrder, subjectColor: s.subjectColor, learningStyle: s.learningStyle, subjectHistory: s.subjectHistory,
      projects: s.projects, activeProjectId: s.activeProjectId, examResult: s.examResult, examResultAskedAt: s.examResultAskedAt,
      blocksAnalyzedTotal: s.blocksAnalyzedTotal, sessionsTotal: s.sessionsTotal, flashcards: s.flashcards });
    const hasData = (d) => d && ['blocks', 'projects', 'flashcards'].some((k) => Array.isArray(d[k]) && d[k].length > 0) || d && (d.sessionsTotal > 0 || d.blocksAnalyzedTotal > 0);

    // GET /api/state (S-07: Zähler kommt vom Server)
    const serverGet = (uid) => { const s = dbm.loadUserState(uid); return s ? { ...s, blocksAnalyzedTotal: dbm.getBlocksAnalyzedTotal(uid) } : null; };
    // POST /api/state (Route entfernt blocksAnalyzedTotal und lehnt weniger Fortschritt ab; /replace nicht)
    const serverPost = (uid, snapshot, { replace = false } = {}) => {
      const { blocksAnalyzedTotal, ...rest } = snapshot;
      if (!replace && lostProgress(dbm.loadUserState(uid), rest)) return false;
      return dbm.saveUserState(uid, rest);
    };

    // Start eines Clients wie in App.jsx: lokal laden → IDB-Hydration → erst dann Server holen → mergeStates →
    // ggf. APPLY_SERVER_STATE (syncController.js; bei Import wird nicht gemischt, sondern ersetzt)
    function start(local, uid, { importPending = false } = {}) {
      const localData = hasData(local) ? local : null;       // loadProject()/loadProjectAsync() geben null ohne Wert (hasSavedValue)
      let state = createInitialState(localData);
      let adoptedFromServer = false;
      if (!importPending && localData) state = appReducer(state, { type: 'HYDRATE_FROM_STORAGE', payload: localData });
      let mergeChose = null;
      if (uid && !importPending) {
        const server = serverGet(uid);
        if (server) {
          state = appReducer(state, { type: 'SERVER_BLOCKS_TOTAL', total: server.blocksAnalyzedTotal });
          const current = buildSnapshot(state);
          const merged = mergeStates(current, server);
          mergeChose = merged === server ? 'server' : merged === current ? 'lokal' : 'lokal+streak';
          if (merged && JSON.stringify(merged) !== JSON.stringify(current)) {
            const before = state;
            state = appReducer(state, { type: 'APPLY_SERVER_STATE', payload: merged });
            adoptedFromServer = state !== before;
          }
        }
      }
      return { state, mergeChose, adoptedFromServer };
    }
    // Wie im echten Betrieb: Der Server-Zähler passt zum Zähler im gespeicherten Stand (3 analysierte Blöcke)
    const newUser = () => { const u = dbm.createNewUser(); dbm.incrementBlocksAnalyzed(u, 3); return u; };
    const done = (state) => (state.blocks || []).filter((b) => b.status === 'completed').map((b) => b.id);
    const doneIn = (s) => (s ? (s.blocks || []).filter((b) => b.status === 'completed').map((b) => b.id) : null);
    const cardReps = (s, id) => ((s?.flashcards || []).find((c) => c.id === id)?.fsrs?.reps ?? null);
    const out = {};

    // F2-01 Wiederherstellung
    { const u = newUser(); serverPost(u, snap([B(1, 'completed', 'sicher'), B(2), B(3)], { sessionsTotal: 1 }));
      const r = start(null, u); out.restore = { done: done(r.state), screen: r.state.screen, blocks: r.state.blocks.length, adopted: r.adoptedFromServer }; }

    // F2-02 Server hat mehr Blöcke
    { const u = newUser(); serverPost(u, snap([B(1, 'completed'), B(2, 'completed'), B(3)]));
      const r = start(snap([B(1, 'completed'), B(2)]), u); out.moreBlocks = { blocks: r.state.blocks.length, adopted: r.adoptedFromServer, chose: r.mergeChose }; }

    // F2-03 gleich viele Blöcke, Server weiter
    { const u = newUser(); serverPost(u, snap([B(1, 'completed'), B(2, 'completed'), B(3)]));
      const r = start(snap([B(1, 'completed'), B(2), B(3)]), u);
      const clientDone = done(r.state);
      serverPost(u, buildSnapshot(r.state)); // nächstes Speichern (läuft schon beim Mount bzw. bei der ersten Änderung)
      out.sameCountServerAhead = { chose: r.mergeChose, adopted: r.adoptedFromServer, clientDone, serverDoneAfterSave: doneIn(serverGet(u)) }; }

    // F2-04 gleich viel Fortschritt, verschiedene Blöcke
    { const u = newUser(); serverPost(u, snap([B(1, 'completed'), B(2), B(3, 'completed')]));
      const r = start(snap([B(1, 'completed'), B(2, 'completed'), B(3)]), u);
      serverPost(u, buildSnapshot(r.state));
      out.divergent = { chose: r.mergeChose, adopted: r.adoptedFromServer, clientDone: done(r.state), serverDoneAfterSave: doneIn(serverGet(u)) }; }

    // F2-05 Karten
    { const card = (id, reps) => ({ id, concept: id, fsrs: { reps, state: 2 } });
      const u = newUser();
      serverPost(u, snap([B(1), B(2)], { flashcards: [card('x', 3), card('y', 4)] }));
      const r = start(snap([B(1), B(2)], { flashcards: [card('x', 5), card('y', 1)] }), u);   // lokal 6 Punkte, Server 7
      const clientCards = { x: cardReps(r.state, 'x'), y: cardReps(r.state, 'y') };
      serverPost(u, buildSnapshot(r.state));
      const s = serverGet(u);
      out.cards = { chose: r.mergeChose, adopted: r.adoptedFromServer, client: clientCards, serverAfterSave: { x: cardReps(s, 'x'), y: cardReps(s, 'y') } }; }

    // F2-06 lokal weiter
    { const u = newUser(); serverPost(u, snap([B(1, 'completed'), B(2), B(3)]));
      const r = start(snap([B(1, 'completed'), B(2, 'completed'), B(3)]), u);
      serverPost(u, buildSnapshot(r.state));
      out.localAhead = { chose: r.mergeChose, serverDoneAfterSave: doneIn(serverGet(u)) }; }

    // F2-07 Mount-Speicherlauf mit altem Stand, Tab zu bevor der Server-Stand verarbeitet wird (GET langsam)
    { const u = newUser(); serverPost(u, snap([B(1, 'completed'), B(2, 'completed'), B(3)]));
      const getResponse = serverGet(u);                         // GET wurde beantwortet, kommt aber spät an
      const local = snap([B(1, 'completed'), B(2), B(3)]);
      const mountState = createInitialState(local);              // Effekt läuft beim Mount mit dem lokalen Stand
      serverPost(u, buildSnapshot(mountState));                  // … und sendet nach 2 s
      out.staleMount = { getResponseDone: doneIn(getResponse), serverDoneAfterMountPost: doneIn(serverGet(u)) }; }

    // F2-08 Import eines älteren Backups
    { const u = newUser(); serverPost(u, snap([B(1, 'completed'), B(2, 'completed'), B(3, 'completed')], { sessionsTotal: 3 }));
      const backup = snap([B(1, 'completed'), B(2), B(3)], { sessionsTotal: 1 });
      const r = start(backup, u, { importPending: true });
      serverPost(u, buildSnapshot(r.state), { replace: true });
      out.importOld = { clientDone: done(r.state), serverDoneAfterSave: doneIn(serverGet(u)), sessions: serverGet(u).sessionsTotal }; }

    // F2-09 Einwilligung zurückgenommen / Daten löschen
    { const u1 = dbm.createNewUser(); dbm.createSession(u1);
      serverPost(u1, snap([B(1, 'completed')])); dbm.incrementBlocksAnalyzed(u1, 5);
      const before = { state: !!serverGet(u1), counter: dbm.getBlocksAnalyzedTotal(u1) };
      dbm.deleteUserState(u1); dbm.revokeSession(u1);          // DELETE /api/state
      const u2 = dbm.createNewUser();                           // später wieder zugestimmt → neue anonyme Sitzung
      serverPost(u2, snap([B(1, 'completed')]));
      out.consent = { before, afterState: serverGet(u1), oldCounter: dbm.getBlocksAnalyzedTotal(u1), newCounter: dbm.getBlocksAnalyzedTotal(u2), newUserIsOther: u1 !== u2 }; }

    console.error('OUT:' + JSON.stringify(out));
    process.exit(0);
  `;
  const file = join(work, 'szenarien.mjs');
  writeFileSync(file, script, 'utf8');
  const r = spawnSync(process.execPath, [file], { cwd: ROOT, encoding: 'utf8', timeout: 60000, env: { PATH: process.env.PATH, DB_PATH: dbDir, SYSTEMROOT: process.env.SYSTEMROOT } });
  const line = (r.stderr || '').split('\n').find((l) => l.startsWith('OUT:'));
  assert.ok(line, `Kindprozess ohne Ergebnis (exit ${r.status}).\nstdout: ${r.stdout}\nstderr: ${r.stderr}`);
  results = JSON.parse(line.slice(4));
});
after(() => { try { rmSync(work, { recursive: true, force: true }); } catch { /* Temp räumt das System */ } });

describe('F2-01/02 Das funktioniert', () => {
  it('F2-01 Lokaler Speicher leer (z. B. von Safari nach 7 Tagen gelöscht), gleiches Cookie → Stand kommt vom Server zurück', () => {
    assert.deepEqual(results.restore, { done: [1], screen: 'welcome-back', blocks: 3, adopted: true });
  });

  it('F2-02 Server hat mehr Blöcke UND mehr Fortschritt → wird übernommen', () => {
    assert.deepEqual(results.moreBlocks, { blocks: 3, adopted: true, chose: 'server' });
  });

  it('F2-06 Lokal hat mehr Fortschritt → lokal gewinnt, Server wird beim Speichern nachgezogen', () => {
    assert.deepEqual(results.localAhead, { chose: 'lokal+streak', serverDoneAfterSave: [1, 2] });
  });
});

describe('F2-03 gleich viele Blöcke, Server ist weiter (Teil 6, F009 Variante A: behoben)', () => {
  it('Vorher: mergeStates wählte den Server, der Reducer lehnte ab (Blockzahl), das nächste Speichern überschrieb den Server mit dem älteren Stand. Jetzt: derselbe Maßstab (countProgress) → übernommen', () => {
    assert.deepEqual(results.sameCountServerAhead, { chose: 'server', adopted: true, clientDone: [1, 2], serverDoneAfterSave: [1, 2] });
  });
  it('SOLL: Fortschritt aus dem Server-Stand kommt an und bleibt auf dem Server erhalten', () => {
    assert.deepEqual(results.sameCountServerAhead.clientDone, [1, 2]);
    assert.deepEqual(results.sameCountServerAhead.serverDoneAfterSave, [1, 2]);
  });
});

describe('F2-04 LÜCKE (bleibt offen, gehört zum vollen Merge C): gleich viel Fortschritt, verschiedene Blöcke', () => {
  it('Behoben: beide Seiten bleiben – Block 3 (nur auf dem Server erledigt) kommt dazu', () => {
    assert.deepEqual(results.divergent.clientDone, [1, 2, 3]);
  });
  it('SOLL: Vereinigung – Blöcke 1, 2 und 3 gelten als erledigt', () => {
    assert.deepEqual(results.divergent.serverDoneAfterSave, [1, 2, 3]);
  });
});

describe('F2-05 Karten werden pro Karte gemischt (Teil 6, F009 Variante A: behoben)', () => {
  it('Vorher: Server hat in Summe mehr Wiederholungen (7 gegen 6) → Server ersetzte alles; Karte y fiel von 4 auf 1. Jetzt: Ergebnis ist ein neues, gemischtes Objekt (Skript-Bezeichnung „lokal+streak“ meint „weder Server- noch lokales Objekt“); x = 5, y = 4', () => {
    assert.deepEqual(results.cards, { chose: 'lokal+streak', adopted: true, client: { x: 5, y: 4 }, serverAfterSave: { x: 5, y: 4 } });
  });
  it('SOLL: je Karte der höhere Stand (FSRS-Wiederholungen nur steigend): x = 5, y = 4', () => {
    assert.deepEqual(results.cards.serverAfterSave, { x: 5, y: 4 });
  });
});

describe('F2-07 Mount-Speicherlauf', () => {
  it('Behoben: Auch wenn ein alter Stand vor der Auswertung ankäme, lehnt der Server ihn ab; er behält [1, 2]', () => {
    assert.deepEqual(results.staleMount, { getResponseDone: [1, 2], serverDoneAfterMountPost: [1, 2] });
  });
});

describe('F2-08 Backup importieren', () => {
  it('Ein älteres Backup gilt als neuester Stand und überschreibt den Server (gewollt, Nr. 10 im Prüfbericht)', () => {
    assert.deepEqual(results.importOld, { clientDone: [1], serverDoneAfterSave: [1], sessions: 1 });
  });
});

describe('F2-09 Einwilligung zurücknehmen / Serverdaten löschen', () => {
  it('Stand und Sitzung sind weg; wer wieder zustimmt, bekommt einen NEUEN Nutzer mit Zähler 0 (Freigrenze setzt sich zurück)', () => {
    assert.deepEqual(results.consent, { before: { state: true, counter: 5 }, afterState: null, oldCounter: 5, newCounter: 0, newUserIsOther: true });
  });

  it('Teil 5: Einstellungen melden „Serverdaten gelöscht" nur, wenn der Server { ok: true } bestätigt (Details: tests/data-errors.test.js, DE-05)', () => {
    const src = readFileSync(join(ROOT, 'src/screens/SettingsScreen.jsx'), 'utf8').replace(/\r\n/g, '\n');
    const fn = src.slice(src.indexOf('async function handleDeleteServerData'), src.indexOf('const SETTINGS_ITEMS'));
    assert.match(fn, /deleted = result\?\.ok === true;/);
    assert.match(fn, /if \(deleted\) \{[\s\S]*lumo_cookie_consent'\);[\s\S]*setMessage\('Serverdaten gelöscht\./);
  });

  it('deleteServerState gibt bei Netzfehler null zurück (kein Fehler) – die Oberfläche kann es nicht unterscheiden', async () => {
    const sync = await import(pathToFileURL(syncCopy).href);
    const realFetch = globalThis.fetch;
    globalThis.fetch = async () => { throw new TypeError('offline'); };
    try { assert.equal(await sync.deleteServerState(), null); } finally { globalThis.fetch = realFetch; }
  });
});

describe('F2-10 Der Spiegel von buildSnapshot stimmt mit App.jsx überein', () => {
  it('gleiche Felder, gleiche Reihenfolge', () => {
    const app = readFileSync(join(ROOT, 'src/App.jsx'), 'utf8').replace(/\r\n/g, '\n');
    const body = app.slice(app.indexOf('function buildSnapshot(state)'), app.indexOf('export default function App'));
    const pairs = [...body.matchAll(/^\s+(\w+): state\.(\w+),$/gm)].map((m) => `${m[1]}:${m[2]}`);
    assert.deepEqual(pairs, [
      'projectName:topic', 'materialName:fileName', 'goalType:goalType', 'goalDate:goalDate', 'sprintMode:sprintMode', 'blocks:blocks',
      'recommendedOrder:recommendedOrder', 'subjectColor:subjectColor', 'learningStyle:learningStyle', 'subjectHistory:subjectHistory',
      'projects:projects', 'activeProjectId:activeProjectId', 'examResult:examResult', 'examResultAskedAt:examResultAskedAt',
      'blocksAnalyzedTotal:blocksAnalyzedTotal', 'sessionsTotal:sessionsTotal', 'flashcards:flashcards',
    ]);
    assert.equal(body.includes('streak'), false, 'der Client sendet kein Feld "streak" (siehe char-db-state CD-04)');
  });

  it('Start-Ablauf in App.jsx ist wie nachgespielt: IDB-Hydration, dann (nur mit Einwilligung) Abgleich über den Controller', () => {
    const app = readFileSync(join(ROOT, 'src/App.jsx'), 'utf8').replace(/\r\n/g, '\n');
    assert.match(app, /if \(importPending\) syncRef\.current\.markReplace\(\{ force: true \}\);[\s\S]{0,200}setLocalLoaded\(true\);/);
    assert.match(app, /if \(localLoaded && consent === 'accepted'\) syncRef\.current\.connect\(\);/);
    assert.match(app, /merge: mergeStates,/);
    assert.match(app, /apply: \(merged\) => dispatch\(\{ type: 'APPLY_SERVER_STATE', payload: merged \}\)/);
  });
});
