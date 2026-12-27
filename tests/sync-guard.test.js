/**
 * Sync-Datenverlust: Szenarien S3–S8 mit zustandsbehaftetem Server
 * ─────────────────────────────────────────────────────────────────────────────
 *   SG-01  progressGuard: was als Verlust gilt und was nicht
 *   SG-02  Controller: nichts senden vor connect() und vor der ausgewerteten Antwort; ohne Einwilligung nie
 *   SG-03  S3, S5b, S5c, S6, S7, S8 und S4 (späte Antwort während der Wiederholung)
 *   SG-04  Fehler: onError genau einmal, Entprellen, Wiederholen nach Ladefehler, stale → neu abgleichen, Server antwortet nie
 *   SG-05  Echte Routen mit eigener Datenbank: 409 bei weniger Fortschritt, /replace erlaubt
 *   SG-06  FSRS: Der Abgleich und der Schutz ändern keine Karte
 */
import { describe, it, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { lostProgress } from '../server/progressGuard.js';
import { createSyncController, REPLACE_KEY } from '../src/utils/syncController.js';
import { appReducer, initialState, SCREENS } from '../src/state/appReducer.js';
import { calculateNextReview } from '../src/utils/fsrs.js';

const u = (p) => new URL('../' + p, import.meta.url);
let tmp; let sync; const realLog = console.log;
before(async () => {
  console.log = () => {};
  const code = readFileSync(u('src/utils/serverSync.js'), 'utf8')
    .replace("import.meta.env.VITE_API_URL || ''", "''")
    .replace("'./progress.js'", `'${u('src/utils/progress.js').href}'`)
    .replace("'./stateMerge.js'", `'${u('src/utils/stateMerge.js').href}'`);
  tmp = mkdtempSync(join(tmpdir(), 'lumo-guard-'));
  const file = join(tmp, 'serverSync.copy.mjs');
  writeFileSync(file, code);
  sync = await import(pathToFileURL(file).href);
});
after(() => { console.log = realLog; try { rmSync(tmp, { recursive: true, force: true }); } catch { /* Temp räumt das System */ } });

const wait = (ms = 25) => new Promise((r) => setTimeout(r, ms));
const clone = (x) => (x == null ? x : JSON.parse(JSON.stringify(x)));
const B = (id, status = 'not-started') => ({ id, title: 'B' + id, status, confidence: null });
const card = (id, reps) => ({ id, concept: id, fsrs: { reps, state: 2, due: '2026-12-20T08:00:00.000Z', stability: 3.2, difficulty: 5.1 } });
const snap = (blocks, extra = {}) => ({ projectName: 'Bio', blocks, recommendedOrder: blocks.map((b) => b.id), projects: [], activeProjectId: null, sessionsTotal: 0, flashcards: [], ...extra });
const empty = () => snap([], { projectName: '' });
const doneOf = (s) => [...(s?.blocks || []), ...(s?.projects || []).flatMap((p) => p.blocks || [])].filter((b) => b.status === 'completed').map((b) => b.id).sort();

/** Client + Server wie in App.jsx: apply() übernimmt und ruft save() (Speicher-Effekt). */
function world({ server = null, local = empty(), calm = true, delayLoad = false, consent = true, loadFails = 0 } = {}) {
  const w = { server: clone(server), local: clone(local), calm, consent, log: [], errors: 0, store: new Map(), release: null, failLoads: loadFails };
  w.sync = createSyncController({
    load: async () => {
      w.log.push('GET');
      if (w.failLoads > 0) { w.failLoads -= 1; return null; }
      const answer = { state: clone(w.server) };
      if (delayLoad) await new Promise((r) => { w.release = r; });
      return answer;
    },
    send: async (snapshot, { replace }) => {
      if (!replace && lostProgress(w.server, snapshot)) { w.log.push('409'); return 'stale'; }
      w.log.push(replace ? 'REPLACE' : 'POST');
      w.server = clone(snapshot);
      return 'ok';
    },
    merge: (a, b) => sync.mergeStates(a, b),
    getSnapshot: () => w.local,
    canApply: () => w.calm,
    apply: (merged) => { w.log.push('APPLY'); w.local = clone(merged); w.sync.save(w.local); },
    allowed: () => w.consent,
    onError: () => { w.errors += 1; },
    storage: { getItem: (k) => w.store.get(k) ?? null, setItem: (k, v) => w.store.set(k, v), removeItem: (k) => w.store.delete(k) },
    debounceMs: 5,
    retryMs: 0,
  });
  w.change = (next) => { w.local = clone(next); w.sync.save(w.local); };
  w.writes = () => w.log.filter((e) => e === 'POST' || e === 'REPLACE').length;
  return w;
}

describe('SG-01 progressGuard', () => {
  const stored = snap([B(1, 'completed'), B(2)], { sessionsTotal: 2, flashcards: [card('a', 3), card('neu', 0)] });
  it('leer, fehlender erledigter Block, weniger Sitzungen, weniger Wiederholungen → Verlust', () => {
    assert.equal(lostProgress(stored, empty()), 'leer');
    assert.equal(lostProgress(stored, { ...stored, blocks: [B(1), B(2)] }), 'erledigte-bloecke');
    assert.equal(lostProgress(stored, { ...stored, sessionsTotal: 1 }), 'sitzungen');
    assert.equal(lostProgress(stored, { ...stored, flashcards: [card('a', 2)] }), 'karten');
    assert.equal(lostProgress(stored, { ...stored, flashcards: [] }), 'karten');
  });
  it('kein Verlust: erster Stand, Fachwechsel (erledigter Block wandert in projects), ungelernte Karte weg, mehr Fortschritt', () => {
    assert.equal(lostProgress(null, empty()), null);
    assert.equal(lostProgress(stored, { ...stored, blocks: [B(7)], projects: [{ id: 'p', blocks: [B(1, 'completed')] }] }), null);
    assert.equal(lostProgress(stored, { ...stored, flashcards: [card('a', 3)] }), null);
    assert.equal(lostProgress(stored, { ...stored, blocks: [B(1, 'completed'), B(2, 'completed')], sessionsTotal: 3 }), null);
  });
});

describe('SG-02 Nichts senden, bevor abgeglichen ist', () => {
  const server = snap([B(1, 'completed'), B(2)]);
  it('Speicher-Effekt vor connect() (IndexedDB noch nicht gelesen): weder laden noch senden', async () => {
    const w = world({ server });
    w.change(empty());
    w.sync.online();
    await wait();
    assert.deepEqual(w.log, []);
  });
  it('ohne Einwilligung: connect, save und markReplace tun nichts', async () => {
    const w = world({ server, consent: false });
    await w.sync.connect();
    w.sync.markReplace({ force: true });
    w.change(empty());
    await wait();
    assert.deepEqual(w.log, []);
    assert.equal(w.store.size, 0);
  });
  it('Einwilligung nachträglich weg (Serverdaten gelöscht): kein weiteres Senden', async () => {
    const w = world({ server, local: server });
    await w.sync.connect(); await wait();
    const n = w.writes();
    w.consent = false;
    w.change(snap([B(1, 'completed'), B(2, 'completed')]));
    await wait();
    assert.equal(w.writes(), n);
  });
});

describe('SG-03 Szenarien', () => {
  it('S5b lokal leer, Antwort spät: kein POST vor der Antwort; danach steht der Server-Stand auf beiden Seiten', async () => {
    const server = snap([B(1, 'completed'), B(2, 'completed'), B(3)], { sessionsTotal: 2 });
    const w = world({ server, delayLoad: true });
    const done = w.sync.connect();
    w.change(empty());
    await wait();
    assert.equal(w.writes(), 0);
    assert.deepEqual(w.server, server);
    w.release(); await done; await wait();
    assert.deepEqual(doneOf(w.server), [1, 2]);
    assert.deepEqual(doneOf(w.local), [1, 2]);
  });

  it('S5c Zustimmung samt lokalem Speicher verloren, neues Fach angelegt, dann „Ja, gerne“: nichts geht verloren', async () => {
    const server = snap([B(1, 'completed'), B(2, 'completed')], { sessionsTotal: 2 });
    const neu = snap([{ id: 1, title: 'Neu 1', status: 'not-started' }], { projectName: 'Chemie' });
    const w = world({ server, local: neu, consent: false });
    w.change(neu); await wait();
    assert.deepEqual(w.log, []);
    w.consent = true;
    await w.sync.connect(); await wait();
    assert.deepEqual(doneOf(w.server), [1, 2]);
    assert.deepEqual(w.local.blocks.map((b) => b.title), ['Neu 1'], 'das gerade angelegte Fach bleibt vorne');
    assert.equal(w.local.projectName, 'Chemie');
    assert.deepEqual(w.local.projects.map((p) => p.topic), ['Bio'], 'das alte Fach steht unter „Andere Fächer“');
  });

  it('S6 lokal älter, gleiche Blockzahl: Server behält Block 1 als erledigt', async () => {
    const w = world({ server: snap([B(1, 'completed'), B(2)], { sessionsTotal: 1 }), local: snap([B(1), B(2)]) });
    await w.sync.connect(); await wait();
    assert.deepEqual(doneOf(w.server), [1]);
    assert.deepEqual(doneOf(w.local), [1]);
  });

  it('S3 gleich viel Fortschritt, verschiedene Blöcke: danach sind 1, 2 und 3 erledigt', async () => {
    const w = world({ server: snap([B(1, 'completed'), B(2), B(3, 'completed')]), local: snap([B(1, 'completed'), B(2, 'completed'), B(3)]) });
    await w.sync.connect(); await wait();
    assert.deepEqual(doneOf(w.server), [1, 2, 3]);
    assert.deepEqual(doneOf(w.local), [1, 2, 3]);
  });

  it('S7 Backup-Import (älter) mit Zustimmung: ersetzt den Server über den eigenen Pfad, ohne zu mischen', async () => {
    const backup = snap([B(1, 'completed'), B(2), B(3)], { sessionsTotal: 1 });
    const w = world({ server: snap([B(1, 'completed'), B(2, 'completed'), B(3, 'completed')], { sessionsTotal: 3 }), local: backup });
    w.sync.markReplace({ force: true });
    await w.sync.connect(); await wait();
    assert.deepEqual(w.log, ['REPLACE']);
    assert.deepEqual(w.server, backup);
    assert.equal(w.store.has(REPLACE_KEY), false, 'Markierung ist danach weg');
  });

  it('S8 Fach löschen mit Zustimmung: Server verliert es wirklich und es kommt nicht zurück', async () => {
    const chemie = { id: 'c', topic: 'Chemie', blocks: [B(9, 'completed')] };
    const state = snap([B(1, 'completed')], { projects: [chemie], sessionsTotal: 2 });
    const w = world({ server: state, local: state });
    await w.sync.connect(); await wait();
    w.sync.markReplace();
    w.change({ ...state, projects: [] });
    await wait();
    assert.deepEqual(w.server.projects, []);
    assert.equal(w.log.at(-1), 'REPLACE');
    const w2 = world({ server: w.server, local: w.local });
    await w2.sync.connect(); await wait();
    assert.deepEqual(w2.local.projects, []);
  });

  it('S8b Löschen, App sofort geschlossen: beim nächsten Start wird der Löschstand gesendet, nicht zurückgemischt', async () => {
    const state = snap([B(1, 'completed')], { projects: [{ id: 'c', blocks: [B(9, 'completed')] }] });
    const w = world({ server: state, local: { ...state, projects: [] } });
    w.store.set(REPLACE_KEY, '1');
    await w.sync.connect(); await wait();
    assert.deepEqual(w.log, ['REPLACE']);
    assert.deepEqual(w.server.projects, []);
  });

  it('S4 Antwort kommt während der Karteikarten-Wiederholung: nichts übernehmen, nichts senden; erst in ruhiger Ansicht', async () => {
    const w = world({ server: snap([B(1, 'completed'), B(2, 'completed')], { flashcards: [card('a', 4)] }), local: snap([B(1), B(2)], { flashcards: [card('a', 1)] }), calm: false });
    await w.sync.connect(); await wait();
    w.change({ ...w.local, flashcards: [card('a', 2)] });
    await wait();
    assert.deepEqual(w.log, ['GET']);
    w.calm = true; w.sync.screenChanged(); await wait();
    assert.equal(w.log[1], 'APPLY');
    assert.equal(w.server.flashcards[0].fsrs.reps, 4);
    assert.deepEqual(doneOf(w.server), [1, 2]);
  });

  it('S4 im Reducer: APPLY_SERVER_STATE wechselt die Ansicht nie, außer aus dem leeren Start', () => {
    const payload = snap([B(1, 'completed')], { flashcards: [card('a', 2)] });
    for (const screen of [SCREENS.SESSION, SCREENS.FLASHCARDS, SCREENS.ANALYZING, SCREENS.MATERIAL_CONFIRMATION, SCREENS.DASHBOARD, SCREENS.EXAM_RESULT]) {
      const s = { ...initialState, screen, blocks: [B(1)] };
      assert.equal(appReducer(s, { type: 'APPLY_SERVER_STATE', payload }).screen, screen, screen);
    }
    assert.equal(appReducer(initialState, { type: 'APPLY_SERVER_STATE', payload }).screen, SCREENS.WELCOME_BACK);
  });

  it('„Meine Fächer“ ist offen: Das übernommene Fach steht sofort in der Liste, „+ Neues Fach“ und „Weiter lernen“ verlieren nichts', () => {
    const work = { projectName: 'Bio', activeProjectId: 'p1', goalType: 'exam', goalDate: '2027-02-01', examResult: 'gut' };
    const open = { ...initialState, screen: SCREENS.PROJECTS };
    for (const type of ['APPLY_SERVER_STATE', 'ADOPT_SNAPSHOT']) {
      // Die Liste kennt das Fach noch nicht
      const s = appReducer(open, { type, payload: snap([B(1, 'completed'), B(2)], work) });
      assert.deepEqual([s.screen, s.projects.map((p) => [p.id, p.topic, p.goalDate, p.examResult, doneOf(p)])], [SCREENS.PROJECTS, [['p1', 'Bio', '2027-02-01', 'gut', [1]]]], type);
      const fresh = appReducer(s, { type: 'START_NEW_PROJECT' });
      assert.deepEqual([fresh.blocks, doneOf(fresh)], [[], [1]], type);
      // Die Liste kennt es nur in einer älteren Fassung
      const other = { id: 'p2', topic: 'Chemie', blocks: [{ ...B(1), title: 'Atom' }] }; const old = { id: 'p1', topic: 'Bio', blocks: [B(1), B(2)] };
      const t = appReducer(open, { type, payload: snap([B(1, 'completed'), B(2)], { ...work, projects: [old, other] }) });
      assert.deepEqual(t.projects.map((p) => p.id), ['p1', 'p2'], type); assert.equal(t.projects[1], other, 'anderes Fach unberührt');
      const loaded = appReducer(t, { type: 'LOAD_PROJECT', payload: 'p1' });
      assert.deepEqual([doneOf({ blocks: loaded.blocks }), loaded.goalDate, loaded.examResult], [[1], '2027-02-01', 'gut'], type);
      // Zweimal übernommen: derselbe Eintrag. Mit neuem Zeitstempel schrieben zwei Tabs endlos hin und her.
      assert.equal(appReducer(t, { type, payload: { ...snap(t.blocks, work), projects: t.projects } }).projects[0], t.projects[0], type);
    }
  });

  it('in jeder anderen Ansicht bleibt die Liste, wie sie übernommen wurde; ohne Fach im Arbeitsstand auch in „Meine Fächer“', () => {
    const projects = [{ id: 'p2', topic: 'Chemie', blocks: [{ ...B(1), title: 'Atom' }] }];
    for (const screen of [SCREENS.DASHBOARD, SCREENS.SETTINGS, SCREENS.WEAK_SPOTS]) assert.equal(appReducer({ ...initialState, screen, blocks: [B(1)] }, { type: 'APPLY_SERVER_STATE', payload: snap([B(1, 'completed')], { activeProjectId: 'p1', projects }) }).projects.length, 1, screen);
    assert.deepEqual(appReducer({ ...initialState, screen: SCREENS.PROJECTS }, { type: 'APPLY_SERVER_STATE', payload: snap([], { projects }) }).projects, projects);
  });

  it('S4 App.jsx: Lerneinheit, Karteikarten, Analyse und Bestätigung gelten nicht als ruhig', () => {
    const app = readFileSync(u('src/App.jsx'), 'utf8');
    const calm = app.match(/const CALM_SCREENS = \[([^\]]*)\]/)[1];
    for (const name of ['SESSION', 'FLASHCARDS', 'ANALYZING', 'MATERIAL_CONFIRMATION', 'EXAM_RESULT', 'ONBOARDING']) {
      assert.doesNotMatch(calm, new RegExp(`SCREENS\\.${name}\\b`), name);
    }
  });
});

describe('SG-04 Fehlerwege', () => {
  const server = snap([B(1, 'completed')]);
  it('Laden scheitert: nichts wird gesendet; die nächste Änderung versucht es erneut', async () => {
    const w = world({ server, local: snap([B(1)]), loadFails: 1 });
    await w.sync.connect(); await wait();
    assert.equal(w.writes(), 0);
    w.change(snap([B(1)])); await wait();
    assert.deepEqual(doneOf(w.server), [1]);
    assert.ok(w.writes() >= 1);
  });
  it('Entprellen: zwei Änderungen kurz nacheinander → ein POST mit dem letzten Stand', async () => {
    const w = world({ server: null, local: snap([B(1)]) });
    await w.sync.connect(); await wait();
    const n = w.writes();
    w.change(snap([B(1), B(2)]));
    w.change(snap([B(1), B(2), B(3)]));
    await wait();
    assert.equal(w.writes(), n + 1);
    assert.equal(w.server.blocks.length, 3);
  });
  it('Senden scheitert → onError genau einmal; Erfolg → nie', async () => {
    let errors = 0; let ok = false;
    const c = createSyncController({ load: async () => ({ state: null }), send: async () => (ok ? 'ok' : 'fail'), merge: (a) => a, getSnapshot: () => ({}),
      canApply: () => true, apply: () => {}, allowed: () => true, onError: () => { errors += 1; }, storage: { getItem: () => null }, debounceMs: 1 });
    await c.connect(); await wait();
    assert.equal(errors, 1);
    ok = true; c.save({ n: 1 }); await wait();
    assert.equal(errors, 1);
  });
  it('Server ist inzwischen weiter (anderer Tab): 409 → neu abgleichen → erneut senden, ohne Fehlerbanner', async () => {
    const w = world({ server: null, local: snap([B(1), B(2)]) });
    await w.sync.connect(); await wait();
    w.server = snap([B(1, 'completed'), B(2)]);
    w.change(snap([B(1), B(2, 'completed')])); await wait(60);
    assert.deepEqual(doneOf(w.server), [1, 2]);
    assert.equal(w.errors, 0);
  });
  it('Server antwortet nie: Laden, Löschen und Senden geben nach 60 Sekunden auf, statt für immer zu warten', async () => {
    const realFetch = globalThis.fetch; mock.timers.enable({ apis: ['setTimeout'] });
    const settle = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
    globalThis.fetch = (url, { signal } = {}) => new Promise((_, fail) => signal?.addEventListener('abort', () => fail(new Error('abgebrochen'))));
    try {
      for (const [name, call, gaveUp] of [['Laden', () => sync.loadServerState(), null], ['Senden', () => sync.sendServerState({}), 'fail'], ['Löschen', () => sync.deleteServerState(), null]]) {
        let result = 'wartet'; call().then((r) => { result = r; });
        await settle(); mock.timers.tick(59_999); await settle(); assert.equal(result, 'wartet', name);
        mock.timers.tick(1); await settle(); assert.equal(result, gaveUp, name);
      }
    } finally { globalThis.fetch = realFetch; mock.timers.reset(); }
  });
});

describe('SG-05 Echte Routen (eigene Datenbank)', () => {
  let server; let base; let dir; let cookie;
  before(async () => {
    dir = mkdtempSync(join(tmpdir(), 'lumo-guard-db-'));
    process.env.DB_PATH = dir; // muss vor dem Import des Servers stehen
    process.env.ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY || 'test-key-sync-guard';
    process.env.NODE_ENV = 'test';
    const { app } = await import('../server/index.js');
    server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
    base = `http://127.0.0.1:${server.address().port}`;
  });
  after(async () => { await new Promise((r) => server.close(r)); try { rmSync(dir, { recursive: true, force: true }); } catch { /* Windows hält die Datei noch */ } });

  const call = async (path, state) => {
    const res = await fetch(base + path, { method: state ? 'POST' : 'GET', headers: { ...(state ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}) }, body: state ? JSON.stringify({ state }) : undefined });
    cookie = res.headers.get('set-cookie')?.split(';')[0] || cookie;
    return { status: res.status, body: await res.json() };
  };

  it('erster Stand wird angenommen; weniger Fortschritt → 409 mit ruhigem Text; /replace ersetzt', async () => {
    assert.deepEqual((await call('/api/state', snap([B(1, 'completed'), B(2)]))).body, { ok: true });
    const rejected = await call('/api/state', empty());
    assert.equal(rejected.status, 409);
    assert.deepEqual(rejected.body, { error: 'Auf dem Server liegt ein neuerer Lernstand.', code: 'less_progress' });
    assert.deepEqual(doneOf((await call('/api/state')).body.state), [1]);
    assert.deepEqual((await call('/api/state/replace', empty())).body, { ok: true });
    assert.deepEqual((await call('/api/state')).body.state.blocks, []);
  });

  it('Fach gelöscht (Karten mit Wiederholungen weg): ohne Löschmarkierung lehnt /api/state ab, /replace nimmt es an', async () => {
    // Ohne erledigten Block, damit wirklich die Karten den Ausschlag geben.
    const subject = (id) => ({ id, blocks: [B(1)] });
    const stored = { ...initialState, blocks: [B(1)], activeProjectId: 'p-b', projects: [subject('p-a'), subject('p-b')], sessionsTotal: 0,
      flashcards: [{ ...card('a1', 3), projectId: 'p-a' }, { ...card('b1', 2), projectId: 'p-b' }, card('alt', 4)] };
    const after = appReducer(stored, { type: 'DELETE_PROJECT', payload: 'p-a' });
    assert.equal(lostProgress(stored, after), 'karten');
    const left = async () => (await call('/api/state')).body.state.flashcards.map((c) => c.id);
    const { deletions, ...oldApp } = after; // so schickt ihn eine ältere App-Version
    assert.deepEqual((await call('/api/state/replace', stored)).body, { ok: true });
    assert.equal((await call('/api/state', oldApp)).status, 409);
    assert.deepEqual((await call('/api/state/replace', oldApp)).body, { ok: true });
    assert.deepEqual(await left(), ['b1', 'alt']);
    // Mit Markierung ist der Verlust erklärt: auch der normale Weg nimmt ihn an.
    assert.ok(deletions.subjects['p-a'] > 0);
    assert.deepEqual((await call('/api/state/replace', stored)).body, { ok: true });
    assert.deepEqual((await call('/api/state', after)).body, { ok: true });
    assert.deepEqual(await left(), ['b1', 'alt']);
  });

  it('/replace prüft wie /api/state (kein Objekt → 400) und nimmt große Stände an (über 100 KB)', async () => {
    assert.equal((await call('/api/state/replace', 'x')).status, 400);
    const big = snap([B(1)], { flashcards: Array.from({ length: 400 }, (_, i) => ({ ...card('k' + i, 1), explanation: 'x'.repeat(500) })) });
    assert.deepEqual((await call('/api/state/replace', big)).body, { ok: true });
  });
});

describe('SG-06 FSRS bleibt unverändert', () => {
  const review = (c, quality, at) => ({ ...c, ...calculateNextReview(c, quality), lastReviewed: at });
  const later = '2027-01-10T08:00:00.000Z';

  it('Wiederholung einer echten SM-2-Altkarte (repetitions) und einer FSRS-Karte: der Server nimmt sie an, der Abgleich behält sie', () => {
    const legacy = { id: 'b', difficulty: 'leicht', repetitions: 3, interval: 6, easeFactor: 2.5, nextReview: '2026-12-09T08:00:00.000Z', lastReviewed: '2026-12-03T08:00:00.000Z' };
    for (const c of [legacy, { ...card('a', 4), lastReviewed: '2026-12-03T08:00:00.000Z' }]) {
      const done = review(c, 2, later);
      assert.equal(lostProgress({ flashcards: [c] }, { flashcards: [done] }), null, c.id);
      assert.deepEqual(sync.mergeStates(snap([B(1)], { flashcards: [done] }), snap([B(1)], { flashcards: [c] })).flashcards, [done], c.id);
    }
  });

  it('defekte Karte (FSRS verwirft die Zählung) und Karte nur mit reps: die neue Wiederholung wird angenommen', () => {
    const broken = { id: 'k', fsrs: { reps: 5, state: 9 }, lastReviewed: '2026-12-03T08:00:00.000Z' };
    const repsOnly = { id: 'r', reps: 3, interval: 6, easeFactor: 2.5, lastReviewed: '2026-12-03T08:00:00.000Z' };
    for (const c of [broken, repsOnly]) assert.equal(lostProgress({ flashcards: [c] }, { flashcards: [review(c, 2, later)] }), null, c.id);
  });

  it('Gegenprobe: älterer Stand mit weniger Wiederholungen bleibt ein Verlust', () => {
    const stored = { ...card('a', 4), lastReviewed: '2026-12-09T08:00:00.000Z' };
    const older = { ...card('a', 1), lastReviewed: '2026-12-03T08:00:00.000Z' };
    assert.equal(lostProgress({ flashcards: [stored] }, { flashcards: [older] }), 'karten');
    assert.equal(lostProgress({ flashcards: [stored] }, { flashcards: [{ ...card('a', 2), lastReviewed: later }] }), 'karten');
  });

  it('Abgleich übernimmt jede Karte als Ganzes; FSRS-Werte, Fälligkeit und Alt-Formate sind bitgleich', () => {
    const fsrsCard = card('a', 4);
    const legacy = { id: 'b', difficulty: 4.93, reps: 3, interval: 6, nextReview: '2026-12-09T08:00:00.000Z' };
    const local = snap([B(1)], { flashcards: [card('a', 1), legacy] });
    const server = snap([B(1, 'completed')], { flashcards: [fsrsCard] });
    const before = [clone(local), clone(server)];
    const merged = sync.mergeStates(local, server);
    assert.deepEqual(merged.flashcards.find((c) => c.id === 'a'), fsrsCard);
    assert.deepEqual(merged.flashcards.find((c) => c.id === 'b'), legacy);
    lostProgress(server, merged);
    assert.deepEqual([local, server], before, 'Eingaben unverändert');
    const s = appReducer({ ...initialState, screen: SCREENS.DASHBOARD, blocks: [B(1)] }, { type: 'APPLY_SERVER_STATE', payload: merged });
    assert.deepEqual(s.flashcards, merged.flashcards);
  });
});
