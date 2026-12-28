/**
 * Lernkarten: Fragen nach dem Text (Dez 2026) – ohne Netz, ohne KI-Kosten
 * ───────────────────────────────────────────────────────────────────────
 *   BS-01  Die Sätze des Blocks sind nummeriert, nichts vom Inhalt geht verloren
 *   BS-02  Fehlende oder ungültige Nummer: Karte bleibt, Frage und Musterantwort werden ersetzt
 *   BS-03  Eine Warum-Frage ohne gültige Belegstelle entfällt, die Karte bleibt
 *   BS-04  Überblick: feste Frage ohne Belegstelle, jede andere Frage braucht eine
 *   BS-05  Route: nummerierter Text geht hinaus, Belegstellen kommen nie beim Client an, im Log nur Zahlen, nie eine leere Runde
 *   BS-06  Prompts: Warum nur mit Grund im Block, kein „Was würde passieren, wenn“, keine Zwänge zum Auffüllen
 *   BS-07  Bewertung am Blockende: Das Warum zählt nur, wenn der Block einen Grund nennt
 */
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import Anthropic from '@anthropic-ai/sdk';
import { applySources, cardsUserContent, openQuestion, sentencesOf } from '../server/cardSources.js';
import { checkCards } from '../src/utils/aiResponse.js';
import * as prompts from '../server/prompts.js';

const BLOCK = { blockTitle: 'Bundesrat', difficulty: 'mittel', blockContent: 'Der Bundesrat hat 69 Stimmen, z. B. sechs für Bayern. Am 3. Oktober ist Feiertag.\n\nEin Land gibt seine Stimmen einheitlich ab.' };
const card = (o = {}) => ({ concept: 'Stimmen', explanation: 'Jedes Land hat **Stimmen**.', question_sources: [1], question: 'Wie verteilen sich die Stimmen?', model_answer: 'Nach Ländern.', visual_type: 'none', keywords: ['Stimmen'], ...o });
const without = (o, ...keys) => Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k)));
const one = (c) => { const { data, log } = applySources({ cards: [c] }, BLOCK); assert.equal(data.cards.length, 1); return { card: data.cards[0], log }; };
const BAD = [undefined, null, [], [0], [-1], [4], [1.5], ['1'], [1, 4], 1, '1', {}];

describe('Belegstellen: reine Funktionen', () => {
  it('BS-01 nummeriert Satz für Satz, Abkürzungen und Daten trennen nicht', () => {
    assert.equal(sentencesOf(BLOCK.blockContent).length, 3);
    assert.equal(cardsUserContent(BLOCK), 'Block: Bundesrat\nSchwierigkeit: mittel\nInhalt, Satz für Satz nummeriert:\nS1: Der Bundesrat hat 69 Stimmen, z. B. sechs für Bayern.\nS2: Am 3. Oktober ist Feiertag.\nS3: Ein Land gibt seine Stimmen einheitlich ab.');
    const odd = '# Titel\n- Punkt eins\n- Punkt zwei ohne Punkt\n\n---\n\nE = m · c²\nFrage? Antwort! Rest …';
    const letters = (t) => t.replace(/[^\p{L}\p{N}]/gu, ''); assert.equal(letters(sentencesOf(odd).join('')), letters(odd));
    for (const empty of ['', '   ', '…', null, undefined]) assert.deepEqual(sentencesOf(empty), []);
  });
  it('BS-02 gültig: Karte unverändert, nur ohne Nummern', () => {
    for (const sources of [[1], [3], [1, 2, 3], [2, 2]]) { const out = one(card({ question_sources: sources })); assert.deepEqual(out.card, without(card(), 'question_sources')); assert.deepEqual(out.log, { questions_replaced: 0, why_dropped: 0 }); }
  });
  it('BS-02 fehlend oder ungültig: Ersatzfrage, die Erklärung ist die Musterantwort, alles andere bleibt', () => {
    for (const sources of BAD) {
      const input = card(sources === undefined ? {} : { question_sources: sources }); if (sources === undefined) delete input.question_sources;
      const frozen = JSON.stringify(input); const out = one(input);
      assert.deepEqual(out.card, { ...without(card(), 'question_sources'), question: 'Erklär in eigenen Worten: Stimmen', model_answer: 'Jedes Land hat Stimmen.' }, JSON.stringify(sources));
      assert.deepEqual(out.log, { questions_replaced: 1, why_dropped: 0 }); assert.equal(JSON.stringify(input), frozen, 'die Eingabe bleibt, wie sie war');
    }
    assert.equal(one(card({ question: '' })).card.question, 'Erklär in eigenen Worten: Stimmen', 'auch eine leere Frage kostet keine Karte');
  });
  it('BS-03 Warum-Frage: mit gültiger Nummer da, sonst weg', () => {
    const kept = one(card({ why_question: 'Warum einheitlich?', why_sources: [3] })); assert.equal(kept.card.why_question, 'Warum einheitlich?'); assert.ok(!('why_sources' in kept.card)); assert.equal(kept.log.why_dropped, 0);
    for (const why_sources of BAD) { const out = one(card({ why_question: 'Warum einheitlich?', why_sources })); assert.deepEqual(out.card, without(card(), 'question_sources')); assert.deepEqual(out.log, { questions_replaced: 0, why_dropped: 1 }); }
    assert.equal(one(card({ why_question: '', why_sources: [] })).log.why_dropped, 0, 'leer ist keine Warum-Frage');
  });
  it('BS-04 Überblick: feste Frage gilt immer, eine andere nur mit Beleg, die Ersatzfrage nennt den Block', () => {
    const fixed = card({ concept: 'Überblick', question: prompts.OVERVIEW_QUESTION, question_sources: [] });
    assert.deepEqual(one(fixed), { card: without(fixed, 'question_sources'), log: { questions_replaced: 0, why_dropped: 0 } });
    assert.equal(one({ ...fixed, question: 'Warum gibt es den Bundesrat?' }).card.question, 'Erklär in eigenen Worten: Bundesrat');
    assert.equal(one({ ...fixed, question: 'Was macht ihn aus?', question_sources: [1] }).card.question, 'Was macht ihn aus?');
    assert.equal(one(card({ question: prompts.OVERVIEW_QUESTION, question_sources: [] })).log.questions_replaced, 1, 'die Ausnahme gilt nur für den Überblick');
    assert.equal(openQuestion(' Überblick ', ''), 'Erklär in eigenen Worten: Überblick');
  });
  it('BS-05 kaputte Antworten stürzen nicht ab', () => {
    for (const odd of [null, undefined, 'x', 5, {}, { cards: null }, { cards: 'x' }]) assert.deepEqual(applySources(odd, BLOCK).data, odd);
    assert.deepEqual(applySources({ cards: [null, 7, {}, { concept: 'A' }] }, BLOCK).data.cards, [null, 7, {}, { concept: 'A' }]);
  });
});

const sse = (type, data) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;
let answer; let sent; const lines = [];
const fakeFetch = (_url, init) => { sent = JSON.parse(init.body); return Promise.resolve(new Response([
  sse('message_start', { message: { id: 'm', type: 'message', role: 'assistant', model: 'x', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 5, output_tokens: 1 } } }),
  sse('content_block_start', { index: 0, content_block: { type: 'text', text: '' } }), sse('content_block_delta', { index: 0, delta: { type: 'text_delta', text: JSON.stringify(answer) } }),
  sse('content_block_stop', { index: 0 }), sse('message_delta', { delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 7 } }), sse('message_stop', {}),
].join(''), { status: 200, headers: { 'content-type': 'text/event-stream' } })); };

describe('Belegstellen: Route /api/generate-cards (Attrappe)', () => {
  let server; let port; const realLog = console.log;
  before(async () => {
    process.env.ANTHROPIC_API_KEY ||= 'test-key-card-sources'; process.env.NODE_ENV = 'test';
    const { app, __setClientForTesting } = await import('../server/index.js');
    __setClientForTesting(new Anthropic({ apiKey: 'test-key', timeout: 55_000, maxRetries: 0, fetch: fakeFetch }));
    server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); }); port = server.address().port;
    console.log = (...args) => { if (args[0] === '[AI]') lines.push(args[1]); else realLog(...args); };
  });
  after(() => { console.log = realLog; server.closeAllConnections?.(); return new Promise((resolve) => server.close(resolve)); });
  const post = async (cards) => {
    answer = { cards }; lines.length = 0;
    const res = await fetch(`http://127.0.0.1:${port}/api/generate-cards`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...BLOCK, goalType: 'exam', mood: 'okay' }) });
    return { status: res.status, text: await res.text() };
  };

  it('BS-05 nummeriert hinaus, ohne Nummern herein, im Log nur Zahlen', async () => {
    const { status, text } = await post([card({ concept: 'Überblick', question: prompts.OVERVIEW_QUESTION, question_sources: [] }), card(), card({ concept: 'Feiertag', question: 'Warum ist Feiertag?', question_sources: [9], why_question: 'Warum?', why_sources: [] })]);
    assert.equal(status, 200); assert.equal(sent.messages[0].content, cardsUserContent(BLOCK));
    assert.doesNotMatch(text, /_sources/); const { cards } = JSON.parse(text).data;
    assert.deepEqual(cards.map((c) => c.question), [prompts.OVERVIEW_QUESTION, 'Wie verteilen sich die Stimmen?', 'Erklär in eigenen Worten: Feiertag']); assert.ok(!('why_question' in cards[2]));
    assert.equal(lines.length, 1); const log = JSON.parse(lines[0]); assert.deepEqual([log.questions_replaced, log.why_dropped], [1, 1]); assert.doesNotMatch(lines[0], /Stimmen|Feiertag|Bundesrat/);
  });
  it('BS-05 keine einzige gültige Belegstelle: trotzdem eine volle Runde, die der Client annimmt', async () => {
    const { text } = await post([1, 2, 3].map((n) => without(card({ concept: `Begriff ${n}` }), 'question_sources')));
    const { cards } = checkCards(JSON.parse(text).data); assert.equal(cards.length, 3);
    for (const c of cards) { assert.equal(c.question, `Erklär in eigenen Worten: ${c.concept}`); assert.equal(c.model_answer, 'Jedes Land hat Stimmen.'); }
  });
});

describe('Belegstellen: Prompts', () => {
  const all = ['exam', 'homework', 'understand'].flatMap((g) => ['bad', 'okay', 'good'].flatMap((m) => [null, 'examples', 'connections', 'stepbystep', 'analogies'].map((s) => prompts.getCardSystem(g, m, s))));
  it('BS-06 Karten: keine erzwungenen Gründe, keine Mindestzahl, kein Pflichtbeispiel, keine Bildquote', () => {
    for (const text of all) {
      assert.doesNotMatch(text, /genau 3-5|Erstelle (?:nur )?\d-\d Karten|WARUM ist es so|jede zweite Karte|mindestens ein|volle Tiefe|Erkläre immer/);
      assert.match(text, /»Warum …\?« nur, wenn einer der Sätze den Grund ausdrücklich nennt/); assert.match(text, /Nie »Was würde passieren, wenn …\?«/);
      assert.equal(text.match(/passieren, wenn/g).length, 1, 'nur noch als Verbot'); assert.match(text, /so viele Kernkonzepte, wie der Stoff trägt/);
    }
  });
  it('BS-06 Belegstellen stehen im Schema vor ihrer Frage; die für question ist Pflicht', () => {
    const item = prompts.cardSchema.properties.cards.items; const keys = Object.keys(item.properties);
    assert.ok(keys.indexOf('question_sources') < keys.indexOf('question')); assert.ok(keys.indexOf('why_sources') < keys.indexOf('why_question'));
    assert.ok(item.required.includes('question_sources')); assert.ok(!item.required.includes('why_sources')); assert.deepEqual(item.properties.question_sources, { type: 'array', items: { type: 'integer' } });
  });
  it('BS-06 die Regel gilt in jedem Aufruf mit Lernstoff, auch in den übrigen Prompts', () => {
    assert.match(prompts.CONTENT_RULES, /Nach dem Warum fragst du nur, wenn das Material den Grund nennt/); assert.match(prompts.CONTENT_RULES, /nur neben- oder nacheinander, mach keine Ursache/);
    for (const text of [prompts.EXPLAIN_CHAT_SYSTEM_SIMPLE, prompts.EXPLAIN_CHAT_SYSTEM_DETAILED, prompts.getExplainChatSystem('detailed', 'mittel')]) { assert.doesNotMatch(text, /passiert, wenn …|Was würde das bedeuten, wenn/); assert.match(text, /»Warum, glaubst du, ist das so\?« fragst du nur, wenn der Block den Grund nennt/); }
    assert.match(prompts.REEXPLAIN_SYSTEM, /URSACHE → WIRKUNG, nur wenn die ursprüngliche Erklärung einen Grund nennt/);
    assert.match(prompts.CONCEPT_MAP_SYSTEM, /nur, wenn der Block das eine als Ursache des anderen nennt/); assert.match(prompts.FLASHCARD_SYSTEM, /wenn das Material den Grund nennt, warum/);
  });
  it('BS-07 Bewertung am Blockende', () => {
    const text = prompts.EVALUATE_UNDERSTANDING_SYSTEM;
    assert.match(text, /Das Warum zählt nur, wenn der Block einen Grund nennt/); assert.match(text, /Nennt der Block keinen, fehlt auch keiner, und 'sicher' braucht kein Warum/);
    assert.match(text, /Steht er dort nicht, lass ihn weg, auch wenn er fachlich dazugehört/); assert.match(text, /das dem Block widerspricht, ist der Status nie 'sicher'/);
    assert.doesNotMatch(text, /Das Warum hinter X fehlt noch|UND die Logik dahinter|weil Z/); assert.doesNotMatch(prompts.EVALUATE_CARD_ANSWER_SYSTEM, /Tatsächlich ist es Y, weil Z/);
  });
});
