#!/usr/bin/env node
/**
 * Misst die Lernkarten nach der Änderung „nur Stoff aus dem Material, echte Musterantwort, fehlerfreies Deutsch“ (Dez 2026).
 * Kostet echtes Geld; ohne --yes nur Trockenlauf. Ruft die KI DIREKT auf, mit demselben Prompt, Schema und Nutzertext wie
 * /api/generate-cards und /api/evaluate-card-answer (tests/card-content.test.js vergleicht das mit der Route). „alt“ sind Prompt und
 * Schema aus einem früheren Commit. Zählt nicht auf das Tagesbudget des Servers. Texte: card-content-texts.mjs.
 *
 *   node scripts/card-content-eval.mjs --old-prompts <Datei>                                          Trockenlauf
 *   node scripts/card-content-eval.mjs --old-prompts <Datei> --yes --key-tail <4 Zeichen> --out erg.json
 *
 * Die Kriterien I1 bis I6 stehen im Protokoll unter docs/, festgelegt vor dem ersten Aufruf. Hier werden nur I1 (rohe Antwort, vor der
 * Prüfung auf dem Server) und I5 gerechnet; I2 bis I4 und I6 beurteilt jemand anderes.
 * Kostendeckel: Vor jedem Aufruf muss auch der teuerste Ausgang unter --limit bleiben. Jeder API-Fehler bricht sofort ab.
 * Eine unlesbare Antwort gilt als misslungener Lauf (`failed`, mit Rohtext) und wird nicht wiederholt.
 *   --resume <Ergebnisdatei>   nur die Aufrufe, die noch nie gestartet wurden; die Kosten von vorher zählen zum Deckel
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as now from '../server/prompts.js';
import { enforceCardRules } from '../server/cardRules.js';
import { keepToMaterial, mentionsTopic } from '../server/materialGuard.js';
import { ANSWERS, BLOCKS } from './card-content-texts.mjs';

export const MODEL = 'claude-sonnet-4-6'; // wie server/index.js (MODEL)
export const CARDS_MAX_TOKENS = 2500; // wie die Route
export const GRADE_MAX_TOKENS = 400;
const PRICE = { input: 3, output: 15 }; // $ je Million Tokens
export const SETTING = { goalType: 'exam', mood: 'okay', learningStyle: null };
/** alt und neu abwechselnd, damit eine langsame Minute nicht nur eine Seite trifft */
export const PLAN = [
  ...['alt', 'neu', 'neu', 'alt', 'neu', 'neu', 'alt', 'neu'].map((variant) => ({ kind: 'karten', block: 'gedaechtnis', variant })),
  ...['geschichte', 'geschichte', 'biologie', 'biologie'].map((block) => ({ kind: 'karten', block, variant: 'neu' })),
  ...ANSWERS.map((_, i) => ({ kind: 'bewertung', i })),
];
const EST_OUTPUT = { karten: 1300, bewertung: 90 };

const usd = (input, output) => (input * PRICE.input + output * PRICE.output) / 1e6;
export const cardsContent = ({ title, difficulty, content }) => `Block: ${title}\nSchwierigkeit: ${difficulty}\nInhalt: ${content}`;
export const gradeContent = (a) => `Konzept: ${a.concept}\nErklärung: ${a.concept} bedeutet: ${a.explanation}\nFrage: ${a.question}\nMusterantwort: ${a.model_answer}\nAntwort des Nutzers: ${a.answer}`;

export function requestFor(step, old) {
  if (step.kind === 'bewertung') return { system: now.EVALUATE_CARD_ANSWER_SYSTEM, content: gradeContent(ANSWERS[step.i]), schema: now.evaluateCardAnswerSchema, maxTokens: GRADE_MAX_TOKENS };
  const p = step.variant === 'alt' ? old : now;
  return { system: p.getCardSystem(SETTING.goalType, SETTING.mood, SETTING.learningStyle), content: cardsContent(BLOCKS[step.block]), schema: p.cardSchema, maxTokens: CARDS_MAX_TOKENS };
}
/** Vorsichtig geschätzt (3 Zeichen je Token, wie server/aiBudget.js) */
const inputTokens = (r) => Math.ceil((r.system.length + JSON.stringify(r.schema).length + r.content.length + 200) / 3);

/** Alle Texte einer Antwort, die ADHS oder Neurodivergenz erwähnen */
export function topicHits(data) {
  const hits = []; const walk = (v) => { if (typeof v === 'string') { if (mentionsTopic(v)) hits.push(v); } else if (v && typeof v === 'object') Object.values(v).forEach(walk); };
  walk(data); return hits;
}

const mean = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : null);
export function judge(results) {
  const cards = results.filter((r) => r.kind === 'karten'); const fresh = cards.filter((r) => r.variant === 'neu');
  const memory = (variant, field) => mean(cards.filter((r) => r.block === 'gedaechtnis' && r.variant === variant).map((r) => r[field]));
  const growth = (field) => { const [a, b] = [memory('alt', field), memory('neu', field)]; return a && b ? Math.round((b / a - 1) * 1000) / 10 : null; };
  const [ms, tokens] = [growth('ms'), growth('output')];
  return { I1: fresh.length ? fresh.every((r) => r.topic.length === 0) : null, I5: ms === null ? null : ms <= 25 && tokens <= 25, dauerProzent: ms, tokensProzent: tokens,
    mittel: { altMs: memory('alt', 'ms'), neuMs: memory('neu', 'ms'), altTokens: memory('alt', 'output'), neuTokens: memory('neu', 'output') } };
}

export async function run(client, old, { limit = 0.55, onResult, before = {} } = {}) {
  const results = [...(before.results ?? [])]; const failed = [...(before.failed ?? [])]; let cost = before.cost ?? 0;
  for (const step of PLAN.slice(results.length + failed.length)) {
    const r = requestFor(step, old); const name = step.kind === 'karten' ? `${step.block} ${step.variant}` : `Bewertung ${step.i + 1}`;
    if (cost + usd(inputTokens(r), r.maxTokens) > limit) return { results, failed, cost, aborted: `Kostengrenze vor ${name}` };
    const startedAt = Date.now(); let msg;
    try {
      msg = await client.messages.stream({ model: MODEL, max_tokens: r.maxTokens, system: r.system, messages: [{ role: 'user', content: r.content }], output_config: { format: { type: 'json_schema', schema: r.schema } } }).finalMessage();
    } catch (err) {
      const { classifyAiError } = await import('../server/aiErrors.js');
      return { results, failed, cost, aborted: `Fehlerklasse ${classifyAiError(err)}${err?.status ? ` (HTTP ${err.status})` : ''} bei ${name}` };
    }
    const ms = Date.now() - startedAt; const { input_tokens: input = 0, output_tokens: output = 0 } = msg.usage || {}; const callCost = usd(input, output); cost += callCost;
    const text = msg.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
    let raw = null; try { raw = JSON.parse(text); } catch { /* unten als misslungener Lauf */ }
    if (msg.stop_reason !== 'end_turn' || !raw) { failed.push({ ...step, ms, input, output, cost: callCost, stop: msg.stop_reason, text }); onResult?.({ results, failed, cost, aborted: null }); continue; }
    const block = step.kind === 'karten' ? BLOCKS[step.block] : null;
    const checked = block ? keepToMaterial(raw, [block.title, block.content]) : { data: raw, log: null };
    results.push({ ...step, ms, input, output, cost: callCost, topic: topicHits(raw), guard: checked.log, raw, data: block ? enforceCardRules(checked.data, SETTING.mood).data : raw });
    onResult?.({ results, failed, cost, aborted: null });
  }
  return { results, failed, cost, aborted: null };
}

async function main() {
  const args = process.argv.slice(2);
  const opt = (name) => { const i = args.indexOf(name); return i === -1 ? null : args[i + 1]; };
  if (!opt('--old-prompts')) { console.log('--old-prompts <Datei> fehlt (früherer Stand von server/prompts.js).'); process.exitCode = 2; return; }
  const old = await import(pathToFileURL(resolve(opt('--old-prompts'))).href);
  if (old.CARD_SYSTEM === now.CARD_SYSTEM) { console.log('Alter und neuer Prompt sind gleich: Abbruch.'); process.exitCode = 2; return; }
  const limit = Number(opt('--limit') ?? 0.55);
  const before = opt('--resume') ? JSON.parse(readFileSync(opt('--resume'), 'utf8')) : {}; const done = (before.results?.length ?? 0) + (before.failed?.length ?? 0);
  await import('dotenv/config');
  const apiKey = process.env.ANTHROPIC_API_KEY || '';
  const expected = PLAN.slice(done).reduce((n, step) => n + usd(inputTokens(requestFor(step, old)), EST_OUTPUT[step.kind]), 0);
  const count = (test) => PLAN.filter(test).length;
  console.log(`Aufrufe: ${PLAN.length} (${MODEL}): Karten Gedächtnis alt ${count((s) => s.variant === 'alt')}, neu ${count((s) => s.variant === 'neu' && s.block === 'gedaechtnis')}, Geschichte neu ${count((s) => s.block === 'geschichte')}, Biologie neu ${count((s) => s.block === 'biologie')}, Bewertungen ${count((s) => s.kind === 'bewertung')}`);
  if (done) console.log(`Davon schon gelaufen: ${done} (${before.cost.toFixed(4)} $), es fehlen ${PLAN.length - done}`);
  console.log(`Kosten: erwartet höchstens etwa ${(expected + (before.cost ?? 0)).toFixed(2)} $, Obergrenze ${limit.toFixed(2)} $`);
  console.log(`Schlüssel: ${apiKey ? '…' + apiKey.slice(-4) : 'keiner in .env'}`);
  if (!args.includes('--yes')) { console.log('Trockenlauf – nichts aufgerufen.'); return; }
  if (!apiKey || !opt('--key-tail') || !apiKey.endsWith(opt('--key-tail'))) { console.log('Der Schlüssel passt nicht zu --key-tail: Abbruch.'); process.exitCode = 2; return; }
  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  const save = (o) => { if (opt('--out')) writeFileSync(opt('--out'), JSON.stringify({ stand: new Date().toISOString(), modell: MODEL, ...o, gerechnet: judge(o.results) }, null, 1)); };
  const out = await run(new Anthropic({ apiKey, maxRetries: 0, baseURL: 'https://api.anthropic.com', timeout: 90_000 }), old, { limit, onResult: save, before });
  save(out);
  for (const r of out.results) console.log(`${r.kind === 'karten' ? `${r.block} ${r.variant}: ${r.data.cards.length} Karten` : `Bewertung ${r.i + 1}: ${r.data.verdict}`}, ${Math.round(r.ms / 100) / 10} s, ${r.input}/${r.output} Tokens, ${r.cost.toFixed(4)} $${r.topic.length ? `, ADHS erwähnt: ${r.topic.length}` : ''}`);
  console.log(`Gerechnet: ${JSON.stringify(judge(out.results))}`);
  for (const r of out.failed) console.log(`Misslungen: ${r.block ?? 'Bewertung'} ${r.variant ?? r.i + 1}, ${r.stop}, ${r.output} Tokens, ${r.text?.length ?? 'unbekannt viele'} Zeichen`);
  console.log(`Aufrufe ${out.results.length + out.failed.length}, davon misslungen ${out.failed.length}, Kosten ${out.cost.toFixed(4)} $${out.aborted ? ` (abgebrochen: ${out.aborted})` : ''}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
