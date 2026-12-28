#!/usr/bin/env node
/**
 * Prüft mit echter KI, ob Vergleichsbilder (comparison) jetzt Inhalt haben (28.12.2026). Kostet echtes Geld; ohne --yes nur Trockenlauf.
 * Drei Kartenläufe mit den Blockinhalten der letzten Messung, bei denen ein Vergleich kam, der leer blieb. Prompt, Schema, Nutzertext und
 * Nachbearbeitung wie die App (card-content-eval.mjs). --max <Zahl>: höchstens so viele Aufrufe. Es wird nichts wiederholt; jeder Fehler der Schnittstelle bricht ab.
 *
 *   node scripts/card-visual-eval.mjs                                               Trockenlauf
 *   node scripts/card-visual-eval.mjs --yes --key-tail <4 Zeichen> --out erg.json
 *
 * Kostendeckel: max_tokens wird so gesenkt, dass auch der teuerste Ausgang unter der Grenze bleibt (Eingabe: gemessen beim letzten Mal + 400).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { MODEL, finish, requestFor } from './card-content-eval.mjs';
import { checkCards } from '../src/utils/aiResponse.js';

const LIMIT = 0.12; const IN = 3 / 1e6; const OUT = 15 / 1e6;
const before = JSON.parse(readFileSync(new URL('../docs/MESSUNG-2026-12-28-rohdaten.json', import.meta.url), 'utf8'));
const TITLES = [/^Beteiligte Organe/, /^Von Schnee zu Gletschereis/, /^Nährgebiet, Zehrgebiet/];
const args = process.argv.slice(2); const opt = (n) => { const i = args.indexOf(n); return i === -1 ? null : args[i + 1]; };
const runs = TITLES.slice(0, Number(opt('--max') ?? TITLES.length)).map((t) => before.steps.find((s) => s.kind === 'karten' && t.test(s.block.title)));
if (runs.some((r) => !r)) throw new Error('Block fehlt in den Rohdaten');

await import('dotenv/config'); const key = process.env.ANTHROPIC_API_KEY || '';
console.log(`Aufrufe: ${runs.length} generate-cards (${MODEL}), erwartet etwa ${runs.reduce((n, r) => n + r.cost, 0).toFixed(2)} $, Grenze ${LIMIT.toFixed(2)} $, Schlüssel ${key ? '…' + key.slice(-4) : 'fehlt'}`);
if (!args.includes('--yes')) console.log('Trockenlauf – nichts aufgerufen.');
else if (!opt('--key-tail') || !key.endsWith(opt('--key-tail')) || !opt('--out')) { console.log('Schlüssel passt nicht oder --out fehlt: Abbruch.'); process.exitCode = 2; }
else {
  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  const client = new Anthropic({ apiKey: key, maxRetries: 0, baseURL: 'https://api.anthropic.com', timeout: 90_000 });
  const steps = []; let cost = 0; let aborted = null;
  for (const { block, input: lastInput } of runs) {
    const r = requestFor({ kind: 'karten' }, block); const inputMax = lastInput + 400;
    const maxTokens = Math.min(r.maxTokens, Math.floor((LIMIT - cost - inputMax * IN) / OUT));
    if (maxTokens < 1800) { aborted = `Kostengrenze vor ${block.title}`; break; }
    const at = Date.now(); let msg;
    try { msg = await client.messages.stream({ model: MODEL, max_tokens: maxTokens, system: r.system, messages: [{ role: 'user', content: r.content }], output_config: { format: { type: 'json_schema', schema: r.schema } } }).finalMessage(); }
    catch (err) { const { classifyAiError } = await import('../server/aiErrors.js'); aborted = `Fehlerklasse ${classifyAiError(err)}, HTTP ${err?.status ?? '–'}, ${String(err?.error?.error?.message ?? err?.message).slice(0, 300)} (nach ${Date.now() - at} ms) bei ${block.title}`; steps.push({ block, error: aborted }); break; }
    const { input_tokens: input, output_tokens: output } = msg.usage; const c = input * IN + output * OUT; cost += c;
    const rohtext = msg.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
    const step = { block, ms: Date.now() - at, maxTokens, input, output, cost: c, stop: msg.stop_reason, rohtext };
    // data: was die App zeigt, also auch nach der Prüfung im Browser (checkCards)
    try { const f = finish({ kind: 'karten' }, block, JSON.parse(rohtext)); Object.assign(step, { data: checkCards(f.data), log: f.log }); } catch { step.error = 'unlesbare Antwort'; }
    steps.push(step);
  }
  writeFileSync(opt('--out'), JSON.stringify({ stand: new Date().toISOString(), modell: MODEL, steps, cost, aborted }, null, 1));
  for (const s of steps) console.log(`${s.block.title}: ${s.error ?? `${s.data.cards.length} Karten, Bilder: ${s.data.cards.map((c) => c.visual_type).join(', ')}`}, ${s.input}/${s.output} Tokens, ${s.cost?.toFixed(4)} $`);
  console.log(`Kosten ${cost.toFixed(4)} $${aborted ? ` (abgebrochen: ${aborted})` : ''}`);
}
