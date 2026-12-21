/**
 * Zuordnung durch das Modell (`covers_concept`, Entwurf #121): Die Begriffs-Sperre vergleicht nur Wortlaut und
 * erkannte bei umformulierten Lücken 0 von 6 Doppeln (Messung 20.12.2026). Jetzt nennt das Modell je neuer
 * Karte den vorhandenen Begriff, den sie abdeckt; der Server prüft die Angabe gegen die geschickte Liste.
 *
 * Gemockter Anthropic-Client, echte Route, echter Reducer. Was das Modell wirklich zuordnet, zeigt nur die
 * Messung (scripts/flashcard-concepts-eval.mjs).
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { flashcardSchema, FLASHCARD_SYSTEM } from '../server/prompts.js';
import { applyCoverage, coverageOf } from '../server/flashcardPrompt.js';
import { openCardsOfBlock, pickNewCards } from '../src/utils/cardLimits.js';
import { limitExisting } from '../src/utils/requestLimits.js';
import { appReducer, initialState } from '../src/state/appReducer.js';

let server, port, answer;
before(async () => {
  process.env.ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY || 'test-key-coverage';
  process.env.NODE_ENV = 'test';
  const { app, __setClientForTesting } = await import('../server/index.js');
  __setClientForTesting({ messages: { stream: () => ({ finalMessage: async () => ({ stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 }, content: [{ type: 'text', text: JSON.stringify({ flashcards: answer }) }] }) }) } });
  server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  port = server.address().port;
});
after(() => new Promise((resolve) => server.close(resolve)));

const block = { id: 1, title: 'Zellmembran' };
const stored = (id, concept, extra = {}) => ({ id, blockId: 1, blockTitle: 'Zellmembran', projectId: 'p-a', concept, question: `${id}?`, status: 'review', ...extra });
const fromModel = (concept, covers, extra = {}) => ({ id: '1', concept, question: `Neu zu ${concept}?`, answer: 'A.', hint: 'H.', difficulty: 'leicht', aspect: 'verstehen', ...(covers === undefined ? {} : { covers_concept: covers }), ...extra });

/** Echte Route mit nachgestellter Modell-Antwort; zurück kommen die Karten und die [AI]-Zeile. */
async function generate(existingCards, cards) {
  answer = cards;
  const lines = [];
  const orig = console.log;
  console.log = (...a) => { if (a[0] === '[AI]') lines.push(a[1]); else orig(...a); };
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/generate-flashcards`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ blockTitle: 'Zellmembran', uncertainConcepts: ['GEHEIM-LÜCKE'], existingCards }),
    });
    assert.equal(res.status, 200);
    const { data } = await res.json();
    assert.equal(lines.length, 1, 'genau eine [AI]-Zeile');
    return { cards: data.flashcards, line: lines[0], log: JSON.parse(lines[0]) };
  } finally { console.log = orig; }
}
const list = [{ concept: 'Ionenkanäle', aspect: 'verstehen' }, { concept: 'Pumpen', aspect: 'anwenden' }];

describe('covers_concept: Schema und Prompt', () => {
  it('Feld ist freiwillig, das Schema bleibt geschlossen, Regeln stehen im Prompt', () => {
    const item = flashcardSchema.properties.flashcards.items;
    assert.deepEqual(item.properties.covers_concept, { type: 'string' });
    assert.ok(!item.required.includes('covers_concept'));
    assert.equal(item.additionalProperties, false);
    assert.match(FLASHCARD_SYSTEM, /covers_concept/);
  });
});

describe('covers_concept: Route', () => {
  it('gültig und gleiche Art: die Karte entfällt (Wiederholung mit umformulierter Lücke)', async () => {
    const r = await generate(list, [fromModel('Weshalb geladene Teilchen nicht durchkommen', ' ionenKANÄLE ')]);
    assert.deepEqual(r.cards, []);
    assert.equal(r.log.invalid_covers, 0);
  });
  it('gültig und andere Art: die Karte bleibt und übernimmt den Begriff der Liste', async () => {
    const r = await generate(list, [fromModel('Umformuliert', 'ionenkanäle', { aspect: 'anwenden' })]);
    assert.deepEqual(r.cards.map((c) => [c.concept, c.aspect, 'covers_concept' in c]), [['Ionenkanäle', 'anwenden', false]]);
  });
  it('leer oder nicht angegeben: die Karte bleibt unverändert, nichts wird gezählt', async () => {
    const r = await generate(list, [fromModel('Diffusion', ''), fromModel('Osmose', undefined), fromModel('Rezeptor', '  ')]);
    assert.deepEqual(r.cards.map((c) => [c.concept, 'covers_concept' in c]), [['Diffusion', false], ['Osmose', false], ['Rezeptor', false]]);
    assert.equal(r.log.invalid_covers, 0);
  });
  it('ungültig: wie leer, im Log nur als Zahl', async () => {
    const r = await generate(list, [fromModel('Diffusion', 'GEHEIM-ERFUNDEN'), fromModel('Osmose', 'Ionenkanäle (verstehen)')]);
    assert.deepEqual(r.cards.map((c) => c.concept), ['Diffusion', 'Osmose']);
    assert.equal(r.log.invalid_covers, 2);
    assert.doesNotMatch(r.line, /GEHEIM|Ionen|Diffusion/);
  });
  it('ohne Liste (erster Abschluss, ältere App): jede Angabe ist ungültig, keine Karte entfällt', async () => {
    const r = await generate(undefined, [fromModel('Diffusion', 'Ionenkanäle'), fromModel('Osmose', '')]);
    assert.equal(r.cards.length, 2);
    assert.equal(r.log.invalid_covers, 1);
  });
  it('Begriff aus anderem Block oder Fach steht nicht in der Liste: ungültig, die Karte entsteht', async () => {
    const all = [stored('mein', 'Ionenkanäle'), stored('anderes-fach', 'Osmose', { projectId: 'p-b' }), stored('anderer-block', 'Zellkern', { blockTitle: 'Zellkern' }), stored('fertig', 'Rezeptor', { status: 'mastered' })];
    const sent = limitExisting(openCardsOfBlock(all, block, 'p-a'));
    assert.deepEqual(sent, [{ concept: 'Ionenkanäle', aspect: 'verstehen' }]);
    const r = await generate(sent, [fromModel('Neu 1', 'Osmose'), fromModel('Neu 2', 'Zellkern'), fromModel('Neu 3', 'Rezeptor')]);
    assert.deepEqual(r.cards.map((c) => c.concept), ['Neu 1', 'Neu 2', 'Neu 3']);
    assert.equal(r.log.invalid_covers, 3);
  });
});

describe('covers_concept: zusammen mit der Sperre im Client', () => {
  it('nach einem Art-Wechsel wird dieselbe Zuordnung beim nächsten Abschluss erkannt, auch wenn die Liste gekürzt ist', () => {
    const existing = [stored('alt', 'Ionenkanäle')];
    const first = applyCoverage([fromModel('Umformuliert', 'Ionenkanäle', { aspect: 'anwenden' })], limitExisting(existing)).flashcards;
    const added = pickNewCards(existing, first.map((c) => ({ ...c, id: 'neu', blockId: 1, blockTitle: 'Zellmembran' })), 'p-a').cards;
    assert.equal(added.length, 1);
    const stock = [...existing, ...added.map((c) => ({ ...c, projectId: 'p-a' }))];
    const again = [fromModel('Noch anders', 'ionenkanäle', { aspect: 'anwenden' })];
    assert.deepEqual(applyCoverage(again, limitExisting(stock)).flashcards, [], 'Server: in der Liste');
    // Liste ohne das „anwenden“-Paar (auf 10 gekürzt): der Server lässt durch, die Begriffs-Sperre hält.
    const passed = applyCoverage(again, [{ concept: 'Ionenkanäle', aspect: 'verstehen' }]).flashcards;
    assert.equal(pickNewCards(stock, passed.map((c) => ({ ...c, id: 'neu-2', blockId: 1, blockTitle: 'Zellmembran' })), 'p-a').cards.length, 0);
  });
  it('200 zufällige Stände: jede vorhandene Karte bleibt byte-gleich, Eingaben werden nicht verändert', () => {
    const rng = (seed) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let seed = 1; seed <= 200; seed++) {
      const r = rng(seed);
      const pick = (values) => values[Math.floor(r() * values.length)];
      const names = ['A', 'B', 'C'];
      const existing = Array.from({ length: Math.floor(r() * 8) }, (_, i) => ({ id: `alt${i}`, blockId: pick([1, 2]), blockTitle: 'Zellmembran', projectId: pick([undefined, 'p-a', 'p-b']),
        concept: pick(names), question: `Frage ${i}?`, aspect: pick([undefined, 'verstehen', 'anwenden']), status: pick(['new', 'review', 'mastered']),
        fsrs: { reps: Math.floor(r() * 5), stability: r() * 30, difficulty: 1 + r() * 9, due: '2027-01-10T08:00:00.000Z' } }));
      const model = Array.from({ length: Math.floor(r() * 4) }, (_, i) => fromModel(pick([...names, 'Neu']), pick([undefined, '', 'a', 'B', 'gibt es nicht']), { id: `neu${i}`, aspect: pick(['verstehen', 'anwenden']) }));
      const sent = limitExisting(openCardsOfBlock(existing, block, 'p-a'));
      const frozen = JSON.stringify([existing, model, sent]);
      const covered = applyCoverage(model, sent).flashcards.map((c) => ({ ...c, blockId: 1, blockTitle: 'Zellmembran', status: 'new' }));
      const state = { ...initialState, activeProjectId: 'p-a', blocks: [{ ...block, status: 'not-started' }], projects: [{ id: 'p-a', blocks: [] }], flashcards: existing };
      const next = appReducer(state, { type: 'ADD_FLASHCARDS', payload: covered });
      assert.equal(JSON.stringify(next.flashcards.slice(0, existing.length)), JSON.stringify(existing), `Startwert ${seed}`);
      assert.equal(JSON.stringify([existing, model, sent]), frozen, `Eingaben verändert, Startwert ${seed}`);
      for (const c of next.flashcards) assert.ok(!('covers_concept' in c), `Hilfsfeld gespeichert, Startwert ${seed}`);
    }
  });
  it('coverageOf nennt die drei Zustände', () => {
    assert.equal(coverageOf(fromModel('x', ''), list).state, 'leer');
    assert.equal(coverageOf(fromModel('x', 'nein'), list).state, 'ungültig');
    assert.deepEqual(coverageOf(fromModel('x', 'PUMPEN', { aspect: 'anwenden' }), list), { state: 'gültig', concept: 'Pumpen', covered: true });
  });
});
