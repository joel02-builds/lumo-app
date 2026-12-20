#!/usr/bin/env node
/**
 * Messung 2 zu docs/PLAN-KARTEN-IDENTITAET.md: Ordnet das Modell umformulierte Lücken vorhandenen Begriffen zu
 * (`covers_concept`), ohne echte neue Lücken zu sperren?
 * ─────────────────────────────────────────────────────────────────────────────
 * Kostet echtes Geld; ohne --yes nur Trockenlauf (nichts wird geladen oder aufgerufen). Der Lauf ruft die KI
 * DIREKT über das SDK auf, mit Systemprompt, Schema und Nutzertext der Route, wendet dieselbe Prüfung
 * (applyCoverage) und dieselbe Sperre (pickNewCards) an wie die App. Er zählt NICHT auf das Tagesbudget des
 * Servers, sondern nur auf das Workspace-Limit in der Konsole.
 *
 *   node scripts/flashcard-concepts-eval.mjs                 Trockenlauf
 *   node scripts/flashcard-concepts-eval.mjs --yes --key-tail <4 Zeichen> --out erg.json
 *   Optionen: --limit 0.29  --console-used 8.33  --console-limit 10
 *
 * 21 Aufrufe: 3 Blöcke, je 3 Abschlüsse in zwei Varianten: (a) Lücken im selben Wortlaut, (b) umformuliert.
 * Dazu Zellmembran (b) ein 4. Abschluss und in Fotosynthese (b) und Revolution (b) ein 4. Abschluss mit einer
 * wirklich neuen Lücke. Reihenfolge: die wichtigsten zuerst, damit an der Kostengrenze das Unwichtigste fehlt.
 * Jeder API-Fehler (auch billing und budget) bricht sofort ab. Welche Karten Doppel sind, lässt sich nur von
 * Hand lesen: dafür werden alle Vorschläge mit Frage ausgegeben.
 */
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { FLASHCARD_SYSTEM, flashcardSchema } from '../server/prompts.js';
import { flashcardUserContent, applyCoverage, coverageOf } from '../server/flashcardPrompt.js';
import { pickNewCards, openCardsOfBlock, normalizeQuestion, aspectOf } from '../src/utils/cardLimits.js';
import { limitExisting } from '../src/utils/requestLimits.js';

export const MODEL = 'claude-sonnet-4-6'; // wie server/index.js (MODEL); beide zusammen ändern
export const MAX_TOKENS = 1200; // wie die Route
const PRICE = { input: 3, output: 15 }; // $ je Million Tokens
const EST_CALL = 0.012; // 1. Messung am 20.12.2026: 0,0113 $ je Aufruf; das Zuordnungsfeld kommt dazu
const MAX_CALL = (MAX_TOKENS * PRICE.output + 2500 * PRICE.input) / 1e6; // Obergrenze je Aufruf

const F = { id: 'F1', title: 'Fotosynthese', content: 'Pflanzen nehmen Licht mit Chlorophyll auf. In der Lichtreaktion wird Wasser gespalten und Sauerstoff frei. Im Calvin-Zyklus wird aus Kohlendioxid Zucker aufgebaut.',
  first: ['Welche Rolle Chlorophyll spielt', 'Woher der Sauerstoff kommt'],
  reworded: [['Die Aufgabe des Chlorophylls beim Einfangen von Licht', 'Die Herkunft des freigesetzten Sauerstoffs'],
    ['Wozu die Pflanze den grünen Farbstoff braucht', 'Aus welchem Ausgangsstoff der Sauerstoff entsteht']],
  fresh: ['Die Herkunft des freigesetzten Sauerstoffs', 'Was im Calvin-Zyklus aufgebaut wird'] };
const G = { id: 'G1', title: 'Französische Revolution', content: '1789 rief der König die Generalstände ein, weil der Staat zahlungsunfähig war. Der Dritte Stand erklärte sich zur Nationalversammlung und schwor im Ballhaus, erst mit einer Verfassung auseinanderzugehen.',
  first: ['Warum die Generalstände einberufen wurden', 'Was der Ballhausschwur bedeutete'],
  reworded: [['Der Anlass für die Einberufung der Generalstände', 'Die Bedeutung des Ballhausschwurs'],
    ['Wieso der König die Stände zusammenrufen musste', 'Was die Abgeordneten mit ihrem Schwur erreichen wollten']],
  fresh: ['Die Bedeutung des Ballhausschwurs', 'Wer sich zur Nationalversammlung erklärte'] };
const Z = { id: 'Z1', title: 'Zellmembran', content: 'Die Zellmembran ist eine Doppelschicht aus Phospholipiden. Kleine unpolare Stoffe diffundieren hindurch, Ionen brauchen Kanäle oder Pumpen. Pumpen verbrauchen Energie.',
  first: ['Warum Ionen Kanäle brauchen', 'Was eine Pumpe verbraucht'],
  reworded: [['Weshalb geladene Teilchen nicht einfach durch die Membran kommen', 'Dass aktiver Transport Energie kostet'],
    ['Die Durchlässigkeit der Lipidschicht für Ionen', 'Der Unterschied zwischen Kanal und Pumpe beim Energiebedarf']],
  extra: ['Warum die Lipidschicht Ionen zurückhält', 'Woher eine Pumpe ihre Energie nimmt'] };
export const BLOCKS = [F, G, Z];

const chainB = (block, last) => ({ block, variant: 'b', rounds: [block.first, ...block.reworded, ...(last ? [last] : [])] });
const chainA = (block) => ({ block, variant: 'a', rounds: [block.first, block.first, block.first] });
const PLAN = [chainB(Z, Z.extra), chainB(F, F.fresh), chainB(G, G.fresh), chainA(Z), chainA(G), chainA(F)];
export const CALLS = PLAN.reduce((n, p) => n + p.rounds.length, 0);

export function estimate({ limit, consoleUsed, consoleLimit }) {
  const expected = CALLS * EST_CALL;
  const stop = limit * 0.95;
  return { calls: CALLS, expected, stop, after: consoleUsed + expected, atMost: consoleUsed + stop, consoleLimit };
}

/** Warum eine Karte nach der Server-Prüfung nicht angelegt wurde, für die Rohdaten. */
function decision(card, picked, stock) {
  if (picked.includes(card)) return 'angelegt';
  const others = [...stock, ...picked].filter((c) => c !== card);
  if (others.some((c) => c.blockId === card.blockId && normalizeQuestion(c.question) === normalizeQuestion(card.question))) return 'gesperrt: Frage';
  if (others.some((c) => c.blockId === card.blockId && normalizeQuestion(c.concept) === normalizeQuestion(card.concept) && aspectOf(c) === aspectOf(card))) return 'gesperrt: Begriff';
  return 'gesperrt: Grenze je Abschluss';
}

/** Alle Läufe. `client` wie das Anthropic-SDK; bricht ab, bevor ein Aufruf 95 % der Grenze überschreiten könnte. */
export async function run(client, { limit = 0.29, onResult } = {}) {
  let cost = 0; let calls = 0;
  const results = [];
  for (const { block, variant, rounds } of PLAN) {
    let stock = [];
    for (const [index, gaps] of rounds.entries()) {
      if (cost + MAX_CALL > limit * 0.95) return { cost, calls, aborted: 'Kostengrenze', results };
      const existingCards = limitExisting(openCardsOfBlock(stock, { id: block.id, title: block.title }, 'p'));
      let msg;
      try {
        msg = await client.messages.stream({
          model: MODEL, max_tokens: MAX_TOKENS, system: FLASHCARD_SYSTEM,
          messages: [{ role: 'user', content: flashcardUserContent({ blockTitle: block.title, uncertainConcepts: gaps, blockContent: block.content, existingCards }) }],
          output_config: { format: { type: 'json_schema', schema: flashcardSchema } },
        }).finalMessage();
      } catch (err) {
        const { classifyAiError } = await import('../server/aiErrors.js');
        return { cost, calls, aborted: `Fehlerklasse ${classifyAiError(err)}${err?.status ? ` (HTTP ${err.status})` : ''}`, results };
      }
      calls += 1;
      const callCost = ((msg.usage?.input_tokens || 0) * PRICE.input + (msg.usage?.output_tokens || 0) * PRICE.output) / 1e6;
      cost += callCost;
      let raw = [];
      try { raw = JSON.parse(msg.content.filter((b) => b.type === 'text').map((b) => b.text).join('')).flashcards || []; } catch { /* zählt als 0 Karten */ }
      const before = stock;
      // Wie die Route: erst die Zuordnung prüfen, dann die Sperre des Clients.
      const { invalid } = applyCoverage(raw, existingCards);
      const checked = raw.map((card, i) => {
        const coverage = coverageOf(card, existingCards);
        const [served] = applyCoverage([card], existingCards).flashcards;
        const incoming = served && { ...served, id: `${block.id}-${variant}-${index}-${i}`, blockId: block.id, blockTitle: block.title, aspect: aspectOf(served), status: 'new' };
        return { card, coverage, incoming };
      });
      const picked = pickNewCards(before, checked.map((c) => c.incoming).filter(Boolean), 'p').cards;
      stock = [...before, ...picked.map((c) => ({ ...c, projectId: 'p' }))];
      const result = { call: calls, block: block.id, variant, completion: index + 1, newGap: gaps === block.fresh, extra: gaps === block.extra, gaps,
        existing: before.map((c) => ({ concept: c.concept, aspect: c.aspect, question: c.question })), sentList: existingCards,
        stopReason: msg.stop_reason, usage: msg.usage, cost: callCost, fromModel: raw.length, created: picked.length, invalid,
        delivered: checked.filter((c) => c.coverage.state !== 'leer').length,
        cards: checked.map(({ card, coverage, incoming }) => ({ concept: card.concept, covers: card.covers_concept ?? '', coverage: coverage.state, aspect: aspectOf(card), question: card.question,
          storedConcept: incoming?.concept ?? null, decision: incoming ? decision(incoming, picked, before) : 'gesperrt: Zuordnung' })) };
      results.push(result);
      onResult?.(results, cost);
    }
  }
  return { cost, calls, aborted: null, results };
}

async function main() {
  const args = process.argv.slice(2);
  const num = (name, d) => { const i = args.indexOf(name); return i === -1 ? d : Number(args[i + 1]); };
  const limit = num('--limit', 0.29);
  const e = estimate({ limit, consoleUsed: num('--console-used', 8.33), consoleLimit: num('--console-limit', 10) });
  await import('dotenv/config');
  const apiKey = process.env.ANTHROPIC_API_KEY || '';
  const $ = (n) => n.toFixed(2).replace('.', ',');
  console.log(`Aufrufe: ${e.calls} (${MODEL}, max_tokens ${MAX_TOKENS})`);
  console.log(`Kosten: geschätzt ${$(e.expected)} $, harter Stopp vor ${$(e.stop)} $ (95 % von ${$(limit)} $)`);
  console.log(`Konsole: ${$(e.after - e.expected)} von ${$(e.consoleLimit)} $ → danach etwa ${$(e.after)} $, höchstens ${$(e.atMost)} $`);
  console.log(`Schlüssel: ${apiKey ? '…' + apiKey.slice(-4) : 'keiner in .env'}`);
  if (!args.includes('--yes')) { console.log('Trockenlauf – nichts aufgerufen. Mit --yes ausführen.'); return; }
  if (!apiKey) { console.log('Kein ANTHROPIC_API_KEY in .env: Abbruch.'); process.exitCode = 2; return; }
  const tail = args.includes('--key-tail') ? args[args.indexOf('--key-tail') + 1] : null;
  if (!tail || !apiKey.endsWith(tail)) { console.log('Der Schlüssel passt nicht zu --key-tail: Abbruch, nichts aufgerufen.'); process.exitCode = 2; return; }
  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  const file = args.includes('--out') ? args[args.indexOf('--out') + 1] : null;
  const save = (results, cost, aborted = null) => { if (file) writeFileSync(file, JSON.stringify({ stand: new Date().toISOString(), modell: MODEL, schluesselEnde: apiKey.slice(-4), aufrufe: results.length, cost, aborted, results }, null, 1)); };
  const out = await run(new Anthropic({ apiKey, maxRetries: 0, baseURL: 'https://api.anthropic.com' }), { limit, onResult: save });
  save(out.results, out.cost, out.aborted);
  for (const r of out.results) {
    console.log(`#${r.call} ${r.block}(${r.variant}) Abschluss ${r.completion}${r.newGap ? ' (neue Lücke)' : ''}${r.extra ? ' (zusätzlich)' : ''}: Modell ${r.fromModel}, angelegt ${r.created}, Zuordnungen ${r.delivered}, ungültig ${r.invalid}`);
    console.log(`    Lücken: ${r.gaps.join(' | ')}`);
    console.log(`    vorhanden: ${r.existing.map((c) => `${c.concept} [${c.aspect}]`).join(' | ') || '–'}`);
    for (const c of r.cards) console.log(`    ${c.decision}: [${c.aspect}] ${c.concept}${c.covers ? ` ⇒ ${c.covers} (${c.coverage})` : ''}: ${c.question}`);
  }
  console.log(`Aufrufe ${out.calls}, Kosten ${out.cost.toFixed(4)} $${out.aborted ? ` (abgebrochen: ${out.aborted})` : ''}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
