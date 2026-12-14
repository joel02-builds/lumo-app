/**
 * Bricht die Verbindung zur KI ab, steht im Log `network` (vorher `other`, nicht von echten Fehlern zu
 * unterscheiden). Echtes SDK gegen eine Attrappe auf 127.0.0.1, echte Route; die Meldung für Nutzer bleibt
 * die ruhige allgemeine.
 */
import { it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import Anthropic from '@anthropic-ai/sdk';

let upstream, server, port, setClient;
let mode = 'kappt';
const sdk = (port_) => new Anthropic({ apiKey: 'test-attrappe', baseURL: `http://127.0.0.1:${port_}`, maxRetries: 0 });

before(async () => {
  process.env.ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY || 'test-key-network';
  process.env.NODE_ENV = 'test';
  upstream = http.createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      if (mode === 'kappt') return req.socket.destroy();
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write('event: message_start\ndata: ' + JSON.stringify({ type: 'message_start', message: { id: 'm', type: 'message', role: 'assistant', content: [], model: 'x', stop_reason: null, usage: { input_tokens: 5, output_tokens: 1 } } }) + '\n\n');
      if (mode === 'kappt-mitten') return setTimeout(() => req.socket.destroy(), 50);
      return res.end(); // „endet-frueh“: sauber geschlossen, aber ohne Antwort
    });
  });
  await new Promise((r) => upstream.listen(0, '127.0.0.1', r));
  const mod = await import('../server/index.js');
  setClient = mod.__setClientForTesting;
  server = await new Promise((r) => { const s = mod.app.listen(0, '127.0.0.1', () => r(s)); });
  port = server.address().port;
});
after(async () => {
  server.closeAllConnections?.();
  upstream.closeAllConnections?.();
  await Promise.all([new Promise((r) => server.close(r)), new Promise((r) => upstream.close(r))]);
});

async function card() {
  const lines = [];
  const { log, error } = console;
  console.log = (...args) => { if (args[0] === '[AI]') lines.push(JSON.parse(args[1])); };
  console.error = () => {};
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/generate-cards`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ blockTitle: 'T', blockContent: 'Inhalt' }) });
    return { status: res.status, body: await res.json(), lines };
  } finally { console.log = log; console.error = error; }
}

/** Ein Port, auf dem sicher niemand lauscht: kurz belegen und wieder freigeben. */
async function closedPort() {
  const s = http.createServer();
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  const p = s.address().port;
  await new Promise((r) => s.close(r));
  return p;
}

for (const [name, m] of [['niemand erreichbar', 'zu'], ['Verbindung vor der Antwort getrennt', 'kappt'], ['Verbindung mitten in der Antwort getrennt', 'kappt-mitten'], ['Antwort endet vorzeitig', 'endet-frueh']]) {
  it(`${name} → network, ruhige Meldung`, async () => {
    mode = m;
    setClient(sdk(m === 'zu' ? await closedPort() : upstream.address().port));
    const r = await card();
    assert.equal(r.status, 500);
    assert.equal(r.body.error, 'Lumo hat gerade ein kleines Problem. Versuch es gleich nochmal.');
    assert.equal(r.lines.length, 1);
    assert.equal(r.lines[0].klass, 'network');
    assert.equal(r.lines[0].status, null);
  });
}
