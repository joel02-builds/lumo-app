/**
 * Große PDFs (1.1.2027): bis 20 MB zusammen, ohne dass der Server mit 512 MB abstürzt (docs/MESSUNG-2027-01-01.md)
 *   GP-01  Die Anfrage wird gelesen wie mit JSON.parse, nur stehen die Dateien als Bytes da
 *   GP-02  Alle Analysen zusammen belegen höchstens drei volle Anfragen; kleine Anfragen passen immer
 *   GP-03  Jeder Ausgang gibt den Platz genau einmal zurück
 *   GP-04  Kein Platz: ruhige Absage ohne KI-Aufruf, zählt nicht; wer nur Text schickt, kommt trotzdem dran
 *   GP-05  An die KI geht Byte für Byte dasselbe wie ohne den Umweg, auch beim zweiten Versuch
 *   GP-06  Eine Zahl für Browser, Server und alle Texte
 *   GP-07  Zu groß: Lumo sagt, wie groß die Datei ist und was hilft
 *   GP-08  Beim Hochladen sagt die Warteseite, dass noch hochgeladen wird; dauert es zu lange, gibt es eine ehrliche Meldung
 */
process.env.ANALYZE_QUEUE_WAIT_MS = '400'; // Wartezeit auf einen Platz kurz halten; vor dem Import des Servers
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import Anthropic from '@anthropic-ai/sdk';
import { announcedBytes, createByteBudget, MAX_ANALYZE_BODY, MAX_HELD_BYTES, parseAnalyzeBody, SMALL_BODY } from '../server/analyzeBody.js';
import { fetchWithPdfs, withPdfMarks } from '../server/pdfWire.js';
import { addFiles, fileTooLargeText, MAX_TOTAL_FILE_SIZE, tooLargeText } from '../src/utils/material.js';
import { uploadTimeoutMs } from '../src/api/lumo.js';
import { UPLOAD_TOO_SLOW } from '../src/utils/analysisJob.js';
import { newJobId } from './helpers/fetchAnalysis.js';
import { createTester } from './random/run.js';
import { fileOf } from './random/browser.js';

const MB = 1024 * 1024;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(test, why = 'Bedingung', ms = 8000) { const t0 = Date.now(); while (!(await test())) { if (Date.now() - t0 > ms) throw new Error(`nicht erreicht: ${why}`); await sleep(5); } }
const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const pdfOf = (bytes, pages = 2) => { const head = `%PDF-1.4\n${Array.from({ length: pages }, (_, i) => `${i + 1} 0 obj\n<< /Type /Page >>\nendobj\n`).join('')}`; return Buffer.concat([Buffer.from(head), Buffer.alloc(Math.max(0, bytes - head.length), 'x')]); };

describe('GP-01 lesen', () => {
  const same = (body) => {
    const got = parseAnalyzeBody(Buffer.from(JSON.stringify(body)));
    const back = { ...got, ...(got.files && { files: got.files.map((f) => (f?.bytes ? (({ bytes, ...rest }) => ({ ...rest, base64: bytes.toString('base64') }))(f) : f)) }), ...(Buffer.isBuffer(got.fileBase64) && { fileBase64: got.fileBase64.toString('base64') }) };
    assert.deepEqual(back, body);
  };
  const b64 = (n) => Buffer.from(Array.from({ length: n }, (_, i) => (i * 7) % 256)).toString('base64');
  it('Dateien jeder Länge, dazu alle übrigen Felder', () => {
    for (const n of [1, 2, 3, 4, 48 * 1024 - 1, 48 * 1024, 48 * 1024 + 1, 200_001]) same({ jobId: 'a', topic: 'Ü „x“ \\ "y"\n', files: [{ name: 'ä.pdf', mediaType: 'application/pdf', base64: b64(n) }, { name: 'b.pdf', base64: b64(n + 5) }], sprintMode: true, goalDate: null });
    same({ topic: 'alt', fileBase64: b64(1000), fileMediaType: 'application/pdf' }); same({ topic: 'nur Text', materialText: 'x'.repeat(5000) });
  });
  it('ein Text, der wie eine Datei aussieht, bleibt Text', () => {
    for (const trick of ['"base64":"QUJD"', '{"base64":"', '\\"base64\\":\\"QUJD', 'ase64":"']) same({ topic: trick, materialText: `${trick} und ${trick}`, files: [{ name: trick, base64: b64(50) }] });
  });
  it('Leeres und Unsinn: keine Datei, kein Absturz', () => {
    assert.equal(parseAnalyzeBody(Buffer.from('{"files":[{"name":"a.pdf","base64":""}]}')).files[0].bytes.length, 0);
    for (const odd of ['{"files":[{"name":"a.pdf"}]}', '{"files":[{"base64":7},null,3]}', '{"files":"x"}', '[]', 'null', '3']) assert.doesNotThrow(() => parseAnalyzeBody(Buffer.from(odd)), odd);
    for (const bad of ['', '{', '{"files":[{"base64":"QUJD', 'kein json']) assert.throws(() => parseAnalyzeBody(Buffer.from(bad)), SyntaxError, bad);
  });
});

it('GP-02 höchstens drei volle Anfragen zusammen', () => {
  const budget = createByteBudget(); const all = [1, 2, 3].map(() => budget.reserve(MAX_ANALYZE_BODY));
  assert.ok(all.every(Boolean)); assert.equal(budget.held(), MAX_HELD_BYTES); assert.equal(budget.reserve(SMALL_BODY + 1), null, 'die vierte passt nicht');
  assert.equal(typeof budget.reserve(SMALL_BODY), 'function', 'kleine passen immer'); assert.equal(budget.held(), MAX_HELD_BYTES);
  all[0](); all[0](); assert.equal(budget.held(), 2 * MAX_ANALYZE_BODY, 'zweimal freigeben zählt einmal'); assert.ok(budget.reserve(MAX_ANALYZE_BODY));
  const rest = budget.reserve(SMALL_BODY + 5); assert.equal(rest, null); all[1](5 * MB); assert.equal(budget.held(), 2 * MAX_ANALYZE_BODY + 5 * MB, 'ein Teil bleibt belegt'); all[1](90 * MB); all[1](1000); all[1](); assert.equal(budget.held(), 2 * MAX_ANALYZE_BODY);
  const announced = (length) => announcedBytes({ headers: length === undefined ? {} : { 'content-length': length } });
  assert.deepEqual([announced('1000'), announced(undefined), announced('x'), announced('-5'), announced(String(9e9))], [1000, ...Array(4).fill(MAX_ANALYZE_BODY)], 'ohne brauchbare Angabe zählt das Höchste');
});

describe('Route', { concurrency: false }, () => {
  let mod, server, base; const real = {}; const ai = { calls: [], hold: true };
  before(async () => {
    process.env.ANTHROPIC_API_KEY = 'test-key-gp'; process.env.NODE_ENV = 'test';
    mod = await import('../server/index.js');
    for (const name of ['log', 'warn', 'error', 'info']) { real[name] = console[name]; console[name] = () => {}; }
    mod.__setClientForTesting({ messages: { stream(params, options) {
      const call = { params }; ai.calls.push(call);
      return { finalMessage: () => new Promise((resolve, reject) => {
        call.finish = () => resolve({ stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 10 }, content: [{ type: 'text', text: JSON.stringify({ subject: 'biologie', totalBlocks: 1, recommendedOrder: [1], blocks: [{ id: 1, title: 'Zelle', difficulty: 'leicht', estimatedMinutes: 5, content: 'Die Zelle lebt.', subtopics: [] }] }) }] });
        options.signal.addEventListener('abort', () => reject(new Anthropic.APIUserAbortError()), { once: true }); if (!ai.hold) call.finish();
      }) };
    } } });
    server = await new Promise((r) => { const s = mod.app.listen(0, '127.0.0.1', () => r(s)); }); base = `http://127.0.0.1:${server.address().port}`;
  });
  after(async () => { Object.assign(console, real); mod.__clearAnalyzeJobsForTesting(); server.closeAllConnections?.(); await new Promise((r) => server.close(r)); });
  const held = () => mod.__getHeldAnalyzeBytesForTesting();
  beforeEach(async () => { mod.__clearAnalyzeJobsForTesting(); await until(() => held() === 0, 'nichts mehr belegt'); ai.calls.length = 0; ai.hold = true; });
  const post = async (path, body) => { const res = await fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: typeof body === 'string' ? body : JSON.stringify(body) }); return { status: res.status, json: await res.json() }; };
  const start = (mb, more = {}) => post('/api/analyze', { jobId: newJobId(), topic: 'Folien', goalType: 'understand', files: [{ name: 'a.pdf', mediaType: 'application/pdf', base64: pdfOf(mb * MB).toString('base64') }], ...more });
  const look = async (jobId) => (await post('/api/analysis/status', { jobId })).json.data;

  describe('GP-03 der Platz wird wieder frei', () => {
    const bytes = (mb) => mb * MB * 1.3;
    it('läuft und wird fertig: belegt bis zum Ende des KI-Aufrufs, nicht bis zum Abholen', async () => {
      const jobId = newJobId(); assert.equal((await start(2, { jobId })).status, 202); await until(() => ai.calls.length === 1);
      assert.ok(held() > bytes(2), 'während des KI-Aufrufs belegt'); ai.calls[0].finish(); await until(async () => (await look(jobId)).state === 'done'); assert.equal(held(), 0);
    });
    it('„Zurück“, laufend und wartend', async () => {
      const ids = Array.from({ length: 4 }, newJobId); for (const jobId of ids) await start(2, { jobId }); await until(() => ai.calls.length === 3);
      const all = held(); assert.ok(all > bytes(8)); await post('/api/analysis/end', { jobId: ids[3] }); await until(() => held() < all, 'der Wartende gibt frei'); assert.equal(Math.round((held() / all) * 4), 3);
      for (const jobId of ids) await post('/api/analysis/end', { jobId }); await until(() => held() === 0);
    });
    it('abgelehnt, dieselbe Nummer noch einmal, schon verlassen', async () => {
      const jobId = newJobId(); const known = { jobId };
      for (const [status, mb, more] of [[409, 1, { jobId: undefined }], [400, 1, { topic: '' }], [400, 1, { files: [{ name: 'a.pdf', base64: Buffer.alloc(MB, 'x').toString('base64') }] }], [400, 20.1, {}]]) assert.equal((await start(mb, more)).status, status);
      await until(() => held() === 0); assert.equal((await post('/api/analyze', `{"files":"${'x'.repeat(MB)}`)).status, 400, 'kaputtes JSON'); await until(() => held() === 0);
      await start(1, known); await until(() => ai.calls.length === 1); const one = held(); await start(1, known); await until(() => held() === one, 'die zweite Anfrage belegt nichts'); assert.equal(ai.calls.length, 1);
      await post('/api/analysis/end', known); assert.equal((await start(1, known)).json.data.state, 'unknown'); await until(() => held() === 0);
    });
    it('zu groß, zu lang und mittendrin abgebrochen', async () => {
      const raw = (length, body, { chunked } = {}) => new Promise((resolve) => {
        const req = http.request(`${base}/api/analyze`, { method: 'POST', agent: false, headers: { 'Content-Type': 'application/json', ...(chunked ? { 'Transfer-Encoding': 'chunked' } : { 'Content-Length': length }) } }, (res) => { let t = ''; res.on('data', (d) => { t += d; }); res.on('end', () => resolve({ status: res.statusCode, text: t })); });
        req.on('error', () => resolve({ status: 0 })); if (body === null) { req.write('{"a":"'); setTimeout(() => req.destroy(), 40); } else req.end(body);
      });
      const big = Buffer.alloc(MAX_ANALYZE_BODY + 1, 'x'); const known = await raw(big.length, big); assert.equal(known.status, 413); assert.equal(JSON.parse(known.text).error, tooLargeText());
      assert.equal((await raw(0, big, { chunked: true })).status, 413, 'ohne angekündigte Größe'); await until(() => held() === 0);
      const cut = raw(5 * MB, null); await until(() => held() === 5 * MB, 'beim Hochladen belegt'); assert.equal((await cut).status, 0); await until(() => held() === 0, 'nach dem Abbruch frei');
      assert.equal(ai.calls.length, 0);
    });
    it('ohne Größenangabe zählt nach dem Lesen, was wirklich da ist: Drei Texte halten niemanden auf', async () => {
      const chunked = (body) => new Promise((resolve, reject) => { const req = http.request(`${base}/api/analyze`, { method: 'POST', agent: false, headers: { 'Content-Type': 'application/json' } }, (res) => { res.resume(); res.on('end', () => resolve(res.statusCode)); }); req.on('error', reject); req.write(JSON.stringify(body)); req.end(); });
      const ids = Array.from({ length: 5 }, newJobId); for (const jobId of ids.slice(0, 4)) assert.equal(await chunked({ jobId, topic: 'T', materialText: 'Die Zelle ist die kleinste Einheit des Lebens.' }), 202); assert.equal(held(), 0);
      assert.equal(await chunked({ jobId: ids[4], topic: 'T', files: [{ name: 'a.pdf', mediaType: 'application/pdf', base64: pdfOf(2 * MB).toString('base64') }] }), 202); assert.ok(held() > bytes(2) && held() < bytes(3));
      for (const jobId of ids) await post('/api/analysis/end', { jobId }); await until(() => held() === 0);
    });
    it('zu lange auf einen KI-Platz gewartet', async () => {
      const ids = Array.from({ length: 4 }, newJobId); for (const jobId of ids) await start(1, { jobId });
      await until(async () => (await look(ids[3])).state === 'done', 'Absage'); assert.equal((await look(ids[3])).result.status, 429); assert.equal(ai.calls.length, 3);
      for (const call of ai.calls) call.finish(); await until(() => held() === 0);
    });
  });

  it('GP-04 kein Platz: ruhig abgelehnt; Text passt trotzdem; danach geht es wieder', async () => {
    const ids = Array.from({ length: 3 }, newJobId); for (const jobId of ids) assert.equal((await start(19, { jobId })).status, 202); await until(() => ai.calls.length === 3);
    const full = await start(19); assert.equal(full.status, 429); assert.match(full.json.error, /^Gerade analysiere ich schon mehrere Unterlagen\. Versuch es in ein paar Minuten nochmal\.$/); assert.equal(full.json.retryAfter, 60);
    assert.equal((await post('/api/analyze', { jobId: newJobId(), topic: 'Text', materialText: 'Die Zelle ist die kleinste Einheit des Lebens.' })).status, 202, 'nur Text');
    assert.equal(ai.calls.length, 3); await post('/api/analysis/end', { jobId: ids[0] }); await until(() => held() < 60 * MB); assert.equal((await start(19)).status, 202);
    // zählt nicht aufs Stundenlimit: dieselbe Absage wie bei zu vielen Wartenden (tests/analyze-queue.test.js, AQ-06)
    const route = read('server/index.js'); assert.match(route, /const busy = \(\) => \{[\s\S]{0,300}?refundAnalyzeAttempt\(req\)/); assert.match(route, /if \(!req\.releaseBytes\) return busy\(\);/);
  });
  it('GP-04b genau an der Grenze geht es, die KI bekommt eine Marke statt des Inhalts', async () => {
    assert.equal((await start(20)).status, 202); await until(() => ai.calls.length === 1);
    assert.match(ai.calls[0].params.messages[0].content[0].source.data, /^lumo-pdf-[0-9a-f]{32}$/);
  });
});

describe('GP-05 was hinausgeht', () => {
  let server, url; const got = [];
  before(async () => {
    server = http.createServer((req, res) => { const parts = []; req.on('data', (d) => parts.push(d)); req.on('end', () => { got.push({ headers: req.headers, body: Buffer.concat(parts) }); res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ id: 'm', type: 'message', role: 'assistant', content: [], usage: {} })); }); });
    await new Promise((r) => server.listen(0, '127.0.0.1', r)); url = `http://127.0.0.1:${server.address().port}`;
  });
  after(() => { server.closeAllConnections(); return new Promise((r) => server.close(r)); });
  const send = (content, options) => new Anthropic({ apiKey: 'attrappe', baseURL: url, maxRetries: 0, ...options }).messages.create({ model: 'x', max_tokens: 1, messages: [{ role: 'user', content }] });
  const parts = (...data) => [...data.map((d) => ({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: d } })), { type: 'text', text: `Übung „x“ lumo-pdf-${'0'.repeat(32)}` }];

  it('Byte für Byte gleich, mit gleichen Kopfzeilen, auch beim zweiten Versuch; danach ist nichts mehr da', async () => {
    for (const sizes of [[1], [5], [3 * 48 * 1024], [4 * MB + 1, 7], [100, 3 * MB + 2, 3 * MB]]) {
      got.length = 0; const files = sizes.map((n) => Buffer.from(Array.from({ length: n }, (_, i) => (i * 31) % 251)));
      await send(parts(...files.map((f) => f.toString('base64'))));
      const wire = withPdfMarks(parts(...files)); await send(wire.content, { fetch: fetchWithPdfs }); await send(wire.content, { fetch: fetchWithPdfs });
      for (const i of [1, 2]) { assert.ok(got[0].body.equals(got[i].body), `${sizes}: Versuch ${i}`); assert.deepEqual(got[i].headers, got[0].headers); }
      wire.release(); await send(wire.content, { fetch: fetchWithPdfs }); assert.match(got[3].body.toString(), /"data":"lumo-pdf-/, 'freigegeben: Der Inhalt ist weg');
    }
  });
  it('der Server benutzt genau diesen Weg', () => assert.match(read('server/index.js'), /new Anthropic\(\{[^}]*fetch: fetchWithPdfs \}\)/));
});

it('GP-06 eine Zahl, überall dieselbe', () => {
  assert.equal(MAX_TOTAL_FILE_SIZE, 20 * MB); assert.ok(MAX_ANALYZE_BODY > (MAX_TOTAL_FILE_SIZE / 3) * 4 + 500_000, 'Dateien und Text passen zusammen in eine Anfrage');
  const walk = (dir) => readdirSync(new URL(`../${dir}`, import.meta.url)).flatMap((f) => (statSync(new URL(`../${dir}/${f}`, import.meta.url)).isDirectory() ? walk(`${dir}/${f}`) : /\.jsx?$/.test(f) && !/\.test\./.test(f) ? [`${dir}/${f}`] : []));
  for (const file of [...walk('src'), ...walk('server')]) {
    const code = read(file).replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '');
    assert.doesNotMatch(code, /\b\d+ MB\b|7 \* 1024 \* 1024|'10mb'/, `${file}: eine eigene Zahl`);
  }
  for (const text of [fileTooLargeText('a.pdf', 21 * MB), tooLargeText(21 * MB, 1), tooLargeText()]) assert.match(text, /Mehr als 20 MB gehen nicht/);
});

describe('im Browser', { concurrency: false }, () => {
  let tester;
  before(async () => { tester = await createTester(); });
  after(() => tester.stop());
  async function open() {
    const { world, u } = await tester.open(); const s = () => u.front.screen;
    const tap = async (label, ms = 400) => { const b = s().find(label).at(-1); assert.ok(b, `Knopf „${label}“ fehlt: ${s().text().slice(-400)}`); s().press(b); await world.advance(ms); };
    return { world, tap, text: () => s().text(), has: (l) => s().has(l), add: async (...files) => { const f = s().fields().filter((x) => x.type === 'file').at(-1); f.value = 'x'; s().change(f, { files }); await world.advance(300); } };
  }
  const run = (name, fn) => it(name, async () => { const p = await open(); try { await fn(p); assert.deepEqual(p.world.problems.map((x) => x.detail), []); } finally { p.world.destroy(); } });

  run('GP-07 eine Datei über der Grenze: wie groß, was hilft, und sie geht nicht hinaus', async (p) => {
    assert.match(p.text(), /max\. 20 MB/); await p.add(fileOf('Folien.pdf', pdfOf(20 * MB + 1)));
    assert.match(p.text(), /„Folien\.pdf“ ist 20,1 MB groß\. Mehr als 20 MB gehen nicht\. Teile die Datei in zwei Hälften, speichere sie kleiner oder füge den Text direkt ein\./); assert.ok(!p.has('Jetzt analysieren →'));
    await p.add(fileOf('Folien.pdf', pdfOf(20 * MB))); assert.ok(p.has('Jetzt analysieren →'), 'genau 20 MB gehen');
  });
  it('GP-07b zusammen über der Grenze', () => {
    const { files, messages } = addFiles([{ name: 'a.pdf', size: 12 * MB }], [{ name: 'b.pdf', size: 9.5 * MB }, { name: 'c.pdf', size: MB }], { maxPages: 50, pagesText: '' });
    assert.deepEqual(files.map((f) => f.name), ['a.pdf', 'c.pdf']); assert.equal(messages.length, 1); assert.match(messages[0], /^Deine Dateien wären zusammen 22,5 MB groß\. Mehr als 20 MB gehen nicht auf einmal\. .*Nicht dabei: b\.pdf \(9,5 MB\)$/);
  });
  const sends = (p) => p.world.requests.filter((r) => r.path === '/api/analyze').length;
  const go = async (p, mb, ms) => { await p.add(fileOf('a.pdf', pdfOf(mb * MB))); await p.tap('Jetzt analysieren →'); await p.tap('Jetzt loslegen →', ms); };
  run('GP-08 langsames Netz: „Ich lade 3,0 MB hoch …“, erst danach liest Lumo', async (p) => {
    p.world.net.upload = 60_000; await go(p, 3, 30_000);
    assert.match(p.text(), /Ich lade 3,0 MB hoch …/); assert.match(p.text(), /Das kann im Mobilnetz ein paar Minuten dauern\. Lass Lumo so lange offen und das Handy an\./); assert.doesNotMatch(p.text(), /Ich (schaue|erkenne|teile)|weglegen/);
    await p.world.advance(45_000); assert.ok(p.has('Alle Blöcke ansehen →'), p.text().slice(-200)); assert.equal(sends(p), 1);
  });
  run('GP-08b zu langsam: einmal gesendet, ehrliche Meldung, das Formular bleibt gefüllt', async (p) => {
    p.world.net.upload = 1e9; await go(p, 2, 170_000); assert.ok(p.text().includes(UPLOAD_TOO_SLOW), p.text().slice(-400)); assert.equal(sends(p), 1); assert.match(p.text(), /a\.pdf/);
  });
  it('GP-08c das Zeitlimit wächst mit der Größe und bleibt unter den 300 s, nach denen Node die Anfrage beendet', () => {
    const chars = (mb) => mb * MB * (4 / 3); assert.equal(uploadTimeoutMs(1000), 120_010); assert.ok(uploadTimeoutMs(chars(7)) > 200_000); assert.ok(uploadTimeoutMs(chars(20)) >= 285_000 && uploadTimeoutMs(chars(20)) < 300_000);
  });
});
