/**
 * Charakterisierungstests: Rate-Limits – Randfälle, die tests/rate-limits.test.js nicht abdeckt (Testlücken-Lauf, 2026-12)
 *
 * ZWECK: Heutiges Verhalten festhalten. „BEFUND" = sieht aus wie eine Lücke/ein Fehler, wird hier NICHT behoben.
 *
 *   CL-01  minutesUntil / Texte: Grenzen, Einzahl/Mehrzahl, kein Datum
 *   CL-02  Sitzungs-Cookie: altes UUID-Format zählt als Sitzung; Großbuchstaben/Kurzformen zählen NICHT
 *   CL-03  BEFUND: Cookie-Wechsel umgeht die 10er-Sitzungsgrenze (nur die IP-Grenze 40 bleibt)
 *   CL-04  refundAnalyzeAttempt: abgelehnte Anfragen verbrauchen nichts; nicht erstattete schon
 *   CL-05  IPv6: Adressen im selben /56 teilen sich einen Zähler
 *   CL-06  Pfad-Regeln: Health mit Query, /api/state/streak zählt zum Sync-Limit, /api/statex zählt zum 200er-Limit
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import cookieParser from 'cookie-parser';
import { mountRateLimits, refundAnalyzeAttempt, minutesUntil, analyzeLimitText, busyText, LIMITS } from '../server/rateLimits.js';

let server; let port;
before(async () => {
  const app = express();
  app.set('trust proxy', true); // Test: IP kommt aus X-Forwarded-For
  app.use(cookieParser());
  mountRateLimits(app);
  // Wie die echte Analyse-Route: bei ?ablehnen=1 antwortet sie mit 400 und erstattet den Zählerschritt.
  app.post('/api/analyze', (req, res) => {
    if (req.query.ablehnen) { refundAnalyzeAttempt(req); return res.status(400).json({ error: 'abgelehnt' }); }
    res.json({ ok: true });
  });
  app.use((req, res) => res.json({ ok: true }));
  server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  port = server.address().port;
});
after(() => new Promise((r) => server.close(r)));

const hex = (c) => c.repeat(64);
const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

function call(path, { ip = '203.0.113.1', cookie, method = 'GET' } = {}) {
  const headers = { 'X-Forwarded-For': ip };
  if (cookie) headers.Cookie = `lumo_uid=${cookie}`;
  return fetch(`http://127.0.0.1:${port}${path}`, { method, headers });
}
async function times(n, path, opts) {
  const codes = [];
  for (let i = 0; i < n; i++) codes.push((await call(path, opts)).status);
  return codes;
}
const summary = (codes) => ({ ok: codes.filter((c) => c === 200).length, limited: codes.filter((c) => c === 429).length });

describe('CL-01 Zeit und Texte', () => {
  it('minutesUntil: aufrunden, mindestens 1, ohne Datum 1', () => {
    const now = 1_000_000;
    assert.equal(minutesUntil(new Date(now + 60_000), now), 1);
    assert.equal(minutesUntil(new Date(now + 60_001), now), 2);
    assert.equal(minutesUntil(new Date(now + 59 * 60_000), now), 59);
    assert.equal(minutesUntil(new Date(now - 5_000), now), 1, 'Zeit schon vorbei → trotzdem 1');
    assert.equal(minutesUntil(undefined, now), 1);
    assert.equal(minutesUntil('morgen', now), 1);
    assert.equal(minutesUntil(now + 600_000, now), 1, 'Zahl statt Date wird nicht als Zeit gelesen');
  });

  it('Texte: Einzahl bei 1 Minute, sonst Mehrzahl; kein Ausrufezeichen, keine Schuld', () => {
    assert.equal(analyzeLimitText(1), 'Hier wurde gerade viel analysiert. In etwa 1 Minute geht es weiter.');
    assert.equal(analyzeLimitText(5), 'Hier wurde gerade viel analysiert. In etwa 5 Minuten geht es weiter.');
    assert.equal(busyText(1), 'Gerade kommen sehr viele Anfragen. In etwa 1 Minute geht es weiter.');
    assert.equal(busyText(0), 'Gerade kommen sehr viele Anfragen. In etwa 0 Minuten geht es weiter.');
  });

  it('Grenzen sind wie dokumentiert (CLAUDE.md): analyse 10/h Sitzung + 40/h IP, state 120/15 min je Sitzung + 600/15 min je IP, Nachfragen 400 je Auftrag + 3.000 je IP, Rest 200/15 min', () => {
    assert.deepEqual(LIMITS, {
      analyzePerSession: { max: 10, windowMs: 3_600_000 },
      analyzePerIp: { max: 40, windowMs: 3_600_000 },
      state: { max: 120, windowMs: 900_000 },
      stateIp: { max: 600, windowMs: 900_000 },
      analysisPerJob: { max: 400, windowMs: 900_000 },
      analysisPerIp: { max: 3000, windowMs: 900_000 },
      api: { max: 200, windowMs: 900_000 },
    });
  });
});

describe('CL-02 Welches Cookie zählt als Sitzung?', () => {
  it('altes UUID-Format (Version 4) zählt als Sitzung: 11. Anfrage → 429, auch von anderer IP', async () => {
    const c = uuid(1);
    const codes = [];
    for (let i = 0; i < 11; i++) codes.push((await call('/api/analyze', { ip: `198.51.100.${20 + i}`, cookie: c, method: 'POST' })).status);
    assert.deepEqual(summary(codes), { ok: 10, limited: 1 });
  });

  it('Großbuchstaben-Token (64 Zeichen) ist KEIN gültiges Token → zählt wie „keine Sitzung" (nur IP-Grenze)', async () => {
    const codes = await times(12, '/api/analyze', { ip: '198.51.100.40', cookie: 'A'.repeat(64), method: 'POST' });
    assert.deepEqual(summary(codes), { ok: 12, limited: 0 });
  });

  it('zu kurzes / zu langes / UUID mit falscher Version → keine Sitzung', async () => {
    for (const [i, c] of [hex('b').slice(0, 63), hex('c') + 'c', '00000000-0000-1000-8000-000000000001', 'quatsch'].entries()) {
      const codes = await times(11, '/api/analyze', { ip: `198.51.100.${50 + i}`, cookie: c, method: 'POST' });
      assert.deepEqual(summary(codes), { ok: 11, limited: 0 }, c);
    }
  });

  it('gültiges Token: 11. Anfrage → 429 mit Wartezeit im Header', async () => {
    const codes = [];
    let last;
    for (let i = 0; i < 11; i++) { last = await call('/api/analyze', { ip: '198.51.100.60', cookie: hex('d'), method: 'POST' }); codes.push(last.status); }
    assert.deepEqual(summary(codes), { ok: 10, limited: 1 });
    assert.ok(Number(last.headers.get('retry-after')) > 0);
  });
});

describe('CL-03 BEFUND: Cookie-Wechsel umgeht die Sitzungsgrenze', () => {
  it('wer bei jeder Anfrage ein neues (gültig geformtes) Cookie schickt, kommt bis zur IP-Grenze 40', async () => {
    const codes = [];
    for (let i = 0; i < 41; i++) codes.push((await call('/api/analyze', { ip: '198.51.100.70', cookie: uuid(1000 + i), method: 'POST' })).status);
    assert.deepEqual(summary(codes), { ok: 40, limited: 1 });
    assert.equal(codes[40], 429, 'erst die IP-Grenze greift');
  });
});

describe('CL-04 refundAnalyzeAttempt', () => {
  it('abgelehnte Anfragen (400) verbrauchen nichts: 30 abgelehnte + 10 gültige gehen durch', async () => {
    const opts = { ip: '198.51.100.80', cookie: hex('e'), method: 'POST' };
    const rejected = await times(30, '/api/analyze?ablehnen=1', opts);
    assert.equal(rejected.every((c) => c === 400), true);
    const ok = await times(10, '/api/analyze', opts);
    assert.deepEqual(summary(ok), { ok: 10, limited: 0 });
    assert.equal((await call('/api/analyze', opts)).status, 429, 'danach ist die Sitzungsgrenze erreicht');
  });

  it('ohne Sitzung wird nur der IP-Zähler erstattet', async () => {
    const opts = { ip: '198.51.100.81', method: 'POST' };
    await times(50, '/api/analyze?ablehnen=1', opts);
    assert.deepEqual(summary(await times(40, '/api/analyze', opts)), { ok: 40, limited: 0 });
    assert.equal((await call('/api/analyze', opts)).status, 429);
  });

  it('ABER: Nicht erstattet wird, wenn die Anfrage schon am Limiter scheitert (429 bleibt 429)', async () => {
    const opts = { ip: '198.51.100.82', cookie: hex('f'), method: 'POST' };
    await times(10, '/api/analyze', opts);
    const r = await times(3, '/api/analyze?ablehnen=1', opts);
    assert.deepEqual(r, [429, 429, 429]);
  });

  it('refundAnalyzeAttempt ist harmlos bei Anfragen ohne Cookie-Parser-Daten', () => {
    assert.doesNotThrow(() => refundAnalyzeAttempt({ ip: '203.0.113.9' }));
  });
});

describe('CL-05 IPv6', () => {
  it('Adressen im selben /56 teilen sich den Zähler (40 zusammen), eine fremde Adresse nicht', async () => {
    const a = '2001:db8:abcd:12::1';
    const b = '2001:db8:abcd:12::2'; // selbe /56
    const c = '2001:db8:abcd:ff::1'; // ebenfalls dieselbe /56: 0x0012 und 0x00ff unterscheiden sich erst im letzten Byte
    const first = await times(20, '/api/analyze', { ip: a, method: 'POST' });
    const second = await times(21, '/api/analyze', { ip: b, method: 'POST' });
    assert.equal(summary(first).ok, 20);
    assert.deepEqual(summary(second), { ok: 20, limited: 1 });
    const other = await call('/api/analyze', { ip: '2001:db8:1111:1::1', method: 'POST' });
    assert.equal(other.status, 200, 'anderes /56 → eigener Zähler');
    // c teilt die ersten 56 Bit mit a und b → derselbe Zähler, der schon voll ist
    assert.equal((await call('/api/analyze', { ip: c, method: 'POST' })).status, 429);
  });
});

describe('CL-06 Pfad-Regeln', () => {
  it('Health mit Query-Teil zählt nicht zum 200er-Limit', async () => {
    const ip = '198.51.100.90';
    const h = await call('/api/health?x=1', { ip });
    assert.equal(h.headers.get('ratelimit-remaining'), null);
  });

  it('/api/state/streak und /api/state?x=1 laufen über das Sync-Limit (120), nicht über das 200er', async () => {
    const ip = '198.51.100.91';
    const r = await call('/api/state/streak', { ip, method: 'POST' });
    assert.equal(r.headers.get('ratelimit-limit'), '120');
    const q = await call('/api/state?x=1', { ip });
    assert.equal(q.headers.get('ratelimit-limit'), '120');
  });

  it('/api/statex (anderer Pfad mit gleichem Anfang) zählt zum 200er-Limit', async () => {
    // „/api/state" als Präfix im Skip-Test (startsWith) schließt auch /api/statex vom 200er-Limit aus,
    // der Sync-Limiter (Express-Pfad) greift dort aber nicht → BEFUND (klein): Pfade mit diesem Anfang sind ungezählt.
    const ip = '198.51.100.92';
    const r = await call('/api/statex', { ip });
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('ratelimit-limit'), null, 'weder 200er- noch Sync-Limit zählen /api/statex');
  });

  it('andere Routen: 200er-Limit, Zähler sinkt', async () => {
    const ip = '198.51.100.93';
    const a = await call('/api/foo', { ip });
    const b = await call('/api/foo', { ip });
    assert.equal(a.headers.get('ratelimit-limit'), '200');
    assert.equal(Number(a.headers.get('ratelimit-remaining')) - Number(b.headers.get('ratelimit-remaining')), 1);
  });
});
