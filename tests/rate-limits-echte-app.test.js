/**
 * Greifen die Limits in der ECHTEN App? (NODE_ENV=production, echter server/index.js, echtes trust proxy)
 *
 * rate-limits.test.js prüft die Limiter auf einer eigenen Test-App; der Einbau stand nur als Textsuche da.
 * Rutschte er hinter die Routen, blieb die CI grün. Hier zählt nur das Verhalten.
 *
 * X-Forwarded-For wie in Produktion mit drei Einträgen: Client, Cloudflare, Render-intern.
 * Die KI ist eine lokale Attrappe (ANTHROPIC_BASE_URL); ihre Aufrufzahl wird geprüft.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

import { makeDist, runProd } from './helpers/prodServer.js';
import { newJobId } from './helpers/fetchAnalysis.js';

const EDGE = '172.70.1.1, 10.20.30.40';
const via = (client, extra = {}) => ({ 'X-Forwarded-For': `${client}, ${EDGE}`, ...extra });
const session = (c) => ({ Cookie: `lumo_uid=${c.repeat(64)}` });
const material = (jobId) => JSON.stringify({ jobId, topic: 'Zelle', materialText: 'Die Zelle ist die kleinste Einheit des Lebens. '.repeat(10), goalType: 'understand' });

const times = (n, probe) => Array.from({ length: n }, () => (typeof probe === 'function' ? probe() : probe));
// `follow`: danach nachfragen, bis der Auftrag fertig ist, sonst wäre irgendwann nur die Warteschlange voll
const analyze = (tag, headers, jobId) => () => { const id = jobId ?? newJobId(); return { tag, path: '/api/analyze', method: 'POST', body: material(id), headers, follow: id }; };
const status = (tag, headers, jobId) => ({ tag, path: '/api/analysis/status', method: 'POST', body: JSON.stringify({ jobId }), headers });
const invalid = (tag, headers) => ({ tag, path: '/api/explain-chat', method: 'POST', body: '{}', headers });
const state = (tag, headers) => ({ tag, path: '/api/state', headers });

const AGAIN = newJobId();
let upstream, dist, results, upstreamCalls = 0;
const saved = process.env.ANTHROPIC_BASE_URL;

before(async () => {
  upstream = http.createServer((req, res) => {
    upstreamCalls++;
    req.resume();
    req.on('end', () => { res.writeHead(400, { 'content-type': 'application/json' }); res.end('{"type":"error","error":{"type":"invalid_request_error","message":"Attrappe"}}'); });
  });
  await new Promise((r) => upstream.listen(0, '127.0.0.1', r));
  process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${upstream.address().port}`;
  dist = makeDist();

  results = await runProd({ distDir: dist.dir }, [
    // Sitzung: 10 Analysen je Stunde
    ...times(11, analyze('sitzung', via('203.0.113.1', session('a')))),
    // Ohne Sitzung: 40 Analysen je IP
    ...times(41, analyze('ip', via('203.0.113.2'))),
    analyze('ip-gefaelscht', via('6.6.6.6, 203.0.113.2'))(),
    analyze('andere-ip', via('203.0.113.3'))(),
    // Dieselbe Nummer noch einmal (erste Antwort verloren): zählt einmal
    ...times(15, analyze('wiederholt', via('203.0.113.6', session('d')), AGAIN)),
    // Nachfragen: 400 je Auftrag, danach geht im selben WLAN alles andere weiter
    ...times(401, status('nachfragen', via('203.0.113.7'), newJobId())),
    status('nachfragen-anderer-auftrag', via('203.0.113.7'), newJobId()),
    invalid('nachfragen-uebrige-api', via('203.0.113.7')),
    analyze('nachfragen-analyse', via('203.0.113.7'))(),
    // Alles andere unter /api: 200 je IP
    ...times(201, invalid('allgemein', via('203.0.113.4'))),
    // Sync: 120 je Sitzung
    ...times(121, state('sync', via('203.0.113.5', session('b')))),
    state('sync-andere-sitzung', via('203.0.113.5', session('c'))),
  ]);
});
after(async () => {
  if (saved === undefined) delete process.env.ANTHROPIC_BASE_URL; else process.env.ANTHROPIC_BASE_URL = saved;
  dist?.cleanup();
  upstream.closeAllConnections?.();
  await new Promise((r) => upstream.close(r));
});

const of = (tag) => results.filter((r) => r.tag === tag);
/** Genau die ersten `max` kommen durch, die nächste bekommt 429 mit ruhigem Text. */
function limited(tag, max) {
  const r = of(tag);
  assert.equal(r.length, max + 1);
  assert.equal(r.slice(0, max).filter((x) => x.status === 429).length, 0, `${tag}: zu früh gesperrt`);
  assert.equal(r[max].status, 429, `${tag}: Limit ${max} greift nicht`);
  assert.match(r[max].text, /geht es weiter/);
}

describe('Limits in der echten Produktions-App', () => {
  it('Analyse: 10 je Sitzung', () => limited('sitzung', 10));
  it('Analyse: 40 je IP', () => limited('ip', 40));
  it('ein vorangestellter falscher Eintrag umgeht die IP-Grenze nicht', () => assert.equal(of('ip-gefaelscht')[0].status, 429));
  it('eine andere Client-IP hinter demselben Edge hat ein eigenes Kontingent', () => assert.notEqual(of('andere-ip')[0].status, 429));
  it('Nachfragen: 400 je Auftrag, und das WLAN bleibt für alle anderen offen', () => {
    limited('nachfragen', 400);
    for (const tag of ['nachfragen-anderer-auftrag', 'nachfragen-uebrige-api', 'nachfragen-analyse']) assert.notEqual(of(tag)[0].status, 429, tag);
  });
  it('dieselbe Nummer noch einmal zählt nicht aufs Analyse-Limit', () => assert.deepEqual(of('wiederholt').map((r) => r.status), Array(15).fill(202)));
  it('übrige API: 200 je IP', () => limited('allgemein', 200));
  it('Sync: 120 je Sitzung, eine zweite Sitzung bleibt frei', () => {
    limited('sync', 120);
    assert.notEqual(of('sync-andere-sitzung')[0].status, 429);
  });
  it('nur die lokale Attrappe wurde gerufen, einmal je durchgelassener Analyse', () => {
    assert.equal(upstreamCalls, 10 + 40 + 1 + 1 + 1);
  });
});
