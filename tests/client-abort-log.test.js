/**
 * Verlassen des Ladebildschirms steht im Log als client_abort.
 *
 * Bewusst mit dem ECHTEN SDK gegen eine Attrappe auf 127.0.0.1 (kein Schlüssel, keine KI): Das SDK wirft
 * APIUserAbortError mit name „Error“. Frühere Tests setzten den Namen von Hand und blieben darum grün,
 * während das echte Log „other“ zeigte.
 */
import { it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFileSync } from 'node:fs';
import Anthropic from '@anthropic-ai/sdk';
import { fetchAnalysis } from './helpers/fetchAnalysis.js';

const json = (p) => JSON.parse(readFileSync(new URL('../' + p, import.meta.url), 'utf8'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let upstream, server, port;
let mode = 'vor'; // 'vor' = noch keine Antwort, 'nach' = Stream hat begonnen
let arrived = () => {};
const lines = [];
const realLog = console.log;
const realError = console.error;

before(async () => {
  process.env.ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY || 'test-key-abort-log';
  process.env.NODE_ENV = 'test';
  upstream = http.createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      if (mode === 'nach') {
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        res.write('event: message_start\ndata: ' + JSON.stringify({ type: 'message_start', message: { id: 'm', type: 'message', role: 'assistant', content: [], model: 'x', stop_reason: null, usage: { input_tokens: 5, output_tokens: 1 } } }) + '\n\n');
        res.write('event: content_block_start\ndata: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}\n\n');
        res.write('event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"{"}}\n\n');
      }
      setTimeout(() => arrived(), 100);
    });
  });
  await new Promise((r) => upstream.listen(0, '127.0.0.1', r));
  const { app, __setClientForTesting } = await import('../server/index.js');
  __setClientForTesting(new Anthropic({ apiKey: 'test-attrappe', baseURL: `http://127.0.0.1:${upstream.address().port}`, maxRetries: 0 }));
  server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  port = server.address().port;
});
after(async () => {
  server.closeAllConnections?.();
  upstream.closeAllConnections?.();
  await Promise.all([new Promise((r) => server.close(r)), new Promise((r) => upstream.close(r))]);
});

/** Ruft eine Route auf, verlässt sie, sobald die Attrappe die Anfrage hat, und liefert die [AI]-Zeile. */
async function leave(path, body) {
  lines.length = 0;
  console.log = (...args) => { if (args[0] === '[AI]') lines.push(JSON.parse(args[1])); };
  console.error = () => {};
  try {
    const abort = new AbortController();
    arrived = () => abort.abort();
    await assert.rejects(fetchAnalysis(`http://127.0.0.1:${port}${path}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: abort.signal,
    }));
    for (let i = 0; i < 100 && lines.length === 0; i++) await sleep(20);
    assert.equal(lines.length, 1, path + ': genau eine [AI]-Zeile');
    return lines[0];
  } finally {
    console.log = realLog;
    console.error = realError;
  }
}

it('installiertes SDK = festgeschriebene Version; sein Abbruch-Fehler trägt nur den Namen „Error“', () => {
  assert.equal(json('node_modules/@anthropic-ai/sdk/package.json').version, json('package.json').dependencies['@anthropic-ai/sdk']);
  assert.equal(new Anthropic.APIUserAbortError().name, 'Error');
});

const ROUTES = [
  ['/api/generate-cards', { blockTitle: 'T', blockContent: 'Inhalt' }],
  ['/api/analyze', { topic: 'Zelle', materialText: 'Die Zelle ist die kleinste Einheit des Lebens. '.repeat(30), goalType: 'understand' }],
];
for (const [path, body] of ROUTES) {
  for (const phase of ['vor', 'nach']) {
    it(`${path}: Verlassen ${phase === 'vor' ? 'vor' : 'nach'} Antwortbeginn → client_abort`, async () => {
      mode = phase;
      const entry = await leave(path, body);
      assert.equal(entry.route, path);
      assert.equal(entry.klass, 'client_abort');
      assert.equal(entry.status, null);
      assert.equal(entry.ms_first_token === null, phase === 'vor');
    });
  }
}
