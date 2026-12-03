/**
 * Karten-Ladebildschirm: leiser Ausweg
 *
 *   LX-01  Ausweg „Zurück zur Übersicht" von Anfang an sichtbar, ruhig, ohne Abbruch-Wörter
 *   LX-02  Verlassen bricht die Anfrage ab; weder Fehlermeldung noch Zustandsänderung
 *   LX-03  Rennen: Antwort oder Fehler treffen nach dem Verlassen ein → nichts passiert
 *   LX-04  Ohne Verlassen wie bisher: genau ein Aufruf, Karten bzw. Fehler kommen an
 *   LX-05  Beim Klick wird zuerst abgebrochen, dann erst gewechselt
 *   LX-06  App → Server: Das Verlassen trennt die Verbindung, der KI-Aufruf wird abgebrochen
 *   LX-07  Verlassen ändert weder Blockstatus noch gespeicherte Karten
 *   LX-08  Wartetexte
 */
import { it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { lumoApi } from '../src/api/lumo.js';
import { appReducer, initialState } from '../src/state/appReducer.js';

const mod = await import('../src/utils/cardRequest.js').catch(() => ({}));
const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const tick = () => new Promise((r) => setImmediate(r));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const skeleton = () => {
  const s = read('src/components/SkeletonLoader.jsx');
  return s.slice(s.indexOf('const SLOW_HINT_AFTER_MS'));
};

/** Anfrage, die der Test selbst beantwortet. */
function controlled() {
  const calls = [];
  const request = (payload, options) => new Promise((resolve, reject) => { calls.push({ payload, signal: options?.signal, resolve, reject }); });
  return { calls, request };
}
function start(request) {
  const events = [];
  const cancel = mod.startCardRequest({ payload: { blockTitle: 'T' }, request, onCards: (d) => events.push(['cards', d]), onError: (e) => events.push(['error', e.message]) });
  return { events, cancel };
}

it('LX-01 Ausweg von Anfang an', () => {
  const s = skeleton();
  const i = s.indexOf('Zurück zur Übersicht');
  assert.ok(i > 0, 'Ausweg fehlt');
  const button = s.slice(s.lastIndexOf('{onLeave && (', i), i + 40);
  assert.match(button, /<button type="button" className="text-link" onClick=\{onLeave\}/);
  assert.doesNotMatch(button, /slow|disabled|--red|--amber/, 'nicht an die Wartezeit gebunden, keine Warnfarbe');
  assert.doesNotMatch(button, /Abbrechen|Abbruch|Stopp/i);
  // außerhalb der Live-Region, damit der Knopf nicht mit jeder Statusänderung vorgelesen wird
  const status = s.slice(s.indexOf('role="status"'), s.indexOf('{onLeave && ('));
  assert.ok(status.includes('</div>'), 'Knopf liegt in der Statuszeile');
  assert.match(read('src/screens/session/CardLearningPhase.jsx'), /<SkeletonCardScreen onLeave=\{handleLeaveLoading\} \/>/);
});

it('LX-02 Verlassen bricht ab, ohne Meldung und ohne Änderung', async () => {
  assert.ok(mod.startCardRequest, 'src/utils/cardRequest.js fehlt');
  const { calls, request } = controlled();
  const { events, cancel } = start(request);
  assert.equal(calls[0].signal.aborted, false);
  cancel();
  assert.equal(calls[0].signal.aborted, true);
  calls[0].reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
  await tick();
  cancel(); // doppelt (Klick + Aufräumen beim Unmount) ist harmlos
  assert.deepEqual(events, []);
  assert.equal(calls.length, 1, 'kein zweiter Aufruf');
});

it('LX-03 Rennen nach dem Verlassen', async () => {
  assert.ok(mod.startCardRequest, 'src/utils/cardRequest.js fehlt');
  for (const settle of [(c) => c.resolve({ cards: [{ concept: 'spät' }] }), (c) => c.reject(new Error('spät'))]) {
    const { calls, request } = controlled();
    const { events, cancel } = start(request);
    cancel();
    settle(calls[0]);
    await tick();
    assert.deepEqual(events, []);
  }
  // Antwort schon unterwegs (aufgelöst, aber noch nicht verarbeitet), dann Verlassen
  const { calls, request } = controlled();
  const { events, cancel } = start(request);
  calls[0].resolve({ cards: [] });
  cancel();
  await tick();
  assert.deepEqual(events, []);
});

it('LX-04 ohne Verlassen wie bisher', async () => {
  assert.ok(mod.startCardRequest, 'src/utils/cardRequest.js fehlt');
  let a = controlled();
  let run = start(a.request);
  a.calls[0].resolve({ cards: [1] });
  await tick();
  assert.deepEqual(run.events, [['cards', { cards: [1] }]]);
  assert.equal(a.calls.length, 1);
  a = controlled();
  run = start(a.request);
  a.calls[0].reject(new Error('weg'));
  await tick();
  assert.deepEqual(run.events, [['error', 'weg']]);
  // Fehler beim Verarbeiten der Antwort wird weiter als Fehler gezeigt
  const events = [];
  mod.startCardRequest({ payload: {}, request: async () => null, onCards: (d) => d.cards, onError: () => events.push('error') });
  await tick();
  assert.deepEqual(events, ['error']);
});

it('LX-05 erst abbrechen, dann wechseln', () => {
  const s = read('src/screens/session/CardLearningPhase.jsx');
  assert.match(s, /function handleLeaveLoading\(\) \{\n(\s*\/\/[^\n]*\n)*\s*cancelLoadRef\.current\(\);\n\s*onExit\?\.\(\);\n\s*\}/);
  assert.match(s, /const cancel = startCardRequest\(\{[\s\S]*?request: lumoApi\.generateCards,[\s\S]*?\}\);\n\s*cancelLoadRef\.current = cancel;\n\s*return cancel;\n\s*\}, \[block\.id, retryKey\]\);/);
});

let server, port;
const signals = [];
before(async () => {
  process.env.ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY || 'test-key-loading-exit';
  process.env.NODE_ENV = 'test';
  const { app, __setClientForTesting } = await import('../server/index.js');
  __setClientForTesting({
    messages: {
      stream(_args, options) {
        signals.push(options?.signal);
        return { finalMessage: () => new Promise((_res, reject) => {
          options.signal.addEventListener('abort', () => reject(Object.assign(new Error('Request was aborted.'), { name: 'APIUserAbortError' })), { once: true });
          setTimeout(() => reject(new Error('nie abgebrochen')), 3000).unref();
        }) };
      },
    },
  });
  server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  port = server.address().port;
});
after(() => { server.closeAllConnections?.(); return new Promise((resolve) => server.close(resolve)); });

it('LX-06 App → Server: Verlassen bricht den KI-Aufruf ab', async () => {
  assert.ok(mod.startCardRequest, 'src/utils/cardRequest.js fehlt');
  const realFetch = globalThis.fetch;
  let fetches = 0;
  globalThis.fetch = (path, init) => { fetches++; return realFetch(`http://127.0.0.1:${port}${path}`, init); };
  const log = console.log;
  console.log = () => {};
  try {
    const events = [];
    const cancel = mod.startCardRequest({
      payload: { blockTitle: 'T', blockContent: 'Inhalt', difficulty: 'leicht', goalType: 'understand' },
      request: lumoApi.generateCards, onCards: () => events.push('cards'), onError: (e) => events.push(e.message),
    });
    for (let i = 0; i < 100 && signals.length === 0; i++) await sleep(10);
    assert.equal(signals.length, 1);
    cancel();
    for (let i = 0; i < 100 && !signals[0].aborted; i++) await sleep(10);
    assert.equal(signals[0].aborted, true, 'KI-Aufruf läuft weiter');
    await sleep(50);
    assert.deepEqual(events, []);
    assert.equal(fetches, 1);
  } finally {
    globalThis.fetch = realFetch;
    console.log = log;
  }
});

it('LX-07 Blockstatus und gespeicherte Karten bleiben', () => {
  const blocks = [{ id: 1, status: 'in-progress' }, { id: 2, status: 'completed', cards: [{ concept: 'alt' }] }];
  const before = { ...initialState, blocks, currentBlockId: 1, screen: 'session' };
  const left = appReducer(before, { type: 'RETURN_TO_DASHBOARD' });
  assert.equal(left.blocks, blocks, 'Blöcke unverändert');
  assert.equal(left.flashcards, before.flashcards);
  assert.equal(left.currentBlockId, null);
});

it('LX-08 Wartetexte', () => {
  const s = skeleton();
  assert.match(s, /const SLOW_HINT_AFTER_MS = 8000;/);
  assert.ok(s.includes('Das dauert gerade etwas länger – du musst nichts tun.'));
  // Die Überschrift sagt schon „Lumo bereitet deine Karten vor“ – der Hinweis wiederholt das nicht.
  const hint = s.slice(s.indexOf('{slow && ('), s.indexOf('{onLeave && ('));
  assert.ok(hint.length > 20, 'Hinweis nicht gefunden');
  assert.doesNotMatch(hint, /bereitet deine Karten vor|Das dauert heute|gleich so weit/);
});
