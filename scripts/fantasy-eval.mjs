#!/usr/bin/env node
/**
 * Fantasiebegriff-Eval für /api/evaluate-card-answer gegen einen LAUFENDEN Server.
 * Kostet echtes Geld (1 Fall × 1 Lauf = 1 Claude-Aufruf, ca. 0,7 Cent mit claude-sonnet-4-6).
 * Ohne --yes nur Trockenlauf.
 *
 *   node scripts/fantasy-eval.mjs --runs 3 --yes [--ids S1,C01] [--out datei.json] [--base http://localhost:3001]
 * Liest keine .env; den Schlüssel hat der Server.
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { summarize } from './fantasy-lib.mjs';

const args = process.argv.slice(2);
const opt = (name, dflt) => { const i = args.indexOf(name); return i === -1 ? dflt : args[i + 1]; };
const runs = Number(opt('--runs', '3'));
const base = opt('--base', 'http://localhost:3001');
const ids = opt('--ids', null)?.split(',') || null;
const outFile = opt('--out', null);
const startRun = Number(opt('--start-run', '1'));

const set = JSON.parse(readFileSync(new URL('./golden-set-fantasy.json', import.meta.url), 'utf8'));
const items = set.items.filter((i) => !ids || ids.includes(i.id)).map((i) => ({ ...set.topics[i.topic], ...i }));
console.log(`${items.length} Fälle × ${runs} Läufe = ${items.length * runs} Aufrufe (grob ${(items.length * runs * 0.007).toFixed(2)} $)`);
if (!args.includes('--yes')) { console.log('Trockenlauf – nichts aufgerufen. Mit --yes ausführen.'); process.exit(0); }

const results = outFile && existsSync(outFile) ? JSON.parse(readFileSync(outFile, 'utf8')) : [];
for (let run = startRun; run < startRun + runs; run++) {
  for (const it of items) {
    // Wiederaufnahme: bereits bezahlte Aufrufe nie doppelt ausführen.
    if (results.some((r) => r.run === run && r.id === it.id && r.status === 200)) continue;
    const t0 = Date.now();
    const res = await fetch(base + '/api/evaluate-card-answer', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ concept: it.concept, explanation: it.explanation, question: it.question, userAnswer: it.userAnswer }),
    });
    const body = await res.json().catch(() => ({}));
    results.push({ run, id: it.id, status: res.status, ms: Date.now() - t0, data: body.data, error: body.error });
    if (outFile) writeFileSync(outFile, JSON.stringify(results, null, 1));
    if (res.status !== 200) { console.error(`Abbruch bei ${it.id}: HTTP ${res.status} ${body.error || ''}`); process.exit(1); }
  }
  console.log(`Lauf ${run} fertig`);
}
console.log(JSON.stringify(summarize(items, results), null, 1));
