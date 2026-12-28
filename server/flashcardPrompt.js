/**
 * Nutzertext für /api/generate-flashcards, an einer Stelle: Route und Messskript (scripts/) schicken dasselbe.
 *
 * existingCards: Begriff und Art der offenen Karteikarten dieses Blocks. Ohne die Liste (ältere App-Version,
 * erster Abschluss) ist der Text genau wie früher. Plan: docs/PLAN-KARTEN-IDENTITAET.md, Schritt 2.
 */
// Dieselbe Normalisierung und Art-Regel wie die Sperre im Client. cardLimits.js hat keine Importe.
import { normalizeQuestion, aspectOf } from '../src/utils/cardLimits.js';

const oneLine = (s) => s.replace(/\s+/g, ' ').trim();

/**
 * Zuordnung des Modells (`covers_concept`: „diese Karte deckt den vorhandenen Begriff X ab“) gegen die
 * GESCHICKTE Liste prüfen. Mehr als die Liste kennt der Server nicht; dass darin nur Begriffe desselben
 * Blocks und Fachs stehen, stellt der Client sicher (openCardsOfBlock). Warum: Der Begriffs-Vergleich erkennt
 * eine umformulierte Lücke nicht (Messung 20.12.2026), das Modell kann sie zuordnen.
 *   leer      nichts angegeben (auch: nur Leerraum)
 *   ungültig  der Begriff steht nicht in der Liste
 *   gültig    `concept` ist die Schreibweise der Liste; `covered`: es gibt ihn schon in derselben Art
 */
export function coverageOf(card, existingCards) {
  const wanted = normalizeQuestion(card?.covers_concept);
  if (!wanted) return { state: 'leer' };
  const matches = (existingCards || []).filter((c) => normalizeQuestion(c?.concept) === wanted);
  if (!matches.length) return { state: 'ungültig' };
  return { state: 'gültig', concept: matches[0].concept, covered: matches.some((c) => aspectOf(c) === aspectOf(card)) };
}

/**
 * Wendet die Zuordnung an. Gültig und gleiche Art: die Karte entfällt. Gültig und andere Art: die Karte bleibt
 * und übernimmt den vorhandenen Begriff, damit die Begriffs-Sperre sie beim nächsten Mal erkennt. Leer oder
 * ungültig: die Karte bleibt, wie sie ist. Das Hilfsfeld geht nie an den Client, es wird also nicht gespeichert.
 */
export function applyCoverage(flashcards, existingCards) {
  const kept = [];
  let invalid = 0;
  for (const card of flashcards || []) {
    const { covers_concept: _unused, ...rest } = card || {};
    const coverage = coverageOf(card, existingCards);
    if (coverage.state === 'ungültig') invalid += 1;
    if (coverage.state !== 'gültig') kept.push(rest);
    else if (!coverage.covered) kept.push({ ...rest, concept: coverage.concept });
  }
  return { flashcards: kept, invalid };
}

/** Ein Block hat bis etwa 150 Wörter (rund 1.200 Zeichen, prompts.js). Vorher waren es 1.000: Der Rest wäre still verloren gegangen. */
export const MAX_CONTEXT_CHARS = 4000;

export function flashcardUserContent({ blockTitle, uncertainConcepts, blockContent, existingCards }) {
  const gaps = (uncertainConcepts || []).map((c, i) => `${i + 1}. ${c}`).join('\n');
  const known = (existingCards || [])
    .filter((c) => typeof c?.concept === 'string' && oneLine(c.concept) !== '')
    .map((c) => `- ${oneLine(c.concept)} (${c.aspect === 'anwenden' ? 'anwenden' : 'verstehen'})`);
  const list = known.length ? `\nVorhandene Karteikarten dieses Blocks (Begriff und Art):\n${known.join('\n')}` : '';
  return `Block: ${blockTitle}\nNoch unsichere Konzepte:\n${gaps}${list}\nKontext: ${blockContent?.slice(0, MAX_CONTEXT_CHARS) || ''}`;
}
