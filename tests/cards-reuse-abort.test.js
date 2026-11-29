/**
 * generate-cards: gespeicherte Karten wiederverwenden, Client-Abbruch weiterleiten. Mock-Client.
 *
 *   CR-01  vollständige gespeicherte Karten werden wiederverwendet (dieselben Objekte, unverändert)
 *   CR-02  fehlende, leere oder unvollständige Karten → neu erzeugen
 *   CR-03  UI: bei Wiederverwendung kein generateCards und kein erneutes Speichern
 *   CR-04  Route: bricht der Client ab, wird der Anthropic-Aufruf abgebrochen
 *   CR-05  Route: normale Anfragen lassen keine Abbruch-Listener am Socket zurück
 */
import { it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import http from 'node:http';

const mod = await import('../src/utils/savedCards.js').catch(() => ({}));
const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const card = (i) => ({ concept: 'K' + i, explanation: 'E' + i, question: 'F' + i, visual_type: 'none', keywords: [] });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

it('CR-01 vollständige Karten werden unverändert wiederverwendet', () => {
  assert.ok(mod.getReusableCards, 'src/utils/savedCards.js fehlt');
  const cards = [card(1), card(2)];
  const block = { id: 'b', cards };
  const before = JSON.stringify(block);
  assert.equal(mod.getReusableCards(block), cards);
  assert.equal(JSON.stringify(block), before);
});

it('CR-02 sonst neu erzeugen', () => {
  assert.ok(mod.getReusableCards, 'src/utils/savedCards.js fehlt');
  for (const cards of [undefined, null, [], 'x', [null], [card(1), { concept: 'a' }], [{ ...card(1), question: '  ' }], [{ ...card(1), explanation: 7 }]]) {
    assert.equal(mod.getReusableCards({ id: 'b', cards }), null, JSON.stringify(cards));
  }
  assert.equal(mod.getReusableCards(undefined), null);
});

it('CR-03 UI nutzt gespeicherte Karten ohne Aufruf und ohne Speichern', () => {
  const phase = read('src/screens/session/CardLearningPhase.jsx');
  assert.match(phase, /const saved = getReusableCards\(block\);\s*if \(saved\) \{[\s\S]*?onCardsReady\?\.\(saved, \{ reused: true \}\);\s*return undefined;\s*\}\s*let cancelled = false;\s*lumoApi\.generateCards\(/);
  assert.match(read('src/screens/session/SessionScreen.jsx'), /onCardsReady=\{\(cards, \{ reused = false \} = \{\}\) => \{[\s\S]*?if \(!reused\) onSaveCards\?\.\(cards\);/);
});

let server, port, signals = [], mode = 'ok';
before(async () => {
  process.env.ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY || 'test-key-cards-abort';
  process.env.NODE_ENV = 'test';
  const { app, __setClientForTesting } = await import('../server/index.js');
  __setClientForTesting({
    messages: {
      stream(_args, options) {
        signals.push(options?.signal);
        return {
          finalMessage() {
            if (mode === 'ok') return Promise.resolve({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ cards: [card(1)] }) }] });
            // hängt, bis der Server abbricht
            return new Promise((_res, reject) => {
              options.signal.addEventListener('abort', () => reject(Object.assign(new Error('Request was aborted.'), { name: 'APIUserAbortError' })), { once: true });
              setTimeout(() => reject(new Error('nie abgebrochen')), 3000).unref();
            });
          },
        };
      },
    },
  });
  server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  port = server.address().port;
});
after(() => { server.closeAllConnections?.(); return new Promise((resolve) => server.close(resolve)); });

const body = JSON.stringify({ blockTitle: 'T', blockContent: 'Inhalt', difficulty: 'leicht', goalType: 'understand' });

it('CR-04 Client-Abbruch bricht den KI-Aufruf ab', async () => {
  mode = 'hang';
  signals = [];
  const ctrl = new AbortController();
  const req = fetch(`http://127.0.0.1:${port}/api/generate-cards`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, signal: ctrl.signal }).catch(() => {});
  for (let i = 0; i < 100 && signals.length === 0; i++) await sleep(10);
  assert.equal(signals.length, 1);
  assert.equal(signals[0].aborted, false, 'darf nicht schon vor dem Abbruch abgebrochen sein');
  ctrl.abort();
  await req;
  for (let i = 0; i < 100 && !signals[0].aborted; i++) await sleep(10);
  assert.equal(signals[0].aborted, true, 'Anthropic-Aufruf läuft nach Client-Abbruch weiter');
});

it('CR-05 keine Listener-Lecks bei wiederverwendeter Verbindung', async () => {
  mode = 'ok';
  const agent = new http.Agent({ keepAlive: true, maxSockets: 1 });
  const counts = [];
  server.on('request', (r) => { r.res?.once?.('finish', () => {}); setImmediate(() => counts.push(r.socket.listenerCount('close'))); });
  const send = () => new Promise((resolve, reject) => {
    const r = http.request({ host: '127.0.0.1', port, path: '/api/generate-cards', method: 'POST', agent, headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } }, (res) => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
    r.on('error', reject);
    r.end(body);
  });
  for (let i = 0; i < 8; i++) assert.equal(await send(), 200);
  await sleep(30);
  agent.destroy();
  assert.ok(Math.max(...counts) - Math.min(...counts) <= 1, 'close-Listener wachsen: ' + counts.join(','));
});
