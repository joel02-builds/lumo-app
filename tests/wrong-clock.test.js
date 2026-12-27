/**
 * Falsche Geräteuhr (zweite Gegenprüfung, 24.12.2026): Die Uhr geht vor oder nach (von Hand gestellt, leerer Akku) und wird
 * später richtig gestellt. Zeiten im gespeicherten Stand liegen dann in der Zukunft. Das darf nichts kosten. Dieselben Fehler
 * als Abläufe in der echten App: tests/random/cases.js (Teil 7), zufällig: Startwerte ab CLOCK_FROM (tests/random/steps.js).
 *   UH-01  Karte: FSRS rechnet weiter, statt bei null zu beginnen; gesunde Karten wie bisher
 *   UH-02  Nachgeholte Runde: jede Bewertung genau einmal, egal wie die Uhr bei Karte, Tipp und Neuladen stand
 *   UH-03  Gelöschte Karte bleibt weg, auch wenn sie „in der Zukunft“ entstand; ein altes Fach ohne Nummer auch
 *   UH-04  Backup: gilt als neuer als alles, was der Server als gelöscht kennt
 *   UH-05  Abgleich: Nach einem Fehlschlag geht es weiter, auch wenn die Uhr zurückgestellt wurde
 *   UH-06  Wiederholter Block: Beim Zusammenführen zweier Stände gilt sein neues Ergebnis, nicht das alte
 */
import { afterEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { fsrs, generatorParameters } from 'ts-fsrs';
import { appReducer, createInitialState, initialState, SCREENS } from '../src/state/appReducer.js';
import { qualityToRating, reviewAt } from '../src/utils/fsrs.js';
import { asRestored, isRestoredAfter, joinMarks } from '../src/utils/deletions.js';
import { joinStores, withBook } from '../src/utils/joinStores.js';
import { applyRounds } from '../src/utils/ratingJournal.js';
import { mergeStates } from '../src/utils/stateMerge.js';
import { resolveSnapshots } from '../src/utils/tabSync.js';
import { createSyncController } from '../src/utils/syncController.js';
import { planSave } from '../server/progressGuard.js';

const DAY = 864e5;
const NOW = Date.parse('2026-12-23T10:00:00.000Z');
const CLOCKS = [-400, -3, -0.5, 0, 0.5, 3, 400].map((days) => days * DAY);
const iso = (ms) => new Date(ms).toISOString();
const json = JSON.stringify;
const wire = (v) => JSON.parse(json(v)); // wie gespeichert oder gesendet
const quiet = (run) => { const log = console.log; console.log = () => {}; try { return run(); } finally { console.log = log; } };
const setClock = (ms) => { mock.timers.reset(); mock.timers.enable({ apis: ['Date'], now: ms }); };
afterEach(() => mock.timers.reset());

const card = (id, extra = {}) => ({ id, concept: id, question: `${id}?`, answer: 'A', blockId: 1, blockTitle: 'Zelle', projectId: 'p-a', status: 'review', difficulty: 'leicht', ...extra });
/** Schon wiederholt, zuletzt um `at`. */
const reviewed = (id, at, extra) => card(id, { _algorithm: 'fsrs6', lastReview: iso(at), lastReviewed: iso(at),
  fsrs: { due: iso(at + 3 * DAY), stability: 9.5, difficulty: 4.1, elapsed_days: 1, scheduled_days: 3, learning_steps: 0, reps: 3, lapses: 0, state: 2, last_review: iso(at) }, ...extra });
const block = (id, title, status = 'completed') => ({ id, title, status, confidence: null, ...(status === 'completed' ? { completedAt: iso(NOW - DAY) } : {}) });
const subject = (id, blocks) => ({ id, topic: `Fach ${id}`, goalType: 'understand', blocks, recommendedOrder: blocks.map((b) => b.id), savedAt: iso(NOW - DAY) });
const reps = (c) => c.fsrs?.reps ?? 0;

describe('UH-01 Karte bei verstellter Uhr', () => {
  it('Uhr steht vor der letzten Wiederholung: eine Wiederholung mehr, Lernstand bleibt, Termin zählt ab jetzt', () => {
    for (const back of [1 / 24, 0.4, 0.5, 1, 3, 400]) for (const q of [0, 1, 2, 3]) {
      const now = new Date(NOW - back * DAY); const next = reviewAt(reviewed('k', NOW), q, now);
      const where = `${back} Tage zurück, Bewertung ${q}`;
      assert.equal(next._algorithm, 'fsrs6', where); assert.equal(next.fsrs.reps, 4, where);
      assert.equal(next.lastReview, now.toISOString(), where);
      assert.ok(q === 0 ? next.fsrs.lapses === 1 : next.fsrs.stability >= 9, `${where}: Stabilität ${next.fsrs.stability}`);
      assert.ok(new Date(next.fsrs.due) > now && new Date(next.fsrs.due) - now < 60 * DAY, `${where}: fällig ${next.nextReview}`);
    }
  });
  it('auch eine SM-2-Karte, deren letzte Wiederholung in der Zukunft liegt', () => {
    const old = card('alt', { easeFactor: 2.5, interval: 6, repetitions: 3, nextReview: iso(NOW + 9 * DAY), lastReview: iso(NOW + 3 * DAY) });
    const next = reviewAt(old, 2, new Date(NOW)); assert.equal(next._algorithm, 'fsrs6'); assert.equal(next.fsrs.reps, 4);
  });
  it('gesunde Karten: genau das Ergebnis von ts-fsrs, und die Eingabe bleibt, wie sie ist', () => {
    const f = fsrs(generatorParameters({ enable_fuzz: true }));
    for (const ago of [0, 1 / 1440, 0.2, 1, 3, 30, 400]) for (const q of [0, 1, 2, 3]) {
      const c = reviewed('k', NOW - ago * DAY); const before = json(c); const now = new Date(NOW);
      assert.equal(json(reviewAt(c, q, now).fsrs), json(f.repeat(c.fsrs, now)[qualityToRating(q)].card), `vor ${ago} Tagen, Bewertung ${q}`);
      assert.equal(json(c), before);
    }
  });
});

describe('UH-02 nachgeholte Runde', () => {
  const session = (flashcards) => ({ ...initialState, screen: SCREENS.SESSION, topic: 'Bio', activeProjectId: 'p-a', currentBlockId: 1, blocks: [block(1, 'Zelle', 'in-progress')], flashcards });
  const rate = (s, concept, quality, at) => appReducer(s, { type: 'RATE_CARD', round: 'alt-1', concept, quality, at });
  const left = (s, now) => appReducer(s, { type: 'APPLY_LEFT_ROUNDS', now });
  const reload = (s) => createInitialState(wire({ ...s, projectName: s.topic }));

  it('Karte, Tipp und Neuladen bei je eigener Uhr: Die Bewertung zählt genau einmal', () => {
    for (const made of CLOCKS) for (const tapped of CLOCKS) for (const loaded of CLOCKS) for (const known of [true, false]) {
      const where = `Uhr bei Karte ${made / DAY}, Tipp ${tapped / DAY}, Neuladen ${loaded / DAY}, ${known ? 'schon wiederholt' : 'neu'}`;
      const c = known ? reviewed('A', NOW + made, { createdAt: iso(NOW + made) }) : card('A', { createdAt: iso(NOW + made) });
      const open = reload(rate(session([c]), 'A', 2, NOW + tapped + 60_000)); const now = NOW + loaded + 120_000;
      const done = left(open, now);
      assert.equal(reps(done.flashcards[0]), reps(c) + 1, where); assert.deepEqual(done.pendingRounds, [], where);
      assert.ok(Date.parse(done.flashcards[0].lastReviewed) <= now, `${where}: Wiederholung liegt nicht in der Zukunft`);
      // Kommt dieselbe Runde noch einmal (z. B. aus dem zweiten Speicher), zählt sie nicht wieder.
      const again = left({ ...done, pendingRounds: open.pendingRounds }, now + 1000);
      assert.equal(json(again.flashcards), json(done.flashcards), `${where}: doppelt gezählt`);
    }
  });
  it('seit dem Tipp wiederholt, oder die Karte entstand erst danach: zählt nicht, egal was die Uhr sagt', () => {
    for (const later of CLOCKS) {
      const open = reload(rate(session([reviewed('A', NOW - DAY)]), 'A', 2, NOW));
      const rated = { ...open, flashcards: open.flashcards.map((c) => ({ ...c, ...reviewAt(c, 3, new Date(NOW + later)) })) };
      assert.equal(json(left(rated, NOW + later).flashcards), json(rated.flashcards), `schon wiederholt, Uhr ${later / DAY}`);
      const none = reload(rate(session([]), 'A', 2, NOW)); const born = { ...none, flashcards: [card('A', { createdAt: iso(NOW + later) })] };
      assert.equal(left(born, NOW + later).flashcards, born.flashcards, `erst danach entstanden, Uhr ${later / DAY}`);
    }
  });
  it('Bewertung ohne FSRS-Ergebnis (defekte Karte): auch sie zählt nicht zweimal', () => {
    const warn = console.warn; console.warn = () => {};
    try {
      const open = reload(rate(session([reviewed('A', NOW - DAY, { fsrs: { state: 99, reps: 'x' } })]), 'A', 2, NOW)); const done = left(open, NOW + 1000);
      assert.equal(done.flashcards[0]._algorithm, 'fallback');
      assert.equal(json(left({ ...done, pendingRounds: open.pendingRounds }, NOW + 2000).flashcards), json(done.flashcards));
    } finally { console.warn = warn; }
  });
});

const base = (extra = {}) => ({ projectName: 'Fach A', goalType: 'understand', blocks: [block(1, 'A1')], recommendedOrder: [1], activeProjectId: 'A', sessionsTotal: 3, blocksAnalyzedTotal: 4,
  projects: [subject('A', [block(1, 'A1')]), subject('B', [block(1, 'B1')])], flashcards: [reviewed('a', NOW - DAY, { projectId: 'A' }), reviewed('b', NOW - DAY, { projectId: 'B' })], ...extra });
const snapshotOf = (s) => wire({ projectName: s.topic, goalType: s.goalType, blocks: s.blocks, recommendedOrder: s.recommendedOrder, projects: s.projects, activeProjectId: s.activeProjectId, flashcards: s.flashcards,
  sessionsTotal: s.sessionsTotal, blocksAnalyzedTotal: s.blocksAnalyzedTotal, deletions: s.deletions || undefined, restoredAt: s.restoredAt || undefined });
const act = (snapshot, action) => snapshotOf(appReducer(createInitialState(wire(snapshot)), action));
const has = (s) => [...s.projects.map((p) => p.id), ...s.flashcards.map((c) => c.id)].sort().join(' ');
let seq = 0;
const send = (stored, state, options) => planSave(wire(stored), wire(state), { sync: { by: 'x', seq: (seq += 1) }, ...options });

describe('UH-02b Bewertung, die nur im Buch steht (localStorage nahm den Stand nicht mehr auf)', () => {
  const cards = { neu: () => card('k'), wiederholt: () => reviewed('k', NOW - DAY), 'in der Zukunft wiederholt': () => reviewed('k', NOW + 400 * DAY - 7) }; // nie dieselbe Millisekunde wie der Tipp
  for (const [name, make] of Object.entries(cards)) {
    it(`zählt genau einmal, egal wie die Uhr bei Tipp und Neuladen stand (Karte ${name})`, () => quiet(() => {
      for (const atTap of CLOCKS) for (const atLoad of CLOCKS) for (const isThere of [true, false]) {
        const where = `Uhr beim Tipp ${atTap / DAY}, beim Laden ${atLoad / DAY} Tage, in IndexedDB ${isThere}`; const n = reps(make());
        const at = NOW + atTap; const now = NOW + atLoad + 5000; const book = [{ card: 'k', q: 2, at, reps: n }, { card: 'k', q: 1, at: at + 1000, reps: n + 1 }];
        // Dazu eine offene Runde: Ihr Tipp galt der Karte, wie sie der Stand kannte. Er zählt auch noch.
        const round = { id: 'r', projectId: 'p-a', blockId: 1, blockTitle: 'Zelle', ratings: { k: { q: 3, at: NOW + 500, card: 'k', reps: n } } };
        const old = { ...initialState, projects: [subject('p-a', [block(1, 'Zelle')])], flashcards: [make()] };
        const state = withBook({ ...old, pendingRounds: [round] }, book, now);
        assert.equal(reps(state.flashcards[0]), n + 2, where); assert.ok(Date.parse(state.flashcards[0].lastReview) <= now, where);
        assert.equal(withBook(state, book, now + DAY), state, `${where}: beim zweiten Start noch einmal`);
        assert.equal(reps(applyRounds(state, state.pendingRounds, { now, left: true }).flashcards[0]), n + 3, `${where}: die offene Runde`);
        const { data } = joinStores(state, isThere ? old : { ...old, flashcards: [] }, { book, counted: [], now });
        assert.equal(reps(data.flashcards[0]), n + 3, `${where}: mit IndexedDB zusammen`);
      }
    }));
  }
  it('Steht sie schon im Stand, bleibt er dasselbe Objekt; ein altes Buch ohne Wiederholungszahl ändert nichts', () => {
    const state = { ...initialState, flashcards: [reviewed('k', NOW), null, card('m')] };
    for (const book of [[], [{ card: 'k', q: 2, at: NOW, reps: 2 }], [{ card: 'k', q: 2, at: NOW, reps: 3 }], [{ card: 'k', q: 2, at: NOW - DAY }], [{ card: 'weg', q: 2, at: NOW, reps: 0 }]]) assert.equal(withBook(state, book, NOW), state, json(book));
    for (const broken of [null, {}, { flashcards: 'x' }]) assert.equal(withBook(broken, [{ card: 'k', q: 2, at: NOW, reps: 0 }], NOW), broken);
  });
});

describe('UH-03 Karte gelöscht', () => {
  const remove = (id) => ({ type: 'REMOVE_FLASHCARD', payload: id });
  it('sie entstand bei vorgehender Uhr: bleibt weg, der Server nimmt es an', () => quiet(() => {
    for (const made of CLOCKS) for (const clock of CLOCKS) {
      const where = `entstanden ${made / DAY}, gelöscht ${clock / DAY}`; setClock(NOW + clock);
      const before = base({ flashcards: [reviewed('a', NOW + made, { projectId: 'A', createdAt: iso(NOW + made) }), reviewed('b', NOW - DAY, { projectId: 'B' })] });
      const after = act(before, remove('a'));
      assert.equal(has(after), 'A B b', where); assert.ok(send(before, after).state, `${where}: Der Server lehnt ab`);
      assert.equal(has(mergeStates(after, wire(before))), 'A B b', `${where}: vom Server zurück`); assert.equal(has(mergeStates(wire(before), after)), 'A B b', where);
    }
  }));
  it('Nummer aus alter Zeit zum zweiten Mal vergeben und wieder gelöscht: bleibt weg', () => quiet(() => {
    const again = base({ flashcards: [card('1-0', { projectId: 'A', createdAt: iso(NOW - DAY) })], deletions: { cards: { '1-0': NOW - 9 * DAY } } });
    assert.equal(has(createInitialState(wire(again))), '1-0 A B', 'die neue Karte ist eine andere als die gelöschte');
    assert.equal(has(mergeStates(act(again, remove('1-0')), wire(again))), 'A B');
  }));
});

describe('UH-03b altes Fach ohne Nummer gelöscht', () => {
  it('sein Block wurde bei falscher Uhr erledigt: Es bleibt weg, auch aus einer Kopie, die noch keine Nummer hat', () => quiet(() => {
    for (const done of CLOCKS) for (const clock of CLOCKS) {
      const where = `erledigt ${done / DAY}, gelöscht ${clock / DAY}`; setClock(NOW + clock);
      const old = wire({ projectName: 'Bio', goalType: 'understand', blocks: [{ ...block(1, 'Zelle'), completedAt: iso(NOW + done) }], projects: [], flashcards: [], sessionsTotal: 1 });
      let state = act(old, { type: 'SAVE_CURRENT_PROJECT' }); state = act(state, { type: 'DELETE_PROJECT', payload: state.activeProjectId });
      for (const both of [[state, old], [old, state]]) { const s = mergeStates(...both.map(wire)); assert.deepEqual([(s.blocks ?? []).length, (s.projects ?? []).length], [0, 0], where); }
    }
  }));
});

describe('UH-04 Backup', () => {
  const removeB = { type: 'DELETE_PROJECT', payload: 'B' };
  /** Auf dem Server ist B gelöscht, um `at`. `restored`: Dort wurde schon einmal ein Backup eingespielt. */
  const serverWithout = (at, restored) => { setClock(at); return act(restored ? { ...base(), restoredAt: at } : base(), removeB); };
  for (const [name, deleted, imported, restored] of [
    ['Beim Löschen ging die Uhr vor', 400 * DAY, 0], ['beim Einspielen geht sie nach', 0, -3 * DAY], ['Uhr richtig', -DAY, 0], ['schon einmal eingespielt, da ging sie vor', 400 * DAY, 0, true],
  ]) {
    it(`${name}: Fach und Karten aus dem Backup bleiben, auch nach der Einwilligung`, () => quiet(() => {
      const server = serverWithout(NOW + deleted, restored); assert.equal(has(server), 'A a');
      setClock(NOW + imported);
      const local = wire(asRestored(base(), null)); // Gerät war leer, die Markierung kennt nur der Server
      // Einwilligung danach: Der Stand vom Server kommt dazu …
      const merged = wire(mergeStates(wire(local), wire(server))); assert.equal(has(merged), 'A B a b');
      const stored = send(server, merged); assert.ok(stored.state); assert.equal(has(stored.state), 'A B a b');
      // … oder sie war schon da, und das Backup ersetzt ihn (POST /api/state/replace).
      const replaced = send(server, local, { replace: true }); assert.equal(has(replaced.state), 'A B a b');
      // Danach Gelöschtes bleibt gelöscht, egal welche Seite zuerst.
      for (const [mine, theirs] of [[merged, stored.state], [local, replaced.state], [local, wire(server)]]) {
        const later = act(mine, removeB); assert.equal(has(later), 'A a');
        for (const both of [mergeStates(wire(later), wire(theirs)), mergeStates(wire(later), wire(mine))]) assert.equal(has(both), 'A a');
        const next = send(theirs, later); const final = next.state ?? send(theirs, mergeStates(wire(later), wire(theirs))).state;
        assert.equal(has(final), 'A a', 'auf dem Server');
      }
    }));
  }
  it('vor der Einwilligung nach dem Einspielen gelöscht: bleibt gelöscht, obwohl der Server ein Datum aus der Zukunft kennt', () => quiet(() => {
    const server = { ...base(), deletions: { cards: { x: NOW + 400 * DAY } } }; setClock(NOW);
    const local = act(asRestored(base(), null), removeB);
    const merged = mergeStates(wire(local), wire(server)); assert.equal(has(merged), 'A a'); assert.equal(has(send(server, merged).state), 'A a');
  }));
  it('zweimal eingespielt, die Uhr dazwischen zurückgestellt: Das zweite gilt als das neuere, auch im anderen Tab', () => {
    setClock(NOW); const first = wire(asRestored(base(), null)); setClock(NOW - 3 * DAY);
    const second = wire(asRestored(base({ sessionsTotal: 1 }), first));
    assert.equal(isRestoredAfter(second, first), true); assert.equal(isRestoredAfter(first, second), false);
    assert.equal(resolveSnapshots(first, second).sessionsTotal, 1);
  });
  it('anderer Tab mit einer Löschmarkierung aus der Zukunft: Das Backup gilt trotzdem ganz', () => {
    setClock(NOW + 400 * DAY); const old = act(base(), removeB); setClock(NOW); const restored = wire(asRestored(base(), null));
    assert.equal(has(resolveSnapshots(old, restored)), 'A B a b'); assert.equal(has(resolveSnapshots(restored, old)), 'A B a b');
  });
  it('Uhr richtig: Am Stand und an den Markierungen ändert der Abgleich nichts zusätzlich', () => quiet(() => {
    const server = serverWithout(NOW - DAY); setClock(NOW); const local = wire(asRestored(base(), null));
    assert.equal(mergeStates(wire(local), wire(server)).restoredAt, local.restoredAt);
    assert.deepEqual(joinMarks(local, server), { deletions: null, restoredAt: local.restoredAt });
  }));
});

describe('UH-06 wiederholter Block', () => {
  const work = (at) => createInitialState({ projectName: 'Bio', activeProjectId: 'p-a', blocks: [{ ...block(1, 'Zelle'), confidence: 'unsicher', goodPoints: ['alt'], completedAt: iso(at) }], projects: [], flashcards: [card('k1')], sessionsTotal: 1 });
  const finish = (state) => appReducer(state, { type: 'BLOCK_FINISHED', blockId: 1, status: 'sicher', goodPoints: ['neu'], uncertainPoints: [] });
  const saved = (s) => wire({ projectName: s.topic, activeProjectId: s.activeProjectId, blocks: s.blocks, projects: s.projects, flashcards: s.flashcards, sessionsTotal: s.sessionsTotal });
  const result = (s) => [s.blocks[0].confidence, s.blocks[0].goodPoints];
  it('die Uhr ging beim ersten Mal vor oder geht beim zweiten Mal nach: Das neue Ergebnis bleibt, egal welcher Stand die Grundlage ist', () => quiet(() => {
    for (const first of CLOCKS) for (const second of CLOCKS) {
      setClock(NOW + second); const old = work(NOW - DAY + first); const next = finish(old); const where = `erst ${first / DAY}, dann ${second / DAY} Tage`;
      assert.deepEqual(result(next), ['sicher', ['neu']], where);
      assert.deepEqual(result(mergeStates(saved(next), saved(old))), ['sicher', ['neu']], where); assert.deepEqual(result(mergeStates(saved(old), saved(next))), ['sicher', ['neu']], where);
      const ahead = { ...saved(old), sessionsTotal: 5 }; assert.deepEqual(result(mergeStates(saved(next), ahead)), ['sicher', ['neu']], `${where}, der alte Stand ist sonst weiter`);
    }
  }));
  it('Daten einer älteren App-Version: Vorne steht das neue Ergebnis mit dem früheren Datum, in der Fächerliste noch das alte mit dem späteren. Der Abgleich dreht das nicht um', () => quiet(() => {
    const entry = { ...subject('p-a', []), blocks: [{ ...block(1, 'Zelle'), confidence: 'unsicher', goodPoints: ['alt'], completedAt: iso(NOW + 3 * DAY) }] };
    const old = { ...saved(work(NOW)), projects: [entry] }; old.blocks = [{ ...old.blocks[0], confidence: 'sicher', goodPoints: ['neu'], completedAt: iso(NOW - 400 * DAY) }];
    const elsewhere = { ...old, activeProjectId: 'p-b', projectName: 'Chemie', blocks: [block(1, 'Atom')], projects: [{ ...entry, blocks: old.blocks }, subject('p-b', [block(1, 'Atom')])] }; // dort ist inzwischen ein anderes Fach offen
    for (const [name, other] of [['derselbe Stand', old], ['mehr Sitzungen', { ...old, sessionsTotal: 7 }], ['weniger Sitzungen', { ...old, sessionsTotal: 0 }]]) {
      assert.deepEqual(result(mergeStates(old, wire(other))), ['sicher', ['neu']], name); assert.deepEqual(result(mergeStates(wire(other), old)), ['sicher', ['neu']], name);
    }
    const bio = (s) => (s.activeProjectId === 'p-a' ? s : s.projects.find((p) => p.id === 'p-a'));
    for (const both of [[old, elsewhere], [elsewhere, old]]) assert.deepEqual(result(bio(mergeStates(...both))), ['sicher', ['neu']], 'hier und dort ist ein anderes Fach offen');
  }));
  it('erster Abgleich nach dem Update, auf dem Server liegt noch der Stand vor der Wiederholung: Das Ergebnis vom Gerät bleibt, egal was die Daten sagen', async () => {
    for (const first of CLOCKS) for (const second of CLOCKS) for (const cards of [0, 2]) {
      // Beides von der alten App-Version: Sie trug die Uhrzeit ein, wie sie war. Vom neuen Ergebnis weiß der Server noch nichts.
      const before = saved(work(NOW - DAY + first)); const where = `erst ${first / DAY}, dann ${second / DAY} Tage, ${cards} neue Karten`;
      let device = wire({ ...before, blocks: [{ ...before.blocks[0], confidence: 'sicher', goodPoints: ['neu'], completedAt: iso(NOW + second) }], flashcards: [...before.flashcards, ...Array.from({ length: cards }, (_, i) => card(`neu${i}`))] });
      const store = new Map(); const sent = []; let server = { state: before, sync: null };
      const open = async () => {
        const c = createSyncController({ load: async () => wire(server), send: async (state, { sync }) => { sent.push(state); server = wire({ state, sync }); return 'ok'; }, merge: (a, b, how) => quiet(() => mergeStates(a, b, how)),
          getSnapshot: () => device, canApply: () => true, apply: (state) => { device = wire(state); c.save(device); }, allowed: () => true, debounceMs: 0,
          storage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) } });
        store.set('lumo_project', json(device)); await c.connect(); store.set('lumo_project', json(device)); await new Promise((ok) => setTimeout(ok, 5));
      };
      await open(); assert.deepEqual(result(device), ['sicher', ['neu']], where); assert.deepEqual(result(sent.at(-1)), ['sicher', ['neu']], `${where}, auf dem Server`);
      // Danach zählt wieder das jüngere Ergebnis, zum Beispiel aus einem Tab, in dem noch die alte Version läuft (sie nummeriert nicht).
      server = { state: wire({ ...device, blocks: [{ ...device.blocks[0], goodPoints: ['alter Tab'], completedAt: iso(NOW + 500 * DAY) }] }), sync: null };
      await open(); assert.deepEqual(result(device), ['sicher', ['alter Tab']], where);
    }
  });
  it('erster Abgleich nach dem Update, der Server hat mehr Wiederholungen: Dann sagt das Datum, welches Ergebnis gilt', () => quiet(() => {
    const at = (when, name, cards) => ({ ...saved(work(NOW)), blocks: [{ ...block(1, 'Zelle'), confidence: 'sicher', goodPoints: [name], completedAt: iso(when) }], flashcards: cards });
    const [few, more] = [[card('k1')], [card('k1'), reviewed('k2', NOW - 2 * DAY)]];
    const deleted = mergeStates(at(NOW, 'Gerät', few), at(NOW - DAY, 'Server', more), { isFirst: true }); assert.deepEqual(result(deleted)[1], ['Gerät'], 'offline eine Karte gelöscht und den Block wiederholt');
    const lost = mergeStates(at(NOW - DAY, 'Gerät', few), at(NOW, 'Server', more), { isFirst: true }); assert.deepEqual(result(lost)[1], ['Server'], 'das Gerät hatte das Neueste nicht mehr gesichert');
  }));
  it('zwei Gerätespeicher der alten Version, einer sicher neuer: Sein Ergebnis bleibt, egal was die Daten sagen und wer die Grundlage ist', () => quiet(() => {
    for (const first of CLOCKS) for (const second of CLOCKS) for (const more of [{}, { flashcards: [card('k1'), reviewed('weg', NOW - DAY)] }]) {
      const old = { ...saved(work(NOW - DAY + first)), ...more }; const here = { ...saved(work(NOW)), blocks: [{ ...block(1, 'Zelle'), confidence: 'sicher', goodPoints: ['neu'], completedAt: iso(NOW + second) }] };
      assert.deepEqual(result(mergeStates(here, wire(old), { isHereNewer: () => true })), ['sicher', ['neu']], `erst ${first / DAY}, dann ${second / DAY} Tage, ${Object.keys(more)}`);
    }
  }));
  it('Steht fest, welches Ergebnis das jüngere ist, trägt es danach auch das spätere Datum: Der nächste Abgleich (Server, anderer Tab) kennt nur noch das', () => quiet(() => {
    for (const first of CLOCKS) for (const second of CLOCKS) for (const more of [{}, { sessionsTotal: 5 }]) {
      const where = `erst ${first / DAY}, dann ${second / DAY} Tage, ${Object.keys(more)}`; const at = NOW + second;
      const here = saved(work(NOW)); here.blocks[0] = { ...here.blocks[0], confidence: 'sicher', goodPoints: ['neu'], completedAt: iso(at) }; const there = wire({ ...saved(work(NOW - DAY + first)), ...more });
      const joined = wire(mergeStates(here, there, { isHereNewer: () => true }));
      assert.deepEqual(result(mergeStates(joined, there)), ['sicher', ['neu']], where); assert.deepEqual(result(mergeStates(there, joined)), ['sicher', ['neu']], where);
      if (at > NOW - DAY + first) assert.equal(joined.blocks[0].completedAt, iso(at), `${where}: Das Datum stimmte schon`);
    }
  }));
  it('Die Antwort des Servers wartet, bis die Abschlussfrage fertig ist: Was inzwischen hier entstand, ist jünger als sie, auch wenn die Uhr nachgeht', () => quiet(async () => {
    for (const back of [1 / 24, 3, 400]) for (const more of [{}, { sessionsTotal: 5 }]) {
      setClock(NOW); const old = saved(work(NOW)); let mine = wire({ ...old, blocks: [block(1, 'Zelle', 'in-progress')], sessionsTotal: 0 }); let isCalm = false;
      const c = createSyncController({ load: async () => ({ state: wire({ ...old, ...more }), sync: { by: 'ich', seq: 9 } }), send: async () => 'ok', merge: (a, b, how) => quiet(() => mergeStates(a, b, how)),
        getSnapshot: () => mine, canApply: () => isCalm, apply: (s) => { mine = s; }, allowed: () => true, storage: { getItem: () => null, setItem() {}, removeItem() {} } });
      await c.connect(); assert.equal(c.status(), 'waiting');
      mine = { ...mine, blocks: [{ ...old.blocks[0], confidence: 'sicher', goodPoints: ['neu'], completedAt: iso(NOW - back * DAY) }], sessionsTotal: 1 };
      isCalm = true; c.screenChanged(); assert.deepEqual(result(mine), ['sicher', ['neu']], `${back} Tage zurück, ${Object.keys(more)}`);
    }
  }));
  it('dasselbe, aber der Server war gar nicht erreichbar und die Seite wurde dazwischen neu geladen. Nach der Auswertung gilt wieder das Datum', () => quiet(async () => {
    for (const back of [1 / 24, 3, 400]) for (const reloads of [1, 3]) {
      setClock(NOW); const old = saved(work(NOW)); let mine = wire({ ...old, blocks: [block(1, 'Zelle', 'in-progress')], sessionsTotal: 0 }); const store = new Map(); let server = null;
      const open = async () => {
        const c = createSyncController({ load: async () => server, send: async () => 'ok', merge: (a, b, how) => quiet(() => mergeStates(a, b, how)), getSnapshot: () => mine, canApply: () => true, apply: (s) => { mine = s; }, allowed: () => true,
          storage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) } });
        await c.connect(); return c;
      };
      await open(); mine = { ...mine, blocks: [{ ...old.blocks[0], confidence: 'sicher', goodPoints: ['neu'], completedAt: iso(NOW - back * DAY) }], sessionsTotal: 1 };
      for (let n = 1; n < reloads; n += 1) await open();
      server = { state: wire(old), sync: { by: 'ich', seq: 9 } }; assert.equal((await open()).status(), 'ready');
      assert.deepEqual(result(mine), ['sicher', ['neu']], `${back} Tage zurück, ${reloads}-mal neu geladen`);
      server = { state: wire({ ...old, blocks: [{ ...old.blocks[0], goodPoints: ['anderer Tab'], completedAt: iso(NOW + 9 * DAY) }] }), sync: { by: 'ich', seq: 99 } }; await open();
      assert.deepEqual(result(mine), ['unsicher', ['anderer Tab']], 'der Merker ist nach der Auswertung weg');
    }
  }));
  it('Uhr richtig: Es gilt genau die Uhrzeit von jetzt. Zweimal gemeldet oder ein kaputtes Datum davor stört nicht', () => {
    setClock(NOW); const once = finish(work(NOW - DAY)); assert.equal(once.blocks[0].completedAt, iso(NOW)); assert.equal(once.sessionsTotal, 1);
    assert.deepEqual(result(finish(once)), ['sicher', ['neu']]);
    for (const broken of [null, undefined, 'x', '', '+275760-09-13T00:00:00.000Z']) assert.ok(Number.isFinite(Date.parse(finish({ ...once, blocks: [{ ...once.blocks[0], completedAt: broken }] }).blocks[0].completedAt)), String(broken));
  });
});

describe('UH-05 Abgleich nach einem Fehlschlag', () => {
  it('die Uhr wird zurückgestellt: Nach der üblichen Wartezeit geht es trotzdem weiter', async () => {
    let clock = NOW; let loads = 0; const store = new Map();
    const c = createSyncController({ load: async () => { loads += 1; return null; }, send: async () => 'ok', merge: (a) => a, getSnapshot: () => ({}), canApply: () => true, apply() {}, allowed: () => true,
      storage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) }, retryMs: 15_000, now: () => clock });
    await c.connect(); c.save({}); assert.equal(loads, 1, 'nicht sofort');
    clock = NOW - 3 * DAY; c.save({}); await null; assert.equal(loads, 2);
  });
});
