/**
 * Bewertungen der Kartenphase sofort sichern (src/utils/ratingJournal.js, Reducer RATE_CARD / APPLY_ROUND / APPLY_LEFT_ROUNDS).
 * Vorher lagen sie bis zum Ende der Runde nur im Arbeitsspeicher: Neu laden, „frei nachfragen“ oder Pause warf sie weg.
 *   RJ-01  Jeder Tipp steht sofort im gespeicherten Stand und zählt genau einmal, egal wie die Runde endet (echte App)
 *   RJ-02  Ende einer normalen Runde: byte-gleich zum bisherigen Weg, 200 Zufallsstände mit alten Kartenformen
 *   RJ-03  Genau einmal: Reducer zweimal, Runde zweimal, schon von einem anderen Tab nachgeholt
 *   RJ-04  Nachgeholte Runde: Uhrzeit des Tipps, frische Karten bleiben unberührt, kaputte Einträge stören nicht
 *   RJ-05  Offene Bewertungen verlassen das Gerät nie und ändern das gespeicherte Format nur, solange sie offen sind
 */
import { after, before, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { appReducer, createInitialState, initialState, SCREENS } from '../src/state/appReducer.js';
import { calculateNextReview } from '../src/utils/fsrs.js';
import { findRateTarget } from '../src/utils/rateTarget.js';
import { cleanRounds, newRoundId } from '../src/utils/ratingJournal.js';
import { createSyncController } from '../src/utils/syncController.js';
import { createTester } from './random/run.js';

const NOW = Date.parse('2026-12-23T10:00:00.000Z');
const json = JSON.stringify;
const card = (id, concept, extra = {}) => ({
  id, concept, question: `${id}?`, answer: 'A', blockId: 1, blockTitle: 'Zelle', projectId: 'p-a', status: 'review', difficulty: 'leicht', _algorithm: 'fsrs6', lastReview: '2026-12-10T08:00:00.000Z',
  fsrs: { due: '2026-12-20T08:00:00.000Z', stability: 9.5, difficulty: 4.1, elapsed_days: 1, scheduled_days: 3, learning_steps: 0, reps: 3, lapses: 0, state: 2, last_review: '2026-12-10T08:00:00.000Z' }, ...extra,
});
const session = (flashcards, extra = {}) => ({
  ...initialState, screen: SCREENS.SESSION, topic: 'Bio', activeProjectId: 'p-a', currentBlockId: 1,
  blocks: [{ id: 1, title: 'Zelle', status: 'in-progress' }, { id: 2, title: 'Kern', status: 'not-started' }], flashcards, ...extra,
});
const rate = (state, round, concept, quality, at = NOW) => appReducer(state, { type: 'RATE_CARD', round, concept, quality, at });
const end = (state, round, now = NOW) => appReducer(state, { type: 'APPLY_ROUND', round, now });
const left = (state, now = NOW) => appReducer(state, { type: 'APPLY_LEFT_ROUNDS', now });
const reps = (state, id) => state.flashcards.find((c) => c.id === id).fsrs.reps;
/** Eine Runde, die von einer früheren Seite stammt: wie gespeichert und neu geladen. */
const reloaded = (state) => createInitialState(JSON.parse(json({ ...state, projectName: state.topic, pendingRounds: state.pendingRounds.map((r) => ({ ...r, id: `alt-${r.id}` })) })));

describe('RJ-01 echte App: Runde unterbrochen', { concurrency: false }, () => {
  let tester; before(async () => { tester = await createTester(); }); after(() => tester.stop());
  const seeded = (steps) => steps.map((s, i) => ({ seed: 100 + i, ...s }));
  const cards = [{ op: 'fach', m: 1, n: 1, then: 'ansehen' }, { op: 'pruefen', b: 0, qs: [2, 2], unsicher: true }, { op: 'warten', ms: 20000 }];
  const tap = (q) => ({ op: 'karte', q, b: 0 });
  for (const [name, steps] of [
    ['Absturz direkt nach dem Tipp', [tap(2), { op: 'neuladen', crash: true }]],
    ['zweimal neu geladen', [tap(3), { op: 'neuladen' }, { op: 'neuladen' }]],
    ['„Nochmal“ und dann neu geladen', [tap(0), { op: 'neuladen' }]],
    ['„Nochmal“, dann „Gut“, dann Pause: eine Bewertung', [tap(0), tap(2), { op: 'pause' }]],
    ['zwei Karten, dann „frei nachfragen“ und Abschlussfrage', [tap(2), tap(1), { op: 'fragen', b: 0, weiter: true }]],
    ['Pause, neu begonnen, wieder Pause: zwei Runden, zwei Bewertungen', [tap(2), { op: 'pause' }, tap(2), { op: 'pause' }]],
    ['jeder Knopf der Karte doppelt getippt, dann neu geladen', [{ op: 'lernen', b: 0 }, { ...tap(1), doppelt: true }, { op: 'neuladen' }]],
    ['IndexedDB nicht lesbar', [tap(2), { op: 'speicher', mode: 'lesefehler' }, { op: 'neuladen' }]],
    ['mit Einwilligung und langsamem Server', [{ op: 'einwilligung', an: true }, tap(2), { op: 'netz', mode: 'langsam' }, { op: 'neuladen' }]],
    ['nach drei Tagen zurück', [tap(2), { op: 'neuladen', crash: true }, { op: 'tage', n: 3 }]],
  ]) {
    it(name, async () => {
      const seen = []; const found = await tester.run(seeded([...cards, ...steps]), { trace: ({ u }) => seen.push(u.world.local()) });
      assert.deepEqual(found, []);
      assert.ok(seen.some((p) => p?.pendingRounds?.length === 1), 'kein Tipp stand als offene Runde im gespeicherten Stand');
      assert.ok(!('pendingRounds' in seen.at(-1)), 'die Runde ist angewendet und weg');
    });
  }
});

/** Der Weg bis Dezember 2026 (App.jsx, handleSaveCardResults) am Ende der Runde. */
function asBefore(state, answers, where = { blockId: 1, blockTitle: 'Zelle', projectId: 'p-a' }) {
  const updates = [];
  for (const [concept, q] of Object.entries(answers)) {
    const c = findRateTarget(state.flashcards, concept, where); if (!c) continue;
    updates.push({ id: c.id, updates: calculateNextReview(c, q) });
  }
  return updates.length ? appReducer(state, { type: 'UPDATE_FLASHCARDS_BATCH', payload: updates }) : state;
}

describe('RJ-02 Ende einer normalen Runde', () => {
  it('200 Zufallsstände: Karten byte-gleich zum bisherigen Weg, auch SM-2-Karten und Karten ohne Fach', () => {
    mock.timers.enable({ apis: ['Date'], now: NOW });
    let rated = 0, old = 0;
    try {
      const rng = (seed) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      for (let seed = 1; seed <= 200; seed++) {
        const r = rng(seed); const pick = (v) => v[Math.floor(r() * v.length)];
        const cards = Array.from({ length: 2 + Math.floor(r() * 7) }, (_, i) => {
          const base = card(`k${i}`, pick(['A', 'a ', 'B', 'C', 'D']), {
            blockId: pick([1, 1, 1, 2]), blockTitle: pick(['Zelle', 'Zelle', 'Kern']), projectId: pick(['p-a', 'p-a', 'p-b', undefined]), aspect: pick([undefined, 'verstehen', 'anwenden']),
            status: pick(['new', 'learning', 'review', 'mastered']), difficulty: pick(['leicht', 6.25]),
          });
          if (r() < 0.6) return base;
          const { fsrs, _algorithm, ...sm2 } = base;
          return { ...sm2, easeFactor: 1.3 + r(), interval: 1 + Math.floor(r() * 20), repetitions: Math.floor(r() * 7), nextReview: '2026-12-21T08:00:00.000Z' };
        });
        const state = session(cards); const answers = {}; let next = state;
        for (const concept of ['A', 'B', 'C'].slice(0, 1 + Math.floor(r() * 3))) {
          if (r() < 0.3) next = rate(next, 'r1', concept, 0); // „Nochmal“ zuerst: Es zählt der letzte Tipp
          answers[concept] = pick([0, 1, 2, 3]); next = rate(next, 'r1', concept, answers[concept]);
          assert.equal(next.flashcards, state.flashcards, 'während der Runde ändert sich keine Karte');
        }
        const now = asBefore(state, answers); const done = end(next, 'r1');
        assert.equal(json(done.flashcards), json(now.flashcards), `Startwert ${seed}`);
        assert.deepEqual(done.pendingRounds, []);
        done.flashcards.forEach((c, i) => { if (c !== cards[i]) { rated++; if (!cards[i].fsrs) old++; } });
      }
    } finally { mock.timers.reset(); }
    assert.ok(rated > 60 && old > 15, `bewertet ${rated}, davon SM-2 ${old}`);
  });
  it('die Runde behält Fach und Block vom ersten Tipp, auch wenn inzwischen ein anderes Fach aktiv ist', () => {
    let s = rate(session([card('k1', 'A'), card('k2', 'A', { projectId: 'p-b' })]), 'r1', 'A', 2);
    s = end({ ...s, activeProjectId: 'p-b', blocks: [{ id: 1, title: 'Fremd' }] }, 'r1');
    assert.equal(reps(s, 'k1'), 4); assert.equal(reps(s, 'k2'), 3);
  });
});

describe('RJ-03 genau einmal', () => {
  const base = session([card('k1', 'A'), card('k2', 'B')]);
  it('Reducer zweimal mit derselben Aktion: gleiches Ergebnis', () => {
    const rateIt = { type: 'RATE_CARD', round: 'r1', concept: 'A', quality: 2, at: NOW };
    const s = appReducer(base, rateIt); assert.equal(json(appReducer(base, rateIt)), json(s)); assert.equal(json(appReducer(s, rateIt)), json(s));
    const applyIt = { type: 'APPLY_ROUND', round: 'r1', now: NOW };
    const done = appReducer(s, applyIt); assert.equal(json(appReducer(s, applyIt)), json(done)); assert.equal(appReducer(done, applyIt), done, 'die Runde ist weg, nichts ändert sich mehr');
    const other = reloaded(s); assert.equal(json(left(other)), json(left(other))); const once = left(other); assert.equal(left(once), once);
  });
  it('unbekannte Runde und Runde ohne passende Karte: keine Karte ändert sich', () => {
    assert.equal(end(base, 'gibt-es-nicht'), base);
    const s = end(rate(base, 'r1', 'Z', 2), 'r1'); assert.equal(s.flashcards, base.flashcards); assert.deepEqual(s.pendingRounds, []);
  });
  it('ein anderer Tab hat die Runde schon nachgeholt: Sie zählt nicht noch einmal, spätere Tipps schon', () => {
    let mine = rate(base, 'r1', 'A', 2, NOW - 60_000);
    const other = left(reloaded(mine)); assert.equal(reps(other, 'k1'), 4);
    mine = appReducer(mine, { type: 'ADOPT_SNAPSHOT', payload: { flashcards: other.flashcards } }); // so übernimmt die Sitzung den fremden Stand
    mine = end(rate(mine, 'r1', 'B', 3, NOW - 30_000), 'r1');
    assert.equal(reps(mine, 'k1'), 4); assert.equal(reps(mine, 'k2'), 4);
  });
  it('Server-Stand trifft im selben Moment ein, noch mit dem Stand vor der Bewertung abgeglichen: Sie zählt trotzdem, einmal', () => {
    const start = rate(session([card('a', 'A'), card('b', 'B'), card('c', 'C')]), 'r1', 'A', 2);
    const { pendingRounds, ...before } = JSON.parse(json({ ...start, projectName: start.topic })); // was der Abgleich kannte
    const merged = { ...before, projects: [{ id: 'p-x', topic: 'Chemie', blocks: [{ id: 1, title: 'Atom' }] }], flashcards: [before.flashcards[0], { ...before.flashcards[1], fsrs: { ...before.flashcards[1].fsrs, reps: 7 } }, card('x', 'X', { projectId: 'p-x' })], deletions: { cards: { c: NOW } } };
    const done = appReducer(end(start, 'r1'), { type: 'RETURN_TO_DASHBOARD' });
    const s = appReducer(done, { type: 'APPLY_SERVER_STATE', payload: merged });
    assert.deepEqual(s.flashcards.map((c) => [c.id, c.fsrs.reps]), [['a', 4], ['b', 7], ['x', 3]], 'a bewertet, b vom Server, c gelöscht, x neu');
    assert.equal(json(s.flashcards[0]), json(done.flashcards[0])); assert.deepEqual([s.projects.length, s.pendingRounds], [1, []]);
    assert.deepEqual(appReducer(s, { type: 'APPLY_SERVER_STATE', payload: merged }), s, 'zweimal: gleiches Ergebnis');
    for (const payload of [null, undefined, { ...merged, flashcards: undefined }]) assert.equal(reps(appReducer(done, { type: 'APPLY_SERVER_STATE', payload }), 'a'), 4);
  });
  it('eigene laufende Runde ist keine übrig gebliebene', () => {
    const id = newRoundId(); const s = rate(base, id, 'A', 2);
    assert.equal(left(s), s); assert.notEqual(newRoundId(), id);
  });
});

describe('RJ-04 nachgeholte Runde', () => {
  it('rechnet mit der Uhrzeit des Tipps, nicht mit der des Neustarts', () => {
    const at = NOW - 3 * 864e5; const s = left(reloaded(rate(session([card('k1', 'A')]), 'r1', 'A', 2, at)));
    const done = s.flashcards[0];
    assert.equal(done.lastReview, new Date(at).toISOString()); assert.equal(done.lastReviewed, new Date(at).toISOString());
    mock.timers.enable({ apis: ['Date'], now: at });
    try { assert.equal(json(done), json({ ...card('k1', 'A'), ...calculateNextReview(card('k1', 'A'), 2), lastReviewed: new Date(at).toISOString() })); } finally { mock.timers.reset(); }
  });
  // Ob ein Tipp schon zählt, sagt die Zahl der Wiederholungen beim Tipp. Runden ohne sie gab es nur vor der zweiten Gegenprüfung:
  // Für sie gilt weiter die Uhrzeit. Mehr dazu, auch mit verstellter Uhr: wrong-clock.test.js.
  const withoutCount = (s) => ({ ...s, pendingRounds: s.pendingRounds.map((r) => ({ ...r, ratings: Object.fromEntries(Object.entries(r.ratings).map(([c, { q, at }]) => [c, { q, at }])) })) });
  it('Karte seither schon bewertet: zählt nicht doppelt; Uhr war verstellt: zählt trotzdem', () => {
    const at = NOW - 60_000; const open = reloaded(rate(session([card('k1', 'A')]), 'r1', 'A', 2, at));
    const since = (lastReview, count) => ({ ...open, flashcards: [card('k1', 'A', { lastReview, fsrs: { ...card('k1', 'A').fsrs, reps: count } })] });
    const later = new Date(at + 1000).toISOString();
    assert.equal(reps(left(since(later, 4)), 'k1'), 4); assert.equal(reps(left(since('2031-01-01T00:00:00.000Z', 3)), 'k1'), 4);
    assert.equal(reps(left(withoutCount(since(later, 3))), 'k1'), 3); assert.equal(reps(left(withoutCount(since('2031-01-01T00:00:00.000Z', 3))), 'k1'), 4);
  });
  it('als Karteikarte wiederholt, bevor die alte Runde nachgeholt ist: Beides zählt, und die Runde trotzdem nie zweimal', () => {
    const review = (s, id) => { const c = s.flashcards.find((x) => x.id === id); return appReducer(s, { type: 'UPDATE_FLASHCARD', payload: { id, updates: calculateNextReview(c, 0), quality: 0 } }); }; // „Keine Ahnung“: gemeistert wäre sie kein Ziel mehr
    const open = reloaded(rate(rate(session([card('k1', 'A'), card('k2', 'B')]), 'r1', 'A', 2, NOW - 60_000), 'r1', 'B', 2, NOW - 50_000));
    const early = review(review(open, 'k1'), 'k1'); assert.deepEqual([reps(early, 'k1'), reps(early, 'k2')], [5, 3]);
    const all = left(early); assert.deepEqual([reps(all, 'k1'), reps(all, 'k2'), all.pendingRounds], [6, 4, []]);
    const again = left({ ...all, pendingRounds: early.pendingRounds }); assert.deepEqual([reps(again, 'k1'), reps(again, 'k2')], [6, 4], 'ein anderer Tab hat sie nachgeholt');
    const old = review(withoutCount(open), 'k1'); assert.equal(json(old.pendingRounds), json(withoutCount(open).pendingRounds), 'Runden ohne die Angabe bleiben, wie sie sind');
  });
  it('Karte inzwischen gemeistert, weil beide Gerätespeicher zusammenkamen: Der Tipp galt genau ihr und zählt', () => {
    const open = reloaded(rate(session([card('k1', 'A'), card('k2', 'B')]), 'r1', 'A', 2, NOW - 60_000)); const with1 = (extra) => ({ ...open, flashcards: [card('k1', 'A', extra), open.flashcards[1]] });
    const done = left(with1({ status: 'mastered' })); assert.deepEqual([reps(done, 'k1'), reps(done, 'k2'), done.pendingRounds], [4, 3, []]);
    const again = left({ ...done, pendingRounds: open.pendingRounds }); assert.equal(reps(again, 'k1'), 4, 'nie zweimal');
    const gone = left({ ...open, flashcards: [open.flashcards[1]] }); assert.deepEqual([gone.flashcards.length, reps(gone, 'k2')], [1, 3], 'gelöscht: nichts zu zählen');
    const before = withoutCount(with1({ status: 'mastered' })); assert.equal(reps(left(before), 'k1'), 3, 'alte Runden nennen keine Karte: wie bisher');
  });
  it('dieselbe Karte in zwei Runden offen: Beide Tipps zählen, egal wann die erste nachgeholt wird', () => {
    const cards = () => session([card('k1', 'A')]); const both = (s) => rate(rate(s, 'r1', 'A', 0, NOW - 60_000), 'r2', 'A', 0, NOW - 30_000);
    const all = left(reloaded(both(cards()))); assert.deepEqual([reps(all, 'k1'), all.pendingRounds], [5, []], 'beide Seiten zu, dann beide nachgeholt');
    // Die zweite Runde läuft schon, wenn die erste nachgeholt wird; danach endet auch diese Seite mittendrin
    const own = newRoundId(); const one = rate({ ...reloaded(rate(cards(), 'r1', 'A', 0, NOW - 60_000)), currentBlockId: 1 }, own, 'A', 0, NOW - 30_000);
    const caughtUp = left(one); assert.deepEqual([reps(caughtUp, 'k1'), caughtUp.pendingRounds.map((r) => r.id)], [4, [own]]);
    assert.equal(reps(left(reloaded(caughtUp)), 'k1'), 5); assert.equal(reps(end(caughtUp, own), 'k1'), 5);
  });
  it('mitten in der Runde kommt ein weiterer Stand derselben Karte an, dann endet die Seite: Der Tipp zählt trotzdem', () => {
    const own = newRoundId(); const open = rate(session([card('k1', 'A'), card('k2', 'B')]), own, 'A', 0, NOW - 60_000);
    const payload = { projectName: 'Bio', activeProjectId: 'p-a', blocks: open.blocks, flashcards: [card('k1', 'A', { fsrs: { ...card('k1', 'A').fsrs, reps: 4 } }), card('k2', 'B')], _newerThanLs: true };
    const next = appReducer(open, { type: 'HYDRATE_FROM_STORAGE', payload }); assert.equal(reps(next, 'k1'), 4);
    const again = left(reloaded(next)); assert.deepEqual([reps(again, 'k1'), reps(again, 'k2')], [5, 3]); assert.equal(reps(end(next, own), 'k1'), 5);
  });
  it('Karte erst nach dem Tipp entstanden (beim Abschluss des Blocks): bleibt unbewertet wie bisher', () => {
    const fresh = card('neu', 'A', { fsrs: undefined, status: 'new', lastReview: undefined, createdAt: new Date(NOW - 1000).toISOString() });
    const open = { ...reloaded(rate(session([]), 'r1', 'A', 2, NOW - 60_000)), flashcards: [fresh] };
    for (const s of [left(open), left(withoutCount(open))]) { assert.equal(json(s.flashcards[0]), json(fresh)); assert.deepEqual(s.pendingRounds, []); }
  });
  it('kaputte Einträge werden übergangen, der Rest zählt', () => {
    const good = { id: 'x', projectId: 'p-a', blockId: 1, blockTitle: 'Zelle', ratings: { A: { q: 2, at: NOW }, B: 'kaputt', C: { q: 'x', at: NOW }, D: { q: 1 } } };
    for (const bad of [null, 'x', 5, {}, [null, 'x', {}, { id: 'y' }, { id: 'z', ratings: null }, { id: 'w', ratings: [] }]]) assert.deepEqual(cleanRounds(bad), []);
    assert.deepEqual(cleanRounds([null, good]), [{ ...good, ratings: { A: { q: 2, at: NOW } } }]);
    // Beim Laden fallen leere Karten seit der Gegenprüfung weg (broken-lists.test.js). Rechnen muss der Reducer trotzdem mit ihnen können.
    const loaded = createInitialState({ projectName: 'Bio', activeProjectId: 'p-a', blocks: [{ id: 1, title: 'Zelle' }], flashcards: [card('k1', 'A')], pendingRounds: [7, good] });
    const s = left({ ...loaded, flashcards: [null, ...loaded.flashcards] });
    assert.equal(s.flashcards[1].fsrs.reps, 4);
  });
  it('offene Runden überstehen Speichern, Fachwechsel, „Neues Fach“, fremde Stände und den Server-Stand', () => {
    const s = { ...rate(session([card('k1', 'A')]), 'r1', 'A', 2), screen: SCREENS.DASHBOARD };
    for (const action of [{ type: 'SAVE_CURRENT_PROJECT' }, { type: 'START_NEW_PROJECT' }, { type: 'DELETE_PROJECT', payload: 'p-a' }, { type: 'RETURN_TO_DASHBOARD' },
      { type: 'ADOPT_SNAPSHOT', payload: { flashcards: [] } }, { type: 'APPLY_SERVER_STATE', payload: { blocks: [], pendingRounds: [] } }]) {
      assert.deepEqual(appReducer(s, action).pendingRounds, s.pendingRounds, action.type);
    }
    const later = appReducer(s, { type: 'HYDRATE_FROM_STORAGE', payload: { ...s, projectName: 'Bio', sessionsTotal: 9, pendingRounds: [{ id: 'idb', projectId: 'p-a', blockId: 1, blockTitle: 'Zelle', ratings: { A: { q: 1, at: 1 } } }] } });
    assert.deepEqual(later.pendingRounds.map((r) => r.id), ['idb'], 'der übernommene Stand bestimmt, was offen ist');
  });
});

describe('RJ-05 Format und Server', () => {
  const app = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const from = app.indexOf('function buildSnapshot');
  const buildSnapshot = new Function(`${app.slice(from, app.indexOf('\n}\n', from) + 2)}; return buildSnapshot;`)();
  it('ohne offene Runde steht im gespeicherten Stand genau dasselbe wie vorher', () => {
    const state = session([card('k1', 'A')]);
    assert.equal(json(buildSnapshot(state)).includes('pendingRounds'), false);
    const open = JSON.parse(json(buildSnapshot(rate(state, 'r1', 'A', 2))));
    assert.deepEqual(open.pendingRounds, [{ id: 'r1', projectId: 'p-a', blockId: 1, blockTitle: 'Zelle', ratings: { A: { q: 2, at: NOW, card: 'k1', reps: 3 } } }]);
    const { pendingRounds, ...rest } = open; assert.equal(json(rest), json(buildSnapshot(state)));
  });
  it('alter Stand ohne das Feld lädt mit leerer Liste', () => { assert.deepEqual(createInitialState({ blocks: [{ id: 1 }] }).pendingRounds, []); assert.deepEqual(initialState.pendingRounds, []); });
  it('die Sicherung zum Server enthält keine offenen Bewertungen (echtes serverSync.js, siehe auch rules.js)', () => {
    const source = readFileSync(new URL('../src/utils/serverSync.js', import.meta.url), 'utf8');
    assert.match(source, /const \{ fileBase64, materialText, pendingRounds, \.\.\.syncState \} = state;/);
  });
  it('eine Bewertung allein löst keine zusätzliche Sicherung aus; ändert sich eine Karte, wird gesendet', async () => {
    const sent = []; const store = new Map(); let snapshot = { blocks: [1], flashcards: ['a'] };
    const sync = createSyncController({
      load: async () => ({ state: null }), send: async (s) => { sent.push(s); return 'ok'; }, merge: (l) => l, getSnapshot: () => snapshot, canApply: () => true, apply() {}, allowed: () => true,
      storage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) }, debounceMs: 1,
    });
    const settle = () => new Promise((r) => { setTimeout(r, 15); });
    await sync.connect(); await settle(); assert.equal(sent.length, 1);
    sync.save({ ...snapshot, pendingRounds: [{ id: 'r' }] }); await settle(); assert.equal(sent.length, 1);
    snapshot = { ...snapshot, flashcards: ['b'] }; sync.save(snapshot); await settle(); assert.equal(sent.length, 2);
  });
});
