/**
 * Platzhalter-Blöcke (live 22.12.2026): /api/analyze lieferte einen siebten Block mit title = Thema, content
 * "Platzhalter", subtopics ["Platzhalter"], der nicht in recommendedOrder stand. Echte Route, KI nachgestellt.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fetchAnalysis } from './helpers/fetchAnalysis.js';

let server, port, dir, reply, getAnalyzeSystem, cookie;
const realError = console.error;
before(async () => {
  process.env.ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY || 'test-key-platzhalter';
  process.env.NODE_ENV = 'test';
  dir = mkdtempSync(join(tmpdir(), 'lumo-platzhalter-'));
  process.env.DB_PATH = dir; // muss vor dem Import des Servers stehen
  const { app, __setClientForTesting } = await import('../server/index.js');
  ({ getAnalyzeSystem } = await import('../server/prompts.js'));
  __setClientForTesting({ messages: { stream: () => ({ finalMessage: async () => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(reply) }] }) }) } });
  console.error = () => {};
  server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  port = server.address().port;
  cookie = ((await fetch(url('/api/state'))).headers.get('set-cookie') || '').split(';')[0];
});
after(async () => {
  console.error = realError;
  await new Promise((resolve) => server.close(resolve));
  try { rmSync(dir, { recursive: true, force: true }); } catch { /* Windows hält die DB-Datei ggf. offen */ }
});
const url = (p) => `http://127.0.0.1:${port}${p}`;
const block = (id, content = `Inhalt ${id}.`, extra = {}) => ({ id, title: `Block ${id}`, difficulty: 'leicht', estimatedMinutes: 10, content, subtopics: ['A'], ...extra });
async function analyze(blocks, recommendedOrder, totalBlocks = blocks.length) {
  reply = { subject: 'biologie', totalBlocks, recommendedOrder, blocks };
  const r = await fetchAnalysis(url('/api/analyze'), {
    method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({ topic: 'Bio', materialText: 'Zellen.', goalType: 'understand' }),
  });
  return { status: r.status, ...(await r.json()) };
}

describe('Platzhalter-Blöcke', () => {
  it('der Fall von live: Block 7 fällt weg, die sechs echten bleiben unverändert', async () => {
    const real = [1, 2, 3, 4, 5, 6].map((id) => block(id));
    const { status, data } = await analyze([...real, block(7, 'Platzhalter', { title: 'Bio', subtopics: ['Platzhalter'] })], [1, 2, 3, 4, 5, 6], 7);
    assert.equal(status, 200);
    assert.deepEqual(data.blocks, real);
    assert.deepEqual([data.totalBlocks, data.recommendedOrder], [6, [1, 2, 3, 4, 5, 6]]);
  });
  it('steht der Platzhalter in der Reihenfolge, verschwindet er auch dort', async () => {
    const { data } = await analyze([block(1), block(2, 'Platzhalter.'), block(3)], [3, 2, 1]);
    assert.deepEqual([data.blocks.map((b) => b.id), data.totalBlocks, data.recommendedOrder], [[1, 3], 2, [3, 1]]);
  });
  for (const content of ['', '   ', '…', '-', '[Platzhalter]', 'PLATZHALTER', 'Placeholder']) {
    it(`aussortiert: ${JSON.stringify(content)}`, async () => {
      const { data } = await analyze([block(1), block(2, content)], [1, 2]);
      assert.deepEqual(data.blocks.map((b) => b.id), [1]);
    });
  }
  it('echte kurze Blöcke bleiben, auch wenn das Wort vorkommt', async () => {
    const real = [block(1, 'E = mc²'), block(2, 'Mitose'), block(3, 'Platzhalter sind Variablen in Formeln.'), block(4, 'DNA', { title: 'Platzhalter', subtopics: ['Platzhalter'] })];
    const { data } = await analyze(real, [4, 3, 2, 1]);
    assert.deepEqual(data, { subject: 'biologie', totalBlocks: 4, recommendedOrder: [4, 3, 2, 1], blocks: real });
  });
  it('bleibt kein Block übrig: ruhige Meldung, nichts erfunden, nichts gezählt', async () => {
    const total = async () => (await (await fetch(url('/api/state'), { headers: { Cookie: cookie } })).json()).blocksAnalyzedTotal;
    const before_ = await total();
    const { status, data, error } = await analyze([block(1, 'Platzhalter'), block(2, '')], [1, 2]);
    assert.equal(data, undefined);
    assert.equal(status, 500);
    assert.equal(error, 'Lumo hat gerade ein kleines Problem. Versuch es gleich nochmal.');
    assert.equal(await total(), before_);
  });
  it('der Prompt sagt es auch', () => {
    assert.match(getAnalyzeSystem('exam', true), /Platzhalter/);
  });
});
