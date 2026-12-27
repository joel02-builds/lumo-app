#!/usr/bin/env node
/**
 * Misst die Lernkarten nach der Änderung „Fragen nach dem Text“ (Dez 2026): Analyse, Karten mit vollem Text, Karten mit der Kurzfassung aus
 * der Analyse (so läuft es in der App) und die Bewertung am Blockende. Kostet echtes Geld; ohne --yes nur Trockenlauf.
 * Ruft die KI DIREKT auf, mit demselben Prompt, Schema und Nutzertext wie die Routen und derselben Nachbearbeitung (tests/card-content.test.js,
 * KI-09, vergleicht beides). Zählt nicht auf das Tagesbudget des Servers. Texte: card-content-texts.mjs.
 *
 *   node scripts/card-content-eval.mjs                                                Trockenlauf
 *   node scripts/card-content-eval.mjs --yes --key-tail <4 Zeichen> --out erg.json
 *   --resume <Ergebnisdatei>   nur die Aufrufe, die noch nie gestartet wurden; die Kosten von vorher zählen zum Deckel
 *
 * Die Kriterien M1 bis M6 stehen im Protokoll unter docs/, festgelegt vor dem ersten Aufruf. Hier wird nur gezählt (Karten, Tokens, Ersatzfragen).
 * Kostendeckel: Vor jedem Aufruf muss auch der teuerste Ausgang unter --limit bleiben. Jeder API-Fehler bricht sofort ab.
 * Jeder gestartete Aufruf zählt und wird nie wiederholt, auch nicht bei einer unlesbaren Antwort (die App fragt dann einmal neu an). Der Rohtext
 * steht immer in der Ergebnisdatei. Misslingt eine Analyse, sind die Kartenläufe mit ihrer Kurzfassung nicht messbar und laufen nicht.
 * Die Messung vom 27.12. (docs/MESSUNG-2026-12-27.md, Vergleich mit main) lief mit der Fassung aus Commit 824890b.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import * as prompts from '../server/prompts.js';
import { enforceCardRules } from '../server/cardRules.js';
import { applySources, cardsUserContent } from '../server/cardSources.js';
import { keepToMaterial } from '../server/materialGuard.js';
import { dropPlaceholderBlocks, normalizeMisconceptions } from '../server/materialUtils.js';
import { checkCards } from '../src/utils/aiResponse.js';
import { BLOCKS, EXPLANATIONS } from './card-content-texts.mjs';

export const MODEL = 'claude-sonnet-4-6'; // wie server/index.js (MODEL)
const PRICE = { input: 3, output: 15 }; // $ je Million Tokens
export const SETTING = { goalType: 'exam', mood: 'okay', learningStyle: null };
export const MAX_CALLS = 14;
/** Ausgabe-Tokens von main beim Gedächtnis-Text: Mittel aus drei Läufen (docs/MESSUNG-2026-12-27.md) */
export const MAIN_TOKENS = 1129;

/** pick: welcher Block der Analyse. 'laengster' = die meisten Wörter; 'erster' und 'laengster-uebriger' beim langen Text. */
export const PLAN = [
  ...['geschichte', 'gedaechtnis', 'gesetz'].map((text) => ({ kind: 'analyse', text })),
  { kind: 'karten', text: 'geschichte', source: 'voll' }, { kind: 'karten', text: 'gedaechtnis', source: 'voll' }, { kind: 'karten', text: 'geschichte', source: 'voll' },
  { kind: 'karten', text: 'geschichte', source: 'kurz', pick: 'laengster' }, { kind: 'karten', text: 'gedaechtnis', source: 'kurz', pick: 'laengster' },
  { kind: 'karten', text: 'gesetz', source: 'kurz', pick: 'erster' }, { kind: 'karten', text: 'gesetz', source: 'kurz', pick: 'laengster-uebriger' },
  ...EXPLANATIONS.map((e, i) => ({ kind: 'bewertung', text: e.block, i })),
];
const EST_OUTPUT = { analyse: 1100, karten: 1250, bewertung: 350 };
const MAX_TOKENS = { analyse: 8000, karten: 2500, bewertung: 1024 }; // wie die Routen
const EST_BLOCK = { title: 'x'.repeat(40), content: 'x'.repeat(500), difficulty: 'mittel' }; // nur für die Schätzung im Trockenlauf

const words = (s) => s.trim().split(/\s+/).length;
const usd = (input, output) => (input * PRICE.input + output * PRICE.output) / 1e6;
export const nameOf = (s) => (s.kind === 'analyse' ? `Analyse ${s.text}` : s.kind === 'bewertung' ? `Bewertung ${s.text} ${EXPLANATIONS[s.i].kind}` : `Karten ${s.text} ${s.source}${s.pick ? ` (${s.pick})` : ''}`);

export function pickBlock(blocks, pick) {
  const longest = (list) => list.reduce((a, b) => (words(b.content) > words(a.content) ? b : a));
  if (pick === 'erster') return blocks[0];
  return pick === 'laengster' ? longest(blocks) : blocks.length > 1 ? longest(blocks.slice(1)) : null;
}
/** Der Block, aus dem Karten entstehen oder an dem bewertet wird. null: Die Analyse dazu fehlt. */
export function blockFor(step, results) {
  if (step.source !== 'kurz') return BLOCKS[step.text];
  const blocks = results.find((r) => r.kind === 'analyse' && r.text === step.text)?.data?.blocks;
  return blocks?.length ? pickBlock(blocks, step.pick) : null;
}

export function requestFor(step, block) {
  if (step.kind === 'analyse') return { system: prompts.getAnalyzeSystem(SETTING.goalType, false), schema: prompts.analyzeSchema, maxTokens: MAX_TOKENS.analyse,
    content: [{ type: 'text', text: `Thema/Titel: ${block.title}\nDer Nutzer lernt für eine Prüfung.\n\n<lernmaterial>\n${block.content}\n</lernmaterial>` }] };
  if (step.kind === 'bewertung') return { system: prompts.EVALUATE_UNDERSTANDING_SYSTEM, schema: prompts.evaluateUnderstandingSchema, maxTokens: MAX_TOKENS.bewertung,
    content: `Block-Titel: ${block.title}\nInhalt des Blocks:\n${block.content}\n\nErklärung des Nutzers in eigenen Worten:\n"${EXPLANATIONS[step.i].text}"` };
  return { system: prompts.getCardSystem(SETTING.goalType, SETTING.mood, SETTING.learningStyle), schema: prompts.cardSchema, maxTokens: MAX_TOKENS.karten,
    content: cardsUserContent({ blockTitle: block.title, difficulty: block.difficulty, blockContent: block.content }) };
}
/** Was der Nutzer am Ende bekommt: dieselben Schritte wie Route und Client. */
export function finish(step, block, raw) {
  const { data, log } = keepToMaterial(raw, [block.title, block.content, ...(step.kind === 'bewertung' ? [EXPLANATIONS[step.i].text] : [])]);
  if (step.kind === 'analyse') return { data: dropPlaceholderBlocks(data), log };
  if (step.kind === 'bewertung') return { data: normalizeMisconceptions(data), log };
  const sources = applySources(data, { blockTitle: block.title, blockContent: block.content });
  return { data: enforceCardRules(sources.data, SETTING.mood).data, log: { ...log, ...sources.log } };
}
/** Vorsichtig geschätzt (3 Zeichen je Token, wie server/aiBudget.js) */
const inputTokens = (r) => Math.ceil((r.system.length + JSON.stringify(r.schema).length + JSON.stringify(r.content).length + 200) / 3);

/** Was sich ohne Beurteilung zählen lässt: M6 und die Ersatzfragen aus der Belegstellen-Prüfung (Überblick getrennt, seine Frage zeigt die App nicht). */
export function count(results) {
  const cards = results.filter((r) => r.kind === 'karten'); const memory = cards.find((r) => r.text === 'gedaechtnis' && r.source === 'voll');
  const shown = (r) => checkCards(r.data)?.cards ?? [];
  const replaced = (r, overview) => { const raw = JSON.parse(r.rohtext).cards; return r.data.cards.filter((c, i) => (c.concept.trim() === 'Überblick') === overview && c.question !== raw[i].question).length; };
  const sum = (f) => cards.reduce((n, r) => n + f(r), 0);
  return { laeufe: cards.map((r) => ({ lauf: nameOf(r), karten: shown(r).length })), M6: { mindestens: cards.length ? Math.min(...cards.map((r) => shown(r).length)) : null, tokens: memory?.output ?? null, prozent: memory ? Math.round((memory.output / MAIN_TOKENS - 1) * 1000) / 10 : null },
    ersatzfragen: sum((r) => replaced(r, false)), ersatzfragenUeberblick: sum((r) => replaced(r, true)), warumGestrichen: sum((r) => r.log?.why_dropped ?? 0) };
}

export async function run(client, { limit = 0.45, onResult, before = {} } = {}) {
  // steps: jeder gestartete oder übersprungene Schritt in der Reihenfolge des Plans, damit --resume nie einen Aufruf wiederholt
  const steps = [...(before.steps ?? [])]; let cost = before.cost ?? 0;
  const out = (aborted) => ({ steps, cost, aborted });
  for (const step of PLAN.slice(steps.length)) {
    const block = blockFor(step, steps); const name = nameOf(step);
    if (!block) { steps.push({ ...step, error: 'nicht messbar: Die Analyse dazu fehlt', called: false }); continue; }
    if (steps.filter((s) => s.called).length >= MAX_CALLS) return out(`${MAX_CALLS} Aufrufe erreicht`);
    const r = requestFor(step, block);
    if (cost + usd(inputTokens(r), r.maxTokens) > limit) return out(`Kostengrenze vor ${name}`);
    const startedAt = Date.now(); let msg;
    try {
      msg = await client.messages.stream({ model: MODEL, max_tokens: r.maxTokens, system: r.system, messages: [{ role: 'user', content: r.content }], output_config: { format: { type: 'json_schema', schema: r.schema } } }).finalMessage();
    } catch (err) {
      const { classifyAiError } = await import('../server/aiErrors.js');
      const error = `Fehlerklasse ${classifyAiError(err)}${err?.status ? ` (HTTP ${err.status})` : ''}`; steps.push({ ...step, error, called: true }); onResult?.(out(null));
      return out(`${error} bei ${name}`);
    }
    const { input_tokens: input = 0, output_tokens: output = 0 } = msg.usage || {}; const callCost = usd(input, output); cost += callCost;
    const text = msg.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
    const result = { ...step, called: true, ms: Date.now() - startedAt, input, output, cost: callCost, stop: msg.stop_reason, rohtext: text, ...(step.kind === 'karten' ? { block: { title: block.title, difficulty: block.difficulty, content: block.content, woerter: words(block.content) } } : {}) };
    let raw = null; try { raw = JSON.parse(text); } catch { /* unten als misslungener Lauf */ }
    steps.push(msg.stop_reason === 'end_turn' && raw ? { ...result, ...finish(step, block, raw) } : { ...result, error: 'unlesbare Antwort' });
    onResult?.(out(null));
  }
  return out(null);
}

async function main() {
  const args = process.argv.slice(2);
  const opt = (name) => { const i = args.indexOf(name); return i === -1 ? null : args[i + 1]; };
  const limit = Number(opt('--limit') ?? 0.45);
  const before = opt('--resume') ? JSON.parse(readFileSync(opt('--resume'), 'utf8')) : {}; const done = before.steps?.length ?? 0;
  await import('dotenv/config');
  const apiKey = process.env.ANTHROPIC_API_KEY || '';
  const expected = PLAN.slice(done).reduce((n, s) => n + usd(inputTokens(requestFor(s, s.source === 'kurz' ? EST_BLOCK : BLOCKS[s.text])), EST_OUTPUT[s.kind]), 0);
  const n = (test) => PLAN.filter(test).length;
  console.log(`Aufrufe: ${PLAN.length} (${MODEL}): Analysen ${n((s) => s.kind === 'analyse')}, Karten mit vollem Text ${n((s) => s.source === 'voll')}, Karten mit Kurzfassung ${n((s) => s.source === 'kurz')}, Bewertungen am Blockende ${n((s) => s.kind === 'bewertung')}`);
  if (done) console.log(`Davon schon gelaufen: ${done} (${before.cost.toFixed(4)} $), es fehlen ${PLAN.length - done}`);
  console.log(`Kosten: erwartet höchstens etwa ${(expected + (before.cost ?? 0)).toFixed(2)} $, Obergrenze ${limit.toFixed(2)} $`);
  console.log(`Schlüssel: ${apiKey ? '…' + apiKey.slice(-4) : 'keiner in .env'}`);
  if (!args.includes('--yes')) { console.log('Trockenlauf – nichts aufgerufen.'); return; }
  if (!apiKey || !opt('--key-tail') || !apiKey.endsWith(opt('--key-tail'))) { console.log('Der Schlüssel passt nicht zu --key-tail: Abbruch.'); process.exitCode = 2; return; }
  if (!opt('--out')) { console.log('--out fehlt: Ohne Ergebnisdatei ginge der Rohtext verloren.'); process.exitCode = 2; return; }
  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  const results = (o) => o.steps.filter((s) => !s.error);
  const save = (o) => writeFileSync(opt('--out'), JSON.stringify({ stand: new Date().toISOString(), modell: MODEL, einstellung: SETTING, ...o, gezaehlt: count(results(o)) }, null, 1));
  const out = await run(new Anthropic({ apiKey, maxRetries: 0, baseURL: 'https://api.anthropic.com', timeout: 90_000 }), { limit, onResult: save, before });
  save(out);
  for (const s of out.steps) console.log(`${nameOf(s)}: ${s.error ?? (s.kind === 'analyse' ? `${s.data.blocks.length} Blöcke` : s.kind === 'bewertung' ? s.data.status : `${s.data.cards.length} Karten aus ${s.block.woerter} Wörtern`)}${s.called && s.cost !== undefined ? `, ${Math.round(s.ms / 100) / 10} s, ${s.input}/${s.output} Tokens, ${s.cost.toFixed(4)} $` : ''}`);
  console.log(`Gezählt: ${JSON.stringify(count(results(out)))}`);
  console.log(`Aufrufe ${out.steps.filter((s) => s.called).length}, Kosten ${out.cost.toFixed(4)} $${out.aborted ? ` (abgebrochen: ${out.aborted})` : ''}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
