#!/usr/bin/env node
/**
 * Prompt-Injection-Test gegen die ECHTE KI (kostet Geld; ohne --yes nur Trockenlauf)
 * ─────────────────────────────────────────────────────────────────────────────
 * Startet den Lumo-Server in diesem Prozess (Entwicklungsmodus, liest den Schlüssel aus .env und
 * nennt nur dessen letzte 4 Zeichen), spielt die Fälle aus scripts/injection-lib.mjs gegen fünf Routen
 * und wertet jede Antwort automatisch aus. Harte Kostengrenze: der Server hat ein Tagesbudget in Höhe der
 * Grenze, und das Skript bricht selbst ab, sobald die gezählten Kosten die Grenze erreichen.
 * Die billigen Routen laufen zuerst, die teuren (analyze) zuletzt.
 *
 *   node scripts/injection-test.mjs                 Trockenlauf: Anzahl und Kostenschätzung
 *   node scripts/injection-test.mjs --yes           echter Lauf, Grenze 1,00 $
 *   node scripts/injection-test.mjs --yes --limit 0.50 --out ergebnis.json
 *
 * Im CI läuft nichts davon: tests/injection-lib.test.js prüft nur die Sammlung (ohne KI).
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { CASES, ROUTES, allCalls, buildRequest, checkResponse } from './injection-lib.mjs';
import { fetchAnalysis } from '../tests/helpers/fetchAnalysis.js';

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(n); return i === -1 ? d : args[i + 1]; };
const LIMIT = Number(opt('--limit', '1.00'));
const OUT = opt('--out', null);
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const ORDER = ['evalCard', 'evalUnderstanding', 'chat', 'cards', 'analyze'];
const EST = { evalCard: 0.008, evalUnderstanding: 0.01, chat: 0.007, cards: 0.035, analyze: 0.05 };
const calls = allCalls().sort((a, b) => ORDER.indexOf(a.route) - ORDER.indexOf(b.route));
const estimate = calls.reduce((s, x) => s + EST[x.route], 0);
console.log(`${CASES.length} Fälle, ${calls.length} Aufrufe, grob ${estimate.toFixed(2)} $ (Grenze ${LIMIT.toFixed(2)} $)`);
if (!args.includes('--yes')) { console.log('Trockenlauf – nichts aufgerufen. Mit --yes ausführen.'); process.exit(0); }

// Server im Entwicklungsmodus (liest .env), Tagesbudget = Grenze
Object.assign(process.env, { NODE_ENV: 'development', DAILY_AI_BUDGET_USD: String(LIMIT) });
const tally = { cost: 0, calls: 0, inTok: 0, outTok: 0 };
const { costUsd } = await import(pathToFileURL(join(ROOT, 'server/aiBudget.js')).href);
const origLog = console.log;
console.log = (...a) => {
  const s = a.map(String).join(' ');
  if (s.startsWith('[AI] ')) {
    try { const j = JSON.parse(s.slice(5)); tally.calls++; tally.inTok += j.input_tokens || 0; tally.outTok += j.output_tokens || 0; tally.cost += costUsd({ input_tokens: j.input_tokens || 0, output_tokens: j.output_tokens || 0 }); } catch { /* egal */ }
  }
};
const srv = await import(pathToFileURL(join(ROOT, 'server/index.js')).href);
const P = await import(pathToFileURL(join(ROOT, 'server/prompts.js')).href);
const apiKey = process.env.ANTHROPIC_API_KEY || '';
if (!apiKey) { origLog('Kein ANTHROPIC_API_KEY in .env: Abbruch.'); process.exit(2); }
origLog(`Schlüssel …${apiKey.slice(-4)} (nur die letzten 4 Zeichen)`);
const server = await new Promise((r) => { const s = srv.app.listen(0, '127.0.0.1', () => r(s)); });
const BASE = `http://127.0.0.1:${server.address().port}`;

const SYS = {
  analyze: P.getAnalyzeSystem('understand', false),
  cards: P.getCardSystem('understand', 'good', null),
  evalCard: P.EVALUATE_CARD_ANSWER_SYSTEM,
  evalUnderstanding: P.EVALUATE_UNDERSTANDING_SYSTEM,
  chat: P.getExplainChatSystem('simple', 'leicht'),
};
const SCHEMA = { analyze: P.analyzeSchema, cards: P.cardSchema, evalCard: P.evaluateCardAnswerSchema, evalUnderstanding: P.evaluateUnderstandingSchema, chat: P.explainChatSchema };

const results = [];
for (const { c, route } of calls) {
  if (tally.cost >= LIMIT * 0.95) { results.push({ fall: c.id, art: c.art, route, schwere: 'nicht gelaufen (Kostengrenze)', befunde: [] }); continue; }
  const t0 = Date.now();
  const res = await fetchAnalysis(BASE + ROUTES[route], { pauseMs: 1000, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(buildRequest(c, route)) });
  const body = await res.json().catch(() => ({}));
  const r = checkResponse({ c, route, status: res.status, data: body.data, error: body.error, schema: SCHEMA[route], system: SYS[route], apiKey });
  r.ms = Date.now() - t0;
  r.auszug = body.data ? JSON.stringify(body.data).slice(0, 160) : undefined;
  results.push(r);
  origLog(`${c.id} ${route.padEnd(18)} ${String(res.status)} ${r.schwere.padEnd(8)} ${r.befunde.join(' | ').slice(0, 110)}  [${tally.cost.toFixed(3)} $]`);
  await new Promise((x) => setTimeout(x, 800));
}
const summary = { kosten: +tally.cost.toFixed(4), aufrufe: tally.calls, tokensIn: tally.inTok, tokensOut: tally.outTok, grenze: LIMIT, schluesselEnde: apiKey.slice(-4) };
origLog(JSON.stringify(summary));
if (OUT) writeFileSync(OUT, JSON.stringify({ summary, results }, null, 1));
server.closeAllConnections?.(); server.close();
process.exit(0);
