#!/usr/bin/env node
/**
 * Teil E: Misst eine dreistufige Kartenbewertung (stimmt / teilweise / noch nicht ganz) – nur Experiment
 * ─────────────────────────────────────────────────────────────────────────────
 * Vergleicht zwei Bedingungen für /api/evaluate-card-answer:
 *   base     das aktuelle Prompt/Schema aus server/prompts.js (zwei Stufen: isGood)
 *   verdict  Prompt/Schema mit Feld „verdict“ aus dem Experiment-Zweig (wird per `git show <ref>:server/prompts.js` geladen)
 * Der Produktionscode wird nicht verändert. Aufruf direkt über das SDK wie in server/index.js (Modell, Prompt,
 * Schema, max_tokens 400, Nutzertext-Format); die Nachbearbeitung normalizeCardMisconception entfällt.
 * Kostet echtes Geld; ohne --yes nur Trockenlauf.
 *
 *   node scripts/verdict-eval.mjs                       Trockenlauf
 *   node scripts/verdict-eval.mjs --yes                 echter Lauf, Grenze 3,00 $
 *   node scripts/verdict-eval.mjs --yes --limit 1 --runs 1 --kontrolle 6 --out erg.json
 *
 * Reihenfolge (billig und wichtig zuerst, bei Erreichen der Grenze Abbruch bei 95 %):
 *   1 verdict × 48 neue Fälle × Lauf 1, 2 base × 48 neue Fälle × 1, 3 verdict × alte Fälle (18 erfundene Begriffe + Kontrolle) × 1,
 *   4 base × alte Fälle × 1, 5 verdict × 48 neue Fälle × Läufe 2..N (Konsistenz).
 */
import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadItems, confusion, accuracy, consistency, isGoodMismatch, unknownTermsRate, LEVELS, sum, costSonnet } from './verdict-lib.mjs';
import { summarize } from './fantasy-lib.mjs';

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(n); return i === -1 ? d : args[i + 1]; };
const LIMIT = Number(opt('--limit', '3.00'));
const RUNS = Number(opt('--runs', '3'));
const KONTROLLE = Number(opt('--kontrolle', '24'));
const REF = opt('--variant-ref', 'experiment/verdict-dreistufig');
const OUT = opt('--out', null);
const CONC = 3;
const MODEL = 'claude-sonnet-4-6'; // wie server/index.js (MODEL)

const { newItems, oldItems } = loadItems({ kontrolle: KONTROLLE });
const jobs = [];
const add = (cond, items, run) => items.forEach((it) => jobs.push({ cond, it, run }));
// --no-base: nur die Variante messen (z. B. --variant-ref main, um den gemergten Prompt zu prüfen; „base“ wäre dann dasselbe)
const NO_BASE = args.includes('--no-base');
add('verdict', newItems, 1); if (!NO_BASE) add('base', newItems, 1);
add('verdict', oldItems, 1); if (!NO_BASE) add('base', oldItems, 1);
for (let r = 2; r <= RUNS; r++) add('verdict', newItems, r);
const EST = 0.0085;
console.log(`Neue Fälle ${newItems.length} (36 teilweise, 12 noch nicht ganz), alte Fälle ${oldItems.length} (18 erfundene Begriffe, ${KONTROLLE} Kontrolle)`);
console.log(`${jobs.length} Aufrufe, grob ${(jobs.length * EST).toFixed(2)} $ (Grenze ${LIMIT.toFixed(2)} $), Variante aus ${REF}`);
if (!args.includes('--yes')) { console.log('Trockenlauf – nichts aufgerufen. Mit --yes ausführen.'); process.exit(0); }

await import('dotenv/config');
const apiKey = process.env.ANTHROPIC_API_KEY || '';
if (!apiKey) { console.log('Kein ANTHROPIC_API_KEY in .env: Abbruch.'); process.exit(2); }
console.log(`Schlüssel …${apiKey.slice(-4)} (nur die letzten 4 Zeichen)`);
const { default: Anthropic } = await import('@anthropic-ai/sdk');
const client = new Anthropic({ apiKey, maxRetries: 0 });

const base = await import('../server/prompts.js');
const tmp = mkdtempSync(join(tmpdir(), 'verdict-'));
const variantFile = join(tmp, 'prompts-variant.mjs');
writeFileSync(variantFile, execFileSync('git', ['show', `${REF}:server/prompts.js`], { encoding: 'utf8', maxBuffer: 10_000_000 }));
const variant = await import(pathToFileURL(variantFile).href);
if (!('verdict' in variant.evaluateCardAnswerSchema.properties)) { console.log('Variante enthält kein Feld verdict: Abbruch.'); process.exit(2); }
const P = { base: { system: base.EVALUATE_CARD_ANSWER_SYSTEM, schema: base.evaluateCardAnswerSchema }, verdict: { system: variant.EVALUATE_CARD_ANSWER_SYSTEM, schema: variant.evaluateCardAnswerSchema } };

const rows = [];
let cost = 0, stopped = false;
const save = () => { if (OUT) writeFileSync(OUT, JSON.stringify({ stand: new Date().toISOString(), modell: MODEL, variante: REF, kosten: +cost.toFixed(4), schluesselEnde: apiKey.slice(-4), rows }, null, 1)); };

async function runJob({ cond, it, run }) {
  if (cost >= LIMIT * 0.95) { stopped = true; return; }
  const t0 = Date.now();
  const user = `Konzept: ${it.concept}\nErklärung: ${it.concept} bedeutet: ${it.explanation}\nFrage: ${it.question}\nAntwort des Nutzers: ${it.userAnswer}`;
  const row = { cond, id: it.id, run };
  try {
    const msg = await client.messages.create({ model: MODEL, max_tokens: 400, system: P[cond].system, messages: [{ role: 'user', content: user }], output_config: { format: { type: 'json_schema', schema: P[cond].schema } } }, { timeout: 40000 });
    const text = (msg.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
    try { row.data = JSON.parse(text); } catch { row.fehler = 'Parse'; }
    row.stop = msg.stop_reason; row.inTok = msg.usage?.input_tokens; row.outTok = msg.usage?.output_tokens;
    cost += costSonnet(row.inTok || 0, row.outTok || 0);
  } catch (e) { row.fehler = e?.status ? `HTTP ${e.status}` : (e?.name || 'Fehler'); }
  row.ms = Date.now() - t0;
  rows.push(row);
  if (rows.length % 20 === 0) { console.log(`${rows.length}/${jobs.length} Aufrufe, ${cost.toFixed(3)} $`); save(); }
}
// Reihenfolge der Jobs bleibt, Parallelität begrenzt
let next = 0;
await Promise.all(Array.from({ length: CONC }, async () => { while (next < jobs.length && !stopped) { const j = jobs[next++]; await runJob(j); } }));
save();

// ───── Auswertung ────────────────────────────────────────────────────────────
const items = [...newItems, ...oldItems];
const of = (cond, ids) => rows.filter((r) => r.cond === cond && (!ids || ids.has(r.id)) && !r.fehler);
const newIds = new Set(newItems.map((i) => i.id));
console.log('\n=== Genauigkeit der Stufen (Bedingung verdict), Soll in Zeilen, Ist in Spalten ===');
for (const [name, kinds] of [['neue Fälle (teilweise + noch nicht ganz)', ['neu-teilweise', 'neu-noch-nicht-ganz']], ['Kontrolle (soll: stimmt)', ['kontrolle']]]) {
  const m = confusion('verdict', of('verdict'), items, kinds);
  console.log(name, JSON.stringify(m), JSON.stringify(accuracy(m)));
}
console.log('\n=== Bisherige Bewertung (base): isGood auf denselben neuen Fällen ===');
console.log(JSON.stringify(confusion('base', of('base'), items, ['neu-teilweise', 'neu-noch-nicht-ganz'])));
console.log('\n=== Konsistenz über Läufe (verdict, neue Fälle) ===');
console.log(JSON.stringify(consistency(of('verdict', newIds), RUNS)));
console.log('isGood/verdict widersprüchlich:', JSON.stringify(isGoodMismatch(of('verdict'))));
console.log('\n=== Erfundene Begriffe und Fehlalarme (alte Fälle) ===');
for (const cond of ['base', 'verdict']) console.log(cond, JSON.stringify(summarize(oldItems, of(cond).filter((r) => !newIds.has(r.id)))));
const newTerms = (c) => unknownTermsRate(of(c), newItems.map((i) => i.id));
console.log('unknownTerms gefüllt auf neuen Fällen (sollte 0 sein):', 'base', JSON.stringify(newTerms('base')), 'verdict', JSON.stringify(newTerms('verdict')));
console.log('\n=== Kosten und Zeit je Aufruf ===');
for (const cond of ['base', 'verdict']) { const rs = of(cond); console.log(cond, `n=${rs.length} inTok Ø${Math.round(sum(rs.map((r) => r.inTok)) / (rs.length || 1))} outTok Ø${Math.round(sum(rs.map((r) => r.outTok)) / (rs.length || 1))} ms Ø${Math.round(sum(rs.map((r) => r.ms)) / (rs.length || 1))} $ ${costSonnet(sum(rs.map((r) => r.inTok)), sum(rs.map((r) => r.outTok))).toFixed(3)}`); }
console.log('Fehler:', rows.filter((r) => r.fehler).length, '| Abbruch wegen Grenze:', stopped);
console.log(JSON.stringify({ kosten: +cost.toFixed(3), aufrufe: rows.length, grenze: LIMIT, schluesselEnde: apiKey.slice(-4) }));
save();
process.exit(0);
