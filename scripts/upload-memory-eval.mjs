/**
 * Arbeitsspeicher bei großen PDFs messen: echter Server, echtes Anthropic-SDK, die KI ist eine lokale Attrappe (keine Kosten).
 * ─────────────────────────────────────────────────────────────────────────────
 *   node scripts/upload-memory-eval.mjs --mb 20 --n 12 --hold 20 [--slow 5] [--bomb] [--files 5] [--rounds 3] [--heap 256]
 *
 *   --mb     Rohgröße aller PDFs einer Anfrage zusammen      --n      so viele Nutzer laden gleichzeitig hoch
 *   --hold   so lange antwortet die KI nicht (Sekunden)      --slow   Hochladen dauert so lange (Sekunden)
 *   --bomb   PDF, dessen Objektströme sich auf 48 MB entpacken lassen (teuerster Fall für die Seitenzählung)
 *   --rounds so oft nacheinander, mit demselben Server (zeigt, ob Speicher liegen bleibt)
 *   --chunked ohne Angabe der Größe (Content-Length) hochladen
 *   --heap   Heap-Grenze in MB. Ohne: was Node selbst wählt (in einem Container mit 512 MB etwa die Hälfte)
 *
 * Die 512 MB setzt das Betriebssystem, unter Linux zum Beispiel so (Ergebnis und Verfahren: docs/MESSUNG-2027-01-01.md):
 *   sudo systemd-run --scope -p MemoryMax=512M -p MemorySwapMax=0 node scripts/upload-memory-eval.mjs --server
 *   (startet nur den Server; die Nutzer laufen mit --url http://127.0.0.1:3900 in einem zweiten Prozess ohne Grenze)
 */
import http from 'node:http';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? fallback : process.argv[i + 1]?.startsWith('--') || process.argv[i + 1] === undefined ? true : process.argv[i + 1]; };
const MB = 1024 * 1024; const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PORT = 3900; const AI_PORT = 3901;

if (arg('server')) {
  const v8 = await import('node:v8');
  Object.assign(process.env, {
    NODE_ENV: 'production', ANTHROPIC_API_KEY: 'sk-ant-attrappe', ANTHROPIC_BASE_URL: `http://127.0.0.1:${AI_PORT}`, FRONTEND_URL: 'http://localhost:5173',
    DB_PATH: mkdtempSync(join(tmpdir(), 'lumo-mem-')), DAILY_AI_BUDGET_USD: '1000', PORT: String(PORT),
  });
  const { app } = await import('../server/index.js');
  let peak = 0; let heap = 0; let ext = 0;
  const look = () => { const m = process.memoryUsage(); peak = Math.max(peak, m.rss); heap = Math.max(heap, m.heapUsed); ext = Math.max(ext, m.external); };
  setInterval(look, 20);
  http.createServer((_req, res) => { look(); const m = process.memoryUsage(); res.end(JSON.stringify({ peak, heap, ext, now: m.rss, limit: v8.getHeapStatistics().heap_size_limit })); }).listen(PORT + 2);
  app.listen(PORT, '127.0.0.1', () => console.log('bereit'));
} else {
  const hold = Number(arg('hold', 20)) * 1000; const n = Number(arg('n', 12)); const mb = Number(arg('mb', 20)); const files = Number(arg('files', 1)); const slow = Number(arg('slow', 0)) * 1000;
  // ── Die KI: liest die Anfrage ganz, schweigt, antwortet dann als Strom ──
  let calls = 0; let together = 0; let most = 0;
  const answer = JSON.stringify({ subject: 'biologie', totalBlocks: 1, recommendedOrder: [1], blocks: [{ id: 1, title: 'Zelle', content: 'Die Zelle hat eine Membran.', subtopics: [], difficulty: 'leicht', estimatedMinutes: 5 }] });
  http.createServer((req, res) => {
    req.on('data', () => {}); req.on('end', async () => {
      calls += 1; together += 1; most = Math.max(most, together); let over = false; const done = () => { if (!over) { over = true; together -= 1; } }; res.on('close', done);
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      const send = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
      send('message_start', { message: { id: 'm', type: 'message', role: 'assistant', model: 'x', content: [], stop_reason: null, usage: { input_tokens: 10, output_tokens: 1 } } });
      await sleep(hold);
      send('content_block_start', { index: 0, content_block: { type: 'text', text: '' } }); send('content_block_delta', { index: 0, delta: { type: 'text_delta', text: answer } }); send('content_block_stop', { index: 0 });
      send('message_delta', { delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 50 } }); send('message_stop', {}); res.end(); done();
    });
  }).listen(AI_PORT);

  let child = null; let dead = null;
  if (!arg('url')) {
    child = spawn(process.execPath, [...(arg('heap') ? [`--max-old-space-size=${arg('heap')}`] : []), fileURLToPath(import.meta.url), '--server'], { stdio: ['ignore', 'pipe', 'pipe'] });
    let err = ''; child.stderr.on('data', (d) => { err += d; }); child.on('exit', (code, signal) => { dead = { code, signal, why: /heap out of memory/i.test(err) ? 'Heap voll' : err.slice(-300) }; });
    await new Promise((r) => child.stdout.on('data', (d) => { if (String(d).includes('bereit')) r(); }));
  }

  // ── Das Material: fast nur Bilddaten, 20 Seiten ──
  function pdf(bytes) {
    const pages = Array.from({ length: Math.max(1, Math.floor(20 / files)) }, (_, i) => `${i + 10} 0 obj\n<< /Type /Page >>\nendobj\n`).join('');
    const bomb = arg('bomb') ? Array.from({ length: 3 }, (_, i) => Buffer.concat([Buffer.from(`${i + 90} 0 obj\n<< /Type /ObjStm /N 1 /First 4 /Filter /FlateDecode >>\nstream\n`), deflateSync(Buffer.alloc(16 * MB - 10, 32)), Buffer.from('\nendstream\nendobj\n')])) : [];
    const head = Buffer.concat([Buffer.from(`%PDF-1.5\n${pages}`), ...bomb, Buffer.from('5 0 obj\n<< /Subtype /Image >>\nstream\n')]); const tail = Buffer.from('\nendstream\nendobj\n%%EOF');
    return Buffer.concat([head, randomBytes(Math.max(0, bytes - head.length - tail.length)), tail]);
  }
  const material = Array.from({ length: files }, (_, i) => ({ name: `folien-${i}.pdf`, mediaType: 'application/pdf', base64: pdf(Math.floor((mb * MB) / files)).toString('base64') }));
  const bodyOf = (jobId) => Buffer.from(JSON.stringify({ jobId, topic: 'Folien', goalType: 'understand', files: material }));
  const post = (path, body) => new Promise((resolve) => {
    const req = http.request({ host: '127.0.0.1', port: PORT, path, method: 'POST', headers: { 'Content-Type': 'application/json', ...(arg('chunked') ? {} : { 'Content-Length': body.length }) } }, (res) => {
      let text = ''; res.on('data', (d) => { text += d; }); res.on('end', () => { req.destroy(); resolve({ status: res.statusCode, text }); });
    });
    req.on('error', (e) => resolve({ status: 0, text: e.code }));
    (async () => {
      const step = MB; const wait = slow / Math.max(1, body.length / step);
      for (let at = 0; at < body.length && !req.destroyed; at += step) { if (!req.write(body.subarray(at, at + step))) await Promise.race([new Promise((r) => req.once('drain', r)), sleep(60_000)]); if (slow) await sleep(wait); }
      req.end();
    })();
  });
  const stats = () => new Promise((resolve) => { http.get({ host: '127.0.0.1', port: PORT + 2 }, (res) => { let t = ''; res.on('data', (d) => { t += d; }); res.on('end', () => resolve(JSON.parse(t))); }).on('error', () => resolve(null)); });

  const start = await stats(); const rounds = Number(arg('rounds', 1)); const count = {}; const results = {}; let longestHealth = 0; let uploadMs = 0;
  for (let round = 0; round < rounds && !dead; round += 1) {
  const startedAt = Date.now(); const ids = Array.from({ length: n }, () => randomBytes(32).toString('hex'));
  const answers = await Promise.all(ids.map((id) => post('/api/analyze', bodyOf(id)))); uploadMs = Math.max(uploadMs, Date.now() - startedAt); for (const a of answers) count[a.status] = (count[a.status] ?? 0) + 1;
  const open = new Set(ids.filter((_, i) => answers[i].status === 202)); 
  while (open.size && !dead && Date.now() - startedAt < hold * 6 + slow + 60_000) {
    for (const id of [...open]) {
      const t = Date.now(); const res = await post('/api/analysis/status', Buffer.from(JSON.stringify({ jobId: id }))); longestHealth = Math.max(longestHealth, Date.now() - t);
      if (res.status === 0) { dead ??= { why: res.text }; break; }
      const { state, result } = JSON.parse(res.text).data ?? {}; if (state === 'done' || state === 'unknown') { open.delete(id); const key = state === 'done' ? result.status : 'unbekannt'; results[key] = (results[key] ?? 0) + 1; }
    }
    await sleep(700);
  }
  }
  const s = await stats(); const mbOf = (x) => Math.round(x / MB);
  console.log(JSON.stringify({ mb, files, n, rounds, slow: slow / 1000, bomb: Boolean(arg('bomb')), ...(s && { startMB: mbOf(start.now), rssMax: mbOf(s.peak), heapMax: mbOf(s.heap), externMax: mbOf(s.ext), heapGrenze: mbOf(s.limit) }), hochladen: count, ergebnisse: results, gleichzeitigKI: most, aufrufe: calls, uploadMs, laengsteAntwortMs: longestHealth, tot: dead }));
  child?.kill(); process.exit(0);
}
