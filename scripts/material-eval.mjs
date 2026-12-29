#!/usr/bin/env node
/**
 * Misst /api/analyze mit echter KI (29.12.2026): leere Seiten, eingescannte Seiten, 15 Seiten Text, bekannter Text. Kostet echtes Geld; ohne --yes
 * nur Trockenlauf. Jede Anfrage geht durch die ECHTE Route im selben Prozess (Datenbank im Temp-Ordner), gebaut wie in der App. Gemessen wird
 * also, was beim Nutzer ankommt, samt Meldung. Ein zweiter Versuch der Route zählt als eigener Aufruf.
 *
 *   node scripts/material-eval.mjs                                           Trockenlauf
 *   node scripts/material-eval.mjs --yes --key-tail <4 Zeichen> --out erg.json
 *   … --weiter docs/MESSUNG-2026-12-29-rohdaten.json                         nur die Fälle ohne Antwort; frühere Aufrufe und Kosten zählen mit
 *
 * Kostendeckel: Vor jedem Aufruf muss auch der teuerste Ausgang unter LIMIT bleiben, höchstens MAX_CALLS Aufrufe. Jeder Fehler der Schnittstelle
 * bricht ab, nichts wird wiederholt. Kriterien und Ergebnis: docs/MESSUNG-2026-12-29.md. Testdateien: material-eval-files.mjs.
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BLOCKS } from './card-content-texts.mjs';
import { blankPdf, scanPdf, scriptPdf } from './material-eval-files.mjs';
import { composeMaterial } from '../src/utils/material.js';
import { resolveTopic } from '../src/utils/topic.js';
import { fetchAnalysis } from '../tests/helpers/fetchAnalysis.js';

const MAX_CALLS = 10; const LIMIT = 0.8; const PRICE = { input: 3, output: 15 }; // $ je Million Tokens
const usd = (input, output) => (input * PRICE.input + output * PRICE.output) / 1e6;
const file = (name, bytes) => ({ name, mediaType: 'application/pdf', base64: bytes.toString('base64') });
const pdfCase = (name, bytes) => { const { materialText, pdfs } = composeMaterial('', [file(name, bytes)]); return { topic: resolveTopic('', [{ name }], ''), materialText, files: pdfs }; };
const known = { topic: BLOCKS.gletscher.title, materialText: BLOCKS.gletscher.content };
/** maxInput: vorsichtig geschätzte Eingabe-Tokens (Prompt und Schema rund 4.500, je PDF-Seite höchstens 2.300; gemessen: leere Seite rund 1.000) */
const PLAN = [
  ...[1, 2].map((n) => ({ name: `leere Seiten ${n}`, body: pdfCase('Photosynthese.pdf', blankPdf()), maxInput: 10500 })),
  ...[1, 2].map((n) => ({ name: `bekannter Text ${n}`, body: known, maxInput: 6500 })),
  ...[1, 2].map((n) => ({ name: `Scan ${n}`, body: pdfCase('Biologie_Scan.pdf', scanPdf()), maxInput: 10500 })),
  { name: 'Text-PDF, 15 Seiten', body: pdfCase('Bodenkunde_Skript.pdf', scriptPdf()), maxInput: 39000 },
];

const args = process.argv.slice(2); const opt = (n) => { const i = args.indexOf(n); return i === -1 ? null : args[i + 1]; };
const before = opt('--weiter') ? JSON.parse(readFileSync(opt('--weiter'), 'utf8')) : { ergebnisse: [], aufrufe: [] };
const results = before.ergebnisse.filter((r) => r.status === 200 || r.status === 422); const calls = before.aufrufe;
const open = PLAN.filter((p) => !results.some((r) => r.name === p.name));
await import('dotenv/config');
const apiKey = process.env.ANTHROPIC_API_KEY || '';
console.log(`Aufrufe: ${open.length}, schon gestartet ${calls.length}, höchstens ${MAX_CALLS}. Obergrenze ${LIMIT.toFixed(2)} $. Schlüssel: ${apiKey ? `…${apiKey.slice(-4)}` : 'keiner in .env'}`);
for (const { name, body } of open) console.log(`  ${name}: Thema „${body.topic}“, ${body.files?.length ? 'PDF' : `${body.materialText.length} Zeichen Text`}`);
if (!args.includes('--yes')) { console.log('Trockenlauf – nichts aufgerufen.'); process.exit(0); }
if (!apiKey || !opt('--key-tail') || !apiKey.endsWith(opt('--key-tail'))) { console.log('Der Schlüssel passt nicht zu --key-tail: Abbruch.'); process.exit(2); }
if (!opt('--out')) { console.log('--out fehlt.'); process.exit(2); }

Object.assign(process.env, { NODE_ENV: 'test', DB_PATH: mkdtempSync(join(tmpdir(), 'lumo-messung-')), DAILY_AI_BUDGET_USD: '5' });
const { app, __setClientForTesting } = await import('../server/index.js');
const { default: Anthropic } = await import('@anthropic-ai/sdk');
const client = new Anthropic({ apiKey, maxRetries: 0, baseURL: 'https://api.anthropic.com', timeout: 90_000 });
const spent = () => calls.reduce((n, c) => n + (c.cost ?? 0), 0); let current; let stop = null;
__setClientForTesting({ messages: { stream(params, options) {
  if (stop || calls.length >= MAX_CALLS || spent() + usd(current.maxInput, params.max_tokens) > LIMIT) { stop ??= `Grenze erreicht vor „${current.name}“`; throw new Error('messung_grenze'); }
  const call = { name: current.name, model: params.model }; calls.push(call); const startedAt = Date.now();
  const stream = client.messages.stream(params, options);
  return { on: (...a) => stream.on(...a), finalMessage: async () => {
    try {
      const msg = await stream.finalMessage(); const { input_tokens: input = 0, output_tokens: output = 0 } = msg.usage ?? {};
      Object.assign(call, { ms: Date.now() - startedAt, input, output, cost: usd(input, output), stop: msg.stop_reason, rohtext: msg.content.filter((b) => b.type === 'text').map((b) => b.text).join('') });
      return msg;
    } catch (err) { stop = `Fehler der Schnittstelle bei „${current.name}“ (${err?.status ?? err?.name})`; call.error = stop; throw err; }
  } };
} } });
const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
const save = () => writeFileSync(opt('--out'), JSON.stringify({ stand: new Date().toISOString(), kosten: spent(), abgebrochen: stop, ergebnisse: results, aufrufe: calls }, null, 1));
for (const step of open) {
  if (stop) break;
  current = step; const from = calls.length; const startedAt = Date.now();
  const res = await fetchAnalysis(`http://127.0.0.1:${server.address().port}/api/analyze`, { pauseMs: 500, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...step.body, goalType: 'exam', sprintMode: false }) });
  const { data, error } = await res.json(); const mine = calls.slice(from);
  results.push({ name: step.name, status: res.status, meldung: error, sekunden: Math.round((Date.now() - startedAt) / 100) / 10, aufrufe: mine.length, bloecke: data?.blocks?.length ?? 0, woerter: data?.blocks?.map((b) => b.content.trim().split(/\s+/).length), data });
  save();
  const c = mine.at(-1); console.log(`${step.name}: HTTP ${res.status}, ${data?.blocks?.length ?? 0} Blöcke, ${results.at(-1).sekunden} s, ${c?.input}/${c?.output} Tokens, ${(c?.cost ?? 0).toFixed(4)} $${error ? `, „${error}“` : ''}`);
}
console.log(`Aufrufe ${calls.length}, Kosten ${spent().toFixed(4)} $${stop ? `, abgebrochen: ${stop}` : ''}`);
process.exit(0);
