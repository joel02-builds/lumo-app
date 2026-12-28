/**
 * Karten-Regeln je Stimmung erzwingen (server/cardRules.js)
 *
 *   CR-01  müde/überfordert ('bad'): höchstens 3 Karten, why_question und pretest_question = null
 *   CR-02  gestresst ('okay'): 4 Karten, genau eine zu viel wird gezeigt, why_question bleibt erlaubt
 *   CR-03  fit / unbekannt / keine Stimmung: 5 Karten, genau eine zu viel wird gezeigt
 *   CR-04  Eingabe wird nicht verändert; regelkonforme Antworten bleiben identisch; Unförmiges bleibt unberührt
 *   CR-05  Die Höchstzahl steht nur in den Regeln, der Prompt nennt sie genau einmal
 *   CR-06  Route: Attrappen-Antworten, die die Regeln verletzen, werden korrigiert (echtes SDK, nur Netz nachgestellt)
 *   CR-07  Gespeicherte Karten laufen nie durch die Regeln (nur der Server nach neuer Erzeugung)
 *
 * Keine API-Aufrufe, keine Kosten.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import Anthropic from '@anthropic-ai/sdk';
import { CARD_RULES, cardRulesFor, enforceCardRules } from '../server/cardRules.js';
import { getCardSystem } from '../server/prompts.js';

const card = (i, extra = {}) => ({
  concept: `K${i}`, explanation: `E${i}`, question_sources: [1], question: `F${i}`, visual_type: 'none', keywords: ['a'],
  why_sources: [1], why_question: `Warum ${i}?`, pretest_question: `Vorab ${i}?`, ...extra,
});
const cards = (n) => Array.from({ length: n }, (_, i) => card(i + 1));

describe('Karten-Regeln: reine Funktion', () => {
  it('CR-01 bad: 3 Karten, Zusatzfragen null, von hinten abgeschnitten', () => {
    const { data, cut, cleared } = enforceCardRules({ cards: cards(5) }, 'bad');
    assert.equal(data.cards.length, 3);
    assert.deepEqual(data.cards.map((c) => c.concept), ['K1', 'K2', 'K3'], 'die ersten bleiben, hinten wird gekürzt');
    for (const c of data.cards) {
      assert.equal(c.why_question, null);
      assert.equal(c.pretest_question, null);
      assert.equal(c.explanation.startsWith('E'), true, 'Text bleibt unberührt');
    }
    assert.equal(cut, 2);
    assert.equal(cleared, 6);
  });

  it('CR-02 okay: eine Karte zu viel bleibt, ab zwei wird gekürzt; why_question und pretest_question bleiben', () => {
    for (const n of [1, 4, 5]) { const out = enforceCardRules({ cards: cards(n) }, 'okay'); assert.equal(out.data.cards.length, n); assert.equal(out.cut, 0, 'nichts geht still verloren'); }
    const { data, cut, cleared } = enforceCardRules({ cards: cards(7) }, 'okay');
    assert.equal(data.cards.length, 5);
    assert.equal(data.cards[0].why_question, 'Warum 1?');
    assert.equal(data.cards[3].pretest_question, 'Vorab 4?');
    assert.equal(cut, 2);
    assert.equal(cleared, 0);
  });

  it('CR-03 good, unbekannt, undefined, null: 5 Karten, die sechste bleibt, die siebte nicht', () => {
    for (const mood of ['good', 'irgendwas', undefined, null, '']) {
      assert.equal(enforceCardRules({ cards: cards(6) }, mood).cut, 0, String(mood));
      const { data } = enforceCardRules({ cards: cards(8) }, mood);
      assert.equal(data.cards.length, 6, String(mood));
      assert.equal(data.cards[0].why_question, 'Warum 1?', String(mood));
    }
  });

  it('CR-04 Eingabe unverändert, konforme Antwort identisch, Unförmiges bleibt', () => {
    const input = { cards: cards(5), extra: 'x' };
    const snapshot = JSON.parse(JSON.stringify(input));
    enforceCardRules(input, 'bad');
    assert.deepEqual(input, snapshot, 'kein Mutieren der Eingabe');

    const ok = { cards: [card(1, { why_question: undefined, pretest_question: undefined })], extra: 'x' };
    const same = enforceCardRules(ok, 'bad');
    assert.deepEqual(same.data, ok);
    assert.equal(same.cut, 0);
    assert.equal(same.cleared, 0);

    // Felder, die es gar nicht gibt, werden nicht erfunden
    const noFields = enforceCardRules({ cards: [{ concept: 'a', explanation: 'b', question: 'c', visual_type: 'none', keywords: [] }] }, 'bad');
    assert.equal('why_question' in noFields.data.cards[0], false);

    for (const odd of [null, undefined, 'text', 5, [], {}, { cards: 'x' }, { cards: null }]) {
      assert.deepEqual(enforceCardRules(odd, 'bad').data, odd);
    }
    // null-Einträge in cards: bleiben (zählen als Karte), nichts stürzt ab
    assert.equal(enforceCardRules({ cards: [null, card(1), 7] }, 'bad').data.cards.length, 3);
  });

  it('CR-05 Die Höchstzahl steht genau einmal im Prompt und kommt aus den Regeln', () => {
    for (const mood of ['bad', 'okay', 'good', undefined]) for (const goal of ['exam', 'homework', 'understand']) {
      const text = getCardSystem(goal, mood, 'examples'); const counts = [...text.matchAll(/(\d+)(?:[-–]\d+)? Karten/g)].map((m) => Number(m[1]));
      assert.deepEqual(counts, [cardRulesFor(mood).maxCards], `${mood}/${goal}`);
    }
    assert.deepEqual([CARD_RULES.bad.extra, CARD_RULES.okay.extra, CARD_RULES.good.extra], [0, 1, 1]);
    const bad = getCardSystem('understand', 'bad', null);
    const okay = getCardSystem('understand', 'okay', null);
    const good = getCardSystem('understand', 'good', null);
    assert.match(bad, new RegExp(`Erstelle höchstens ${CARD_RULES.bad.maxCards} Karten`));
    assert.match(bad, /Jede weitere Karte ist ein Fehler/);
    assert.match(bad, /höchstens 2 kurze Sätze/);
    assert.match(bad, /lass das Feld pretest_question ganz weg/);
    assert.match(bad, /lass das Feld why_question ganz weg/);
    assert.match(okay, new RegExp(`Erstelle höchstens ${CARD_RULES.okay.maxCards} Karten`));
    assert.match(good, new RegExp(`Erstelle höchstens ${CARD_RULES.good.maxCards} Karten`));
    assert.equal(cardRulesFor('bad'), CARD_RULES.bad);
    assert.equal(cardRulesFor('x'), CARD_RULES.good);
  });
});

// ─── Route mit nachgestelltem Netz ───────────────────────────────────────────
const sse = (type, data) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;
let nextCards = cards(5);
function fakeFetch() {
  const text = JSON.stringify({ cards: nextCards });
  const body = [
    sse('message_start', { message: { id: 'm', type: 'message', role: 'assistant', model: 'x', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 5, output_tokens: 1 } } }),
    sse('content_block_start', { index: 0, content_block: { type: 'text', text: '' } }),
    sse('content_block_delta', { index: 0, delta: { type: 'text_delta', text } }),
    sse('content_block_stop', { index: 0 }),
    sse('message_delta', { delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 7 } }),
    sse('message_stop', {}),
  ].join('');
  return Promise.resolve(new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } }));
}

describe('Karten-Regeln: Route /api/generate-cards (Attrappe)', () => {
  let server, port;
  const nativeFetch = globalThis.fetch;
  before(async () => {
    process.env.ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY || 'test-key-card-rules';
    process.env.NODE_ENV = 'test';
    const { app, __setClientForTesting } = await import('../server/index.js');
    __setClientForTesting(new Anthropic({ apiKey: 'test-key', timeout: 55_000, maxRetries: 0, fetch: fakeFetch }));
    server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
    port = server.address().port;
  });
  after(() => { server.closeAllConnections?.(); return new Promise((resolve) => server.close(resolve)); });

  async function generate(mood) {
    const lines = [];
    const orig = console.log;
    console.log = (...a) => lines.push(a.join(' '));
    try {
      const res = await nativeFetch(`http://127.0.0.1:${port}/api/generate-cards`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ blockTitle: 'T', blockContent: 'Inhalt', difficulty: 'mittel', goalType: 'understand', mood }),
      });
      return { status: res.status, json: await res.json(), lines };
    } finally { console.log = orig; }
  }

  it('CR-06 müde: 5 Karten mit Zusatzfragen → 3 Karten ohne Zusatzfragen, Log nur mit Zahlen', async () => {
    nextCards = cards(5);
    const { status, json, lines } = await generate('bad');
    assert.equal(status, 200);
    assert.equal(json.data.cards.length, 3);
    assert.ok(json.data.cards.every((c) => c.why_question === null && c.pretest_question === null));
    const log = lines.find((l) => l.startsWith('[cards] '));
    assert.equal(log, '[cards] Regeln erzwungen: mood=bad abgeschnitten=2 geleert=6');
    assert.ok(!lines.some((l) => l.includes('K1') || l.includes('Warum')), 'kein Karteninhalt im Log');
  });

  it('CR-06 gestresst und fit', async () => {
    nextCards = cards(7);
    assert.equal((await generate('okay')).json.data.cards.length, 5);
    assert.equal((await generate('good')).json.data.cards.length, 6);
    assert.equal((await generate(undefined)).json.data.cards.length, 6);
    nextCards = cards(5); const one = await generate('okay');
    assert.deepEqual([one.json.data.cards.length, one.lines.some((l) => l.startsWith('[cards] '))], [5, false], 'genau eine zu viel: gezeigt, nichts gekürzt');
  });

  it('CR-06 regelkonforme Antwort: unverändert, kein Log', async () => {
    nextCards = [card(1, { why_question: undefined, pretest_question: undefined }), card(2, { why_question: undefined, pretest_question: undefined })];
    const { json, lines } = await generate('bad');
    assert.deepEqual(json.data.cards.map((c) => c.concept), ['K1', 'K2']);
    assert.ok(!lines.some((l) => l.startsWith('[cards] ')));
  });
});

describe('Karten-Regeln: nur für neue Erzeugungen', () => {
  it('CR-07 kein Client-Code und keine Speicherfunktion benutzt cardRules', () => {
    const files = [];
    const walk = (dir) => {
      for (const n of readdirSync(dir)) {
        const p = join(dir, n);
        if (statSync(p).isDirectory()) walk(p); else if (/\.(jsx?|mjs)$/.test(n)) files.push(p);
      }
    };
    walk(new URL('../src', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
    assert.ok(files.length > 20);
    for (const f of files) assert.ok(!/cardRules/.test(readFileSync(f, 'utf8')), `${f} darf cardRules nicht verwenden`);
    const server = readFileSync(new URL('../server/index.js', import.meta.url), 'utf8');
    assert.equal(server.match(/enforceCardRules\(/g)?.length, 1, 'genau eine Anwendung: nach der KI-Antwort von generate-cards');
  });
});
