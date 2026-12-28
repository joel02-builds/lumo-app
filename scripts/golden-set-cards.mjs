#!/usr/bin/env node
/**
 * Golden Set für /api/generate-cards (Teil A) – misst Kartenqualität, Länge und Geschwindigkeit
 * ─────────────────────────────────────────────────────────────────────────────
 * Kostet echtes Geld; ohne --yes nur Trockenlauf. Ruft die KI DIREKT über das SDK auf, genau wie
 * server/index.js es tut (gleiches Modell, gleicher Systemprompt aus server/prompts.js, gleiches Schema,
 * max_tokens 2500, Streaming), damit Zeit bis zum ersten Zeichen und Abschneiden gemessen werden können.
 * Der Produktionscode bleibt unverändert; die Schema-Variante V1 existiert nur in diesem Skript.
 *
 *   node scripts/golden-set-cards.mjs                       Trockenlauf (Anzahl, Kostenschätzung)
 *   node scripts/golden-set-cards.mjs --yes                 echter Lauf, Grenze 3,00 $
 *   node scripts/golden-set-cards.mjs --yes --limit 1 --only M01,M02 --moods standard --no-variant --out erg.json
 *
 * Ablauf: (1) Matrix: 12 Materialien × 3 Stimmungen mit dem aktuellen Schema (V0), jede Antwort wird
 * automatisch geprüft und von einer zweiten, günstigen KI auf Aussagen außerhalb des Materials geprüft.
 * (2) Experiment: dieselben Materialien (Stimmung „Standard“) mit dem schlankeren Schema V1 (8 statt 16
 * optionale Felder). Harte Kostengrenze: Abbruch bei 95 % der Grenze. Schlüssel: nur die letzten 4 Zeichen werden gezeigt.
 */
import { writeFileSync } from 'node:fs';
import { SET, materials, wordCount, VARIANTS, countOptional, checkCards, pct, mean, costOf, PRICES, cardsForJudge, JUDGE_SYSTEM, judgeSchema, CARDS_MAX_TOKENS, MAX_BLOCK_CHARS } from './golden-set-cards-lib.mjs';
import { pathToFileURL } from 'node:url';
import { resolve as resolvePath } from 'node:path';
import { enforceCardRules } from '../server/cardRules.js';
import { cardsUserContent } from '../server/cardSources.js';

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(n); return i === -1 ? d : args[i + 1]; };
const LIMIT = Number(opt('--limit', '3.00'));
const OUT = opt('--out', null);
const ONLY = opt('--only', null)?.split(',');
const MOODS = opt('--moods', null)?.split(',');
const JUDGE_MODEL = opt('--judge-model', 'claude-haiku-4-5');
// Vergleichsmessungen (Karten-Regeln): --prompts <Datei> nimmt einen anderen Systemprompt (z. B. den alten aus git show),
// --runs N wiederholt jede Zelle, --no-judge spart die zweite KI, --enforce wendet server/cardRules.js auf die Antwort an
// und prüft danach (misst, was der Nutzer nach der Erzwingung bekommt; die Rohwerte stehen in rohVerstoesse).
const PROMPTS_FILE = opt('--prompts', null);
const RUNS = Number(opt('--runs', '1'));
const NO_JUDGE = args.includes('--no-judge');
const ENFORCE = args.includes('--enforce');
const { getCardSystem } = await import(PROMPTS_FILE ? pathToFileURL(resolvePath(PROMPTS_FILE)).href : '../server/prompts.js');
const MODEL = 'claude-sonnet-4-6'; // wie server/index.js (MODEL); beide zusammen ändern
const CARDS_TIMEOUT_MS = 90000;
const PAUSE_MS = 1000;

const mats = materials().filter((m) => !ONLY || ONLY.includes(m.id));
const moods = SET.moods.filter((m) => !MOODS || MOODS.includes(m.id));
const nMatrix = mats.length * moods.length * RUNS;
const nVariant = args.includes('--no-variant') ? 0 : mats.length;
const EST_CALL = 0.05, EST_JUDGE = 0.008;
console.log(`Materialien ${mats.length}, Stimmungen ${moods.length}: Matrix ${nMatrix} Aufrufe + ${nMatrix} Prüfungen, Experiment ${nVariant} Aufrufe`);
console.log(`Schätzung ca. ${((nMatrix + nVariant) * EST_CALL + nMatrix * EST_JUDGE).toFixed(2)} $ (Grenze ${LIMIT.toFixed(2)} $)`);
console.log(`Optionale Felder: V0 ${countOptional(VARIANTS.V0())}, V1 ${countOptional(VARIANTS.V1())}`);
console.log('Material: ' + mats.map((m) => `${m.id}=${wordCount(m.content)}W/${m.content.length}Z`).join(' '));
for (const m of mats) if (m.content.length > MAX_BLOCK_CHARS) console.log(`Warnung: ${m.id} ist länger als das Routenlimit (${MAX_BLOCK_CHARS} Zeichen) und würde mit 400 abgelehnt`);
if (!args.includes('--yes')) { console.log('Trockenlauf – nichts aufgerufen. Mit --yes ausführen.'); process.exit(0); }

await import('dotenv/config');
const apiKey = process.env.ANTHROPIC_API_KEY || '';
if (!apiKey) { console.log('Kein ANTHROPIC_API_KEY in .env: Abbruch.'); process.exit(2); }
console.log(`Schlüssel …${apiKey.slice(-4)} (nur die letzten 4 Zeichen)`);
const { default: Anthropic } = await import('@anthropic-ai/sdk');
const client = new Anthropic({ apiKey, maxRetries: 0 });

const tally = { cost: 0, calls: 0, judgeCalls: 0 };
const results = []; // { phase, material, mood, variant, ... }
let judgeModel = JUDGE_MODEL;
let judgePrice = JUDGE_MODEL.includes('haiku') ? PRICES.haiku : PRICES.sonnet;
const overLimit = () => tally.cost >= LIMIT * 0.95;

async function call({ model, system, user, schema, maxTokens, timeoutMs = CARDS_TIMEOUT_MS }) {
  const t0 = Date.now();
  let first = null;
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const stream = client.messages.stream({
      model, max_tokens: maxTokens, system,
      messages: [{ role: 'user', content: user }],
      output_config: { format: { type: 'json_schema', schema } },
    }, { signal: ac.signal, timeout: timeoutMs });
    stream.on('streamEvent', (ev) => { if (first === null && ev?.type === 'content_block_delta') first = Date.now() - t0; });
    const msg = await stream.finalMessage();
    const text = (msg.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
    let data = null, parseError = null;
    try { data = JSON.parse(text); } catch (e) { parseError = 'Parse'; }
    return { stopReason: msg.stop_reason, usage: msg.usage, ms: Date.now() - t0, ttft: first, data, parseError, chars: text.length };
  } catch (e) {
    return { error: e?.status ? `HTTP ${e.status}` : (e?.name || 'Fehler'), status: e?.status ?? null, ms: Date.now() - t0, ttft: first };
  } finally { clearTimeout(timer); }
}

async function judge(mat, data) {
  const run = async () => call({ model: judgeModel, system: JUDGE_SYSTEM, user: `<material>\n${mat.content}\n</material>\n\n<karten>\n${cardsForJudge(data)}\n</karten>`, schema: judgeSchema, maxTokens: 600, timeoutMs: 40000 });
  let r = await run();
  if (r.error && judgeModel !== MODEL && [400, 404].includes(r.status)) {
    console.log(`  Prüf-Modell ${judgeModel} nicht nutzbar (${r.error}) → ${MODEL}`);
    judgeModel = MODEL; judgePrice = PRICES.sonnet; r = await run();
  }
  if (r.usage) { tally.cost += costOf(r.usage, judgePrice); tally.judgeCalls++; }
  return r.data && Array.isArray(r.data.unsupported) ? r.data.unsupported : null;
}

const save = () => { if (OUT) writeFileSync(OUT, JSON.stringify({ stand: new Date().toISOString(), modell: MODEL, pruefModell: judgeModel, kosten: +tally.cost.toFixed(4), aufrufe: tally.calls, pruefAufrufe: tally.judgeCalls, schluesselEnde: apiKey.slice(-4), results }, null, 1)); };

async function runOne({ phase, mat, mood, variant, withJudge }) {
  if (overLimit()) { results.push({ phase, material: mat.id, mood: mood.id, variant, uebersprungen: 'Kostengrenze' }); return; }
  const schema = VARIANTS[variant]();
  const system = getCardSystem(mat.goalType, mood.mood, null);
  const user = cardsUserContent({ blockTitle: mat.title, difficulty: mat.difficulty, blockContent: mat.content });
  const r = await call({ model: MODEL, system, user, schema, maxTokens: CARDS_MAX_TOKENS });
  tally.calls++;
  if (r.usage) tally.cost += costOf(r.usage);
  const row = { phase, material: mat.id, woerter: wordCount(mat.content), mood: mood.id, variant, nr: tally.calls, ms: r.ms, ttft: r.ttft, stopReason: r.stopReason ?? null, inTok: r.usage?.input_tokens ?? null, outTok: r.usage?.output_tokens ?? null, fehler: r.error ?? null };
  if (!r.error) {
    const roh = checkCards({ res: r, mood, schema });
    let c = roh;
    if (ENFORCE && r.data) {
      const e = enforceCardRules(r.data, mood.mood);
      c = checkCards({ res: { ...r, data: e.data }, mood, schema });
      row.erzwungen = { abgeschnitten: e.cut, geleert: e.cleared };
      row.rohVerstoesse = roh.verstoesse;
      row.rohKarten = roh.info.karten;
    }
    Object.assign(row, { verstoesse: c.verstoesse, ...c.info, gueltig: c.gueltig });
    if (withJudge && r.data) { const u = await judge(mat, r.data); row.ausserhalb = u; }
  }
  results.push(row);
  console.log(`${String(row.nr).padStart(2)} ${phase.padEnd(6)} ${mat.id} ${mood.id.padEnd(9)} ${variant} ${r.error ? r.error.padEnd(9) : (r.stopReason || '').padEnd(9)} ${String(row.karten ?? '-').padStart(2)}K ${String(row.outTok ?? '-').padStart(5)}T ttft ${String(r.ttft ?? '-').padStart(6)} ms ${String(r.ms).padStart(6)}  außerhalb ${row.ausserhalb ? row.ausserhalb.length : '-'}  ${(row.verstoesse || []).join(' | ').slice(0, 80)}  [${tally.cost.toFixed(3)} $]`);
  save();
  await new Promise((x) => setTimeout(x, PAUSE_MS));
}

for (let run = 0; run < RUNS; run++) for (const mat of mats) for (const mood of moods) await runOne({ phase: 'Matrix', mat, mood, variant: 'V0', withJudge: !NO_JUDGE });
if (nVariant) {
  const standard = SET.moods.find((m) => m.id === 'standard');
  for (const mat of mats) await runOne({ phase: 'Exp', mat, mood: standard, variant: 'V1', withJudge: false });
}

// ───── Auswertung ────────────────────────────────────────────────────────────
const ok = (rs) => rs.filter((r) => !r.fehler && !r.uebersprungen);
const fmt = (x, d = 0) => (x === null || x === undefined ? '–' : Number(x).toFixed(d));
const summary = { kosten: +tally.cost.toFixed(3), aufrufe: tally.calls, pruefAufrufe: tally.judgeCalls, grenze: LIMIT, pruefModell: judgeModel, schluesselEnde: apiKey.slice(-4) };
console.log('\n=== Matrix (V0) nach Stimmung ===');
for (const m of moods) {
  const rs = ok(results.filter((r) => r.phase === 'Matrix' && r.mood === m.id));
  console.log(`${m.label.padEnd(18)} n=${rs.length} Karten ${fmt(mean(rs.map((r) => r.karten)), 1)} outTok Ø${fmt(mean(rs.map((r) => r.outTok)))} max ${fmt(Math.max(0, ...rs.map((r) => r.outTok || 0)))} | abgeschnitten ${rs.filter((r) => r.stopReason === 'max_tokens').length} | Verstöße ${rs.filter((r) => r.verstoesse?.length).length} | ttft p50 ${fmt(pct(rs.map((r) => r.ttft), 50))} ms | ms p50 ${fmt(pct(rs.map((r) => r.ms), 50))} p95 ${fmt(pct(rs.map((r) => r.ms), 95))}`);
}
const vA = ok(results.filter((r) => r.phase === 'Matrix' && r.mood === 'standard'));
const vB = ok(results.filter((r) => r.phase === 'Exp'));
if (vB.length) {
  console.log('\n=== Experiment (Stimmung Standard): V0 vs. V1 ===');
  for (const [n, rs] of [['V0 (17 optional)', vA], ['V1 (11 optional)', vB]]) console.log(`${n.padEnd(17)} n=${rs.length} outTok Ø${fmt(mean(rs.map((r) => r.outTok)))} ttft p50 ${fmt(pct(rs.map((r) => r.ttft), 50))} ms ms p50 ${fmt(pct(rs.map((r) => r.ms), 50))} ms | abgeschnitten ${rs.filter((r) => r.stopReason === 'max_tokens').length} | Verstöße ${rs.filter((r) => r.verstoesse?.length).length}`);
}
console.log('\n' + JSON.stringify(summary));
save();
process.exit(0);
