/**
 * Tagesbudget für KI-Aufrufe (UTC-Tag, Zähler im Arbeitsspeicher). Mock-Client, keine API-Kosten.
 *
 *   AB-01  Preisrechnung und DAILY_AI_BUDGET_USD (Standard 3)
 *   AB-02  Budget erreicht → ruhige Meldung (503), kein KI-Aufruf, Logzeile ohne Inhalt
 *   AB-03  Warnzeile bei 80 %, genau einmal je Tag, ohne Inhalt
 *   AB-04  Neuer UTC-Tag → Zähler wieder bei 0
 *   AB-05  /api/health, /api/state und Löschen laufen bei leerem Budget weiter
 *   AB-06  Abgebrochene Aufrufe werden geschätzt; abgelehnte (HTTP-Fehler) kosten nichts
 *   AB-07  Parallele Aufrufe können das Budget nicht gemeinsam überrennen
 *   AB-08  Jede KI-Route ist erfasst
 *   AB-09  Nur reserviert, nicht ausgegeben → „gerade viel los“ mit neuem Versuch (429), keine Tagespause
 *   AB-10  Kostet kein Aufruf mehr als geschätzt, wird das Tageslimit nie überschritten (2.000 zufällige Tage)
 *   AB-11  Analyse: „gerade viel los“ zählt nicht aufs Analyse-Limit, die Warteseite der Karten versucht es von selbst neu
 */
import { it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Anthropic from '@anthropic-ai/sdk';

const PAUSE = 'Lumo macht für heute Pause. Morgen geht es weiter.';
const USAGE = { input_tokens: 100_000, output_tokens: 20_000 }; // 0,30 $ + 0,30 $ = 0,60 $
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let mod, budgetMod, server, port, dbDir, db;
let calls = 0;
let behaviour = 'ok';
const releases = [];

const answer = () => ({
  stop_reason: 'end_turn',
  usage: USAGE,
  content: [{ type: 'text', text: JSON.stringify({ isGood: true, feedback: 'GEHEIME-ANTWORT', misconception: '' }) }],
});

const mockClient = {
  messages: {
    stream(_args, options) {
      calls++;
      const listeners = [];
      const emit = (event) => listeners.forEach((fn) => fn(event));
      return {
        on(name, fn) { if (name === 'streamEvent') listeners.push(fn); return this; },
        finalMessage() {
          if (behaviour === 'ok') return Promise.resolve(answer());
          if (behaviour === 'rejected') return Promise.reject(Object.assign(new Error('400 x'), { status: 400 }));
          if (behaviour === 'wait') return new Promise((resolve) => releases.push(() => resolve(answer())));
          if (behaviour === 'cheap') return new Promise((resolve) => releases.push(() => resolve({ ...answer(), usage: { input_tokens: 1, output_tokens: 1 } })));
          // hängt bis zum Abbruch; 'hang-started': das Modell hat schon angefangen
          return new Promise((_res, reject) => {
            if (behaviour === 'hang-started') {
              emit({ type: 'message_start', message: { usage: { input_tokens: 40_000, output_tokens: 1 } } });
              emit({ type: 'content_block_delta', delta: { type: 'text_delta', text: 'x'.repeat(3000) } });
            }
            options.signal.addEventListener('abort', () => reject(new Anthropic.APIUserAbortError()), { once: true });
          });
        },
      };
    },
  },
};

before(async () => {
  process.env.ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY || 'test-key-budget';
  process.env.NODE_ENV = 'test';
  delete process.env.DAILY_AI_BUDGET_USD;
  dbDir = mkdtempSync(join(tmpdir(), 'lumo-budget-'));
  process.env.DB_PATH = dbDir;
  budgetMod = await import('../server/aiBudget.js').catch(() => ({}));
  mod = await import('../server/index.js');
  db = (await import('../server/db.js')).db;
  mod.__setClientForTesting(mockClient);
  server = await new Promise((resolve) => { const s = mod.app.listen(0, '127.0.0.1', () => resolve(s)); });
  port = server.address().port;
});
after(async () => {
  server.closeAllConnections?.();
  await new Promise((resolve) => server.close(resolve));
  try { db?.close(); } catch { /* schon zu */ }
  try { rmSync(dbDir, { recursive: true, force: true }); } catch { /* Temp räumt das System */ }
});

/** Frisches Budget mit stellbarer Uhr einsetzen. */
function useBudget(limitUsd, start = '2026-12-01T10:00:00Z') {
  assert.ok(budgetMod.createAiBudget, 'server/aiBudget.js fehlt');
  const clock = { now: new Date(start) };
  const lines = [];
  const budget = budgetMod.createAiBudget({ limitUsd, now: () => clock.now, log: (...a) => lines.push(a.join(' ')) });
  mod.__setAiBudgetForTesting(budget);
  return { budget, clock, lines };
}

const url = (p) => `http://127.0.0.1:${port}${p}`;
const cardBody = JSON.stringify({ concept: 'a', explanation: 'b', question: 'c', userAnswer: 'GEHEIM-42' });
const ask = (signal) => fetch(url('/api/evaluate-card-answer'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: cardBody, signal });

async function captureLog(fn) {
  const lines = [];
  const orig = { log: console.log, error: console.error };
  console.log = (...a) => { lines.push(a.join(' ')); };
  console.error = (...a) => { lines.push(a.join(' ')); };
  try { await fn(); } finally { Object.assign(console, orig); }
  return lines;
}

it('AB-01 Preis und Umgebungsvariable', () => {
  assert.ok(budgetMod.costUsd, 'server/aiBudget.js fehlt');
  assert.equal(budgetMod.costUsd({ input_tokens: 1_000_000, output_tokens: 0 }), 3);
  assert.equal(budgetMod.costUsd({ input_tokens: 0, output_tokens: 1_000_000 }), 15);
  assert.equal(Number(budgetMod.costUsd({ cache_creation_input_tokens: 1_000_000, cache_read_input_tokens: 1_000_000 }).toFixed(2)), 4.05);
  assert.equal(budgetMod.costUsd(undefined), 0);
  for (const raw of [undefined, '', '  ', 'abc', '-1', 'Infinity']) assert.equal(budgetMod.limitFromEnv(raw), 3, String(raw));
  assert.equal(budgetMod.limitFromEnv('5.5'), 5.5);
  assert.equal(budgetMod.limitFromEnv('0'), 0, '0 schaltet die KI bewusst ab');
  // Der Preis gilt nur für dieses Modell: Wer MODEL ändert, muss den Preis mitändern.
  assert.match(readFileSync(new URL('../server/index.js', import.meta.url), 'utf8'), /const MODEL = 'claude-sonnet-4-6';/);
  assert.equal(budgetMod.PRICE_MODEL, 'claude-sonnet-4-6');
});

it('AB-02 Budget erreicht → ruhige Meldung ohne KI-Aufruf', async () => {
  behaviour = 'ok';
  const { budget } = useBudget(1);
  assert.equal((await ask()).status, 200); // 0,60 $
  assert.equal((await ask()).status, 200); // 1,20 $ – lief noch unter der Grenze los
  calls = 0;
  let res, body;
  const log = await captureLog(async () => { res = await ask(); body = await res.json(); });
  assert.equal(res.status, 503);
  assert.deepEqual(body, { error: PAUSE });
  assert.equal(calls, 0);
  assert.equal(Number(budget.snapshot().spentUsd.toFixed(2)), 1.2);
  const ai = log.find((l) => l.startsWith('[AI] '));
  assert.equal(JSON.parse(ai.slice(5)).klass, 'budget');
  assert.doesNotMatch(log.join('\n'), /GEHEIM|isGood/);
});

it('AB-03 Warnzeile bei 80 %, einmal, ohne Inhalt', async () => {
  behaviour = 'ok';
  const { lines } = useBudget(2); // 80 % = 1,60 $
  await ask(); await ask();
  assert.equal(lines.length, 0, 'bei 60 % noch keine Warnung');
  await ask(); // 1,80 $
  await ask(); // 2,40 $
  assert.equal(lines.length, 1);
  assert.match(lines[0], /^\[AI-BUDGET\] /);
  const entry = JSON.parse(lines[0].slice('[AI-BUDGET] '.length));
  assert.deepEqual(Object.keys(entry).sort(), ['day', 'level', 'limit_usd', 'spent_usd']);
  assert.deepEqual(entry, { level: 'warn', day: '2026-12-01', spent_usd: 1.8, limit_usd: 2 });
});

it('AB-04 Tageswechsel nach UTC', async () => {
  behaviour = 'ok';
  const { budget, clock, lines } = useBudget(0.5, '2026-12-01T23:59:00Z');
  assert.equal((await ask()).status, 200);
  assert.equal((await ask()).status, 503);
  clock.now = new Date('2026-12-02T00:00:01Z');
  assert.equal((await ask()).status, 200);
  assert.equal(budget.snapshot().day, '2026-12-02');
  assert.equal(Number(budget.snapshot().spentUsd.toFixed(2)), 0.6);
  assert.equal(lines.length, 2, 'je Tag eine Warnung');
});

it('AB-05 Sync und Health laufen bei leerem Budget weiter', async () => {
  useBudget(0);
  calls = 0;
  assert.equal((await ask()).status, 503);
  assert.equal((await fetch(url('/api/health'))).status, 200);
  const first = await fetch(url('/api/state'));
  assert.equal(first.status, 200);
  const cookie = first.headers.get('set-cookie')?.split(';')[0];
  const headers = { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) };
  const saved = await fetch(url('/api/state'), { method: 'POST', headers, body: JSON.stringify({ state: { projectName: 'x', blocks: [] } }) });
  assert.equal(saved.status, 200);
  assert.equal((await (await fetch(url('/api/state'), { headers })).json()).state.projectName, 'x');
  assert.equal((await fetch(url('/api/state'), { method: 'DELETE', headers })).status, 200);
  assert.equal(calls, 0);
});

async function abortAfterStart() {
  const ctrl = new AbortController();
  calls = 0;
  const pending = fetch(url('/api/generate-cards'), {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ blockTitle: 'T', blockContent: 'x'.repeat(9000) }), signal: ctrl.signal,
  }).catch(() => {});
  for (let i = 0; i < 100 && calls === 0; i++) await sleep(10);
  await sleep(20);
  ctrl.abort();
  await pending;
  for (let i = 0; i < 100 && mod.__getActiveAiCallsForTesting() > 0; i++) await sleep(10);
}

it('AB-06 Abbrüche werden geschätzt, abgelehnte Aufrufe nicht', async () => {
  behaviour = 'hang-started';
  let { budget } = useBudget(3);
  await captureLog(abortAfterStart);
  // 40.000 Eingabe-Tokens aus message_start + 3.000 empfangene Zeichen ≈ 1.000 Ausgabe-Tokens
  assert.equal(Number(budget.snapshot().spentUsd.toFixed(4)), 0.135);
  assert.equal(budget.snapshot().reservedUsd, 0);

  behaviour = 'hang';
  ({ budget } = useBudget(3));
  await captureLog(abortAfterStart);
  // vor dem ersten Ereignis: Eingabe aus der Textlänge (mind. 9.000 Zeichen ≈ 3.000 Tokens)
  assert.ok(budget.snapshot().spentUsd >= 0.009, String(budget.snapshot().spentUsd));
  assert.ok(budget.snapshot().spentUsd < 0.05);

  behaviour = 'rejected';
  ({ budget } = useBudget(3));
  await captureLog(() => ask());
  assert.equal(budget.snapshot().spentUsd, 0);
  assert.equal(budget.snapshot().reservedUsd, 0);

  // PDF-Blöcke: grobe, nach oben begrenzte Schätzung
  const pdf = (n) => budgetMod.estimateInputTokens({ userContent: [{ type: 'document', source: { data: 'a'.repeat(n) } }] });
  assert.equal(pdf(500_000), 10_000);
  assert.equal(pdf(20_000_000), 200_000);
});

/** Budget, in das genau `n` gleichzeitige Karten-Bewertungen passen. */
async function budgetFor(n) {
  let estimate = 0;
  mod.__setAiBudgetForTesting({ reserve(usd) { estimate = usd; throw new budgetMod.AiBudgetError(); }, snapshot: () => ({}) });
  await captureLog(() => ask());
  assert.ok(estimate > 0);
  return { ...useBudget(estimate * (n + 0.5)), estimate };
}

it('AB-07 parallele Aufrufe überrennen das Budget nicht', async () => {
  const { budget, estimate } = await budgetFor(1);
  behaviour = 'wait'; calls = 0;
  const first = ask();
  for (let i = 0; i < 100 && calls === 0; i++) await sleep(10);
  assert.equal(budget.snapshot().reservedUsd, estimate);
  const [second, third] = await Promise.all([ask(), ask()]);
  assert.deepEqual([second.status, third.status], [429, 429]);
  assert.equal(calls, 1);
  releases.splice(0).forEach((release) => release());
  assert.equal((await first).status, 200);
  assert.equal(budget.snapshot().reservedUsd, 0);
  // Ein Aufruf, dessen Höchstpreis allein nicht mehr hineinpasst, startet gar nicht erst
  useBudget(estimate * 0.9); calls = 0;
  assert.equal((await ask()).status, 503); assert.equal(calls, 0);
});

it('AB-08 alle KI-Aufrufe laufen durch askLumo', () => {
  const src = readFileSync(new URL('../server/index.js', import.meta.url), 'utf8');
  assert.equal(src.match(/_client\.messages\./g).length, 1, 'ein weiterer direkter Aufruf umgeht das Budget');
  assert.match(src, /aiBudget\.reserve\(/);
  assert.match(src, /createAiBudget\(\{ limitUsd: limitFromEnv\(process\.env\.DAILY_AI_BUDGET_USD\) \}\)/);
});

it('AB-09 nur reserviert, nicht ausgegeben: „gerade viel los“ statt Tagespause', async () => {
  const { budget } = await budgetFor(2);
  behaviour = 'cheap'; calls = 0; // antwortet erst später und kostet viel weniger als reserviert
  const open = [ask(), ask()];
  for (let i = 0; i < 100 && calls < 2; i++) await sleep(10);
  let res, body;
  const log = await captureLog(async () => { res = await ask(); body = await res.json(); });
  assert.equal(res.status, 429); assert.equal(res.headers.get('retry-after'), '10');
  assert.deepEqual(body, { error: 'Gerade ist viel los. Versuch es in ein paar Sekunden noch einmal.', retryAfter: 10 });
  assert.equal(calls, 2, 'der dritte Aufruf ging nicht hinaus');
  assert.equal(JSON.parse(log.find((l) => l.startsWith('[AI] ')).slice(5)).klass, 'budget_busy');
  const { isCalmNotice, offersRetry } = await import('../src/utils/calmNotice.js'); // die App zeigt es ruhig und mit „Nochmal versuchen“
  assert.ok(isCalmNotice(body.error) && offersRetry(body.error));
  // Die beiden ersten sind fertig: Der neue Versuch geht durch
  releases.splice(0).forEach((release) => release()); await Promise.all(open);
  assert.equal(budget.snapshot().reservedUsd, 0);
  behaviour = 'ok'; assert.equal((await ask()).status, 200);
  // Jetzt ist wirklich alles ausgegeben: Tagespause
  assert.equal((await ask()).status, 503);
});

it('AB-10 das Tageslimit wird nie überschritten, solange kein Aufruf mehr kostet als geschätzt', () => {
  let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const seen = { AiBudgetError: 0, AiBudgetBusyError: 0 };
  for (let day = 0; day < 2000; day++) {
    const limitUsd = 0.5 + rnd() * 3; const budget = budgetMod.createAiBudget({ limitUsd, now: () => new Date('2026-12-01T10:00:00Z'), log() {} });
    const open = [];
    for (let i = 0; i < 40; i++) {
      if (open.length && rnd() < 0.5) { const [settle, estimate] = open.splice(Math.floor(rnd() * open.length), 1)[0]; settle(estimate * (rnd() < 0.3 ? 1 : rnd())); }
      else { const estimate = rnd() < 0.2 ? 0.57 : rnd() * 0.2; try { open.push([budget.reserve(estimate), estimate]); } catch (e) { seen[e.name] += 1; } }
      const { spentUsd, reservedUsd } = budget.snapshot();
      assert.ok(spentUsd + reservedUsd <= limitUsd + 1e-9, `Tag ${day}: ${spentUsd} + ${reservedUsd} von ${limitUsd}`);
    }
    for (const [settle, estimate] of open) settle(estimate);
    assert.ok(budget.snapshot().spentUsd <= limitUsd + 1e-9);
  }
  assert.ok(seen.AiBudgetError > 100 && seen.AiBudgetBusyError > 100, JSON.stringify(seen));
});

it('AB-11 ein neuer Versuch ist überall möglich', async () => {
  const src = readFileSync(new URL('../server/index.js', import.meta.url), 'utf8');
  assert.match(src, /if \(err\?\.name === 'AiBudgetBusyError'\) refund\(\);/); assert.match(src, /refund: analyzeRefund\(req\),/);
  const hook = readFileSync(new URL('../src/hooks/useBlockCards.js', import.meta.url), 'utf8');
  assert.ok(Number(/SHORT_RETRY_MAX_S = (\d+)/.exec(hook)[1]) >= Number(/BUDGET_BUSY_RETRY_S = (\d+)/.exec(src)[1]));
});
