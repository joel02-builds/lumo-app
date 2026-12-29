#!/usr/bin/env node
/**
 * Misst den Schutz vor abgebrochenen Texten (28.12.2026, server/quotes.js). Kostet echtes Geld; ohne --yes nur Trockenlauf.
 *   node scripts/quotes-eval.mjs                                                Trockenlauf
 *   node scripts/quotes-eval.mjs --yes --key-tail <4 Zeichen> --out erg.json
 *
 * Die Aufrufe laufen durch die ECHTEN Routen des Servers (Express-App im selben Prozess, Wegwerf-Datenbank); nur der Client ist umhüllt: Er
 * speichert die Anfrage und den Rohtext jeder Antwort, zählt und hält die Kostengrenze. Es gibt genau einen Aufruf je Schritt: Einen zweiten
 * Versuch (secondTry.js) lehnt der Client ab, damit nicht nachgemessen wird. Z1 gilt für den ROHTEXT der ersten Antwort.
 * Texte, Kernaussagen und Erklärungen: quotes-texts.mjs. Kriterien Z1 bis Z4: Protokoll unter docs/.
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cutAt } from '../server/quotes.js';
import * as prompts from '../server/prompts.js';
import { openPoints } from '../src/utils/openPoints.js';
import { fetchAnalysis } from '../tests/helpers/fetchAnalysis.js';
import { BLOCK, EXPLANATIONS, TEXTS } from './quotes-texts.mjs';

export const MAX_CALLS = 12; export const LIMIT = 0.35;
const PRICE = { input: 3, output: 15 }; // $ je Million Tokens, claude-sonnet-4-6
const usd = (input, output) => (input * PRICE.input + output * PRICE.output) / 1e6;
const words = (s) => s.trim().split(/\s+/).length;
const longest = (blocks) => blocks.reduce((a, b) => (words(b.content) > words(a.content) ? b : a));
const block = (name) => ({ blockTitle: BLOCK[name].title, blockContent: BLOCK[name].content });
const need = (done, name) => { const data = done.find((s) => s.name === name)?.data; if (!data) throw new Error(`nicht messbar: „${name}“ fehlt`); return data; };

/** estOut: geschätzte Ausgabe-Tokens. body bekommt die Ergebnisse der Schritte davor. */
export const PLAN = [
  ...Object.entries(TEXTS).map(([key, t]) => ({ name: `Analyse ${key}`, route: 'analyze', estOut: 1500, body: () => ({ topic: t.title, materialText: t.text, goalType: 'exam' }) })),
  ...['kommunikation', 'gespraech'].map((key) => ({ name: `Karten ${key}`, route: 'generate-cards', estOut: 1250, body: (done) => { const b = longest(need(done, `Analyse ${key}`).blocks); return { blockTitle: b.title, blockContent: b.content, difficulty: b.difficulty, goalType: 'exam', mood: 'okay' }; } })),
  { name: 'Chat 1', route: 'explain-chat', estOut: 250, body: () => ({ ...block('eisberg'), difficulty: 'mittel', depth: 'simple', history: [] }) },
  { name: 'Chat 2', route: 'explain-chat', estOut: 250, body: () => ({ ...block('lehnwort'), difficulty: 'mittel', depth: 'detailed', history: [{ role: 'lumo', text: 'Ein „Lehnwort“ fällt kaum noch auf. Fällt dir eins ein?' }, { role: 'user', text: 'Vielleicht "Fenster"? Aber was ist dann „Wolkenkratzer", ist das auch ein "Lehnwort"?' }] }) },
  ...Object.entries(EXPLANATIONS).map(([key, e]) => ({ name: `Bewertung ${key}`, route: 'evaluate-understanding', estOut: 450, body: () => ({ ...block(key), userExplanation: e.text }) })),
  { name: 'Kartenbewertung', route: 'evaluate-card-answer', estOut: 150, body: () => ({ concept: '„Lehnwort“', explanation: 'Ein „Lehnwort“ hat sich angepasst und fällt kaum noch auf. So wird „Fenster“ wie ein deutsches Wort gebeugt.', question: 'Worin unterscheidet sich ein „Lehnwort“ von einem „Fremdwort“?', modelAnswer: 'Ein „Lehnwort“ hat sich angepasst, ein „Fremdwort“ behält Merkmale der Herkunftssprache.', userAnswer: 'Ein "Lehnwort" merkt man nicht mehr, so wie „Fenster".' }) },
  { name: 'Lernzettel', route: 'generate-lernzettel', estOut: 450, body: (done) => { const b = longest(need(done, 'Analyse kommunikation').blocks); return { blockTitle: b.title, blockContent: b.content, goalType: 'exam', cards: need(done, 'Karten kommunikation').cards.map(({ concept, explanation }) => ({ concept, explanation })) }; } },
  { name: 'Karteikarten', route: 'generate-flashcards', estOut: 600, body: (done) => ({ ...block('eisberg'), uncertainConcepts: openPoints(need(done, 'Bewertung eisberg')), existingCards: [] }) },
];

export const textsOf = (value, path = '') => (typeof value === 'string' ? [[path, value]] : value && typeof value === 'object' ? Object.entries(value).flatMap(([k, v]) => textsOf(v, path ? `${path}.${k}` : k)) : []);
/** Z1: ein Zitat bleibt offen, oder der Text endet mit einem Leerzeichen mitten im Satz. */
export const brokenIn = (raw) => textsOf(raw).filter(([, t]) => cutAt(t).at >= 0);
/** Z3: gerade, englische oder französische Zeichen, und „ “ ‚ ‘, die nicht paarweise stehen. */
export function wrongMarks(data) {
  return textsOf(data).filter(([, t]) => {
    if (/["”»«‟›‹]/.test(t)) return true;
    const open = [];
    for (const [i, c] of [...t].entries()) {
      if (c === '„' || c === '‚') open.push(c);
      else if (c === '“' && open.pop() !== '„') return true;
      else if (c === '‘' && open.pop() !== '‚') return true;
      else if (c === '’' && !/\p{L}/u.test([...t][i - 1] ?? '')) return true;
    }
    return open.length > 0;
  });
}

/** Führt einen Plan mit echten Aufrufen aus (auch scripts/formulas-eval.mjs). PDFs stehen im Protokoll nur mit ihrer Größe. */
export async function run({ PLAN, MAX_CALLS, LIMIT }) {
  const noFiles = (v) => JSON.parse(JSON.stringify(v, (k, x) => (typeof x === 'string' && x.length > 400 && (k === 'base64' || k === 'data') ? `(PDF, ${x.length} Zeichen base64)` : x)));
  const args = process.argv.slice(2); const opt = (name) => { const i = args.indexOf(name); return i === -1 ? null : args[i + 1]; };
  const env = readFileSync(new URL('../.env', import.meta.url), 'utf8'); const key = /^ANTHROPIC_API_KEY=(.*?)\r?$/m.exec(env)?.[1]?.trim() ?? '';
  const systems = { analyze: prompts.getAnalyzeSystem('exam', false), 'generate-cards': prompts.getCardSystem('exam', 'okay', null) };
  const expected = PLAN.reduce((n, s) => n + usd(((systems[s.route] ?? prompts.EVALUATE_UNDERSTANDING_SYSTEM).length + 3500) / 3, s.estOut), 0);
  console.log(`Aufrufe: ${PLAN.length} von höchstens ${MAX_CALLS} (claude-sonnet-4-6): ${PLAN.map((s) => s.name).join(', ')}`);
  console.log(`Kosten: erwartet etwa ${expected.toFixed(2)} $, Obergrenze ${LIMIT.toFixed(2)} $`); console.log(`Schlüssel: ${key ? '…' + key.slice(-4) : 'keiner in .env'}`);
  if (!args.includes('--yes')) { console.log('Trockenlauf – nichts aufgerufen.'); return; }
  if (!key || !opt('--key-tail') || !key.endsWith(opt('--key-tail')) || !opt('--out')) { console.log('--key-tail passt nicht oder --out fehlt: Abbruch.'); process.exitCode = 2; return; }

  // Vor dem Import setzen: Der Server bekommt weder den echten Schlüssel noch die Entwicklungs-Datenbank.
  Object.assign(process.env, { NODE_ENV: 'test', ANTHROPIC_API_KEY: 'nur-umhuellt', DB_PATH: mkdtempSync(join(tmpdir(), 'lumo-zitate-')) });
  const { default: Anthropic } = await import('@anthropic-ai/sdk'); const { app, __setClientForTesting } = await import('../server/index.js');
  const real = new Anthropic({ apiKey: key, maxRetries: 0, baseURL: 'https://api.anthropic.com', timeout: 90_000 });
  let cost = 0; let calls = 0; let current = null; let aborted = null; const steps = [];
  __setClientForTesting({ messages: { stream(asked, options) {
    // Die Analyse darf 8.000 Tokens schreiben, gebraucht hat sie nie 1.000. Mit 8.000 bliebe die Kostengrenze schon beim dritten Aufruf stehen.
    const params = { ...asked, max_tokens: Math.min(asked.max_tokens, 3000) };
    if (current.called) { current.secondTryWanted = true; throw new Error('kein zweiter Aufruf in der Messung'); }
    const files = JSON.stringify(noFiles(params.messages)) === JSON.stringify(params.messages) ? 0 : 2500; // Tokens einer PDF-Seite
    const worst = usd((params.system.length + JSON.stringify(params.output_config).length + JSON.stringify(noFiles(params.messages)).length) / 3 + files, params.max_tokens);
    if (calls >= MAX_CALLS || cost + worst > LIMIT) { aborted = `Grenze erreicht vor ${current.name}`; throw new Error(aborted); }
    calls += 1; Object.assign(current, { called: true, anfrage: noFiles(params.messages[0].content) }); const startedAt = Date.now(); const stream = real.messages.stream(params, options); const step = current;
    return { on: (...x) => stream.on(...x), async finalMessage() {
      try {
        const msg = await stream.finalMessage(); const { input_tokens: input = 0, output_tokens: output = 0 } = msg.usage ?? {}; cost += usd(input, output);
        Object.assign(step, { ms: Date.now() - startedAt, input, output, cost: usd(input, output), stop: msg.stop_reason, rohtext: msg.content.filter((b) => b.type === 'text').map((b) => b.text).join('') });
        return msg;
      } catch (err) { aborted = `Fehler der Schnittstelle bei ${step.name}${err?.status ? ` (HTTP ${err.status})` : ''}`; throw err; }
    } };
  } } });
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const save = () => writeFileSync(opt('--out'), JSON.stringify({ stand: new Date().toISOString(), modell: 'claude-sonnet-4-6', cost, calls, aborted, steps }, null, 1));
  for (const plan of PLAN) {
    current = { name: plan.name, route: plan.route, called: false }; steps.push(current);
    try { current.body = plan.body(steps); } catch (err) { current.error = err.message; continue; }
    const res = await fetchAnalysis(`http://127.0.0.1:${server.address().port}/api/${plan.route}`, { pauseMs: 500, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(current.body) });
    current.body = noFiles(current.body); const answer = await res.json(); current.status = res.status; if (answer.data) current.data = answer.data; else current.error = answer.error;
    let raw = null; try { raw = JSON.parse(current.rohtext); } catch { current.unreadable = Boolean(current.rohtext); }
    current.z1 = raw ? brokenIn(raw) : null; current.z3 = current.data ? wrongMarks(current.data) : null; current.fields = raw ? textsOf(raw).length : 0;
    current.quotes = (JSON.stringify(current.data ?? '').match(/„/g) ?? []).length;
    save(); if (aborted) break;
  }
  server.close(); server.closeAllConnections?.();
  for (const s of steps) console.log(`${s.name}: ${s.error ?? 'ok'}, ${s.fields ?? 0} Textfelder, ${s.quotes ?? 0} Zitate, Z1 abgebrochen: ${s.z1?.length ?? '-'}, Z3 falsch: ${s.z3?.length ?? '-'}${s.secondTryWanted ? ', zweiter Versuch wäre nötig' : ''}, ${Math.round((s.ms ?? 0) / 100) / 10} s, ${(s.cost ?? 0).toFixed(4)} $`);
  console.log(`Aufrufe ${calls}, Kosten ${cost.toFixed(4)} $${aborted ? ` (abgebrochen: ${aborted})` : ''}`);
  save(); process.exit(0);
}
if (process.argv[1]?.replaceAll('\\', '/').endsWith('scripts/quotes-eval.mjs')) await run({ PLAN, MAX_CALLS, LIMIT });
