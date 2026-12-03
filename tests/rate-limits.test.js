/**
 * Rate-Limits und Freigrenze (PR „Limits und Server-Texte“)
 *
 *   RL-01  Analyse: zwei Sitzungen hinter einer IP blockieren sich nicht (je 10/h)
 *   RL-02  Analyse: IP-Obergrenze 40/h greift über alle Sitzungen; ohne Sitzung nur die IP-Grenze
 *   RL-03  Analyse-Text ruhig, mit Minuten; Retry-After im Header und retryAfter im Body
 *   RL-04  Health zählt nicht zum 200er-Limit
 *   RL-05  /api/state hat ein eigenes Limit (120/15 Min) und zählt nicht zum 200er-Limit
 *   RL-06  200er-Limit: ruhiger Text mit Minuten, kein „Zu viele Anfragen“
 *   RL-07  Server hängt die Limiter in Produktion ein; alte Texte sind weg
 *   RL-08  Freigrenze 60 über FREE_BLOCK_LIMIT; Text ohne „Upgrade“; App und Server gleich
 *   RL-09  App: kein Sekunden-Countdown bei langen Wartezeiten
 */
import { it, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import express from 'express';
import cookieParser from 'cookie-parser';

const mod = await import('../server/rateLimits.js').catch(() => ({}));
const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const tok = (c) => c.repeat(64);

let server, port;
before(async () => {
  if (!mod.mountRateLimits) return;
  const app = express();
  app.set('trust proxy', true); // Test: IP kommt aus X-Forwarded-For
  app.use(cookieParser());
  mod.mountRateLimits(app);
  app.use((req, res) => res.json({ ok: true }));
  server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  port = server.address().port;
});
after(() => server && new Promise((r) => server.close(r)));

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

describe('Analyse-Limit', () => {
  it('RL-01 zwei Sitzungen hinter einer IP', async () => {
    assert.ok(mod.mountRateLimits, 'server/rateLimits.js fehlt');
    const ip = '198.51.100.1';
    const a = await times(10, '/api/analyze', { ip, cookie: tok('a'), method: 'POST' });
    const b = await times(10, '/api/analyze', { ip, cookie: tok('b'), method: 'POST' });
    assert.deepEqual([...a, ...b].filter((c) => c !== 200), [], 'Sitzung b wurde von a ausgebremst');
    assert.equal((await call('/api/analyze', { ip, cookie: tok('a'), method: 'POST' })).status, 429, 'Sitzungsgrenze 10');
  });

  it('RL-02 IP-Obergrenze 40', async () => {
    assert.ok(mod.mountRateLimits, 'server/rateLimits.js fehlt');
    const ip = '198.51.100.2';
    let ok = 0;
    for (const c of '1234') ok += (await times(10, '/api/analyze', { ip, cookie: tok(c), method: 'POST' })).filter((s) => s === 200).length;
    assert.equal(ok, 40);
    assert.equal((await call('/api/analyze', { ip, cookie: tok('5'), method: 'POST' })).status, 429, 'neue Sitzung, IP voll');
    // ohne Sitzung: nur die IP-Grenze (40), keine 10er-Grenze
    const anon = await times(41, '/api/analyze', { ip: '198.51.100.3', method: 'POST' });
    assert.equal(anon.filter((s) => s === 200).length, 40);
    assert.equal(anon[40], 429);
    // ungültiges Cookie zählt wie keine Sitzung
    assert.equal((await call('/api/analyze', { ip: '198.51.100.3', cookie: 'quatsch', method: 'POST' })).status, 429);
  });

  it('RL-03 Text und Wartezeit', async () => {
    assert.ok(mod.mountRateLimits, 'server/rateLimits.js fehlt');
    const res = await call('/api/analyze', { ip: '198.51.100.3', method: 'POST' });
    assert.equal(res.status, 429);
    const retryHeader = Number(res.headers.get('retry-after'));
    const json = await res.json();
    assert.ok(retryHeader > 0 && retryHeader <= 3600, String(retryHeader));
    assert.ok(Math.abs(json.retryAfter - retryHeader) <= 1);
    assert.match(json.error, /^Hier wurde gerade viel analysiert\. In etwa \d+ Minuten? geht es weiter\.$/);
    assert.doesNotMatch(json.error, /Du hast|heute|!/);
    assert.equal(mod.minutesUntil(new Date(Date.now() + 61_000)), 2);
    assert.equal(mod.minutesUntil(new Date(Date.now() + 5_000)), 1);
  });
});

describe('200er-Limit', () => {
  it('RL-04 Health zählt nicht', async () => {
    assert.ok(mod.mountRateLimits, 'server/rateLimits.js fehlt');
    const ip = '198.51.100.10';
    const health = await call('/api/health', { ip });
    assert.equal(health.headers.get('ratelimit-remaining'), null, 'Health läuft durch den Limiter');
    await times(5, '/api/health', { ip });
    const other = await call('/api/x', { ip });
    assert.equal(other.headers.get('ratelimit-remaining'), '199');
  });

  it('RL-05 /api/state mit eigenem Limit', async () => {
    assert.ok(mod.mountRateLimits, 'server/rateLimits.js fehlt');
    const ip = '198.51.100.11';
    const codes = await times(121, '/api/state', { ip });
    assert.equal(codes.filter((s) => s === 200).length, 120);
    assert.equal(codes[120], 429);
    // der Sync hat das 200er-Limit nicht verbraucht
    assert.equal((await call('/api/x', { ip })).headers.get('ratelimit-remaining'), '199');
  });

  it('RL-06 ruhiger Text bei 200', async () => {
    assert.ok(mod.mountRateLimits, 'server/rateLimits.js fehlt');
    const ip = '198.51.100.12';
    await times(200, '/api/x', { ip });
    const res = await call('/api/x', { ip });
    assert.equal(res.status, 429);
    const json = await res.json();
    assert.match(json.error, /^Gerade kommen sehr viele Anfragen\. In etwa \d+ Minuten? geht es weiter\.$/);
    assert.ok(json.retryAfter > 60);
  });
});

it('RL-07 Server nutzt die Limiter, alte Texte weg', () => {
  const src = read('server/index.js');
  assert.match(src, /if \(isProd\) \{\n\s*mountRateLimits\(app\);\n\s*\}/);
  assert.doesNotMatch(src, /Du hast heute schon viel analysiert|Zu viele Anfragen\. Bitte warte kurz/);
  assert.doesNotMatch(src, /const globalLimiter|const analyzeLimiter/);
});

it('RL-08 Freigrenze 60, Text ohne Upgrade', async () => {
  const db = read('server/db.js');
  assert.match(db, /export const FREE_BLOCK_LIMIT = freeBlockLimitFromEnv\(process\.env\.FREE_BLOCK_LIMIT\);/);
  const { freeBlockLimitFromEnv } = await import('../server/db.js');
  assert.equal(freeBlockLimitFromEnv(undefined), 60);
  assert.equal(freeBlockLimitFromEnv('80'), 80);
  for (const bad of ['', 'abc', '-5', '0', '2.5']) assert.equal(freeBlockLimitFromEnv(bad), 60, bad);
  const { FREE_BLOCK_LIMIT } = await import('../src/utils/planLimits.js');
  assert.equal(FREE_BLOCK_LIMIT, 60);
  const text = 'Du hast die Blöcke dieser Beta genutzt. Schreib mir an lumo.perceive@gmail.com, wenn du mehr brauchst.';
  const dash = read('src/screens/dashboard/DashboardScreen.jsx');
  assert.ok(read('server/index.js').includes(text));
  assert.ok(dash.includes(text));
  assert.doesNotMatch(read('server/index.js') + dash, /Upgrade für|Upgrade nötig|kostenlose[n]? Blöcke/);
  assert.doesNotMatch(dash, /von 20 /);
});

it('RL-09 App: kein Sekunden-Countdown bei langen Wartezeiten', () => {
  const s = read('src/screens/session/CardLearningPhase.jsx');
  assert.match(s, /setRetryWait\(err\.status === 429 && err\.retryAfter > 0 && err\.retryAfter <= SHORT_RETRY_MAX_S \? err\.retryAfter : 0\);/);
  assert.match(s, /const SHORT_RETRY_MAX_S = 30;/);
});
