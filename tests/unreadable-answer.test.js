/**
 * Unlesbare KI-Antwort (gefunden in der Messung vom 27.12.2026: 1 von 9 Kartenläufen, regulär beendet, kein lesbares JSON)
 *
 *   UA-01  Eine unlesbare Antwort wird einmal neu angefragt; der Nutzer merkt nichts
 *   UA-02  Zweimal unlesbar: ruhige Meldung wie bisher, kein dritter Aufruf
 *   UA-03  Abgeschnitten, verweigert, abgelehnt: nie ein zweiter Aufruf
 *   UA-04  Kein zweiter Aufruf, wenn die Zeit dafür nicht reicht
 *   UA-05  Das Log nennt je Aufruf eine Zeile, bei „parse“ nur Zahlen zur Form, nie Inhalt
 *
 * Keine API-Aufrufe, keine Kosten: echtes SDK, nur das Netz ist nachgestellt.
 */
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import Anthropic from '@anthropic-ai/sdk';
import { secondTryMs } from '../server/secondTry.js';

const sse = (type, data) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;
const card = { concept: 'Osmose', explanation: 'Wasser wandert.', question: 'Warum wandert Wasser?', model_answer: 'Weil es ausgleicht.', visual_type: 'none', keywords: ['Osmose'] };
const GOOD = { text: JSON.stringify({ cards: [card] }) };
const BROKEN = { text: '{"cards":[{"concept":"Osmose","explanation":"Geheimer Stoff' };
let replies = []; let calls = 0; const lines = [];
function fakeFetch() {
  const { text = '', stop = 'end_turn', status = 200 } = replies[Math.min(calls, replies.length - 1)]; calls += 1;
  if (status !== 200) return Promise.resolve(new Response(JSON.stringify({ type: 'error', error: { type: 'overloaded_error', message: 'x' } }), { status, headers: { 'content-type': 'application/json' } }));
  return Promise.resolve(new Response([
    sse('message_start', { message: { id: 'm', type: 'message', role: 'assistant', model: 'x', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 5, output_tokens: 1 } } }),
    sse('content_block_start', { index: 0, content_block: { type: 'text', text: '' } }), sse('content_block_delta', { index: 0, delta: { type: 'text_delta', text } }),
    sse('content_block_stop', { index: 0 }), sse('message_delta', { delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 7 } }), sse('message_stop', {}),
  ].join(''), { status: 200, headers: { 'content-type': 'text/event-stream' } }));
}

describe('Unlesbare KI-Antwort', () => {
  let server; let port; const real = { log: console.log, error: console.error };
  before(async () => {
    process.env.ANTHROPIC_API_KEY ||= 'test-key-unreadable'; process.env.NODE_ENV = 'test';
    const { app, __setClientForTesting } = await import('../server/index.js');
    __setClientForTesting(new Anthropic({ apiKey: 'test-key', timeout: 55_000, maxRetries: 0, fetch: fakeFetch }));
    server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); }); port = server.address().port;
    console.log = (...args) => { if (args[0] === '[AI]') lines.push(args[1]); else real.log(...args); }; console.error = () => {};
  });
  after(() => { Object.assign(console, real); server.closeAllConnections?.(); return new Promise((resolve) => server.close(resolve)); });
  beforeEach(() => { calls = 0; lines.length = 0; });
  const post = async (...list) => {
    replies = list;
    const res = await fetch(`http://127.0.0.1:${port}/api/generate-cards`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ blockTitle: 'Osmose', blockContent: 'Wasser wandert.', difficulty: 'mittel', goalType: 'exam', mood: 'okay' }) });
    return { status: res.status, ...(await res.json()) };
  };

  it('UA-01 einmal unlesbar, dann gut: Karten kommen an', async () => {
    const out = await post(BROKEN, GOOD);
    assert.equal(out.status, 200); assert.equal(out.data.cards[0].concept, 'Osmose'); assert.equal(calls, 2);
  });
  it('UA-02 zweimal unlesbar: ruhige Meldung, genau zwei Aufrufe', async () => {
    const out = await post(BROKEN, BROKEN, GOOD);
    assert.equal(out.status, 500); assert.equal(out.error, 'Lumo hat gerade ein kleines Problem. Versuch es gleich nochmal.'); assert.equal(calls, 2);
  });
  it('UA-03 abgeschnitten, verweigert oder von der API abgelehnt: ein Aufruf', async () => {
    for (const bad of [{ ...BROKEN, stop: 'max_tokens' }, { text: '', stop: 'refusal' }, { status: 529 }]) { calls = 0; const out = await post(bad, GOOD); assert.notEqual(out.status, 200); assert.equal(calls, 1, JSON.stringify(bad)); }
  });
  it('UA-04 nur, wenn die restliche Zeit für einen gleich langen Versuch reicht', () => {
    const parse = new Error('json_parse_error');
    assert.equal(secondTryMs(parse, 27_000, 90_000), 63_000); assert.equal(secondTryMs(parse, 45_000, 90_000), 45_000);
    assert.equal(secondTryMs(parse, 45_001, 90_000), 0); assert.equal(secondTryMs(new Error('max_tokens_exceeded'), 1, 90_000), 0); assert.equal(secondTryMs(null, 1, 90_000), 0);
  });
  it('UA-05 je Aufruf eine Logzeile, bei „parse“ nur Zahlen zur Form', async () => {
    await post(BROKEN, GOOD); const [first, second] = lines.map((l) => JSON.parse(l));
    assert.equal(lines.length, 2); assert.deepEqual([first.klass, first.stop_reason, first.json_chars, first.json_open, first.json_ends], ['parse', 'end_turn', BROKEN.text.length, 3, 0]);
    assert.equal(second.klass, null); assert.ok(!('json_chars' in second)); assert.doesNotMatch(lines.join(''), /Osmose|Geheim|concept/);
  });
});
