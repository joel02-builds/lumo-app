/**
 * Sitzung nach dem Wegfall des Schritts „Gesamtblock“ (Dez 2026): Nach der letzten Karte (oder der kurzen
 * Wiederholung) folgt direkt CHECK. Die Karten-Bewertungen wurden bisher beim Verlassen dieses Schritts
 * gespeichert; hier steht der Beleg, dass sie weiter genau einmal ankommen. Echte Ansichten, die KI ist nachgestellt.
 */
import { describe, it, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const real = { fetch: globalThis.fetch, setTimeout: globalThis.setTimeout, window: globalThis.window };
let vite, CardLearningPhase, SessionScreen, CheckUnderstandingPhase, appReducer, initialState, findRateTarget, calculateNextReview, mount, elements, textOf;
before(async () => {
  const stateful = fileURLToPath(new URL('./helpers/hooksStateful.js', import.meta.url));
  vite = await createServer({
    configFile: false, root, logLevel: 'silent', appType: 'custom',
    server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] },
    resolve: { alias: [{ find: /^react$/, replacement: stateful }] },
  });
  ({ mount, elements, textOf } = await vite.ssrLoadModule('/tests/helpers/hooksStateful.js'));
  ({ default: CardLearningPhase } = await vite.ssrLoadModule('/src/screens/session/CardLearningPhase.jsx'));
  ({ default: SessionScreen } = await vite.ssrLoadModule('/src/screens/session/SessionScreen.jsx'));
  ({ default: CheckUnderstandingPhase } = await vite.ssrLoadModule('/src/screens/session/CheckUnderstandingPhase.jsx'));
  ({ appReducer, initialState } = await vite.ssrLoadModule('/src/state/appReducer.js'));
  ({ findRateTarget } = await vite.ssrLoadModule('/src/utils/rateTarget.js'));
  ({ calculateNextReview } = await vite.ssrLoadModule('/src/utils/fsrs.js'));
  globalThis.window = {};
  // Die Übergänge zwischen Karten (300 ms) kürzen, sonst dauern die Zufallsläufe Minuten.
  globalThis.setTimeout = (fn, ms, ...rest) => real.setTimeout(fn, ms === 300 || ms === 600 ? 0 : ms, ...rest);
});
after(async () => {
  globalThis.fetch = real.fetch; globalThis.setTimeout = real.setTimeout;
  if (real.window === undefined) delete globalThis.window; else globalThis.window = real.window;
  await vite.close();
});

let calls; const open = [];
beforeEach(() => {
  calls = [];
  globalThis.fetch = async (url, opts) => {
    calls.push({ url: String(url), body: JSON.parse(opts.body) });
    const data = String(url).includes('evaluate-understanding')
      ? { status: 'unsicher', goodPoints: ['A'], uncertainPoints: ['B'], misconceptions: [], summaryText: 'S.' }
      : { isGood: true, feedback: 'Kern erklärt.', misconception: '', unknownTerms: [] };
    return new Response(JSON.stringify({ data }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
});
afterEach(() => { open.splice(0).forEach((v) => v.unmount()); }); // sonst hält der 20-Minuten-Zeitgeber den Lauf offen
const settle = () => new Promise((r) => real.setTimeout(r, 4));

const learn = (concept) => ({ concept, explanation: `Erklärung ${concept}.`, question: `Warum ist ${concept} wichtig?`, keywords: [], visual_type: 'none' });
const blockWith = (cards) => ({ id: 1, title: 'Zellmembran', subject: 'Biologie', content: 'Inhalt', status: 'in-progress', cards });

const buttonsOf = (view) => elements(view.tree).filter((e) => e.type === 'button' || e.type?.name === 'Button');
const button = (view, label) => buttonsOf(view).find((b) => textOf(b) === label);
const tap = (view, label) => { const b = button(view, label); assert.ok(b, `Knopf „${label}“ fehlt. Da: ${buttonsOf(view).map(textOf).join(' | ')}`); b.props.onClick(); };
const write = (view, value) => elements(view.tree).find((e) => e.type === 'textarea').props.onChange({ target: { value } });

function cardPhase(concepts) {
  const done = [];
  const view = mount(CardLearningPhase, { block: blockWith(concepts.map(learn)), onDone: (a, r) => done.push([a, r]), onExit() {}, onAskFreely() {} });
  open.push(view);
  return { view, done, text: () => textOf(view.tree) };
}
/** Eine Karte lernen und bewerten; `ratings` ist die Folge der Tipps (nach „Nochmal“ wird neu geantwortet). */
async function learnCard(s, ratings) {
  tap(s.view, 'Hat es klick gemacht? ✓'); tap(s.view, 'Ja, verstanden');
  for (const label of ratings) { write(s.view, 'Meine Antwort.'); tap(s.view, 'Abschicken'); await settle(); tap(s.view, label); }
  await settle();
}
async function repeatRound(s) {
  tap(s.view, 'Okay, kurz nochmal →');
  for (let i = 0; i < 9 && elements(s.view.tree).some((e) => e.type === 'textarea'); i++) {
    write(s.view, 'Nochmal erklärt.'); tap(s.view, 'Antworten'); await settle();
    tap(s.view, button(s.view, 'Fertig ✓') ? 'Fertig ✓' : 'Weiter →');
  }
}

describe('Kartenphase endet ohne „Gesamtblock“', () => {
  it('alle Karten „Gut“: Bewertungen genau einmal, keine zweite Erklärung, kein zusätzlicher KI-Aufruf', async () => {
    const s = cardPhase(['A', 'B']);
    await learnCard(s, ['Gut']); await learnCard(s, ['Leicht']);
    assert.deepEqual(s.done, [[{ A: 2, B: 3 }, {}]]);
    assert.doesNotMatch(s.text(), /Gesamtblock|Erkläre den ganzen Block/);
    assert.equal(calls.length, 2, 'eine Bewertung je Karte');
  });
  it('Wiederholungsrunde übersprungen: Bewertungen genau einmal, auch die der letzten Karte', async () => {
    const s = cardPhase(['A', 'B']);
    await learnCard(s, ['Gut']); await learnCard(s, ['Schwer']);
    assert.equal(s.done.length, 0, 'erst nach der Wahl');
    tap(s.view, 'Lieber überspringen');
    assert.deepEqual(s.done, [[{ A: 2, B: 1 }, { B: 'skipped' }]]);
  });
  it('Wiederholungsrunde gemacht: genau einmal, mit dem letzten Ergebnis der Runde', async () => {
    const s = cardPhase(['A', 'B']);
    await learnCard(s, ['Schwer']); await learnCard(s, ['Schwer']);
    await repeatRound(s);
    assert.deepEqual(s.done, [[{ A: 1, B: 1 }, { A: 'right', B: 'right' }]]);
  });
  it('„Nochmal“ und danach „Gut“: gespeichert wird der letzte Tipp', async () => {
    const s = cardPhase(['A']);
    await learnCard(s, ['Nochmal', 'Gut']);
    assert.deepEqual(s.done, [[{ A: 2 }, {}]]);
  });
  // Live gefunden am 28.12.2026: Nach „Nochmal“ und danach „Gut“ kam am Ende trotzdem „Ein Konzept möchte kurz nochmal.“
  it('Schlussrunde: Es zählt die letzte Bewertung, gespeichert wird weiter jeder Tipp', async () => {
    for (const [taps, asked] of [[['Nochmal', 'Gut'], false], [['Nochmal', 'Leicht'], false], [['Nochmal', 'Nochmal', 'Gut'], false], [['Nochmal', 'Schwer'], true], [['Schwer'], true], [['Gut'], false]]) {
      const s = cardPhase(['A']); await learnCard(s, taps);
      assert.equal(s.done.length, asked ? 0 : 1, taps.join(', ')); assert.equal(/Ein Konzept möchte kurz nochmal/.test(textOf(s.view.tree)), asked, taps.join(', '));
    }
    // Zwei Karten: Nur die zuletzt schwere kommt noch einmal
    const two = cardPhase(['A', 'B']); await learnCard(two, ['Nochmal', 'Gut']); await learnCard(two, ['Schwer']);
    assert.match(textOf(two.view.tree), /Ein Konzept möchte kurz nochmal/); tap(two.view, 'Lieber überspringen'); assert.deepEqual(two.done[0][0], { A: 2, B: 1 });
  });
  it('Doppeltippen auf den letzten Knopf und erneutes Zeichnen speichern nicht zweimal', async () => {
    const s = cardPhase(['A']);
    tap(s.view, 'Hat es klick gemacht? ✓'); tap(s.view, 'Ja, verstanden'); write(s.view, 'x'); tap(s.view, 'Abschicken'); await settle();
    const good = button(s.view, 'Gut'); good.props.onClick(); good.props.onClick(); await settle();
    s.view.render(); s.view.render();
    assert.deepEqual(s.done, [[{ A: 2 }, {}]]);
    const r = cardPhase(['A']); await learnCard(r, ['Schwer']);
    const skip = button(r.view, 'Lieber überspringen'); skip.props.onClick(); skip.props.onClick();
    assert.equal(r.done.length, 1);
  });
});

describe('Sitzung', () => {
  const session = (extra = {}) => {
    const saved = []; let paused = 0;
    const view = mount(SessionScreen, { block: blockWith([learn('A')]), blocks: [], flashcards: [], onSaveCardResults: (a) => saved.push(a), onRecordCompletion: () => { extra.completed = true; }, onPause: () => { paused++; } });
    open.push(view);
    const child = (name) => elements(view.tree).find((e) => e.type?.name === name);
    child('FocusRitualPhase').props.onDone(); child('ElaborationPhase').props.onDone();
    return { view, child, saved, extra, paused: () => paused };
  };
  it('Karten fertig → direkt CHECK, Bewertungen genau einmal an App.jsx', () => {
    const s = session();
    s.child('CardLearningPhase').props.onDone({ A: 2 }, {});
    assert.deepEqual(s.saved, [{ A: 2 }]);
    assert.ok(s.child('CheckUnderstandingPhase')); assert.ok(!s.child('CardLearningPhase'));
  });
  // LF-04 (Live-Test 27.12.2026): Wer bei Karte 1 „frei nachfragen“ wählt, verlässt den Kartenteil mitten in einer Karte.
  // Der letzte Zählerstand blieb stehen, und im Chat, bei der Erklärung und beim Ergebnis stand weiter „Karte 1 von 4“.
  it('Kartennummer nur im Kartenteil: nach „frei nachfragen“ weder im Chat noch am Blockende', () => {
    const s = session();
    const row = (name) => s.child(name).props.timeRow.props;
    s.child('CardLearningPhase').props.onCardProgress(1, 4);
    assert.deepEqual([row('CardLearningPhase').completedCards, row('CardLearningPhase').totalCards], [1, 4], 'bei den Karten bleibt sie');
    s.child('CardLearningPhase').props.onAskFreely();
    const choice = elements(s.view.tree).find((e) => e.props?.onChoose || e.props?.onSelect || e.props?.onDone);
    (choice.props.onChoose || choice.props.onSelect || choice.props.onDone)('simple');
    assert.equal(row('ExplainChatPhase').completedCards, 0);
    s.child('ExplainChatPhase').props.onDone();
    assert.equal(row('CheckUnderstandingPhase').completedCards, 0);
  });
  it('CHECK hat „Pause machen“: Der Block ist nicht erledigt, die Bewertungen sind schon gespeichert', async () => {
    const s = session(); s.child('CardLearningPhase').props.onDone({ A: 2 }, {});
    const props = s.child('CheckUnderstandingPhase').props;
    let finished = 0;
    const check = mount(CheckUnderstandingPhase, { ...props, onDone: () => { finished++; } }); open.push(check);
    assert.equal(button(check, 'Pause machen').props.className, 'text-link', 'leiser Ausweg, keine zweite Hauptaktion');
    tap(check, 'Pause machen');
    assert.equal(s.paused(), 1); assert.equal(finished, 0); assert.equal(s.extra.completed, undefined);
    assert.deepEqual(s.saved, [{ A: 2 }]);
    const state = { ...initialState, blocks: [blockWith([])], currentBlockId: 1, activeProjectId: 'p', flashcards: [{ id: 'k' }] };
    const next = appReducer(state, { type: 'RETURN_TO_DASHBOARD' });
    assert.equal(JSON.stringify(next.blocks), JSON.stringify(state.blocks)); assert.equal(next.blocks[0].status, 'in-progress');
    assert.equal(JSON.stringify(next.flashcards), JSON.stringify(state.flashcards));
  });
  it('nach der Bewertung steht dort kein „Pause machen“: Es würde das Ergebnis verwerfen', async () => {
    const check = mount(CheckUnderstandingPhase, { block: blockWith([]), onDone() {}, onExit() {} }); open.push(check);
    write(check, 'Meine Erklärung.'); tap(check, 'Abschicken'); await settle();
    assert.ok(button(check, 'Notiert, weiter →')); assert.ok(!button(check, 'Pause machen'));
  });
});

describe('Karte: Fragen und Selbstbewertung', () => {
  it('nach „Hat es klick gemacht?“ steht eine Ja/Nein-Frage, die W-Frage erst im Antwortschritt', () => {
    const s = cardPhase(['A']);
    tap(s.view, 'Hat es klick gemacht? ✓');
    assert.match(s.text(), /Kannst du es dir grob vorstellen\?/); assert.doesNotMatch(s.text(), /Warum ist A wichtig/);
    tap(s.view, 'Ja, verstanden');
    assert.match(s.text(), /Warum ist A wichtig\?/); assert.doesNotMatch(s.text(), /grob vorstellen/);
  });
  it('Nochmal, Schwer, Gut, Leicht sehen gleich aus; die Werte 0–3 bleiben', async () => {
    const styles = []; const values = {};
    for (const [i, label] of ['Nochmal', 'Schwer', 'Gut', 'Leicht'].entries()) {
      const s = cardPhase(['A']);
      tap(s.view, 'Hat es klick gemacht? ✓'); tap(s.view, 'Ja, verstanden'); write(s.view, 'x'); tap(s.view, 'Abschicken'); await settle();
      styles.push(JSON.stringify(button(s.view, label).props.style));
      tap(s.view, label);
      if (i === 0) { write(s.view, 'y'); tap(s.view, 'Abschicken'); await settle(); tap(s.view, 'Nochmal'); assert.equal(s.done.length, 0); continue; }
      await settle(); if (i === 1) tap(s.view, 'Lieber überspringen');
      values[label] = s.done[0][0].A;
    }
    assert.equal(new Set(styles).size, 1); assert.doesNotMatch(styles[0], /gold/);
    assert.deepEqual(values, { Schwer: 1, Gut: 2, Leicht: 3 });
  });
});

describe('FSRS-Beleg', () => {
  it('200 zufällige Sitzungen: einmal gespeichert, letzter Tipp zählt, jede nicht bewertete Karte byte-gleich', async () => {
    const rng = (seed) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const LABELS = ['Nochmal', 'Schwer', 'Gut', 'Leicht']; let rated = 0; let skipped = 0; let repeated = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const r = rng(seed); const pick = (v) => v[Math.floor(r() * v.length)];
      const concepts = ['A', 'B', 'C'].slice(0, 1 + Math.floor(r() * 3));
      const flashcards = Array.from({ length: 2 + Math.floor(r() * 8) }, (_, i) => ({
        id: `k${i}`, concept: pick(['A', 'B', 'C', 'D']), blockId: pick([1, 1, 2]), blockTitle: 'Zellmembran', question: `F${i}?`,
        projectId: pick([undefined, 'p-a', 'p-a', 'p-a', 'p-b']), aspect: pick([undefined, 'verstehen', 'anwenden']), status: pick(['new', 'learning', 'review', 'mastered']),
        difficulty: pick(['leicht', 4.5]), _algorithm: 'fsrs6',
        fsrs: { due: '2026-01-01T00:00:00.000Z', stability: 1 + r() * 40, difficulty: 1 + r() * 9, elapsed_days: 1, scheduled_days: 3, learning_steps: 0, reps: 1 + Math.floor(r() * 9), lapses: 0, state: 2, last_review: '2025-12-20T00:00:00.000Z' },
      }));
      const s = cardPhase(concepts); const expected = {};
      for (const c of concepts) {
        const last = 1 + Math.floor(r() * 3); const taps = [...(r() < 0.3 ? [0] : []), last];
        expected[c] = last; await learnCard(s, taps.map((q) => LABELS[q]));
      }
      if (button(s.view, 'Lieber überspringen')) { if (r() < 0.5) { tap(s.view, 'Lieber überspringen'); skipped++; } else { await repeatRound(s); repeated++; } }
      assert.equal(s.done.length, 1, `Startwert ${seed}: genau einmal`);
      assert.deepEqual(s.done[0][0], expected, `Startwert ${seed}`);
      // Weg wie in App.jsx (handleSaveCardResults): Zuordnung, FSRS, Reducer
      const updates = Object.entries(s.done[0][0]).flatMap(([concept, q]) => {
        const card = findRateTarget(flashcards, concept, { blockId: 1, blockTitle: 'Zellmembran', projectId: 'p-a' });
        return card ? [{ id: card.id, updates: calculateNextReview(card, q) }] : [];
      });
      const next = appReducer({ ...initialState, flashcards }, { type: 'UPDATE_FLASHCARDS_BATCH', payload: updates }).flashcards;
      assert.equal(next.length, flashcards.length);
      next.forEach((c, i) => {
        const hit = updates.some((u) => u.id === c.id); if (hit) rated++;
        assert.equal(JSON.stringify(c) === JSON.stringify(flashcards[i]), !hit, `Startwert ${seed}, Karte ${c.id}`);
      });
      open.splice(0).forEach((v) => v.unmount());
    }
    assert.ok(rated > 50 && skipped > 20 && repeated > 20, `bewertet ${rated}, übersprungen ${skipped}, wiederholt ${repeated}`);
  });
});
