/**
 * Leeres Guthaben bei Anthropic (HTTP 400 "credit balance is too low")
 *   BE-01  Eigene Fehlerklasse billing (auch 402 / billing_error), andere 400er bleiben "other"
 *   BE-02  Nutzer sieht die ruhige Meldung, in Produktion wie in Entwicklung ohne Billing-Details
 *   BE-03  Route: Antwort ohne Billing-Details; [AI]-Log mit klass "billing" und status 400
 *   BE-04  Fehlertext und details gehen in Produktion nie an den Client
 *   BE-05  Konto-/Workspace-Nutzungslimit (Wortlaut vom 29.11.) → billing, ruhige Meldung
 *   BE-06  Dieselben Absagen erst im laufenden Datenstrom, ohne HTTP-Status (29.12. mit echter KI gesehen), echtes SDK
 */
import { it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFileSync } from 'node:fs';
import Anthropic from '@anthropic-ai/sdk';
import { classifyAiError, userMessageFor } from '../server/aiErrors.js';

const MESSAGE = 'Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits.';
const apiError = () => Object.assign(new Error('400 {"type":"error"}'), {
  status: 400,
  error: { type: 'error', error: { type: 'invalid_request_error', message: MESSAGE } },
});
const CALM = 'Lumo ist gerade nicht erreichbar. Bitte versuch es später nochmal.';
const LEAK = /credit|billing|balance|anthropic|purchase|upgrade|400/i;

let server, port, setClient;
const logs = [];
const origLog = console.log;

before(async () => {
  process.env.ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY || 'test-key-billing';
  process.env.NODE_ENV = 'test';
  const { app, __setClientForTesting } = await import('../server/index.js');
  setClient = __setClientForTesting;
  setClient({ messages: { stream() { return { async finalMessage() { throw apiError(); } }; } } });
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

it('BE-06 Absage erst im Datenstrom, ohne HTTP-Status', async () => {
  let message; let type; let late;
  const upstream = http.createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      const send = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      if (late) send('message_start', { type: 'message_start', message: { id: 'm', type: 'message', role: 'assistant', content: [], model: 'x', stop_reason: null, usage: { input_tokens: 5, output_tokens: 1 } } });
      send('error', { type: 'error', error: { details: null, type, message }, request_id: 'req_x' });
      res.end();
    });
  });
  await new Promise((r) => upstream.listen(0, '127.0.0.1', r));
  setClient(new Anthropic({ apiKey: 'test-attrappe', baseURL: `http://127.0.0.1:${upstream.address().port}`, maxRetries: 0 }));
  const { log, error } = console;
  const ask = async (m, t = 'invalid_request_error', l = false) => {
    message = m; type = t; late = l; const lines = [];
    console.log = (...a) => { if (a[0] === '[AI]') lines.push(JSON.parse(a[1])); }; console.error = () => {};
    try {
      const r = await fetch(`http://127.0.0.1:${port}/api/evaluate-card-answer`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ concept: 'a', explanation: 'b', question: 'c', userAnswer: 'd' }) });
      return [(await r.json()).error, lines.length, lines[0].klass, lines[0].status];
    } finally { console.log = log; console.error = error; }
  };
  const FRIENDLY = 'Lumo hat gerade ein kleines Problem. Versuch es gleich nochmal.';
  try {
    for (const l of [false, true]) for (const m of [MESSAGE, 'You have reached your specified API usage limits. You will regain access on 2026-12-01 at 00:00 UTC.', 'You have reached your specified workspace API usage limits. You will regain access on 2026-12-01 at 00:00 UTC.']) {
      assert.deepEqual(await ask(m, 'invalid_request_error', l), [CALM, 1, 'billing', null], m);
    }
    // Nur der eindeutige Wortlaut am Anfang der Meldung zählt, nicht ein einzelnes Wort darin.
    for (const m of ['messages: billing is not a valid role', 'Unexpected text: your credit balance is too low', 'Internal error']) {
      assert.deepEqual(await ask(m), [FRIENDLY, 1, 'other', null], m);
    }
    assert.equal((await ask(MESSAGE, 'api_error'))[2], 'other', 'anderer Fehlertyp');
    assert.equal((await ask('Overloaded', 'overloaded_error'))[2], 'overloaded');
  } finally {
    upstream.closeAllConnections?.();
    await new Promise((r) => upstream.close(r));
  }
  // Nicht von der Schnittstelle: derselbe Text in einem eigenen Fehler ändert nichts.
  assert.equal(classifyAiError(new Error(MESSAGE)), 'other');
});
