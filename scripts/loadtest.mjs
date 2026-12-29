#!/usr/bin/env node
/**
 * Lasttest mit KI-Attrappe – kein KI-Geld, keine Live-Aufrufe
 * ─────────────────────────────────────────────────────────────────────────────
 * Startet den echten Express-Server im Produktionsmodus (Rate-Limits, Cookies, Gates aktiv) in diesem
 * Prozess, ersetzt den Anthropic-Client durch eine Attrappe mit Verzögerung und Fehlern und spielt
 * Szenarien durch. Gemessen: Antwortzeiten, Statuscodes, Speicher (RSS), Event-Loop-Verzögerung
 * (SQLite ist synchron und blockiert den Loop), Verhalten der Gates und bei Client-Abbruch.
 *
 *   node scripts/loadtest.mjs                       alle Szenarien, Verzögerung wie im Betrieb (5–60 s)
 *   node scripts/loadtest.mjs --scenario limits     nur ein Szenario (users, ip, spike, state, anon, limits, abort)
 *   node scripts/loadtest.mjs --speed 0.1           alle Verzögerungen ×0,1 (schneller Probelauf)
 *   node scripts/loadtest.mjs --out ergebnis.json   Rohdaten speichern
 *
 * Client-Modell wie die App: 429 mit kurzer Wartezeit (≤ 30 s) → warten und neu versuchen (höchstens 6×),
 * 5xx → ein neuer Versuch nach 3 s, 429 mit Minuten → aufgeben. Verschiedene Nutzer = verschiedene
 * IPs über X-Forwarded-For (trust proxy 3: Client, Cloudflare, Render).
 */
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { fetchAnalysis } from '../tests/helpers/fetchAnalysis.js';

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(n); return i === -1 ? d : args[i + 1]; };
const SPEED = Number(opt('--speed', '1'));
const ONLY = opt('--scenario', 'all');
const OUT = opt('--out', null);
const ROOT = fileURLToPath(new URL('..', import.meta.url));

// ── Server im Produktionsmodus, eigene Temp-DB ───────────────────────────────
const dbDir = mkdtempSync(join(tmpdir(), 'lumo-load-'));
Object.assign(process.env, {
  NODE_ENV: 'production', DB_PATH: dbDir, FRONTEND_URL: 'http://localhost', ANTHROPIC_API_KEY: 'loadtest-attrappe',
  // Für die Kapazitätsmessung hoch; das echte Tagesbudget (3 $) misst das Szenario „limits“ gesondert.
  DAILY_AI_BUDGET_USD: process.env.DAILY_AI_BUDGET_USD || '1000',
});
const logCounts = { validation: 0, budgetWarn: 0, aiLines: 0, errors: 0 };
const realLog = { log: console.log, warn: console.warn, error: console.error };
const quiet = (kind) => (...a) => {
  const s = a.map(String).join(' ');
  if (s.includes('[Validation]')) logCounts.validation++;
  else if (s.includes('[AI-BUDGET]')) logCounts.budgetWarn++;
  else if (s.startsWith('[AI]')) logCounts.aiLines++;
  else if (kind === 'error') logCounts.errors++;
};
console.log = quiet('log'); console.warn = quiet('warn'); console.error = quiet('error');
const out = (...a) => realLog.log(...a);

const srv = await import(pathToFileURL(join(ROOT, 'server/index.js')).href);
const { createAiBudget } = await import(pathToFileURL(join(ROOT, 'server/aiBudget.js')).href);

// ── KI-Attrappe: Verzögerung je Route, Fehler, echte Token-Größen (für das Tagesbudget) ──
const PROFILE = {
  analyze: { s: [15, 60], usage: { input_tokens: 9000, output_tokens: 3000 } },
  cards: { s: [10, 45], usage: { input_tokens: 2600, output_tokens: 1500 } },
  evalCard: { s: [5, 15], usage: { input_tokens: 2236, output_tokens: 85 } },
  other: { s: [5, 20], usage: { input_tokens: 2500, output_tokens: 400 } },
};
const ERR_OVERLOADED = Number(opt('--err', '0.05')); // 529 von Anthropic
const HANG_DEFAULT = Number(opt('--hang', '0.02')); // hängt bis zum Server-Timeout (55 s / 90 s)
let speedNow = SPEED; // „limits“/„abort“ zählen Gates, keine Zeiten: immer schnell (sonst Stunden)
let ERR_HANG = HANG_DEFAULT; // in „limits“ und „abort“ aus: Die Gate-Zählung soll nicht am Timeout hängen
const mockStats = { calls: 0, aborted: 0, maxParallel: 0, now: 0 };
function routeOf(schema) {
  const p = Object.keys(schema?.properties || {});
  if (p.includes('blocks')) return 'analyze';
  if (p.includes('cards')) return 'cards';
  if (p.includes('isGood')) return 'evalCard';
  return 'other';
}
const fake = {
  analyze: { subject: 'biologie', totalBlocks: 3, recommendedOrder: [1, 2, 3], blocks: [1, 2, 3].map((id) => ({ id, title: 'Block ' + id, difficulty: 'mittel', estimatedMinutes: 10, content: 'Inhalt', subtopics: ['a'] })) },
  cards: { cards: [1, 2, 3, 4].map((i) => ({ concept: 'K' + i, explanation: 'E', question: 'F?', visual_type: 'none', keywords: [] })) },
  evalCard: { unknownTerms: [], isGood: true, feedback: 'Gut hergeleitet.', misconception: '' },
  other: {},
};
let rand = 42; // deterministisch, damit Läufe vergleichbar sind
const rnd = () => { rand = (rand * 1103515245 + 12345) % 2147483648; return rand / 2147483648; };
srv.__setClientForTesting({
  messages: {
    stream(params, options) {
      const route = routeOf(params.output_config?.format?.schema);
      const prof = PROFILE[route];
      mockStats.calls++; mockStats.now++; mockStats.maxParallel = Math.max(mockStats.maxParallel, mockStats.now);
      const r = rnd();
      const ms = (prof.s[0] + rnd() * (prof.s[1] - prof.s[0])) * 1000 * speedNow;
      const finalMessage = () => new Promise((resolve, reject) => {
        let done = false;
        const finish = (fn) => { if (!done) { done = true; mockStats.now--; clearTimeout(t); fn(); } };
        options?.signal?.addEventListener('abort', () => finish(() => { mockStats.aborted++; reject(Object.assign(new Error('Request was aborted.'), { name: 'APIUserAbortError' })); }), { once: true });
        const t = r < ERR_HANG ? null : setTimeout(() => finish(() => {
          if (r < ERR_HANG + ERR_OVERLOADED) return reject(Object.assign(new Error('529 overloaded'), { status: 529, error: { type: 'error', error: { type: 'overloaded_error' } } }));
          resolve({ content: [{ type: 'text', text: JSON.stringify(fake[route]) }], stop_reason: 'end_turn', usage: prof.usage });
        }), ms);
      });
      return { on() {}, finalMessage };
    },
  },
});
const server = await new Promise((r) => { const s = srv.app.listen(0, '127.0.0.1', () => r(s)); });
const BASE = `http://127.0.0.1:${server.address().port}`;

// ── Messung: Speicher, Event-Loop ────────────────────────────────────────────
const loop = monitorEventLoopDelay({ resolution: 10 }); loop.enable();
const mem = [];
const memTimer = setInterval(() => mem.push(process.memoryUsage().rss), 250);
const records = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const xff = (ip) => `${ip}, 172.70.1.1, 10.1.1.1`;

async function call(scenario, method, path, { ip, cookie, body, signal } = {}) {
  const t0 = performance.now();
  let status = 0, json = null, setCookie = null;
  try {
    // Die Analyse ist ein Auftrag: starten und nachfragen wie die App, alle 3 s
    const res = await fetchAnalysis(BASE + path, { method, signal, pauseMs: Math.max(100, 3000 * speedNow), headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': xff(ip), ...(cookie ? { Cookie: cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
    status = res.status;
    setCookie = res.headers.getSetCookie?.()[0]?.split(';')[0] || null;
    json = await res.json().catch(() => null);
  } catch (e) { status = e.name === 'AbortError' ? 'abort' : 'netz'; }
  const ms = performance.now() - t0;
  records.push({ scenario, path, status, ms });
  return { status, json, ms, setCookie };
}

/** Wie die App: kurze 429 → warten und neu, 5xx → einmal neu, lange 429 → aufgeben */
async function withRetry(scenario, path, opts, stats) {
  let serverErrRetry = 1;
  for (let attempt = 0; attempt < 7; attempt++) {
    const r = await call(scenario, 'POST', path, opts);
    if (r.status === 200) return r;
    if (r.status === 429) {
      stats.r429++;
      const wait = r.json?.retryAfter ?? 5;
      if (wait > 30) return r; // Minuten: aufgeben (App zeigt keinen Knopf mehr)
      await sleep(wait * 1000 * Math.max(SPEED, 0.05));
      continue;
    }
    if (r.status >= 500 && serverErrRetry-- > 0) { stats.r5xx++; await sleep(3000 * Math.max(SPEED, 0.05)); continue; }
    return r;
  }
  return { status: 'aufgegeben' };
}

// ── Realistischer Sync-Stand: 10 Fächer, 200 Karteikarten ─────────────────────
function realisticState(subjects = 10, flashcards = 200) {
  const text = (n) => 'Zellen sind die kleinsten Einheiten des Lebens und haben eine Membran. '.repeat(Math.ceil(n / 70)).slice(0, n);
  const card = (i) => ({ concept: 'Begriff ' + i, explanation: text(300), question: 'Was ist Begriff ' + i + '?', visual_type: 'list', visual_data: { title: 'Übersicht', items: ['a', 'b', 'c'] }, keywords: ['x', 'y'], why_question: text(80) });
  const block = (id) => ({ id, title: 'Block ' + id, difficulty: 'mittel', estimatedMinutes: 12, content: text(1200), subtopics: ['A', 'B', 'C'], status: id < 4 ? 'completed' : 'not-started', confidence: id < 4 ? 'unsicher' : null, goodPoints: [text(90)], uncertainPoints: [text(90)], cards: id < 4 ? [1, 2, 3, 4, 5].map(card) : undefined });
  const project = (p) => ({ id: 'p' + p, projectName: 'Fach ' + p, topic: 'Fach ' + p, blocks: [1, 2, 3, 4, 5, 6, 7, 8].map(block), recommendedOrder: [1, 2, 3, 4, 5, 6, 7, 8], subjectColor: '#5B8DEF' });
  const fc = (i) => ({ id: 'f' + i, blockId: 1, blockTitle: 'Block 1', concept: 'Begriff ' + i, question: 'Frage ' + i + '?', answer: text(160), hint: 'Hinweis', subject: 'biologie', difficulty: 'mittel', status: 'review', createdAt: '2026-11-01T10:00:00.000Z', nextReview: '2026-12-10T09:00:00.000Z', fsrs: { due: '2026-12-10T09:00:00.000Z', stability: 4.2, difficulty: 5.1, elapsed_days: 0, scheduled_days: 3, reps: 3, lapses: 0, learning_steps: 0, state: 2, last_review: '2026-12-07T09:00:00.000Z' } });
  const [active, ...rest] = Array.from({ length: subjects }, (_, i) => project(i + 1));
  return { projectName: active.projectName, materialName: null, goalType: 'exam', goalDate: '2026-12-20', sprintMode: false, blocks: active.blocks, recommendedOrder: active.recommendedOrder, subjectColor: '#5B8DEF', learningStyle: null, subjectHistory: [], projects: rest, activeProjectId: active.id, examResult: null, examResultAskedAt: null, sessionsTotal: 12, flashcards: Array.from({ length: flashcards }, (_, i) => fc(i)) };
}

function summarize(scenario) {
  const rs = records.filter((r) => r.scenario === scenario);
  const by = {};
  for (const r of rs) {
    const k = r.path.replace(/\?.*/, '');
    (by[k] ||= { n: 0, ms: [], status: {} }).n++;
    by[k].ms.push(r.ms); by[k].status[r.status] = (by[k].status[r.status] || 0) + 1;
  }
  const pct = (a, p) => { const s = [...a].sort((x, y) => x - y); return Math.round(s[Math.min(s.length - 1, Math.floor(p * s.length))] || 0); };
  return Object.fromEntries(Object.entries(by).map(([k, v]) => [k, { n: v.n, p50: pct(v.ms, 0.5), p95: pct(v.ms, 0.95), max: pct(v.ms, 1), status: v.status }]));
}
const snap = () => ({ rssMB: Math.round(Math.max(...mem.slice(-400)) / 1048576), loopP99ms: Math.round(loop.percentile(99) / 1e6), loopMaxMs: Math.round(loop.max / 1e6), aiActive: srv.__getActiveAiCallsForTesting(), analyzeActive: srv.__getActiveAnalyzeCountForTesting() });
const result = {};
async function scenario(name, fn) {
  if (ONLY !== 'all' && ONLY !== name) return;
  loop.reset(); mem.length = 0;
  ERR_HANG = ['limits', 'abort'].includes(name) ? 0 : HANG_DEFAULT;
  speedNow = name === 'limits' ? Math.min(SPEED, 0.02) : SPEED; // „abort“ braucht echte Dauer: der Abbruch muss mitten im KI-Aufruf kommen
  const t0 = Date.now();
  out(`▶ ${name} …`);
  const extra = await fn();
  result[name] = { dauerS: Math.round((Date.now() - t0) / 1000), ...snap(), routen: summarize(name), ...extra };
  out(`  fertig in ${result[name].dauerS} s`);
  out('  ' + JSON.stringify(result[name]));
  if (OUT) (await import('node:fs')).writeFileSync(OUT, JSON.stringify({ result, records }, null, 1));
  await sleep(1000);
}
let ipSeq = 1;
const newIp = () => `198.51.${Math.floor(ipSeq / 250)}.${(ipSeq++ % 250) + 1}`;

// Nutzerreise wie in der App: Zustimmung (Sitzung), Analyse, Karten, 5 Bewertungen, Syncs
async function journey(name, ip, stats, { consent = true } = {}) {
  let cookie = null;
  if (consent) cookie = (await call(name, 'GET', '/api/state', { ip })).setCookie;
  const t0 = Date.now();
  const a = await withRetry(name, '/api/analyze', { ip, cookie, body: { topic: 'Mein Material', materialText: 'Zellen haben eine Membran. '.repeat(60) } }, stats);
  if (a.status !== 200) { stats.failed++; stats.failReasons[a.status] = (stats.failReasons[a.status] || 0) + 1; return; }
  if (consent) await call(name, 'POST', '/api/state', { ip, cookie, body: { state: realisticState(1, 0) } });
  const c = await withRetry(name, '/api/generate-cards', { ip, cookie, body: { blockTitle: 'Block 1', blockContent: 'Zellen haben eine Membran.', difficulty: 'mittel', mood: 'good' } }, stats);
  if (c.status !== 200) { stats.failed++; stats.failReasons['karten ' + c.status] = (stats.failReasons['karten ' + c.status] || 0) + 1; return; }
  for (let i = 0; i < 5; i++) {
    const e = await withRetry(name, '/api/evaluate-card-answer', { ip, cookie, body: { concept: 'Membran', explanation: 'Hülle', question: 'Was?', userAnswer: 'Die Hülle der Zelle.' } }, stats);
    if (e.status !== 200) { stats.evalFailed++; }
    await sleep(2000 * SPEED); // Lesen/Tippen
  }
  if (consent) await call(name, 'POST', '/api/state', { ip, cookie, body: { state: realisticState(1, 5) } });
  stats.done++; stats.journeyS.push(Math.round((Date.now() - t0) / 1000));
}
const newStats = () => ({ done: 0, failed: 0, evalFailed: 0, r429: 0, r5xx: 0, failReasons: {}, journeyS: [] });
const pctS = (a, p) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : null; };

// ── Szenarien ───────────────────────────────────────────────────────────────
await scenario('users', async () => {
  const st = newStats();
  await Promise.all(Array.from({ length: 20 }, (_, i) => sleep(i * 100).then(() => journey('users', newIp(), st))));
  return { nutzer: 20, fertig: st.done, abgebrochen: st.failed, gruende: st.failReasons, bewertungFehlgeschlagen: st.evalFailed, antworten429: st.r429, neuVersuche5xx: st.r5xx, reiseP50s: pctS(st.journeyS, 0.5), reiseP95s: pctS(st.journeyS, 0.95), kiParallelMax: mockStats.maxParallel };
});

await scenario('ip', async () => {
  const st = newStats(); const stLocal = newStats();
  const ip = newIp();
  await Promise.all([0, 1, 2].map((i) => journey('ip', ip, st)));
  await Promise.all([0, 1, 2].map((i) => journey('ip', ip, stLocal, { consent: false })));
  return { mitZustimmung: { fertig: st.done, abgebrochen: st.failed, gruende: st.failReasons }, nurLokal: { fertig: stLocal.done, abgebrochen: stLocal.failed, gruende: stLocal.failReasons } };
});

await scenario('spike', async () => {
  const jobs = Array.from({ length: 60 }, (_, i) => sleep(i * (10000 / 60)).then(() => call('spike', 'POST', '/api/evaluate-card-answer', { ip: newIp(), body: { concept: 'Membran', explanation: 'Hülle', question: 'Was?', userAnswer: 'Hülle' } })));
  const rs = await Promise.all(jobs);
  const by = {}; for (const r of rs) by[r.status] = (by[r.status] || 0) + 1;
  return { anfragen: 60, inSekunden: 10, status: by };
});

await scenario('state', async () => {
  const state = realisticState(10, 200);
  const bytes = Buffer.byteLength(JSON.stringify({ state }));
  let maxSubjects = 10; while (Buffer.byteLength(JSON.stringify(realisticState(maxSubjects + 1, 200))) < 1024 * 1024) maxSubjects++;
  // 30 Nutzer synchronisieren 60 s lang alle 2 s; 15 davon hinter EINER IP (Hörsaal)
  const hall = newIp();
  const users = await Promise.all(Array.from({ length: 30 }, async (_, i) => { const ip = i < 15 ? hall : newIp(); const c = (await call('state', 'GET', '/api/state', { ip })).setCookie; return { ip, c, hall: i < 15 }; }));
  const codes = { hoersaal: {}, einzeln: {} };
  await Promise.all(users.map(async (u) => {
    for (let t = 0; t < 30; t++) {
      const r = await call('state', 'POST', '/api/state', { ip: u.ip, cookie: u.c, body: { state } });
      const k = u.hall ? 'hoersaal' : 'einzeln'; codes[k][r.status] = (codes[k][r.status] || 0) + 1;
      await sleep(2000 * Math.max(SPEED, 0.25));
    }
  }));
  const dbBytes = ['lumo.db', 'lumo.db-wal'].reduce((s, f) => { try { return s + statSync(join(dbDir, f)).size; } catch { return s; } }, 0);
  return { syncBytes: bytes, faecherBis1MB: maxSubjects, status: codes, dbMB: +(dbBytes / 1048576).toFixed(1) };
});

await scenario('anon', async () => {
  const one = newIp();
  const a = await Promise.all(Array.from({ length: 50 }, () => call('anon', 'GET', '/api/state', { ip: one })));
  const b = await Promise.all(Array.from({ length: 50 }, () => call('anon', 'GET', '/api/state', { ip: newIp() })));
  const cnt = (rs) => rs.reduce((m, r) => { m[r.status] = (m[r.status] || 0) + 1; return m; }, {});
  return { eineIp: cnt(a), neueCookiesEineIp: a.filter((r) => r.setCookie).length, vieleIps: cnt(b) };
});

await scenario('limits', async () => {
  const res = {};
  // a) Analyse je Sitzung 10/h
  const ip = newIp(); const c = (await call('limits', 'GET', '/api/state', { ip })).setCookie;
  const body = { topic: 'x', materialText: 'Zellen haben eine Membran. '.repeat(60) };
  const seq = []; for (let i = 0; i < 11; i++) seq.push((await call('limits', 'POST', '/api/analyze', { ip, cookie: c, body })).status);
  res.analyseJeSitzung = seq.join(',');
  // b) Analyse je IP 40/h ohne Sitzung
  const ip2 = newIp(); const seq2 = []; for (let i = 0; i < 41; i++) seq2.push((await call('limits', 'POST', '/api/analyze', { ip: ip2, body })).status);
  res.analyseJeIp = `200×${seq2.filter((s) => s === 200 || s === 500).length}, danach ${seq2.at(-1)}`;
  // c) 4 gleichzeitige Analysen (Gate 3): zählt die Abweisung aufs Stundenlimit?
  const ip3 = newIp(); const c3 = (await call('limits', 'GET', '/api/state', { ip: ip3 })).setCookie;
  const par = await Promise.all([0, 1, 2, 3].map(() => call('limits', 'POST', '/api/analyze', { ip: ip3, cookie: c3, body })));
  res.analyseGleichzeitig = par.map((r) => r.status).join(',');
  const rest = []; for (let i = 0; i < 7; i++) rest.push((await call('limits', 'POST', '/api/analyze', { ip: ip3, cookie: c3, body })).status);
  res.analyseDanachBis429 = rest.join(',');
  // d) 6 gleichzeitige KI-Aufrufe (Gate 5)
  const six = await Promise.all(Array.from({ length: 6 }, () => call('limits', 'POST', '/api/evaluate-card-answer', { ip: newIp(), body: { concept: 'a', explanation: 'b', question: 'c', userAnswer: 'd' } })));
  res.kiGleichzeitig = six.map((r) => r.status).sort().join(',');
  // e) Echtes Tagesbudget 3 $: wie viele vollständige Nutzerreisen (Analyse + Karten + 5 Bewertungen)?
  srv.__setAiBudgetForTesting(createAiBudget({ limitUsd: 3, log: () => {} }));
  let journeys = 0; let last = 200; let calls = 0;
  outer: while (journeys < 100) {
    for (const [path, b] of [['/api/analyze', body], ['/api/generate-cards', { blockTitle: 'B', blockContent: 'Zellen.', difficulty: 'mittel' }], ...Array.from({ length: 5 }, () => ['/api/evaluate-card-answer', { concept: 'a', explanation: 'b', question: 'c', userAnswer: 'd' }])]) {
      last = (await call('limits', 'POST', path, { ip: newIp(), body: b })).status; calls++;
      if (last === 503) break outer;
    }
    journeys++;
  }
  res.budget3Usd = { vollstaendigeReisen: journeys, aufrufe: calls, zuletzt: last, annahmeTokens: PROFILE };
  srv.__setAiBudgetForTesting(createAiBudget({ limitUsd: 1000, log: () => {} }));
  return res;
});

await scenario('abort', async () => {
  const before = mockStats.aborted;
  const ctrls = Array.from({ length: 5 }, () => new AbortController());
  const jobs = ctrls.map((ctl) => call('abort', 'POST', '/api/generate-cards', { ip: newIp(), signal: ctl.signal, body: { blockTitle: 'B', blockContent: 'Zellen.', difficulty: 'mittel' } }));
  await sleep(1500); const activeBefore = srv.__getActiveAiCallsForTesting();
  ctrls.forEach((c) => c.abort()); await Promise.all(jobs); await sleep(500);
  const activeAfter = srv.__getActiveAiCallsForTesting();
  // Analyse-Slot wird beim Abbruch frei?
  const actl = new AbortController(); const aj = call('abort', 'POST', '/api/analyze', { ip: newIp(), signal: actl.signal, body: { topic: 'x', materialText: 'Zellen. '.repeat(200) } });
  await sleep(1000); const anBefore = srv.__getActiveAnalyzeCountForTesting(); actl.abort(); await aj; await sleep(500);
  return { kiAktivVorAbbruch: activeBefore, kiAktivNachAbbruch: activeAfter, attrappeSahAbbruch: mockStats.aborted - before, analyseSlotVorher: anBefore, analyseSlotNachher: srv.__getActiveAnalyzeCountForTesting() };
});

clearInterval(memTimer);
result._meta = { speed: SPEED, fehlerAnteil: { overloaded: ERR_OVERLOADED, haengt: HANG_DEFAULT }, kiAufrufeAttrappe: mockStats.calls, serverLog: logCounts, node: process.version };
out(JSON.stringify(result, null, 1));
if (OUT) (await import('node:fs')).writeFileSync(OUT, JSON.stringify({ result, records }, null, 1));
server.closeAllConnections?.(); server.close();
try { rmSync(dbDir, { recursive: true, force: true }); } catch { /* Temp */ }
process.exit(0);
