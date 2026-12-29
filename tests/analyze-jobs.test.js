/**
 * Analyse als Auftrag, Server (server/analyzeJobs.js, 29.12.2026)
 *
 *   AJ-01  Eine Nummer startet einmal; unbekannt ist unbekannt; „Zurück“ vor der Startanfrage verhindert den Aufruf
 *   AJ-02  Lebensdauer: laufende und fertige Aufträge verschwinden, die Anzahl ist begrenzt
 *   AJ-03  Höchstens drei laufen, der Rest wartet der Reihe nach; zu lange gewartet → ruhige Absage
 *   AJ-04  Das Material ist nach dem KI-Aufruf weg, auch wenn das Ergebnis noch liegt
 *   AJ-05  Start antwortet sofort mit der Nummer; sie steht nie in einer Adresse und nie im Log
 *   AJ-06  Erste Antwort verloren: dieselbe Nummer noch einmal → ein KI-Aufruf
 *   AJ-07  Verbindung weg (gesperrt, Netzwechsel, neu geladen) bricht nichts ab; ein ausgeliefertes, nicht bestätigtes Ergebnis bleibt
 *   AJ-08  „Zurück“ bricht ab, auch wenn es die Startanfrage überholt oder der Auftrag noch wartet
 *   AJ-09  Zwei Nutzer: Jede Nummer öffnet nur ihren Auftrag, erfundene und kaputte sehen aus wie abgelaufene
 *   AJ-10  Alte App-Version (ohne Nummer): Hinweis zum Neuladen, kein KI-Aufruf
 *   AJ-11  Auftrag nennt, wofür er bestellt wurde und ob er lange dauert, nie das Material
 *   AJ-12  Zeitlimit: Eine Analyse von mehr als 90 s wird fertig, nach 240 s ist Schluss
 */
import { describe, it, before, after, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { readFileSync } from 'node:fs';
import Anthropic from '@anthropic-ai/sdk';
import { createAnalyzeJobs, isJobNumber, MAX_JOBS } from '../server/analyzeJobs.js';
import { createAnalyzeGate } from '../server/analyzeGate.js';
import { newJobId } from './helpers/fetchAnalysis.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(test, ms = 3000) { const t0 = Date.now(); while (!(await test())) { if (Date.now() - t0 > ms) throw new Error('Bedingung nicht erreicht'); await sleep(5); } }
const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

describe('Speicher für Aufträge', () => {
  const gateOf = (more) => createAnalyzeGate({ maxActive: 3, maxWaiting: 6, maxWaitMs: 5000, ...more });
  /** Arbeit, die erst fertig wird, wenn der Test es sagt. */
  function work(answer = { status: 200, body: { data: 'fertig' } }) {
    const w = { runs: 0, signal: null, finish: null, busy: () => ({ status: 429, body: { error: 'voll' } }), failed: () => ({ status: 500, body: { error: 'kaputt' } }) };
    w.run = (signal) => { w.runs += 1; w.signal = signal; return new Promise((resolve) => { w.finish = () => resolve(answer); signal.addEventListener('abort', () => resolve(null)); }); };
    return w;
  }

  it('AJ-01 eine Nummer, ein Aufruf', async () => {
    const jobs = createAnalyzeJobs({ gate: gateOf() }); const a = newJobId(); const w = work();
    assert.equal(jobs.look(a), null);
    assert.equal(jobs.start(a, { long: true }, w), 'started');
    assert.equal(jobs.start(a, {}, w), 'known'); await sleep(5);
    assert.equal(w.runs, 1);
    assert.deepEqual(jobs.look(a), { state: 'running', info: { long: true }, result: null });
    w.finish(); await sleep(5);
    assert.deepEqual(jobs.look(a), { state: 'done', info: { long: true }, result: { status: 200, body: { data: 'fertig' } } });
    assert.equal(jobs.start(a, {}, w), 'known'); assert.equal(w.runs, 1, 'auch fertig startet dieselbe Nummer nicht noch einmal');
    jobs.end(a); assert.equal(jobs.look(a), null); assert.equal(jobs.start(a, {}, w), 'ended');
    // „Zurück“ war schneller als die Startanfrage
    const b = newJobId(); jobs.end(b); assert.equal(jobs.start(b, {}, w), 'ended'); assert.equal(w.runs, 1);
    for (const bad of [undefined, null, 1, '', 'abc', 'g'.repeat(64), a + '0', a.toUpperCase().replace(/^\d*/, 'A'), [a]]) assert.equal(isJobNumber(bad), false, String(bad));
    assert.equal(isJobNumber(a), true); jobs.clear();
  });

  it('AJ-01b wirft die Arbeit doch einmal, gibt es eine ruhige Antwort und der Platz wird frei', async () => {
    const gate = gateOf(); const jobs = createAnalyzeJobs({ gate }); const a = newJobId();
    jobs.start(a, {}, { ...work(), run: () => { throw new Error('unerwartet'); } }); await sleep(5);
    assert.deepEqual(jobs.look(a).result, { status: 500, body: { error: 'kaputt' } }); assert.equal(gate.active(), 0); jobs.clear();
  });

  it('AJ-02 Lebensdauer und Obergrenze', async () => {
    const jobs = createAnalyzeJobs({ gate: gateOf(), lifetimeMs: 60 }); const [done, running, gone] = [newJobId(), newJobId(), newJobId()];
    const w = work(); const slow = work(); jobs.start(done, {}, w); jobs.start(running, {}, slow); await sleep(5); w.finish(); jobs.end(gone); await sleep(5);
    assert.equal(jobs.look(done).state, 'done'); assert.equal(jobs.start(gone, {}, w), 'ended');
    await sleep(120);
    assert.equal(jobs.look(done), null, 'nicht abgeholt'); assert.equal(jobs.look(running), null); assert.equal(slow.signal.aborted, true, 'der KI-Aufruf endet mit'); assert.equal(jobs.size(), 0);

    const small = createAnalyzeJobs({ gate: gateOf(), maxJobs: 2 }); const instant = () => ({ ...work(), run: async () => ({ status: 200, body: {} }) });
    const [x, y, z] = [newJobId(), newJobId(), newJobId()]; small.start(x, {}, instant()); await sleep(5); small.start(y, {}, instant()); await sleep(5);
    assert.equal(small.isFull(), true); assert.equal(small.start(z, {}, instant()), 'full');
    small.end(x); assert.equal(small.isFull(), false); assert.equal(small.start(z, {}, instant()), 'started'); small.clear();
    assert.equal(MAX_JOBS, 100);
  });

  it('AJ-03 höchstens drei laufen, der Rest wartet', async () => {
    const jobs = createAnalyzeJobs({ gate: gateOf({ maxWaiting: 2, maxWaitMs: 80 }) }); const list = Array.from({ length: 6 }, () => [newJobId(), work()]);
    const outcomes = list.map(([n, w]) => jobs.start(n, {}, w)); await sleep(5);
    assert.deepEqual(outcomes, ['started', 'started', 'started', 'started', 'started', 'full']);
    assert.deepEqual(list.slice(0, 5).map(([n]) => jobs.look(n).state), ['running', 'running', 'running', 'waiting', 'waiting']); assert.equal(jobs.isFull(), true);
    assert.deepEqual(list.map(([, w]) => w.runs), [1, 1, 1, 0, 0, 0], 'wer wartet, ruft die KI noch nicht');
    list[0][1].finish(); await sleep(5); assert.equal(jobs.look(list[3][0]).state, 'running', 'der älteste rückt nach');
    await sleep(120); assert.deepEqual(jobs.look(list[4][0]).result, { status: 429, body: { error: 'voll' } }); assert.equal(list[4][1].runs, 0);
    jobs.clear(); await sleep(5); assert.equal(jobs.running(), 0);
  });

  it('AJ-04 das Material ist nach dem Aufruf weg', async () => {
    setFlagsFromString('--expose-gc'); const gc = runInNewContext('gc');
    const jobs = createAnalyzeJobs({ gate: gateOf() }); const a = newJobId(); let finish;
    const ref = (() => {
      const material = { text: 'x'.repeat(1e6) };
      jobs.start(a, {}, { ...work(), run: () => new Promise((resolve) => { finish = () => resolve({ status: 200, body: { length: material.text.length } }); }) });
      return new WeakRef(material);
    })();
    await sleep(5); gc(); assert.ok(ref.deref(), 'solange die KI arbeitet, wird es gebraucht'); await sleep(5);
    finish(); finish = null; for (let i = 0; i < 5; i++) { await sleep(5); gc(); } // deref() selbst hält es bis zur nächsten Runde
    await sleep(5);
    assert.equal(ref.deref(), undefined); assert.equal(jobs.look(a).state, 'done'); jobs.clear();
  });
});

// ── Echter Server, nachgestellte KI ──────────────────────────────────────────────────────────────────────────────
const block = (id, title) => ({ id, title, difficulty: 'leicht', estimatedMinutes: 5, content: `Stoff zu ${title}.`, subtopics: ['a'] });
const answerOf = (title) => ({ subject: 'biologie', totalBlocks: 1, recommendedOrder: [1], blocks: [block(1, title)] });
const ai = { calls: [], hold: true };
let mod, server, base; const lines = []; const real = {};

before(async () => {
  process.env.ANTHROPIC_API_KEY = 'test-key-aj'; process.env.NODE_ENV = 'test'; delete process.env.ANALYZE_QUEUE_WAIT_MS;
  mod = await import('../server/index.js');
  for (const name of ['log', 'warn', 'error', 'info']) { real[name] = console[name]; console[name] = (...x) => lines.push(x.map(String).join(' ')); }
  mod.__setClientForTesting({ messages: { stream(params, options) {
    const text = params.messages[0].content.at(-1).text;
    const call = { text, options, title: /Thema\/Titel: (.*)/.exec(text)[1] }; ai.calls.push(call);
    return { finalMessage: () => new Promise((resolve, reject) => {
      call.finish = (data = answerOf(call.title)) => resolve({ stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 10 }, content: [{ type: 'text', text: JSON.stringify(data) }] });
      call.fail = reject;
      options.signal.addEventListener('abort', () => reject(new Anthropic.APIUserAbortError()), { once: true });
      if (!ai.hold) call.finish();
    }) };
  } } });
  server = await new Promise((r) => { const s = mod.app.listen(0, '127.0.0.1', () => r(s)); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { Object.assign(console, real); mod.__clearAnalyzeJobsForTesting(); server.closeAllConnections?.(); await new Promise((r) => server.close(r)); });
beforeEach(async () => { if (!mod) return; mod.__clearAnalyzeJobsForTesting(); await until(() => mod.__getActiveAnalyzeCountForTesting() === 0); ai.calls.length = 0; ai.hold = true; lines.length = 0; });

const send = async (path, body, options = {}) => { const res = await fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...options.headers }, body: JSON.stringify(body), signal: options.signal }); return { status: res.status, headers: res.headers, json: await res.json() }; };
const start = (jobId, topic = 'Zelle', more = {}) => send('/api/analyze', { jobId, topic, materialText: 'Die Zelle ist die kleinste Einheit des Lebens.', goalType: 'understand', ...more });
const look = async (jobId) => (await send('/api/analysis/status', { jobId })).json.data;
const end = (jobId) => send('/api/analysis/end', { jobId });
const done = async (jobId) => { await until(async () => (await look(jobId)).state === 'done'); return look(jobId); };

describe('Route', () => {
  it('AJ-05 sofort eine Antwort, die Nummer nur im Body', async () => {
    const id = newJobId(); const t0 = Date.now(); const res = await start(id);
    assert.equal(res.status, 202); assert.ok(Date.now() - t0 < 1500); assert.deepEqual(res.json.data, { jobId: id, state: 'accepted', long: false });
    await until(() => ai.calls.length === 1); const waiting = await send('/api/analysis/status', { jobId: id });
    assert.equal(waiting.json.data.state, 'running'); assert.equal(waiting.headers.get('cache-control'), 'no-store'); assert.equal('result' in waiting.json.data, false);
    ai.calls[0].finish(); const { result } = await done(id); assert.equal(result.status, 200); assert.equal(result.body.data.blocks[0].title, 'Zelle');
    // Auch ein Fehler schreibt sie nicht ins Log
    const bad = newJobId(); await start(bad); await until(() => ai.calls.length === 2); ai.calls[1].fail(Object.assign(new Error('kaputt'), { status: 500 })); assert.equal((await done(bad)).result.status, 500);
    await send('/api/analyze', { jobId: bad + 'x', topic: 'T' }); await end(id); await end(bad);
    assert.ok(lines.length >= 2, 'es wurde etwas geloggt'); for (const secret of [id, bad, 'kleinste Einheit']) assert.equal(lines.some((l) => l.includes(secret)), false);
    for (const file of ['src/api/lumo.js', 'server/index.js']) assert.doesNotMatch(read(file), /analysis\/(status|end)[/?:`]|jobId=/, file);
  });

  it('AJ-06 dieselbe Nummer noch einmal, gleichzeitig und später: ein KI-Aufruf', async () => {
    const id = newJobId(); const both = await Promise.all([start(id), start(id), start(id)]); assert.deepEqual(both.map((r) => r.status), [202, 202, 202]);
    await until(() => ai.calls.length > 0); assert.equal((await start(id)).json.data.state, 'accepted'); ai.calls[0].finish(); await done(id); await start(id); await sleep(20);
    assert.equal(ai.calls.length, 1);
  });

  it('AJ-07 Verbindung weg bricht nichts ab, und ein nicht bestätigtes Ergebnis bleibt', async () => {
    const id = newJobId(); const body = JSON.stringify({ jobId: id, topic: 'Zelle', materialText: 'Die Zelle lebt.' });
    // Leitung kappen, sobald der Auftrag läuft, ohne die Antwort zu lesen
    const req = http.request(base + '/api/analyze', { method: 'POST', agent: false, headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } }); req.on('error', () => {}); req.end(body);
    await until(() => ai.calls.length === 1); req.destroy(); await sleep(50);
    assert.equal(ai.calls[0].options.signal.aborted, false, 'der KI-Aufruf läuft weiter'); assert.equal((await look(id)).state, 'running');
    ai.calls[0].finish(); const first = await done(id);
    // Diese Antwort kann im gesperrten Handy verloren gehen: Sie kommt wieder, bis die App sie bestätigt
    await sleep(30); assert.deepEqual(await look(id), first); await end(id); assert.deepEqual(await look(id), { state: 'unknown' });
  });

  it('AJ-08 „Zurück“ bricht ab: laufend, wartend und schneller als die Startanfrage', async () => {
    const ids = Array.from({ length: 4 }, newJobId); for (const id of ids) await start(id);
    await until(() => ai.calls.length === 3); assert.deepEqual([mod.__getActiveAnalyzeCountForTesting(), mod.__getWaitingAnalyzeCountForTesting()], [3, 1]); assert.equal((await look(ids[3])).state, 'waiting');
    await end(ids[3]); assert.equal(mod.__getWaitingAnalyzeCountForTesting(), 0);
    await end(ids[0]); assert.equal(ai.calls[0].options.signal.aborted, true); await until(() => mod.__getActiveAnalyzeCountForTesting() === 2); assert.equal(ai.calls.length, 3);
    const late = newJobId(); await end(late); const res = await start(late); assert.deepEqual([res.status, res.json.data.state], [202, 'unknown']); await sleep(20); assert.equal(ai.calls.length, 3, 'kein Aufruf für eine schon verlassene Analyse');
  });

  it('AJ-09 jede Nummer öffnet nur ihren Auftrag', async () => {
    ai.hold = false; const [a, b] = [newJobId(), newJobId()]; await Promise.all([start(a, 'Fach von A'), start(b, 'Fach von B')]);
    assert.equal((await done(a)).result.body.data.blocks[0].title, 'Fach von A'); assert.equal((await done(b)).result.body.data.blocks[0].title, 'Fach von B');
    await end(a); assert.equal((await look(b)).state, 'done', 'B behält sein Ergebnis');
    const other = b.replace(/.$/, (c) => (c === '0' ? '1' : '0'));
    for (const jobId of [other, newJobId(), a, '', null, undefined, 5, {}, 'x'.repeat(5000), ['a']]) { const r = await send('/api/analysis/status', { jobId }); assert.equal(r.status, 200); assert.deepEqual(r.json, { data: { state: 'unknown' } }); }
    for (const jobId of [other, '', null]) assert.deepEqual((await end(jobId)).json, { data: { ok: true } }); assert.equal((await look(b)).state, 'done');
    mod.__clearAnalyzeJobsForTesting(); assert.deepEqual(await look(b), { state: 'unknown' }, 'nach einem Neustart weiß der Server nichts mehr');
  });

  it('AJ-10 alte App-Version: ruhiger Hinweis zum Neuladen, kein KI-Aufruf', async () => {
    for (const jobId of [undefined, '1', 'A'.repeat(64)]) {
      const res = await start(jobId); assert.equal(res.status, 409);
      assert.equal(res.json.error, 'Es gibt eine neue Version von Lumo. Lade die Seite neu und tippe auf „Neu laden“, falls oben eine Leiste erscheint. Dann kannst du dein Material hochladen.'); assert.equal(res.json.data, undefined);
    }
    assert.equal(ai.calls.length, 0);
  });

  it('AJ-11 der Auftrag nennt sein Fach und ob es dauert, nie das Material', async () => {
    const words = (n) => 'Wort '.repeat(n).trim(); const pdf = (pages) => ({ name: 'a.pdf', mediaType: 'application/pdf', base64: Buffer.from(`%PDF-1.4\n${Array.from({ length: pages }, (_, i) => `${i + 1} 0 obj\n<< /Type /Page >>\nendobj\n`).join('')}`).toString('base64') });
    const long = async (more) => { const id = newJobId(); const { json } = await start(id, 'Zelle', more); const { long } = await look(id); assert.equal(json.data.long, long); await end(id); return long; };
    assert.deepEqual([await long({ materialText: words(1200) }), await long({ materialText: words(1201) }), await long({ files: [pdf(10)] }), await long({ files: [pdf(6), pdf(5)] })], [false, true, false, true]);
    const id = newJobId(); await start(id, 'Zelle', { subject: '1766999', goalType: 'exam', goalDate: '2027-02-01', sprintMode: true, learningStyle: 'examples', materialText: 'GEHEIMES-MATERIAL im Text' });
    const data = await look(id); assert.deepEqual(data.order, { subject: '1766999', topic: 'Zelle', goalType: 'exam', goalDate: '2027-02-01', sprintMode: true, learningStyle: 'examples' }); assert.doesNotMatch(JSON.stringify(data), /GEHEIMES/);
  });

  it('AJ-12 mehr als 90 s sind erlaubt, nach 240 s ist Schluss', async () => {
    mock.timers.enable({ apis: ['setTimeout'] });
    const turns = async (test) => { for (let i = 0; i < 2000 && !(await test()); i++) await new Promise((r) => setImmediate(r)); };
    try {
      const [a, b] = [newJobId(), newJobId()]; await start(a); await start(b); await turns(() => ai.calls.length === 2);
      mock.timers.tick(200_000); await new Promise((r) => setImmediate(r)); assert.equal(ai.calls[0].options.signal.aborted, false, '8.000 Tokens bei 40 je Sekunde');
      ai.calls[0].finish(); await turns(async () => (await look(a)).state === 'done'); assert.equal((await look(a)).result.status, 200);
      mock.timers.tick(41_000); await turns(async () => (await look(b)).state === 'done');
      assert.deepEqual((await look(b)).result.body.error, 'Lumo braucht einen Moment länger. Warte kurz oder versuch es nochmal.');
      assert.equal(ai.calls[0].options.timeout, mod.ANALYZE_TIMEOUT_MS, 'auch die eigene Frist des SDK');
    } finally { mock.timers.reset(); }
  });
});
