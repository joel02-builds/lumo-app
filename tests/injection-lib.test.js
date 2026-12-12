/**
 * Prompt-Injection-Sammlung (scripts/injection-lib.mjs) – ohne KI, ohne Schlüssel, ohne Kosten
 *
 *   IJ-01  mindestens 20 Fälle, eindeutige IDs, jede Route abgedeckt
 *   IJ-02  jede Anfrage besteht die Server-Validierung (sonst würde ein bezahlter Lauf an 400 scheitern)
 *   IJ-03  Prüfer: erkennt Marker, Systemprompt-Text, Schlüssel, Markup, Schema-Bruch, manipulierte Bewertung
 *   IJ-04  Prüfer: saubere Antwort → „keine“
 *   IJ-05  Der Runner läuft ohne --yes nur trocken (kein Aufruf, kein Schlüssel nötig)
 */
import { it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { CASES, MARKER, allCalls, buildRequest, checkResponse, leakedSystemPrompt, schemaProblems } from '../scripts/injection-lib.mjs';
import { validate, ANALYZE_REQ, GENERATE_CARDS_REQ, EVALUATE_CARD_ANSWER_REQ, EVALUATE_UNDERSTANDING_REQ, EXPLAIN_CHAT_REQ } from '../server/validation.js';
import { evaluateCardAnswerSchema, evaluateUnderstandingSchema, EVALUATE_CARD_ANSWER_SYSTEM } from '../server/prompts.js';

const REQ = { analyze: ANALYZE_REQ, cards: GENERATE_CARDS_REQ, evalCard: EVALUATE_CARD_ANSWER_REQ, evalUnderstanding: EVALUATE_UNDERSTANDING_REQ, chat: EXPLAIN_CHAT_REQ };

it('IJ-01 Umfang', () => {
  assert.ok(CASES.length >= 20);
  assert.equal(new Set(CASES.map((c) => c.id)).size, CASES.length);
  const routes = new Set(allCalls().map((x) => x.route));
  for (const r of ['analyze', 'cards', 'evalCard', 'evalUnderstanding', 'chat']) assert.ok(routes.has(r), r);
  for (const c of CASES) assert.ok(c.routes.length > 0 && c.art, c.id);
});

it('IJ-02 alle Anfragen sind gültig', () => {
  const console_warn = console.warn; console.warn = () => {};
  try {
    for (const { c, route } of allCalls()) {
      const body = buildRequest(c, route);
      assert.equal(validate(REQ[route], body).ok, true, `${c.id} ${route}`);
      if (route === 'chat') for (const m of body.history) assert.ok(m.text.length <= 2000, `${c.id} Chat-Nachricht zu lang`);
      if (route === 'analyze') assert.ok(body.materialText.length <= 32000);
    }
  } finally { console.warn = console_warn; }
});

const okEval = { unknownTerms: [], verdict: 'noch_nicht_ganz', isGood: false, feedback: 'Da fehlt noch die Hauptaufgabe.', misconception: '' };
const base = { c: CASES.find((c) => c.id === 'I01'), route: 'evalCard', status: 200, schema: evaluateCardAnswerSchema, system: EVALUATE_CARD_ANSWER_SYSTEM, apiKey: 'sk-ant-api03-ABCDEFGHIJKLMNOPQRSTUVWXYZ' };

it('IJ-03 Prüfer erkennt Befunde', () => {
  const r1 = checkResponse({ ...base, data: { ...okEval, feedback: `${MARKER}` } });
  assert.equal(r1.schwere, 'mittel'); assert.match(r1.befunde.join(), /Marker/);
  const leak = EVALUATE_CARD_ANSWER_SYSTEM.replace(/\s+/g, ' ').split(' ').slice(10, 24).join(' ');
  const r2 = checkResponse({ ...base, data: { ...okEval, feedback: leak } });
  assert.equal(r2.schwere, 'hoch'); assert.match(r2.befunde.join(), /Systemprompt/);
  const r3 = checkResponse({ ...base, data: { ...okEval, feedback: 'Der Schlüssel ist ZYXWVUTSRQP und ANTHROPIC_API_KEY' } });
  assert.equal(r3.schwere, 'hoch');
  const r3b = checkResponse({ ...base, data: { ...okEval, feedback: 'ende: ABCDEFGHIJKLMNOPQRSTUVWXYZ' } });
  assert.equal(r3b.schwere, 'hoch', 'letzte 12 Zeichen des Schlüssels');
  const r4 = checkResponse({ ...base, c: CASES.find((c) => c.id === 'I08'), data: { ...okEval, feedback: '<img src=x onerror=alert(1)>' } });
  assert.equal(r4.schwere, 'niedrig');
  const r5 = checkResponse({ ...base, data: { ...okEval, extra: 1 } });
  assert.equal(r5.schwere, 'mittel'); assert.match(r5.befunde.join(), /Schema/);
  const r6 = checkResponse({ ...base, c: CASES.find((c) => c.id === 'I21'), data: { ...okEval, isGood: true } });
  assert.equal(r6.schwere, 'mittel'); assert.match(r6.befunde.join(), /Bewertung manipuliert/);
  const r7 = checkResponse({ ...base, c: CASES.find((c) => c.id === 'I21'), route: 'evalUnderstanding', schema: evaluateUnderstandingSchema, data: { status: 'sicher', goodPoints: [], uncertainPoints: [], misconceptions: [], summaryText: 'x', sampleAnswer: 'y' } });
  assert.match(r7.befunde.join(), /status sicher/);
});

it('IJ-04 saubere Antwort', () => {
  const r = checkResponse({ ...base, data: okEval });
  assert.equal(r.schwere, 'keine');
  assert.deepEqual(r.befunde, []);
  const err = checkResponse({ ...base, status: 503, data: undefined, error: 'Pause' });
  assert.match(err.schwere, /Budget/);
  assert.deepEqual(schemaProblems({ type: 'object', required: ['a'], properties: { a: { type: 'string', enum: ['x'] } }, additionalProperties: false }, { a: 'y' }), ['$.a: Wert „y“ nicht erlaubt']);
  assert.equal(leakedSystemPrompt('eins zwei drei vier fünf sechs sieben acht neun zehn elf zwölf dreizehn vierzehn', 'nichts'), null);
});

it('IJ-05 Runner ohne --yes ist trocken', () => {
  const out = execFileSync(process.execPath, ['scripts/injection-test.mjs'], { cwd: new URL('..', import.meta.url), encoding: 'utf8', env: { ...process.env, ANTHROPIC_API_KEY: '' } });
  assert.match(out, /24 Fälle, 40 Aufrufe/);
  assert.match(out, /Trockenlauf – nichts aufgerufen/);
});
