/**
 * generate-cards: mehr Platz (2.500 Tokens) und eigener Timeout (Server 90 s, App 95 s)
 *
 * Läuft gegen das ECHTE Anthropic-SDK, nur das Netz ist nachgestellt – keine API-Aufrufe.
 *
 *   CT-01  generate-cards: max_tokens 2.500 in jeder Stimmung; SDK- und Server-Timeout 90 s
 *   CT-02  andere Routen unverändert: eigene max_tokens, 55 s
 *   CT-03  Der 90-s-Wecker bricht wirklich ab → Klasse timeout, ruhige Meldung
 *   CT-04  Abgeschnittene Antwort bleibt output_too_long, ohne zweiten (bezahlten) Versuch
 *   CT-05  App: 95 s für generate-cards, 120 s für analyze (mit Warteschlange), sonst 60 s
 *   CT-06  Reihenfolge: Server < App und Server unter Cloudflares 125 s
 */
import { it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import Anthropic from '@anthropic-ai/sdk';
import { TIMEOUT_ERROR, OUTPUT_TOO_LONG_ERROR } from '../server/aiErrors.js';

const requests = [];
let mode = 'ok';
const sse = (type, data) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;

function fakeFetch(_url, init) {
  const headers = new Headers(init.headers);
  requests.push({ body: JSON.parse(init.body), sdkTimeout: headers.get('x-stainless-timeout') });
  if (mode === 'hang') {
    return new Promise((_res, reject) => {
      init.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), { once: true });
    });
  }
  const text = JSON.stringify({ cards: [], isGood: true, feedback: 'ok', misconception: '', unknownTerms: [] });
  const stop = mode === 'cut' ? 'max_tokens' : 'end_turn';
  const body = [
    sse('message_start', { message: { id: 'm', type: 'message', role: 'assistant', model: 'x', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 5, output_tokens: 1 } } }),
    sse('content_block_start', { index: 0, content_block: { type: 'text', text: '' } }),
    sse('content_block_delta', { index: 0, delta: { type: 'text_delta', text: mode === 'cut' ? text.slice(0, 12) : text } }),
    sse('content_block_stop', { index: 0 }),
    sse('message_delta', { delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 7 } }),
    sse('message_stop', {}),
  ].join('');
  return Promise.resolve(new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } }));
}

const realSetTimeout = globalThis.setTimeout;
const longTimers = [];
let shorten = null; // diesen Wecker im Test sofort auslösen
function spyTimers() {
  globalThis.setTimeout = (fn, ms, ...rest) => {
    if (ms >= 50_000) longTimers.push(ms);
    return realSetTimeout(fn, ms === shorten ? 30 : ms, ...rest);
  };
}

let server, port;
before(async () => {
  process.env.ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY || 'test-key-cards-timeout';
  process.env.NODE_ENV = 'test';
  const { app, __setClientForTesting } = await import('../server/index.js');
  // wie im Server: Standard-Timeout 55 s am Client, keine Wiederholungen
  __setClientForTesting(new Anthropic({ apiKey: 'test-key', timeout: 55_000, maxRetries: 0, fetch: fakeFetch }));
  server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  port = server.address().port;
});
after(() => { globalThis.setTimeout = realSetTimeout; server.closeAllConnections?.(); return new Promise((resolve) => server.close(resolve)); });

const nativeFetch = globalThis.fetch;
async function call(path, body) {
  requests.length = 0;
  longTimers.length = 0;
  const lines = [];
  const orig = { log: console.log, error: console.error };
  console.log = (...a) => lines.push(a.join(' '));
  console.error = () => {};
  spyTimers();
  try {
    const res = await nativeFetch(`http://127.0.0.1:${port}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const json = await res.json();
    const ai = lines.find((l) => l.startsWith('[AI] '));
    return { status: res.status, json, log: ai ? JSON.parse(ai.slice(5)) : null };
  } finally {
    globalThis.setTimeout = realSetTimeout;
    Object.assign(console, orig);
  }
}

const cardsBody = (mood) => ({ blockTitle: 'T', blockContent: 'Inhalt', difficulty: 'mittel', goalType: 'understand', mood });
const evalBody = { concept: 'a', explanation: 'b', question: 'c', userAnswer: 'd' };

it('CT-01 generate-cards: 2.500 Tokens und 90 s in jeder Stimmung', async () => {
  mode = 'ok';
  for (const mood of ['good', 'okay', 'bad', undefined]) {
    const { status } = await call('/api/generate-cards', cardsBody(mood));
    assert.equal(status, 200, String(mood));
    assert.equal(requests[0].body.max_tokens, 2500, String(mood));
    assert.equal(requests[0].sdkTimeout, '90', 'SDK-Timeout für diese Anfrage');
    assert.ok(longTimers.includes(90_000), 'Server-Wecker 90 s: ' + longTimers);
    assert.ok(!longTimers.includes(55_000), 'kein 55-s-Wecker mehr: ' + longTimers);
  }
});

it('CT-02 andere Route unverändert', async () => {
  mode = 'ok';
  await call('/api/evaluate-card-answer', evalBody);
  assert.equal(requests[0].body.max_tokens, 400);
  assert.equal(requests[0].sdkTimeout, '55');
  assert.ok(longTimers.includes(55_000));
  assert.ok(!longTimers.includes(90_000));
  const src = readFileSync(new URL('../server/index.js', import.meta.url), 'utf8');
  assert.equal(src.match(/timeoutMs: CARDS_TIMEOUT_MS/g)?.length, 1, 'eigener Timeout nur für eine Route');
  assert.deepEqual([...src.matchAll(/maxTokens: ([A-Z_0-9]+)/g)].map((m) => m[1]).sort(),
    ['100', '1024', '1200', '150', '256', '300', '400', '600', '768', '800', 'ANALYZE_MAX_TOKENS', 'CARDS_MAX_TOKENS'].sort());
  assert.match(src, /ANALYZE_MAX_TOKENS = 8000;/);
});

it('CT-03 Der Wecker bricht ab → timeout', async () => {
  mode = 'hang';
  shorten = 90_000;
  const { status, json, log } = await call('/api/generate-cards', cardsBody('good'));
  shorten = null;
  assert.equal(status, 500);
  assert.equal(json.error, TIMEOUT_ERROR);
  assert.equal(log.klass, 'timeout');
  assert.ok(longTimers.includes(90_000), 'abgebrochen hat der 90-s-Wecker: ' + longTimers);
  assert.equal(requests.length, 1, 'kein zweiter Versuch');
});

it('CT-04 abgeschnitten → output_too_long, ein Aufruf', async () => {
  mode = 'cut';
  const { status, json, log } = await call('/api/generate-cards', cardsBody('good'));
  assert.equal(status, 500);
  assert.equal(json.error, OUTPUT_TOO_LONG_ERROR);
  assert.equal(log.klass, 'output_too_long');
  assert.equal(log.stop_reason, 'max_tokens');
  assert.equal(requests.length, 1, 'kein automatischer zweiter (bezahlter) Versuch');
});

it('CT-05 App-Timeouts je Route', async () => {
  const { lumoApi } = await import('../src/api/lumo.js');
  const orig = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ data: {} }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  spyTimers();
  try {
    // Die leere Attrappen-Antwort lehnt der Client inzwischen ab (utils/aiResponse.js); hier zählt nur der Wecker.
    const timerFor = async (fn) => { longTimers.length = 0; await fn().catch(() => {}); return [...longTimers]; };
    assert.deepEqual(await timerFor(() => lumoApi.generateCards(cardsBody('good'))), [95_000]);
    // Startanfrage der Analyse: Hochladen von bis zu 28 MB und bis zu 25 s Warten vor dem Einlesen (server/analyzeGate.js); die KI läuft danach allein weiter
    assert.deepEqual(await timerFor(() => lumoApi.startAnalysis({})), [120_000]);
    for (const name of ['askAnalysis', 'endAnalysis', 'evaluateCardAnswer', 'explainChat', 'evaluateUnderstanding', 'reexplain', 'getUnderstandingHint']) {
      assert.deepEqual(await timerFor(() => lumoApi[name]({})), [60_000], name);
    }
  } finally {
    globalThis.setTimeout = realSetTimeout;
    globalThis.fetch = orig;
  }
});

it('CT-06 Server vor App, beide unter der Cloudflare-Grenze', () => {
  const server = readFileSync(new URL('../server/index.js', import.meta.url), 'utf8');
  const client = readFileSync(new URL('../src/api/lumo.js', import.meta.url), 'utf8');
  const num = (src, name) => Number(src.match(new RegExp(`const ${name} = (\\d+);`))?.[1]);
  assert.ok(num(server, 'CARDS_TIMEOUT_MS') < num(client, 'CARDS_TIMEOUT_MS'));
  assert.ok(num(server, 'CLAUDE_TIMEOUT_MS') < num(client, 'TIMEOUT_MS'));
  // Cloudflare "Proxy Read Timeout": 125 s (developers.cloudflare.com, Connection limits, Stand 2026-11-13)
  assert.ok(num(server, 'CARDS_TIMEOUT_MS') < 125_000);
});
