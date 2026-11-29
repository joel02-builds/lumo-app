/**
 * [AI]-Log: Zeit bis zum ersten Token (ms_first_token), ohne Inhalt
 *
 * Läuft gegen das ECHTE Anthropic-SDK, nur das Netz ist nachgestellt (eigenes fetch mit SSE) –
 * keine API-Aufrufe, keine Kosten.
 *
 *   FT-01  ms_first_token misst bis zum ersten Inhalts-Stück, nicht bis zum Antwortende
 *   FT-02  ohne Inhalts-Stück (Fehler vor dem ersten Token) ist ms_first_token null
 *   FT-03  die Logzeile enthält keinen Antworttext
 */
import { it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import Anthropic from '@anthropic-ai/sdk';

const FIRST_DELAY_MS = 150;
const REST_DELAY_MS = 250;
const TOLERANCE_MS = 30; // Timer-Ungenauigkeit
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sse = (type, data) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;
const answer = JSON.stringify({ isGood: true, feedback: 'GEHEIMER-TEXT', misconception: '' });

let mode = 'ok';
function fakeFetch() {
  if (mode === 'error') {
    return Promise.resolve(new Response(JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: 'x' } }), { status: 400, headers: { 'content-type': 'application/json' } }));
  }
  const enc = new TextEncoder();
  const body = new ReadableStream({
    async start(c) {
      const push = (s) => c.enqueue(enc.encode(s));
      push(sse('message_start', { message: { id: 'm', type: 'message', role: 'assistant', model: 'x', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 5, output_tokens: 1 } } }));
      push(sse('content_block_start', { index: 0, content_block: { type: 'text', text: '' } }));
      await sleep(FIRST_DELAY_MS);
      push(sse('content_block_delta', { index: 0, delta: { type: 'text_delta', text: answer.slice(0, 10) } }));
      await sleep(REST_DELAY_MS);
      push(sse('content_block_delta', { index: 0, delta: { type: 'text_delta', text: answer.slice(10) } }));
      push(sse('content_block_stop', { index: 0 }));
      push(sse('message_delta', { delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 7 } }));
      push(sse('message_stop', {}));
      c.close();
    },
  });
  return Promise.resolve(new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } }));
}

let server, port;
before(async () => {
  process.env.ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY || 'test-key-first-token';
  process.env.NODE_ENV = 'test';
  const { app, __setClientForTesting } = await import('../server/index.js');
  __setClientForTesting(new Anthropic({ apiKey: 'test-key', maxRetries: 0, fetch: fakeFetch }));
  server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  port = server.address().port;
});
after(() => new Promise((resolve) => server.close(resolve)));

async function logLine() {
  const lines = [];
  const orig = console.log;
  console.log = (...a) => { if (a[0] === '[AI]') lines.push(a[1]); else orig(...a); };
  try {
    await fetch(`http://127.0.0.1:${port}/api/evaluate-card-answer`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ concept: 'a', explanation: 'b', question: 'c', userAnswer: 'd' }),
    }).then((r) => r.text());
  } finally { console.log = orig; }
  assert.equal(lines.length, 1);
  return lines[0];
}

it('FT-01 Zeit bis zum ersten Token, getrennt von der Gesamtdauer', async () => {
  mode = 'ok';
  const e = JSON.parse(await logLine());
  assert.equal(typeof e.ms_first_token, 'number', JSON.stringify(e));
  assert.ok(e.ms_first_token >= FIRST_DELAY_MS - TOLERANCE_MS, 'zu früh: ' + e.ms_first_token);
  assert.ok(e.ms - e.ms_first_token >= REST_DELAY_MS - TOLERANCE_MS, `erstes Token ${e.ms_first_token} / gesamt ${e.ms}`);
  assert.equal(e.klass, null);
  assert.equal(e.output_tokens, 7);
});

it('FT-02 Fehler vor dem ersten Token → null', async () => {
  mode = 'error';
  const e = JSON.parse(await logLine());
  assert.equal(e.ms_first_token, null);
  assert.equal(e.status, 400);
});

it('FT-03 kein Antworttext im Log', async () => {
  mode = 'ok';
  assert.doesNotMatch(await logLine(), /GEHEIMER-TEXT|isGood/);
});
