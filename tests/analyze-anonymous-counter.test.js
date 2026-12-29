/**
 * S-07: Analyse ohne Server-Sitzung darf keinen "DB offline?"-Alarm auslösen
 *
 * Ursache: /api/analyze legt bewusst keine Sitzung an (Cookie erst nach Einwilligung auf
 * /api/state*). Ohne Cookie ist req.userId null, incrementBlocksAnalyzed gibt dann -1 zurück
 * – ohne Exception. Die Warnung "fehlgeschlagen (DB offline?)" war ein Fehlalarm.
 *
 *   AC-01  ohne Cookie: 200, keine S-07-Warnung
 *   AC-02  mit Sitzung: Zähler steigt, keine Warnung
 */
import { it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fetchAnalysis } from './helpers/fetchAnalysis.js';

let server, port, dir;
const warnings = [];
const origWarn = console.warn;

before(async () => {
  process.env.ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY || 'test-key-analyze-anon';
  process.env.NODE_ENV = 'test';
  dir = mkdtempSync(join(tmpdir(), 'lumo-anon-'));
  process.env.DB_PATH = dir; // muss vor dem Import des Servers stehen
  const { app, __setClientForTesting } = await import('../server/index.js');
  const reply = {
    subject: 'Biologie', totalBlocks: 2, recommendedOrder: [1, 2],
    blocks: [1, 2].map((id) => ({ id, title: 'Block ' + id, difficulty: 'leicht', estimatedMinutes: 10, content: 'Inhalt.', subtopics: [] })),
  };
  __setClientForTesting({
    messages: { stream() { return { async finalMessage() { return { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(reply) }] }; } }; } },
  });
  console.warn = (...a) => { warnings.push(a.join(' ')); };
  server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  port = server.address().port;
});
after(async () => {
  console.warn = origWarn;
  await new Promise((resolve) => server.close(resolve));
  try { rmSync(dir, { recursive: true, force: true }); } catch { /* Windows hält die DB-Datei ggf. offen */ }
});

const url = (p) => `http://127.0.0.1:${port}${p}`;
const analyze = (headers = {}) => fetchAnalysis(url('/api/analyze'), {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', ...headers },
  body: JSON.stringify({ topic: 'Bio', materialText: 'Zellen sind die kleinsten Einheiten des Lebens. '.repeat(10), goalType: 'understand' }),
});
const s07 = () => warnings.filter((w) => w.includes('S-07'));

it('AC-01 ohne Cookie keine Warnung', async () => {
  const r = await analyze();
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('set-cookie'), null, 'analyze darf keinen Cookie setzen');
  assert.deepEqual(s07(), []);
});

it('AC-02 mit Sitzung zählt der Server', async () => {
  const first = await fetch(url('/api/state'));
  const cookie = (first.headers.get('set-cookie') || '').split(';')[0];
  assert.match(cookie, /^lumo_uid=/);
  const r = await analyze({ Cookie: cookie });
  assert.equal(r.status, 200);
  // Erst ein gespeicherter Stand macht den Zähler über GET /api/state lesbar.
  await fetch(url('/api/state'), { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie }, body: JSON.stringify({ state: { projectName: 'x' } }) });
  const state = await (await fetch(url('/api/state'), { headers: { Cookie: cookie } })).json();
  assert.equal(JSON.stringify(state).includes('"blocksAnalyzedTotal":2'), true, JSON.stringify(state).slice(0, 200));
  assert.deepEqual(s07(), []);
});
