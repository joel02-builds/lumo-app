/**
 * Leeres Guthaben bei Anthropic (HTTP 400 "credit balance is too low")
 *   BE-01  Eigene Fehlerklasse billing (auch 402 / billing_error), andere 400er bleiben "other"
 *   BE-02  Nutzer sieht die ruhige Meldung, in Produktion wie in Entwicklung ohne Billing-Details
 *   BE-03  Route: Antwort ohne Billing-Details; [AI]-Log mit klass "billing" und status 400
 *   BE-04  Fehlertext und details gehen in Produktion nie an den Client
 *   BE-05  Konto-/Workspace-Nutzungslimit (Wortlaut vom 29.11.) → billing, ruhige Meldung
 */
import { it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { classifyAiError, userMessageFor } from '../server/aiErrors.js';

const MESSAGE = 'Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits.';
const apiError = () => Object.assign(new Error('400 {"type":"error"}'), {
  status: 400,
  error: { type: 'error', error: { type: 'invalid_request_error', message: MESSAGE } },
});
const CALM = 'Lumo ist gerade nicht erreichbar. Bitte versuch es später nochmal.';
const LEAK = /credit|billing|balance|anthropic|purchase|upgrade|400/i;

let server, port;
const logs = [];
const origLog = console.log;

before(async () => {
  process.env.ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY || 'test-key-billing';
  process.env.NODE_ENV = 'test';
  const { app, __setClientForTesting } = await import('../server/index.js');
  __setClientForTesting({ messages: { stream() { return { async finalMessage() { throw apiError(); } }; } } });
  server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  port = server.address().port;
});
after(() => new Promise((resolve) => server.close(resolve)));

it('BE-01 Klasse billing', () => {
  assert.equal(classifyAiError(apiError()), 'billing');
  assert.equal(classifyAiError({ status: 402 }), 'billing');
  assert.equal(classifyAiError({ status: 403, error: { error: { type: 'billing_error' } } }), 'billing');
  assert.equal(classifyAiError({ status: 400, message: 'schema invalid' }), 'other');
});

it('BE-02 ruhige Meldung', () => {
  for (const isProd of [true, false]) {
    const msg = userMessageFor('billing', apiError(), { isProd });
    assert.equal(msg, CALM);
    assert.doesNotMatch(msg, LEAK);
  }
});

it('BE-03 Route und Log', async () => {
  console.log = (...a) => { logs.push(a.join(' ')); };
  try {
    const r = await fetch(`http://127.0.0.1:${port}/api/evaluate-card-answer`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ concept: 'a', explanation: 'b', question: 'c', userAnswer: 'GEHEIM-42' }),
    });
    const body = await r.json();
    assert.equal(body.error, CALM);
  } finally {
    console.log = origLog;
  }
  const line = logs.find((l) => l.startsWith('[AI]'));
  assert.ok(line, 'keine [AI]-Zeile');
  const entry = JSON.parse(line.slice('[AI] '.length));
  assert.equal(entry.klass, 'billing');
  assert.equal(entry.status, 400);
  assert.doesNotMatch(line, /GEHEIM-42|credit balance/);
});

it('BE-04 details nur außerhalb von Produktion', () => {
  const src = readFileSync(new URL('../server/index.js', import.meta.url), 'utf8');
  assert.match(src, /if \(!isProd\) \{\s*\/\/[^\n]*\s*payload\.details = details;/);
});

it('BE-05 Nutzungslimit mit echtem Wortlaut', () => {
  const limit = (message) => Object.assign(new Error('400 {"type":"error"}'), {
    status: 400,
    error: { type: 'error', error: { type: 'invalid_request_error', message } },
  });
  for (const message of [
    'You have reached your specified API usage limits. You will regain access on 2026-12-01 at 00:00 UTC.',
    'You have reached your specified workspace API usage limits. You will regain access on 2026-12-01 at 00:00 UTC.',
  ]) {
    const err = limit(message);
    assert.equal(classifyAiError(err), 'billing', message);
    for (const isProd of [true, false]) {
      const msg = userMessageFor(classifyAiError(err), err, { isProd });
      assert.equal(msg, CALM);
      assert.doesNotMatch(msg, /limit|usage|2026|regain|UTC|api/i);
    }
  }
  // Andere 400er mit dem Wort "limit" bleiben, was sie waren.
  assert.equal(classifyAiError(limit('messages: text content blocks must be non-empty (limit 1)')), 'other');
  assert.equal(classifyAiError(limit('prompt is too long: 250000 tokens > 200000 maximum')), 'input_too_long');
});
