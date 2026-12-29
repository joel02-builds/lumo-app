/**
 * Limits unter Last: Warteschlange für /api/analyze und Sync-Limit je Sitzung
 *
 *   AQ-01  Gate: 3 sofort, bis zu 10 warten der Reihe nach (FIFO), danach „voll“
 *   AQ-02  Gate: Wartezeit läuft ab; Verlassen räumt auf; leave() zweimal zählt nicht doppelt
 *   AQ-03  Route: der vierte Nutzer wartet und wird bedient, sobald ein Platz frei ist (kein 429)
 *   AQ-04  Route: ist die Warteschlange voll, kommt sofort ein ruhiges 429 mit retryAfter, bevor das Material gelesen wird
 *   AQ-05  Route: Wartezeit abgelaufen → 429; „Zurück“ während des Wartens → Warteschlange leer
 *   AQ-06  „Gerade voll“ zählt nicht gegen das Stundenlimit (Route erstattet, Zähler bleibt frei)
 *   AQ-07  Zeitgrenzen: 8.000 Tokens bei 40 je Sekunde passen; Warten + Analyse passen in die Lebensdauer eines Auftrags
 *   SL-01  Sync: jede Sitzung hat ein eigenes Kontingent (120), auch hinter derselben IP
 *   SL-02  Sync: Sitzung voll → 429, andere Sitzung derselben IP unberührt
 *   SL-03  Sync: IP-Obergrenze 600 greift auch bei erfundenen Cookies
 *   SL-04  Sync: ohne gültiges Cookie zählt die IP (120)
 */
// Wartezeit für die Routentests kurz halten (Standard 25 s und 8 min); muss VOR dem Import des Servers gesetzt sein.
process.env.ANALYZE_QUEUE_WAIT_MS = '1500';

import { it, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import express from 'express';
import cookieParser from 'cookie-parser';
import { createAnalyzeGate, analyzeGateConfig, jobGateConfig } from '../server/analyzeGate.js';
import { JOB_LIFETIME_MS } from '../server/analyzeJobs.js';
import { fetchAnalysis } from './helpers/fetchAnalysis.js';
import Anthropic from '@anthropic-ai/sdk';

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

describe('Gate-Logik', () => {
  it('AQ-01 FIFO, Obergrenze, voll', async () => {
    const gate = createAnalyzeGate({ maxActive: 3, maxWaiting: 10, maxWaitMs: 5000 });
    const tickets = Array.from({ length: 13 }, () => gate.acquire());
    assert.deepEqual(tickets.slice(0, 3).map((t) => t.state), ['granted', 'granted', 'granted']);
    assert.ok(tickets.slice(3).every((t) => t.state === 'queued'));
    assert.equal(gate.active(), 3);
    assert.equal(gate.waiting(), 10);
    assert.equal(gate.acquire().state, 'full', 'die 14. Anfrage wird sofort abgewiesen');
    assert.equal(gate.waiting(), 10, 'abgewiesene Anfrage reiht sich nicht ein');

    // Reihenfolge: der Älteste bekommt den freien Platz zuerst
    const order = [];
    tickets.slice(3).forEach((t, i) => t.wait.then((ok) => ok && order.push(i)));
    tickets[0].leave();
    await sleep(5);
    assert.deepEqual(order, [0]);
    tickets[1].leave();
    tickets[2].leave();
    await sleep(5);
    assert.deepEqual(order, [0, 1, 2]);
    assert.equal(gate.active(), 3, 'nie mehr als 3 gleichzeitig');
    assert.equal(gate.waiting(), 7);
    tickets.forEach((t) => t.leave?.());
    await sleep(5);
    assert.equal(gate.active(), 0);
    assert.equal(gate.waiting(), 0);
  });

  it('AQ-02 Zeitablauf, Verlassen, doppeltes leave()', async () => {
    const gate = createAnalyzeGate({ maxActive: 1, maxWaiting: 2, maxWaitMs: 40 });
    const first = gate.acquire();
    const waiter = gate.acquire();
    assert.equal(waiter.state, 'queued');
    assert.equal(await waiter.wait, false, 'Wartezeit abgelaufen');
    assert.equal(gate.waiting(), 0, 'abgelaufene Anfrage ist aus der Schlange');
    assert.equal(gate.active(), 1);

    const leaver = gate.acquire();
    leaver.leave();
    assert.equal(await leaver.wait, false);
    assert.equal(gate.waiting(), 0);

    first.leave();
    first.leave(); // zweimal: darf nicht doppelt zählen
    assert.equal(gate.active(), 0);
    const again = gate.acquire();
    assert.equal(again.state, 'granted');
    assert.equal(gate.active(), 1);
    again.leave();
  });

  it('AQ-02b Standardwerte', () => {
    const saved = process.env.ANALYZE_QUEUE_WAIT_MS;
    try {
      delete process.env.ANALYZE_QUEUE_WAIT_MS;
      assert.deepEqual(analyzeGateConfig(), { maxActive: 3, maxWaiting: 10, maxWaitMs: 25_000 });
      assert.deepEqual(jobGateConfig(), { maxActive: 3, maxWaiting: 6, maxWaitMs: 480_000 });
      for (const bad of ['', 'abc', '0', '-5']) {
        process.env.ANALYZE_QUEUE_WAIT_MS = bad;
        assert.equal(analyzeGateConfig().maxWaitMs, 25_000, `„${bad}“ ergibt den Standard`);
      }
    } finally { process.env.ANALYZE_QUEUE_WAIT_MS = saved; }
  });
});

// ── Route mit KI-Attrappe ─────────────────────────────────────────────────────
const MOCK_OK = { subject: 'x', totalBlocks: 1, recommendedOrder: [1], blocks: [{ id: 1, title: 'M', difficulty: 'leicht', estimatedMinutes: 5, content: 'X', subtopics: [] }] };
const mockState = { behavior: 'success', calls: 0 };
const mockClient = {
  messages: {
    stream(params, options) {
      const behavior = mockState.behavior;
      return {
        async finalMessage() {
          mockState.calls++;
          if (behavior === 'hang') {
            return new Promise((_, reject) => {
              options?.signal?.addEventListener('abort', () => reject(new Anthropic.APIUserAbortError()), { once: true });
            });
          }
          return { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(MOCK_OK) }] };
        },
      };
    },
  },
};

let server, port, active, waiting;
before(async () => {
  process.env.ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY || 'test-key-aq-x001';
  const mod = await import('../server/index.js');
  mod.__setClientForTesting(mockClient);
  active = mod.__getActiveAnalyzeCountForTesting;
  waiting = mod.__getWaitingAnalyzeCountForTesting;
  server = await new Promise((r) => { const s = mod.app.listen(0, '127.0.0.1', () => r(s)); });
  port = server.address().port;
});
after(() => new Promise((r) => server?.close(r)));

const url = () => `http://127.0.0.1:${port}/api/analyze`;
const send = (signal) => fetchAnalysis(url(), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ topic: 'T', materialText: 'x' }), signal });
async function until(fn, ms = 2000) {
  const t0 = Date.now();
  while (!fn()) { if (Date.now() - t0 > ms) throw new Error('Bedingung nicht erreicht'); await sleep(10); }
}

async function fillSlots(n) {
  mockState.behavior = 'hang';
  const before = mockState.calls;
  const ctrls = Array.from({ length: n }, () => new AbortController());
  const proms = ctrls.map((c) => send(c.signal).catch(() => null));
  await until(() => mockState.calls - before === n);
  return { ctrls, proms };
}
async function drain({ ctrls, proms }) {
  ctrls.forEach((c) => c.abort());
  await Promise.allSettled(proms);
  await until(() => active() === 0 && waiting() === 0);
}

describe('Route', () => {
  it('AQ-03 vierter Nutzer wartet und wird bedient', async () => {
    const slots = await fillSlots(3);
    mockState.behavior = 'success';
    const fourth = send();
    await until(() => waiting() === 1);
    assert.equal(active(), 3);
    slots.ctrls[0].abort(); // Platz wird frei
    const res = await fourth;
    assert.equal(res.status, 200, 'wartender Nutzer bekommt seine Analyse statt 429');
    await drain({ ctrls: slots.ctrls.slice(1), proms: slots.proms.slice(1) });
  });

  it('AQ-04 Warteschlange voll → sofort ruhiges 429', async () => {
    const slots = await fillSlots(3);
    mockState.behavior = 'success';
    const waitCtrls = Array.from({ length: 6 }, () => new AbortController());
    const waitProms = waitCtrls.map((c) => send(c.signal).catch(() => null));
    await until(() => waiting() === 6);
    const t0 = Date.now();
    // ein Upload, der nie fertig wird: Die Absage kommt trotzdem, also vor dem Lesen
    let stream;
    const body = new ReadableStream({ start(c) { stream = c; c.enqueue(new TextEncoder().encode('{"topic":"T')); } });
    const res = await fetch(url(), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, duplex: 'half', signal: AbortSignal.timeout(5000) });
    const ms = Date.now() - t0;
    assert.equal(res.status, 429);
    assert.ok(ms < 800, `„voll“ kommt sofort, nicht erst nach der Wartezeit (${ms} ms)`);
    assert.equal(res.headers.get('retry-after'), '60');
    const json = await res.json();
    assert.equal(json.retryAfter, 60);
    // Eine Analyse darf jetzt Minuten dauern: „Warte kurz“ stimmte nicht mehr
    assert.equal(json.error, 'Gerade analysiere ich schon mehrere Unterlagen. Versuch es in ein paar Minuten nochmal.');
    try { stream.close(); } catch { /* der Server hat schon aufgelegt */ }
    assert.equal(waiting(), 6);
    await drain({ ctrls: [...slots.ctrls, ...waitCtrls], proms: [...slots.proms, ...waitProms] });
  });

  it('AQ-05 Wartezeit abgelaufen und Abbruch beim Warten', async () => {
    const slots = await fillSlots(3);
    mockState.behavior = 'success';
    const t0 = Date.now();
    const res = await send();
    const ms = Date.now() - t0;
    assert.equal(res.status, 429, 'nach Ablauf der Wartezeit (1,5 s im Test) ruhiges 429');
    assert.ok(ms >= 1300 && ms < 4000, `gewartet: ${ms} ms`);
    assert.equal(waiting(), 0);

    const ctrl = new AbortController();
    const gone = send(ctrl.signal).catch(() => null);
    await until(() => waiting() === 1);
    ctrl.abort();
    await gone;
    await until(() => waiting() === 0);
    assert.equal(active(), 3, '„Zurück“ beim Warten verändert die Plätze nicht');
    await drain(slots);
  });
});

describe('Stundenlimit und Zeitgrenzen', () => {
  it('AQ-06 „voll“ wird erstattet', async () => {
    // Quelltext: die Abweisung ruft refundAnalyzeAttempt auf, auch beim Warten-Abbruch und wenn der Auftrag zu lange wartet
    const src = read('server/index.js');
    const busy = src.match(/const busy = \(\) => \{[\s\S]*?\n    \};/)?.[0] || '';
    assert.match(busy, /refundAnalyzeAttempt\(req\)/);
    assert.match(src, /busy: \(\) => \{ refund\(\); return ANALYZE_BUSY; \}/);
    assert.match(src, /res\.writableEnded \|\| res\.destroyed\) \{ refundAnalyzeAttempt\(req\)/);

    // Verhalten: 60 abgewiesene Anfragen einer IP verbrauchen das 40er-Stundenlimit nicht
    const { mountRateLimits, refundAnalyzeAttempt } = await import('../server/rateLimits.js');
    const app = express();
    app.set('trust proxy', true);
    app.use(cookieParser());
    mountRateLimits(app);
    app.post('/api/analyze', (req, res) => { refundAnalyzeAttempt(req); res.status(429).json({ busy: true }); });
    const srv = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
    try {
      const bodies = [];
      for (let i = 0; i < 60; i++) {
        const r = await fetch(`http://127.0.0.1:${srv.address().port}/api/analyze`, { method: 'POST', headers: { 'X-Forwarded-For': '198.51.100.77' } });
        bodies.push(await r.json());
      }
      assert.ok(bodies.every((b) => b.busy === true), 'keine Anfrage lief ins Stundenlimit (Limiter-Text wäre error: …)');
    } finally { await new Promise((r) => srv.close(r)); }
  });

  it('AQ-07 Zeitgrenzen passen zusammen', async () => {
    const { ANALYZE_TIMEOUT_MS, ANALYZE_MAX_TOKENS } = await import('../server/index.js');
    assert.equal(ANALYZE_MAX_TOKENS, 8000);
    const WRITE_MS = (ANALYZE_MAX_TOKENS / 40) * 1000; const FIRST_TOKEN_MS = 34_000; // langsamster gemessener Anfang (30.11.2026)
    assert.ok(ANALYZE_TIMEOUT_MS >= WRITE_MS + FIRST_TOKEN_MS, `${ANALYZE_TIMEOUT_MS} ms reichen nicht für 8.000 Tokens bei 40 je Sekunde`);
    const saved = process.env.ANALYZE_QUEUE_WAIT_MS; delete process.env.ANALYZE_QUEUE_WAIT_MS;
    const { maxWaitMs } = jobGateConfig(); process.env.ANALYZE_QUEUE_WAIT_MS = saved;
    assert.equal(JOB_LIFETIME_MS, 900_000, 'höchstens 15 Minuten');
    assert.ok(maxWaitMs + ANALYZE_TIMEOUT_MS + 120_000 <= JOB_LIFETIME_MS, 'auch nach der längsten Wartezeit bleiben zwei Minuten zum Abholen');
    const server = read('server/index.js');
    assert.match(server, /timeoutMs: ANALYZE_TIMEOUT_MS/); assert.match(server, /maxTokens: ANALYZE_MAX_TOKENS/);
  });
});

// ── Sync-Limit je Sitzung ─────────────────────────────────────────────────────
describe('Sync-Limit', () => {
  let app2, p2;
  before(async () => {
    const { mountRateLimits } = await import('../server/rateLimits.js');
    app2 = express();
    app2.set('trust proxy', true);
    app2.use(cookieParser());
    mountRateLimits(app2);
    app2.use((req, res) => res.json({ ok: true }));
    p2 = await new Promise((r) => { const s = app2.listen(0, '127.0.0.1', () => r(s)); });
  });
  after(() => new Promise((r) => p2?.close(r)));

  const tok = (n) => String(n).padStart(64, '0').replace(/[^0-9a-f]/g, 'a');
  const sync = (ip, cookie) => fetch(`http://127.0.0.1:${p2.address().port}/api/state`, { headers: { 'X-Forwarded-For': ip, ...(cookie ? { Cookie: `lumo_uid=${cookie}` } : {}) } }).then((r) => r.status);

  it('SL-01 eigenes Kontingent je Sitzung hinter einer IP', async () => {
    const ip = '203.0.113.50';
    // 10 Lernende hinter einer IP, je 60 Abrufe = 600: vorher (120 je IP) scheiterten 480 davon
    const codes = [];
    for (let s = 1; s <= 10; s++) for (let i = 0; i < 60; i++) codes.push(await sync(ip, tok(s)));
    assert.equal(codes.filter((c) => c === 200).length, 600);
    assert.equal(await sync(ip, tok(11)), 429, 'IP-Obergrenze 600 erreicht');
  });

  it('SL-02 volle Sitzung blockiert andere nicht', async () => {
    const ip = '203.0.113.51';
    const a = [];
    for (let i = 0; i < 121; i++) a.push(await sync(ip, tok(101)));
    assert.equal(a.filter((c) => c === 200).length, 120);
    assert.equal(a[120], 429);
    assert.equal(await sync(ip, tok(102)), 200, 'andere Sitzung derselben IP bleibt frei');
  });

  it('SL-03 erfundene Cookies umgehen die IP-Obergrenze nicht', async () => {
    const ip = '203.0.113.52';
    let ok = 0;
    for (let i = 0; i < 650; i++) if ((await sync(ip, tok(1000 + i))) === 200) ok++;
    assert.equal(ok, 600);
  });

  it('SL-04 ohne gültiges Cookie zählt die IP; Text ruhig', async () => {
    const ip = '203.0.113.53';
    const codes = [];
    for (let i = 0; i < 121; i++) codes.push(await sync(ip, i % 2 ? 'quatsch' : undefined));
    assert.equal(codes.filter((c) => c === 200).length, 120);
    assert.equal(codes[120], 429);
    const res = await fetch(`http://127.0.0.1:${p2.address().port}/api/state`, { headers: { 'X-Forwarded-For': ip } });
    const json = await res.json();
    assert.match(json.error, /^Gerade kommen sehr viele Anfragen\. In etwa \d+ Minuten? geht es weiter\.$/);
    assert.ok(json.retryAfter > 0);
  });
});
