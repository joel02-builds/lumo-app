/**
 * Dreistufiges Kartenurteil (verdict): stimmt | teilweise | noch_nicht_ganz
 *
 *   CV-01  Server normalisiert: verdict ist Quelle der Wahrheit, isGood folgt (isGood = stimmt)
 *   CV-02  Unbekannter Begriff übersteuert: verdict noch_nicht_ganz, isGood false („Kurz nachgefragt“)
 *   CV-03  Fehlt verdict (alter Server/Mock), kommt es aus isGood – „teilweise“ wird nie geraten
 *   CV-04  Schema: verdict ist Pflicht und Aufzählung, isGood bleibt, Prompt nennt die drei Definitionen
 *   CV-05  Route mit nachgestelltem Netz: Antwort enthält verdict und passendes isGood
 *   CV-06  Client: Überschriften wörtlich, kein Rot, kein „Richtig!“; technischer Fehler zeigt kein Urteil
 *   CV-07  FSRS, Selbsteinschätzung und Wiederholungsrunde kennen verdict nicht (Beweis: Quelltext und gleiche Ausgaben)
 *
 * Keine API-Aufrufe, keine Kosten.
 */
import { describe, it, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import Anthropic from '@anthropic-ai/sdk';
import { normalizeCardMisconception, CARD_VERDICTS } from '../server/materialUtils.js';
import { evaluateCardAnswerSchema, EVALUATE_CARD_ANSWER_SYSTEM } from '../server/prompts.js';
import { verdictOf, verdictView, VERDICTS } from '../src/utils/cardVerdict.js';
import { calculateNextReview } from '../src/utils/fsrs.js';
import { repeatVerdict } from '../src/utils/repeatVerdict.js';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const ANSWER = 'Die Membran besteht aus einer Doppelschicht.';
const base = { unknownTerms: [], feedback: 'ok', misconception: '' };

describe('Kartenurteil: Server-Normalisierung', () => {
  it('CV-01 verdict bestimmt isGood', () => {
    for (const [verdict, isGood] of [['stimmt', true], ['teilweise', false], ['noch_nicht_ganz', false]]) {
      const out = normalizeCardMisconception({ ...base, verdict, isGood: !isGood }, ANSWER); // isGood absichtlich widersprüchlich
      assert.equal(out.verdict, verdict);
      assert.equal(out.isGood, isGood, `${verdict}: isGood folgt dem Urteil`);
    }
  });

  it('CV-02 unbekannter Begriff übersteuert jedes Urteil', () => {
    for (const verdict of VERDICTS) {
      const out = normalizeCardMisconception({ ...base, unknownTerms: ['Lumirase'], verdict, isGood: true }, `${ANSWER} Lumirase`);
      assert.equal(out.verdict, 'noch_nicht_ganz', verdict);
      assert.equal(out.isGood, false, verdict);
      assert.match(out.misconception, /kenne ich so nicht/);
    }
    // Begriff steht nicht in der Antwort → wird verworfen, Urteil bleibt
    const kept = normalizeCardMisconception({ ...base, unknownTerms: ['Lumirase'], verdict: 'teilweise', isGood: false }, ANSWER);
    assert.deepEqual(kept.unknownTerms, []);
    assert.equal(kept.verdict, 'teilweise');
  });

  it('CV-03 fehlendes oder ungültiges verdict kommt aus isGood', () => {
    assert.equal(normalizeCardMisconception({ ...base, isGood: true }, ANSWER).verdict, 'stimmt');
    assert.equal(normalizeCardMisconception({ ...base, isGood: false }, ANSWER).verdict, 'noch_nicht_ganz');
    assert.equal(normalizeCardMisconception({ ...base }, ANSWER).verdict, 'noch_nicht_ganz');
    for (const bad of ['', 'Teilweise', 'fast', 5, null, {}]) {
      const out = normalizeCardMisconception({ ...base, verdict: bad, isGood: true }, ANSWER);
      assert.equal(out.verdict, 'stimmt', String(bad));
      assert.equal(out.isGood, true);
    }
    assert.deepEqual(CARD_VERDICTS, ['stimmt', 'teilweise', 'noch_nicht_ganz']);
  });

  it('CV-04 Schema und Prompt', () => {
    assert.deepEqual(evaluateCardAnswerSchema.properties.verdict, { type: 'string', enum: ['stimmt', 'teilweise', 'noch_nicht_ganz'] });
    assert.deepEqual(evaluateCardAnswerSchema.required, ['unknownTerms', 'verdict', 'isGood', 'feedback', 'misconception']);
    assert.equal(evaluateCardAnswerSchema.additionalProperties, false);
    assert.equal(evaluateCardAnswerSchema.properties.isGood.type, 'boolean');
    assert.match(EVALUATE_CARD_ANSWER_SYSTEM, /stimmt: Die Antwort trifft alle Kernpunkte der Erklärung/);
    // Wortlaut des gemessenen Experiments (verdict-eval, 2026-12-06: „teilweise“ 90 %, keine Verwechslung); nicht ohne neue Messung ändern
    assert.match(EVALUATE_CARD_ANSWER_SYSTEM, /teilweise: Die Antwort trifft mindestens einen Kernpunkt der Erklärung, und mindestens ein weiterer Kernpunkt fehlt/);
    assert.match(EVALUATE_CARD_ANSWER_SYSTEM, /noch_nicht_ganz: Die Antwort trifft keinen Kernpunkt/);
    assert.match(EVALUATE_CARD_ANSWER_SYSTEM, /isGood: true genau dann, wenn verdict „stimmt“ ist/);
  });
});

// ─── Route mit nachgestelltem Netz ───────────────────────────────────────────
const sse = (type, data) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;
let modelAnswer = {};
const sentBodies = [];
function fakeFetch(_url, init) {
  sentBodies.push(JSON.parse(init.body));
  const text = JSON.stringify(modelAnswer);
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

describe('Kartenurteil: Route /api/evaluate-card-answer (Attrappe)', () => {
  let server, port;
  before(async () => {
    process.env.ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY || 'test-key-card-verdict';
    process.env.NODE_ENV = 'test';
    const { app, __setClientForTesting } = await import('../server/index.js');
    __setClientForTesting(new Anthropic({ apiKey: 'test-key', timeout: 55_000, maxRetries: 0, fetch: fakeFetch }));
    server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
    port = server.address().port;
  });
  after(() => { server.closeAllConnections?.(); return new Promise((resolve) => server.close(resolve)); });

  const evaluate = async () => {
    const res = await fetch(`http://127.0.0.1:${port}/api/evaluate-card-answer`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ concept: 'Membran', explanation: 'Doppelschicht aus Lipiden mit Proteinen.', question: 'Woraus besteht sie?', userAnswer: 'Aus Lipiden.' }),
    });
    return { status: res.status, json: await res.json() };
  };

  it('CV-05 verdict kommt an, isGood folgt, Schema geht mit verdict an die KI', async () => {
    modelAnswer = { unknownTerms: [], verdict: 'teilweise', isGood: true, feedback: 'Die Lipide hast du, die Proteine fehlen.', misconception: '' };
    const { status, json } = await evaluate();
    assert.equal(status, 200);
    assert.equal(json.data.verdict, 'teilweise');
    assert.equal(json.data.isGood, false, 'teilweise ist nicht „stimmt“');
    const sent = sentBodies.at(-1).output_config.format.schema;
    assert.ok(sent.properties.verdict && sent.required.includes('verdict'));

    modelAnswer = { unknownTerms: [], verdict: 'stimmt', isGood: true, feedback: 'Du hast beides genannt.', misconception: '' };
    const ok = await evaluate();
    assert.equal(ok.json.data.verdict, 'stimmt');
    assert.equal(ok.json.data.isGood, true);

    modelAnswer = { unknownTerms: [], isGood: false, feedback: 'Alter Stil ohne verdict.', misconception: '' };
    const old = await evaluate();
    assert.equal(old.json.data.verdict, 'noch_nicht_ganz', 'ohne verdict aus isGood abgeleitet');
  });
});

describe('Kartenurteil: Anzeige (Client)', () => {
  it('CV-06 Überschriften wörtlich, kein Rot, kein „Richtig!“', () => {
    assert.equal(verdictView({ verdict: 'stimmt' }).headline, 'Stimmt.');
    assert.equal(verdictView({ verdict: 'teilweise' }).headline, 'Fast – ein Punkt fehlt noch.');
    assert.equal(verdictView({ verdict: 'noch_nicht_ganz' }).headline, 'Noch nicht ganz.');
    assert.equal(verdictView({ verdict: 'stimmt', unknownTerms: ['X'] }).headline, 'Kurz nachgefragt', 'unbekannter Begriff übersteuert');
    assert.equal(verdictView({ verdict: 'teilweise', unknownTerms: ['X'] }).key, 'nachgefragt');
    assert.equal(new Set(VERDICTS.map((v) => verdictView({ verdict: v }).icon)).size, 3, 'drei unterscheidbare Symbole');
    assert.equal(verdictOf({ verdict: 'teilweise', isGood: true }), 'teilweise');
    assert.equal(verdictOf({ isGood: true }), 'stimmt');
    assert.equal(verdictOf({ isGood: false }), 'noch_nicht_ganz');
    assert.equal(verdictOf(null), 'noch_nicht_ganz');

    const util = read('src/utils/cardVerdict.js');
    const ui = read('src/screens/session/CardLearningPhase.jsx');
    assert.doesNotMatch(util, /Richtig|Super|Falsch|red\b|#[fF]{2}0000/);
    // Banner: technischer Fehler zeigt kein Urteil (unverändert), „Hier die Antwort“-Box bei teilweise und noch nicht ganz
    assert.match(ui, /\{!evalFailed && \(\n\s*<div style=\{\{\n\s*width: '100%',/);
    assert.match(ui, /setVerdict\(null\);\n      setEvalFailed\(true\);/);
    assert.match(ui, /const answerBox = answerBoxText\(\{ isGood: isGoodAnswer, evalFailed, card: currentCard \}\);/);
    const banner = ui.slice(ui.indexOf('{verdictInfo.icon}') - 600, ui.indexOf('{verdictInfo.headline}') + 100);
    assert.doesNotMatch(banner, /var\(--red|#D4A843|rgba\(212|opacity/);
  });
});

describe('Kartenurteil: FSRS und Lernplanung unverändert', () => {
  it('CV-07 verdict kommt in Planung, Bewertung und Wiederholung nicht vor', () => {
    for (const f of ['src/utils/fsrs.js', 'src/utils/sm2.js', 'src/utils/savedCards.js', 'src/utils/cardDifficulty.js', 'src/utils/blockProgress.js',
      'src/utils/progress.js', 'src/state/appReducer.js', 'src/utils/serverSync.js', 'src/App.jsx']) {
      assert.doesNotMatch(read(f), /verdict(?!\.js)/i, `${f} darf verdict nicht kennen`);
    }
    const ui = read('src/screens/session/CardLearningPhase.jsx');
    const rating = ui.slice(ui.indexOf('function handleRating'), ui.indexOf('// ── Wiederholungs-Handlers'));
    assert.ok(rating.length > 300);
    assert.doesNotMatch(rating, /verdict|isGoodAnswer|evalFailed/, 'FSRS liest nur die Selbsteinschätzung');
    // Wiederholungsrunde und Hinweise lesen weiter isGood (teilweise zählt als „nicht gut“)
    assert.match(ui, /setIsGoodAnswer\(result\.isGood\);/);
    assert.match(ui, /setRepeatIsGood\(result\.isGood\);/);
    const repeat = ui.slice(ui.indexOf('async function handleRepeatSubmit'), ui.indexOf('function handleRepeatNext'));
    assert.doesNotMatch(repeat, /verdict/);
    // Wiederholungsrunde: „teilweise“ hat isGood false und zählt dort wie „nicht gut“ (wie bisher, Signatur unverändert)
    assert.equal(repeatVerdict(true, []), 'right');
    assert.equal(repeatVerdict(false, []), 'wrong');
    assert.equal(repeatVerdict(normalizeCardMisconception({ ...base, verdict: 'teilweise' }, ANSWER).isGood, []), 'wrong');
    assert.equal(repeatVerdict(false, ['X']), null);
    // ältere Anzeigefunktion unverändert
    assert.match(ui, /const answerHint = isGoodAnswer \? '' : unknownTerms\.length > 0 \? 'Ein Begriff ist mir neu' : answerBox \? 'Vergleiche mit der Musterantwort' : '';/);
  });

  it('CV-07 gleiche Eingaben liefern gleiche FSRS-Ausgaben, auch wenn die Karte ein verdict trägt', () => {
    const card = { id: 'c1', concept: 'Zellkern', difficulty: 'leicht', status: 'new', reviewCount: 0, createdAt: '2026-11-01T10:00:00.000Z' };
    for (const q of [0, 1, 2, 3]) {
      mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 11, 9, 8) });
      const plain = calculateNextReview(card, q);
      const withVerdict = calculateNextReview({ ...card, verdict: 'teilweise', isGood: false }, q);
      mock.timers.reset();
      assert.deepEqual(withVerdict, plain, `Selbsteinschätzung ${q}`);
    }
    // Die eingefrorene Referenz (tests/fixtures/fsrs-golden.json, FD-01) läuft unverändert in tests/fsrs-difficulty.test.js
  });
});
