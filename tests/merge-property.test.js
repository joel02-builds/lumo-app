/**
 * Eigenschaftstest für den Abgleich beim Start (F009 Variante A, Teil 6)
 * ─────────────────────────────────────────────────────────────────────────────
 * Zufällige Stände (feste Startzahl, also wiederholbar) laufen durch den ECHTEN mergeStates und den ECHTEN
 * Reducer (HYDRATE_FROM_STORAGE). Geprüft wird, was Variante A verspricht:
 *
 *   PM-01  Keine Karte geht verloren: jede id aus lokal oder Server ist im Ergebnis, mit mindestens den
 *          Wiederholungen des besseren Standes.
 *   PM-02  Fälligkeit und FSRS-Werte bleiben zusammen: die Karte im Ergebnis ist (tief gleich) eine der beiden
 *          Eingabe-Karten, keine Feld-Mischung; es ist die mit mehr Wiederholungen.
 *   PM-03  Fortschritt sinkt nie: countProgress(Ergebnis) ≥ Maximum beider Stände.
 *   PM-04  Der Gewinner nach Fortschritt behält seine Blöcke (kein Block wird offen, den der Gewinner erledigt hat).
 *   PM-05  Altformate: Zahl in difficulty, SM-2-Karten ohne fsrs (nur reps), Karten ohne id, null-Einträge,
 *          fehlende Listen → kein Absturz, Karten bleiben unverändert.
 *   PM-06  Eingaben werden nicht verändert; zweimal zusammenführen ändert die Karten nicht mehr (stabil).
 *   PM-07  Reducer: Wird das Ergebnis des Abgleichs auf den lokalen Stand angewendet, hat danach jede Karte
 *          mindestens die Wiederholungen aus lokal UND aus dem Ergebnis; der Fortschritt sinkt nie.
 *   PM-08  Cookie-Identität und Server-Schema bleiben unberührt (Quelltext-Prüfung).
 *
 * NICHT versprochen (bewusst, voller Merge C): Blöcke zweier Stände mit gleichem Fortschritt vereinigen,
 * Löschmarkierungen. Siehe docs/F009-STUFE2-ENTWURF.md und F2-04 in tests/char-f009-stufe2.test.js.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { countProgress, cardReps } from '../src/utils/progress.js';
import { appReducer, initialState, SCREENS } from '../src/state/appReducer.js';
import { mergeCardLists } from '../src/utils/stateMerge.js';
import { lostProgress } from '../server/progressGuard.js';

const u = (p) => new URL('../' + p, import.meta.url);
let tmp; let sync;
before(async () => {
  const code = readFileSync(u('src/utils/serverSync.js'), 'utf8')
    .replace("import.meta.env.VITE_API_URL || ''", "''")
    .replace("'./progress.js'", `'${u('src/utils/progress.js').href}'`)
    .replace("'./stateMerge.js'", `'${u('src/utils/stateMerge.js').href}'`);
  assert.ok(!code.includes('import.meta'));
  tmp = mkdtempSync(join(tmpdir(), 'lumo-prop-'));
  const file = join(tmp, 'serverSync.copy.mjs');
  writeFileSync(file, code);
  sync = await import(pathToFileURL(file).href);
});
after(() => { try { rmSync(tmp, { recursive: true, force: true }); } catch { /* Temp räumt das System */ } });

// mergeStates schreibt „[Sync] …“ – hier leise
const realLog = console.log;
before(() => { console.log = () => {}; });
after(() => { console.log = realLog; });

// Kleiner, wiederholbarer Zufallsgenerator (mulberry32)
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const int = (r, n) => Math.floor(r() * n);
const pick = (r, arr) => arr[int(r, arr.length)];

const DAY = 86400000;
const BASE = Date.parse('2026-12-01T08:00:00.000Z');

/** Zufällige Karte in einem von vier Formaten (neu, Alt mit Zahl-difficulty, SM-2 ohne fsrs, Seed ohne Wiederholungen) */
function randomCard(r, id) {
  const reps = int(r, 9);
  const last = new Date(BASE + int(r, 20) * DAY).toISOString();
  const due = new Date(BASE + (int(r, 40) + 1) * DAY).toISOString();
  switch (int(r, 4)) {
    case 0: return { id, concept: 'K' + id, difficulty: pick(r, ['leicht', 'mittel', 'schwer']), lastReviewed: last, fsrs: { reps, due, stability: r() * 20, difficulty: 1 + r() * 9, state: 2 } };
    case 1: return { id, concept: 'K' + id, difficulty: 3 + r() * 6, lastReviewed: last, fsrs: { reps, due, state: 2 } };      // Alt: Zahl in difficulty
    case 2: return { id, concept: 'K' + id, reps, interval: 1 + int(r, 30), nextReview: due, easeFactor: 2.5 };               // SM-2, kein fsrs
    default: return { id, concept: 'K' + id, status: 'new', fsrs: null };
  }
}

function randomBlocks(r, n) {
  const blocks = [];
  for (let i = 1; i <= n; i++) {
    const status = pick(r, ['not-started', 'in-progress', 'completed']);
    blocks.push({ id: i, title: 'B' + i, status, confidence: status === 'completed' ? pick(r, ['sicher', 'unsicher', 'grosse_luecken']) : null });
  }
  return blocks;
}

/** Zwei Stände mit gemeinsamer Herkunft (gleiche Kartenmenge ± einzelne Karten), verschieden weit gelernt */
function randomPair(r, { legacy = false } = {}) {
  const n = 1 + int(r, 6);
  const common = Array.from({ length: 1 + int(r, 6) }, (_, i) => 'c' + i);
  const makeCards = () => {
    const cards = [];
    for (const id of common) if (r() < 0.8) cards.push(randomCard(r, id));
    if (r() < 0.5) cards.push(randomCard(r, 'nur' + int(r, 1000)));
    return cards.sort(() => r() - 0.5);
  };
  const mk = () => {
    const s = { projectName: 'Bio', blocks: randomBlocks(r, n), recommendedOrder: Array.from({ length: n }, (_, i) => i + 1), flashcards: makeCards(), sessionsTotal: int(r, 5), blocksAnalyzedTotal: n };
    if (r() < 0.5) s.streak = { days: int(r, 10), lastDate: '2026-12-0' + (1 + int(r, 8)) };
    if (legacy) {
      if (r() < 0.3) s.flashcards.push(null);
      if (r() < 0.3) s.flashcards.push({ concept: 'ohne id', fsrs: { reps: 2 } });
      if (r() < 0.3) s.blocks.push(null);
      if (r() < 0.2) delete s.flashcards;
      if (r() < 0.2) s.flashcards = undefined;
      if (r() < 0.2) delete s.sessionsTotal;
    }
    return s;
  };
  return [mk(), mk()];
}

const RUNS = 400;
const reps = (s, id) => cardReps((s?.flashcards || []).find((c) => c && c.id === id));
const idsOf = (s) => (Array.isArray(s?.flashcards) ? s.flashcards.filter((c) => c && c.id != null).map((c) => c.id) : []);
const byId = (s, id) => (s?.flashcards || []).find((c) => c && c.id === id);
const clone = (x) => JSON.parse(JSON.stringify(x));

describe('PM-01…06 mergeStates mit zufälligen Ständen', () => {
  it(`PM-01/02/03/04 ${RUNS} Paare: keine Karte geht verloren, Karten bleiben ganze Objekte, Fortschritt sinkt nie, Gewinner behält Blöcke`, () => {
    const r = rng(20261209);
    for (let i = 0; i < RUNS; i++) {
      const [local, server] = randomPair(r);
      const res = sync.mergeStates(local, server);
      const ctx = `Lauf ${i}`;

      // PM-01 Karten-Ids und Wiederholungen
      for (const id of new Set([...idsOf(local), ...idsOf(server)])) {
        const want = Math.max(reps(local, id), reps(server, id));
        assert.ok(byId(res, id), `${ctx}: Karte ${id} fehlt im Ergebnis`);
        assert.ok(reps(res, id) >= want, `${ctx}: Karte ${id} hat ${reps(res, id)} < ${want} Wiederholungen`);
        // PM-02 ganzes Objekt aus einer der beiden Quellen (Fälligkeit/FSRS bleiben zusammen)
        const cands = [byId(local, id), byId(server, id)].filter(Boolean);
        assert.ok(cands.some((c) => JSON.stringify(c) === JSON.stringify(byId(res, id))), `${ctx}: Karte ${id} ist eine Feld-Mischung`);
      }
      // PM-03 Fortschritt
      assert.ok(countProgress(res) >= Math.max(countProgress(local), countProgress(server)), `${ctx}: Fortschritt gesunken`);
      // PM-04 Erledigtes bleibt: jeder auf einer Seite erledigte Block ist es im Ergebnis
      const doneIn = (s) => [s.blocks, ...(s.projects || []).map((p) => p.blocks)].flat().filter((b) => b?.status === 'completed').map((b) => `${b.id}|${b.title}`);
      for (const key of [...doneIn(local), ...doneIn(server)]) assert.ok(doneIn(res).includes(key), `${ctx}: erledigter Block ${key} fehlt`);
      // PM-04b Der Server nimmt das Ergebnis an (sonst Dauerschleife aus 409)
      for (const side of [local, server]) assert.equal(lostProgress(side, res), null, `${ctx}: Ergebnis hat weniger als eine Seite`);
    }
  });

  it(`PM-05 ${RUNS} Paare mit Altformaten und kaputten Einträgen: kein Absturz, Karten unverändert`, () => {
    const r = rng(1209);
    for (let i = 0; i < RUNS; i++) {
      const [local, server] = randomPair(r, { legacy: true });
      let res;
      assert.doesNotThrow(() => { res = sync.mergeStates(local, server); }, `Lauf ${i}`);
      for (const id of new Set([...idsOf(local), ...idsOf(server)])) {
        assert.ok(byId(res, id), `Lauf ${i}: Karte ${id} fehlt`);
        const cands = [byId(local, id), byId(server, id)].filter(Boolean);
        assert.ok(cands.some((c) => JSON.stringify(c) === JSON.stringify(byId(res, id))), `Lauf ${i}: Karte ${id} verändert`);
      }
      for (const side of [local, server]) assert.equal(lostProgress(side, res), null, `Lauf ${i}: Ergebnis hat weniger als eine Seite`);
    }
  });

  it('PM-05b Alt-Karte mit Zahl in difficulty und SM-2-Karte ohne fsrs werden weder umgeschrieben noch verwechselt', () => {
    const alt = { id: 'a', difficulty: 4.93, fsrs: { reps: 1, due: '2026-12-05T08:00:00.000Z' } };
    const sm2 = { id: 'b', reps: 3, interval: 6, nextReview: '2026-12-09T08:00:00.000Z' };
    const res = sync.mergeStates({ blocks: [{ id: 1, status: 'completed' }], flashcards: [alt] }, { blocks: [{ id: 1, status: 'completed' }], flashcards: [sm2, { ...alt, fsrs: { reps: 4, due: '2026-12-20T08:00:00.000Z' } }] });
    assert.deepEqual(res.flashcards.find((c) => c.id === 'b'), sm2);
    assert.equal(res.flashcards.find((c) => c.id === 'a').fsrs.reps, 4, 'die weitere Version der Karte gewinnt');
    assert.equal(res.flashcards.find((c) => c.id === 'a').difficulty, 4.93, 'Zahl in difficulty bleibt, wird nicht umgeschrieben');
  });

  it('PM-06 Eingaben bleiben unverändert; ein zweiter Abgleich mit demselben Gegenstück ändert die Karten nicht mehr', () => {
    const r = rng(77);
    for (let i = 0; i < RUNS; i++) {
      const [local, server] = randomPair(r, { legacy: true });
      const l0 = JSON.stringify(local), s0 = JSON.stringify(server);
      const once = sync.mergeStates(local, server);
      assert.equal(JSON.stringify(local), l0, `Lauf ${i}: lokal verändert`);
      assert.equal(JSON.stringify(server), s0, `Lauf ${i}: Server verändert`);
      const twice = sync.mergeStates(once, server);
      assert.deepEqual(clone(twice.flashcards ?? null), clone(once.flashcards ?? null), `Lauf ${i}: nicht stabil`);
      // gleiche Stände → Karten bleiben, wie sie sind
      assert.deepEqual(clone(sync.mergeStates(local, local).flashcards ?? null), clone(local.flashcards ?? null));
    }
  });

  it('mergeCardLists: reine Funktion – gibt dieselbe Liste zurück, wenn nichts zu ergänzen ist; Reihenfolge des Gewinners bleibt', () => {
    const a = [{ id: 1, fsrs: { reps: 5 } }, { id: 2, fsrs: { reps: 1 } }];
    assert.equal(mergeCardLists(a, [{ id: 1, fsrs: { reps: 2 } }]), a);
    assert.equal(mergeCardLists(a, undefined), a);
    assert.equal(mergeCardLists(undefined, undefined), undefined);
    const m = mergeCardLists(a, [{ id: 3, fsrs: { reps: 1 } }, { id: 2, fsrs: { reps: 4 } }]);
    assert.deepEqual(m.map((c) => c.id), [1, 2, 3]);
    assert.equal(m[1].fsrs.reps, 4);
  });

  it('gleiche Wiederholungen: das spätere lastReviewed gewinnt (ganze Karte, mit ihrer Fälligkeit)', () => {
    const alt = { id: 'k', lastReviewed: '2026-12-01T08:00:00.000Z', fsrs: { reps: 3, due: '2026-12-04T08:00:00.000Z' } };
    const neu = { id: 'k', lastReviewed: '2026-12-03T08:00:00.000Z', fsrs: { reps: 3, due: '2026-12-10T08:00:00.000Z' } };
    assert.deepEqual(mergeCardLists([alt], [neu])[0], neu);
    assert.deepEqual(mergeCardLists([neu], [alt])[0], neu);
  });
});

describe('PM-07 Reducer: Ergebnis des Abgleichs auf den lokalen Stand anwenden', () => {
  const asState = (snap) => ({
    ...initialState, screen: SCREENS.DASHBOARD, topic: snap.projectName, blocks: snap.blocks.filter(Boolean), recommendedOrder: snap.recommendedOrder,
    flashcards: Array.isArray(snap.flashcards) ? snap.flashcards : [], sessionsTotal: snap.sessionsTotal || 0, blocksAnalyzedTotal: snap.blocksAnalyzedTotal || 0,
  });

  it(`${RUNS} Paare: nach HYDRATE hat jede Karte mindestens die Wiederholungen aus lokal und aus dem Ergebnis; Fortschritt sinkt nie`, () => {
    const r = rng(424242);
    for (let i = 0; i < RUNS; i++) {
      const [local, server] = randomPair(r);
      const merged = sync.mergeStates(local, server);
      const s0 = asState(local);
      const s1 = appReducer(s0, { type: 'HYDRATE_FROM_STORAGE', payload: merged });
      assert.ok(countProgress(s1) >= countProgress(s0), `Lauf ${i}: Fortschritt gesunken`);
      for (const id of new Set([...idsOf(local), ...idsOf(merged)])) {
        // Der Reducer ersetzt Karten als Ganzes; angenommen oder abgelehnt – keine Karte darf ärmer werden als lokal.
        assert.ok(byId(s1, id) || !idsOf(s0).includes(id), `Lauf ${i}: lokale Karte ${id} verschwunden`);
        assert.ok(reps(s1, id) >= reps(s0, id), `Lauf ${i}: Karte ${id} hat Wiederholungen verloren`);
      }
      // Wurde abgelehnt, obwohl das Ergebnis weiter war? Dann wäre Fortschritt der anderen Seite verloren.
      if (s1 === s0) {
        assert.ok(countProgress(merged) <= countProgress(s0), `Lauf ${i}: Ergebnis mit mehr Fortschritt wurde abgelehnt`);
        for (const id of idsOf(merged)) assert.ok(byId(s0, id) && reps(s0, id) >= reps(merged, id), `Lauf ${i}: Karte ${id} aus dem Ergebnis wurde abgelehnt`);
      }
    }
  });
});

describe('PM-08 Cookie-Identität und Server-Schema bleiben unberührt', () => {
  const src = (p) => readFileSync(u(p), 'utf8').replace(/\r\n/g, '\n');
  it('SCHEMA_VERSION bleibt 4; serverSync.js sendet weiter denselben Körper (kein baseRev, kein neues Feld)', () => {
    assert.match(src('server/db.js'), /const SCHEMA_VERSION = 4;/);
    const s = src('src/utils/serverSync.js');
    assert.doesNotMatch(s, /baseRev|\brev\b/);
    assert.match(s, /credentials: 'include'/);
  });
  it('Lade- und Speicher-Aufrufe sprechen weiter nur /api/state mit Einwilligung', () => {
    assert.match(src('src/utils/serverSync.js'), /\/api\/state/);
    assert.match(src('src/App.jsx'), /lumo_cookie_consent/); // Einwilligungsprüfung liegt unverändert in App.jsx (tests/cookie-consent.test.js)
  });
});
