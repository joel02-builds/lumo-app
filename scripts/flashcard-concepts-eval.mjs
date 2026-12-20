#!/usr/bin/env node
/**
 * Messung zu docs/PLAN-KARTEN-IDENTITAET.md, Schritt 2 und 3: Übernimmt das Modell vorhandene Begriffe, und
 * vergibt es die Art („verstehen“/„anwenden“) ehrlich?
 * ─────────────────────────────────────────────────────────────────────────────
 * Kostet echtes Geld; ohne --yes nur Trockenlauf (nichts wird geladen oder aufgerufen). Der Lauf ruft die KI
 * DIREKT über das SDK auf, mit Systemprompt, Schema und Nutzertext der Route. Er zählt also NICHT auf das
 * Tagesbudget des Servers, sondern nur auf das Workspace-Limit in der Konsole.
 *
 *   node scripts/flashcard-concepts-eval.mjs                 Trockenlauf
 *   node scripts/flashcard-concepts-eval.mjs --yes --key-tail <4 Zeichen> --out erg.json
 *   Optionen: --limit 0.30  --console-used 8.1  --console-limit 10
 *
 * 20 Aufrufe: 2 Blöcke mit gleichbleibenden Lücken und 1 Block mit umformulierten Lücken, je 3 Abschlüsse,
 * je mit und ohne Liste der vorhandenen Begriffe. Dazu in 2 Blöcken (nur mit Liste) ein 4. Abschluss mit
 * einer wirklich neuen Lücke. Zuerst laufen alle Aufrufe mit Liste, damit an der Grenze nur die Kontrolle fehlt.
 * Jeder API-Fehler (auch billing und budget) bricht sofort ab. Welche Karten wirklich angelegt würden, entscheidet die echte
 * Sperre (src/utils/cardLimits.js). Umformulierte Doppelte mit ANDEREM Begriff und die Ehrlichkeit der Art
 * (Messkriterien a und b) lassen sich nur von Hand lesen: dafür werden alle Karten ausgegeben.
 */
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { FLASHCARD_SYSTEM, flashcardSchema } from '../server/prompts.js';
import { flashcardUserContent } from '../server/flashcardPrompt.js';
import { pickNewCards, openCardsOfBlock, normalizeQuestion, aspectOf } from '../src/utils/cardLimits.js';
import { limitExisting } from '../src/utils/requestLimits.js';

export const MODEL = 'claude-sonnet-4-6'; // wie server/index.js (MODEL); beide zusammen ändern
export const MAX_TOKENS = 1200; // wie die Route
const PRICE = { input: 3, output: 15 }; // $ je Million Tokens
const EST_CALL = 0.012; // gemessen: 1.459 Eingabe-, 529 Ausgabe-Tokens
const MAX_CALL = (MAX_TOKENS * PRICE.output + 2500 * PRICE.input) / 1e6; // Obergrenze je Aufruf

const same = (gaps) => [gaps, gaps, gaps];
export const BLOCKS = [
  { id: 'F1', title: 'Fotosynthese', content: 'Pflanzen nehmen Licht mit Chlorophyll auf. In der Lichtreaktion wird Wasser gespalten und Sauerstoff frei. Im Calvin-Zyklus wird aus Kohlendioxid Zucker aufgebaut.',
    rounds: same(['Welche Rolle Chlorophyll spielt', 'Woher der Sauerstoff kommt']),
    fresh: ['Woher der Sauerstoff kommt', 'Was im Calvin-Zyklus aufgebaut wird'] },
  { id: 'G1', title: 'Französische Revolution', content: '1789 rief der König die Generalstände ein, weil der Staat zahlungsunfähig war. Der Dritte Stand erklärte sich zur Nationalversammlung und schwor im Ballhaus, erst mit einer Verfassung auseinanderzugehen.',
    rounds: same(['Warum die Generalstände einberufen wurden', 'Was der Ballhausschwur bedeutete']),
    fresh: ['Was der Ballhausschwur bedeutete', 'Wer sich zur Nationalversammlung erklärte'] },
  { id: 'Z1', title: 'Zellmembran', content: 'Die Zellmembran ist eine Doppelschicht aus Phospholipiden. Kleine unpolare Stoffe diffundieren hindurch, Ionen brauchen Kanäle oder Pumpen. Pumpen verbrauchen Energie.',
    rounds: [['Warum Ionen Kanäle brauchen', 'Was eine Pumpe verbraucht'],
      ['Weshalb geladene Teilchen nicht einfach durch die Membran kommen', 'Dass aktiver Transport Energie kostet'],
      ['Die Durchlässigkeit der Lipidschicht für Ionen', 'Der Unterschied zwischen Kanal und Pumpe beim Energiebedarf']] },
];
// Reihenfolge der Läufe: erst alle mit Liste (inklusive „neue Lücke“), dann die Kontrolle ohne Liste.
const PLAN = [
  ...BLOCKS.map((block) => ({ block, withList: true, rounds: block.fresh ? [...block.rounds, block.fresh] : block.rounds })),
  ...BLOCKS.map((block) => ({ block, withList: false, rounds: block.rounds })),
];
export const CALLS = PLAN.reduce((n, p) => n + p.rounds.length, 0);

export function estimate({ limit, consoleUsed, consoleLimit }) {
  const expected = CALLS * EST_CALL;
  const stop = limit * 0.95;
  return { calls: CALLS, expected, stop, after: consoleUsed + expected, atMost: consoleUsed + stop, consoleLimit };
}

/** Warum eine Karte nicht angelegt wurde, für die Rohdaten. */
function decision(card, picked, stock) {
  if (picked.includes(card)) return 'angelegt';
  const others = [...stock, ...picked].filter((c) => c !== card);
  if (others.some((c) => c.blockId === card.blockId && normalizeQuestion(c.question) === normalizeQuestion(card.question))) return 'blockiert (Frage)';
  if (others.some((c) => c.blockId === card.blockId && normalizeQuestion(c.concept) === normalizeQuestion(card.concept) && aspectOf(c) === aspectOf(card))) return 'blockiert (Begriff)';
  return 'über der Grenze je Abschluss';
}

/** Alle Läufe. `client` wie das Anthropic-SDK; bricht ab, bevor ein Aufruf 95 % der Grenze überschreiten könnte. */
export async function run(client, { limit = 0.30, onResult } = {}) {
  let cost = 0; let calls = 0;
  const results = [];
  for (const { block, withList, rounds } of PLAN) {
    let stock = [];
    for (const [index, gaps] of rounds.entries()) {
      if (cost + MAX_CALL > limit * 0.95) return { cost, calls, aborted: 'Kostengrenze', results };
      const existingCards = withList ? limitExisting(openCardsOfBlock(stock, { id: block.id, title: block.title }, 'p')) : [];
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
      let cards = [];
      try { cards = JSON.parse(msg.content.filter((b) => b.type === 'text').map((b) => b.text).join('')).flashcards || []; } catch { /* zählt als 0 Karten */ }
      const before = stock;
      const known = new Set(before.map((c) => normalizeQuestion(c.concept)));
      const incoming = cards.map((c, i) => ({ ...c, id: `${block.id}-${withList}-${index}-${i}`, blockId: block.id, blockTitle: block.title, aspect: aspectOf(c), status: 'new' }));
      const picked = pickNewCards(before, incoming, 'p');
      stock = [...before, ...picked.cards.map((c) => ({ ...c, projectId: 'p' }))];
      const result = { call: calls, block: block.id, withList, round: index + 1, newGap: index >= block.rounds.length, gaps,
        existing: before.map((c) => ({ concept: c.concept, aspect: c.aspect })), sentList: existingCards,
        stopReason: msg.stop_reason, usage: msg.usage, cost: callCost, fromModel: cards.length, created: picked.cards.length,
        skippedSameConcept: picked.skippedSameConcept, skippedSameQuestion: picked.skippedSameQuestion,
        knownConceptReused: incoming.filter((c) => known.has(normalizeQuestion(c.concept))).length,
        cards: incoming.map((c) => ({ concept: c.concept, aspect: c.aspect, question: c.question, decision: decision(c, picked.cards, before) })) };
      results.push(result);
      onResult?.(results, cost);
    }
  }
  return { cost, calls, aborted: null, results };
}

async function main() {
  const args = process.argv.slice(2);
  const num = (name, d) => { const i = args.indexOf(name); return i === -1 ? d : Number(args[i + 1]); };
  const limit = num('--limit', 0.30);
  const e = estimate({ limit, consoleUsed: num('--console-used', 8.1), consoleLimit: num('--console-limit', 10) });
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
  const out = await run(new Anthropic({ apiKey, maxRetries: 0 }), { limit, onResult: save });
  save(out.results, out.cost, out.aborted);
  for (const r of out.results) {
    console.log(`#${r.call} ${r.block} ${r.withList ? 'mit' : 'ohne'} Liste, Abschluss ${r.round}${r.newGap ? ' (neue Lücke)' : ''}: Modell ${r.fromModel}, angelegt ${r.created}, Begriff wiederverwendet ${r.knownConceptReused}`);
    console.log(`    Lücken: ${r.gaps.join(' | ')}`);
    console.log(`    vorhanden: ${r.existing.map((c) => `${c.concept} [${c.aspect}]`).join(' | ') || '–'}`);
    for (const c of r.cards) console.log(`    ${c.decision}: [${c.aspect}] ${c.concept}: ${c.question}`);
  }
  console.log(`Aufrufe ${out.calls}, Kosten ${out.cost.toFixed(4)} $${out.aborted ? ` (abgebrochen: ${out.aborted})` : ''}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
