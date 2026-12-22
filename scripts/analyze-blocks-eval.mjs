#!/usr/bin/env node
/**
 * Misst, ob die Analyse bei kurzen Texten weniger Blöcke bildet, ohne Inhalt zu verlieren (Dez 2026).
 * Kostet echtes Geld; ohne --yes nur Trockenlauf. Ruft die KI DIREKT auf, mit demselben Systemprompt, Schema und
 * Nutzertext wie die Route /api/analyze (Ziel „Prüfung“, kein Termin, kein Sprint). „alt“ ist der Prompt-Text aus
 * einem früheren Commit. Zählt nicht auf das Tagesbudget des Servers.
 *
 *   node scripts/analyze-blocks-eval.mjs --old-prompts <Datei>                          Trockenlauf
 *   node scripts/analyze-blocks-eval.mjs --old-prompts <Datei> --yes --key-tail <4 Zeichen> --out erg.json
 *
 * Kriterien (vor der Messung festgelegt):
 *   B1 kurz neu: in allen 3 Läufen höchstens 3 Blöcke und zusammen höchstens 30 Minuten
 *   B2 jeder Kerninhalt (analyze-blocks-texts.mjs) steht in mindestens einem Block, in jedem Lauf „neu“
 *   B3 lang: Blockzahl neu weicht höchstens 30 % von alt ab
 *   B4 kein Platzhalter-Block, geprüft an der ROHEN Antwort (vor dropPlaceholderBlocks)
 * Kostendeckel: Vor jedem Aufruf wird max_tokens so gesetzt, dass auch der teuerste Ausgang unter --limit bleibt.
 * Jeder API-Fehler (auch billing und budget) bricht sofort ab.
 */
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as now from '../server/prompts.js';
import { dropPlaceholderBlocks, escapeLernmaterialTags } from '../server/materialUtils.js';
import { TEXTS } from './analyze-blocks-texts.mjs';

export const MODEL = 'claude-sonnet-4-6'; // wie server/index.js (MODEL)
const ROUTE_MAX_TOKENS = 8000; // wie die Route
const MIN_TOKENS = 3000; // darunter könnte die Antwort abgeschnitten werden: lieber nicht aufrufen
const PRICE = { input: 3, output: 15 }; // $ je Million Tokens
export const PLAN = [['kurz', 'neu'], ['kurz', 'neu'], ['kurz', 'neu'], ['lang', 'alt'], ['lang', 'neu'], ['mittel', 'neu'], ['mittel', 'neu'], ['mittel', 'alt']];
const EST_OUTPUT = { kurz: 700, mittel: 1500, lang: 2200 };

const words = (s) => s.trim().split(/\s+/).length;
const usd = (input, output) => (input * PRICE.input + output * PRICE.output) / 1e6;
export const userContent = ({ topic, text }) => [{ type: 'text', text: `Thema/Titel: ${topic}\nDer Nutzer lernt für eine Prüfung.\n\n<lernmaterial>\n${escapeLernmaterialTags(text)}\n</lernmaterial>` }];
const system = (prompts) => prompts.getAnalyzeSystem('exam', false);
/** Vorsichtig geschätzt (3 Zeichen je Token, wie server/aiBudget.js) */
const inputTokens = (prompts, text) => Math.ceil((system(prompts).length + JSON.stringify(now.analyzeSchema).length + text.text.length + 200) / 3);

export function missingCore(blocks, core) {
  const texts = blocks.map((b) => [b.title, b.content, ...(b.subtopics || [])].join('\n'));
  return core.filter(([, patterns]) => !texts.some((t) => patterns.every((p) => p.test(t)))).map(([name]) => name);
}

export function judge(results) {
  const of = (text, variant) => results.filter((r) => r.text === text && r.variant === variant);
  const short = of('kurz', 'neu'); const [longOld] = of('lang', 'alt'); const [longNew] = of('lang', 'neu');
  const fresh = results.filter((r) => r.variant === 'neu');
  return {
    B1: short.length === 3 ? short.every((r) => r.blocks.length <= 3 && r.minutes <= 30) : null,
    B2: fresh.length ? fresh.every((r) => r.missing.length === 0) : null,
    B3: longOld && longNew ? Math.abs(longNew.blocks.length - longOld.blocks.length) / longOld.blocks.length <= 0.3 : null,
    B4: results.length ? results.every((r) => r.placeholders === 0) : null,
  };
}

export async function run(client, oldPrompts, { limit = 0.3, onResult } = {}) {
  const results = []; let cost = 0;
  for (const [name, variant] of PLAN) {
    const text = TEXTS[name]; const prompts = variant === 'alt' ? oldPrompts : now;
    const affordable = Math.floor(((limit - cost) * 1e6 - inputTokens(prompts, text) * PRICE.input) / PRICE.output);
    const maxTokens = Math.min(ROUTE_MAX_TOKENS, affordable);
    if (maxTokens < MIN_TOKENS) return { results, cost, aborted: `Kostengrenze vor ${name} ${variant}` };
    const startedAt = Date.now(); let msg;
    try {
      msg = await client.messages.stream({ model: MODEL, max_tokens: maxTokens, system: system(prompts),
        messages: [{ role: 'user', content: userContent(text) }], output_config: { format: { type: 'json_schema', schema: now.analyzeSchema } } }).finalMessage();
    } catch (err) {
      const { classifyAiError } = await import('../server/aiErrors.js');
      return { results, cost, aborted: `Fehlerklasse ${classifyAiError(err)}${err?.status ? ` (HTTP ${err.status})` : ''}` };
    }
    const callCost = usd(msg.usage?.input_tokens || 0, msg.usage?.output_tokens || 0); cost += callCost;
    let data = null;
    try { data = JSON.parse(msg.content.filter((b) => b.type === 'text').map((b) => b.text).join('')); } catch { /* unten als Abbruch */ }
    if (msg.stop_reason !== 'end_turn' || !Array.isArray(data?.blocks)) return { results, cost, aborted: `Antwort unvollständig (${msg.stop_reason}) bei ${name} ${variant}` };
    results.push({ text: name, variant, words: words(text.text), blocks: data.blocks, minutes: data.blocks.reduce((n, b) => n + b.estimatedMinutes, 0),
      missing: missingCore(data.blocks, text.core), placeholders: data.blocks.length - dropPlaceholderBlocks(data).blocks.length,
      totalBlocks: data.totalBlocks, order: data.recommendedOrder, usage: msg.usage, maxTokens, ms: Date.now() - startedAt, cost: callCost });
    onResult?.({ results, cost, aborted: null });
  }
  return { results, cost, aborted: null };
}

async function main() {
  const args = process.argv.slice(2);
  const opt = (name) => { const i = args.indexOf(name); return i === -1 ? null : args[i + 1]; };
  if (!opt('--old-prompts')) { console.log('--old-prompts <Datei> fehlt (früherer Stand von server/prompts.js).'); process.exitCode = 2; return; }
  const oldPrompts = await import(pathToFileURL(resolve(opt('--old-prompts'))).href);
  if (system(oldPrompts) === system(now)) { console.log('Alter und neuer Prompt sind gleich: Abbruch.'); process.exitCode = 2; return; }
  const limit = Number(opt('--limit') ?? 0.3);
  await import('dotenv/config');
  const apiKey = process.env.ANTHROPIC_API_KEY || '';
  const expected = PLAN.reduce((n, [name, variant]) => n + usd(inputTokens(variant === 'alt' ? oldPrompts : now, TEXTS[name]), EST_OUTPUT[name]), 0);
  console.log(`Aufrufe: ${PLAN.length} (${MODEL}), Reihenfolge: ${PLAN.map((p) => p.join(' ')).join(', ')}`);
  console.log(`Texte: ${Object.entries(TEXTS).map(([k, t]) => `${k} ${words(t.text)} Wörter, ${t.core.length} Kerninhalte`).join('; ')}`);
  console.log(`Kosten: erwartet ${expected.toFixed(2)} $, Obergrenze ${limit.toFixed(2)} $`);
  console.log(`Schlüssel: ${apiKey ? '…' + apiKey.slice(-4) : 'keiner in .env'}`);
  if (!args.includes('--yes')) { console.log('Trockenlauf – nichts aufgerufen.'); return; }
  if (!apiKey || !opt('--key-tail') || !apiKey.endsWith(opt('--key-tail'))) { console.log('Der Schlüssel passt nicht zu --key-tail: Abbruch.'); process.exitCode = 2; return; }
  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  const save = (o) => { if (opt('--out')) writeFileSync(opt('--out'), JSON.stringify({ stand: new Date().toISOString(), modell: MODEL, ...o, kriterien: judge(o.results) }, null, 1)); };
  const out = await run(new Anthropic({ apiKey, maxRetries: 0, baseURL: 'https://api.anthropic.com', timeout: 90_000 }), oldPrompts, { limit, onResult: save });
  save(out);
  for (const r of out.results) {
    console.log(`${r.text} ${r.variant}: ${r.words} Wörter, ${r.blocks.length} Blöcke, ${r.minutes} Min (${r.blocks.map((b) => b.estimatedMinutes).join('+')}), Platzhalter ${r.placeholders}, ${r.cost.toFixed(4)} $, ${Math.round(r.ms / 1000)} s`);
    console.log(`    ${r.blocks.map((b) => b.title).join(' | ')}`);
    if (r.missing.length) console.log(`    Kerninhalt nicht gefunden: ${r.missing.join(', ')}`);
  }
  console.log(`Kriterien: ${JSON.stringify(judge(out.results))}`);
  console.log(`Aufrufe ${out.results.length}, Kosten ${out.cost.toFixed(4)} $${out.aborted ? ` (abgebrochen: ${out.aborted})` : ''}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
