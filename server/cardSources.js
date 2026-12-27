/**
 * Belegstellen: Jede Frage einer Lernkarte nennt die Sätze, die sie beantworten
 * ─────────────────────────────────────────────────────────────────────────────
 * Gemessen am 27.12.2026: Die KI fragte nach Gründen, die der Text nicht nennt, und erfand die Antwort dazu (docs/KLAERUNG-2026-12-27.md).
 * Ein Verbot im Prompt allein hat nicht gereicht. Darum nummeriert der Server die Sätze des Blocks, und die KI nennt zu jeder Frage
 * die Nummern. Nummern statt Zitat: Ein Zitat kostet Platz, und schon ein umgestelltes Wort würde eine gute Frage kosten.
 *
 * Fehlt die Nummer oder gibt es den Satz nicht (dann gilt die ganze Angabe nicht), bleibt die Karte. Nur die Frage wird ersetzt, eine Warum-Frage (Zugabe) entfällt.
 * Ausnahme: die feste Frage der Überblick-Karte. Sie passt zu jedem Block, und die App zeigt sie auf der ersten Karte gar nicht.
 * Grenze: Die Nummer zeigt, dass es den Satz gibt, nicht, dass er die Frage wirklich beantwortet.
 *
 * Die Nummern gehen nie an den Client, gespeicherte Karten sehen also aus wie bisher.
 */
import { splitSentences } from './materialGuard.js';
import { OVERVIEW_QUESTION } from './prompts.js';

/** Sätze des Blocks, ohne leere Zeilen und reine Trennzeichen */
export const sentencesOf = (content) => splitSentences(String(content ?? '')).map((s) => s.trim()).filter((s) => /[\p{L}\p{N}]/u.test(s));

/** Nutzertext für /api/generate-cards. Route und Messskripte (scripts/) schicken dasselbe. */
export function cardsUserContent({ blockTitle, difficulty, blockContent }) {
  return `Block: ${blockTitle}\nSchwierigkeit: ${difficulty}\nInhalt, Satz für Satz nummeriert:\n${sentencesOf(blockContent).map((s, i) => `S${i + 1}: ${s}`).join('\n')}`;
}

const filled = (v) => typeof v === 'string' && v.trim() !== '';
const isOverview = (card) => card.concept.trim() === 'Überblick';
const isProven = (list, count) => Array.isArray(list) && list.length > 0 && list.every((n) => Number.isInteger(n) && n >= 1 && n <= count);

/** Die Frage, die immer passt. „Überblick“ ist kein Begriff, dort steht der Titel des Blocks. */
export const openQuestion = (concept, blockTitle) => `Erklär in eigenen Worten: ${isOverview({ concept }) && filled(blockTitle) ? blockTitle.trim() : concept.trim()}`;

/**
 * Belegstellen prüfen und entfernen. Verändert die Eingabe nicht und lässt keine Karte weg.
 * @returns {{ data: unknown, log?: { questions_replaced: number, why_dropped: number } }} log: nur Zahlen, für die [AI]-Zeile
 */
export function applySources(data, { blockTitle, blockContent }) {
  if (!data || typeof data !== 'object' || !Array.isArray(data.cards)) return { data };
  const count = sentencesOf(blockContent).length;
  let replaced = 0; let dropped = 0;
  const cards = data.cards.map((card) => {
    if (!card || typeof card !== 'object') return card;
    const { question_sources: sources, why_sources: whySources, ...next } = card;
    // Ohne Begriff oder Erklärung lässt sich nichts ersetzen; so eine Karte zeigt der Client nicht (checkCards).
    const isFixed = filled(next.concept) && isOverview(next) && next.question === OVERVIEW_QUESTION;
    if (!isFixed && filled(next.concept) && filled(next.explanation) && !(filled(next.question) && isProven(sources, count))) {
      next.question = openQuestion(next.concept, blockTitle);
      next.model_answer = next.explanation.replaceAll('**', '');
      replaced += 1;
    }
    if (filled(next.why_question) && !isProven(whySources, count)) { delete next.why_question; dropped += 1; }
    return next;
  });
  return { data: { ...data, cards }, log: { questions_replaced: replaced, why_dropped: dropped } };
}
