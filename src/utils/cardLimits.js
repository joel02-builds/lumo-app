// Karteninflation: Wer denselben Block mehrmals abschließt, bekam jedes Mal neue Karten (10 Abschlüsse
// = 40 Karten, alle sofort fällig). Zwei Regeln, die nichts löschen oder ändern, sie legen nur nicht an:
//  1. Eine neue Karte mit derselben Frage wie eine vorhandene Karte desselben Blocks entsteht nicht.
//  2. Ein Abschluss legt höchstens MAX_NEW_CARDS_PER_COMPLETION neue Karten an.
// Eine Obergrenze je Block gibt es bewusst nicht: Ohne Messung am echten Modell ist offen, ob sie nötig ist.
export const MAX_NEW_CARDS_PER_COMPLETION = 5;

/** Frage zum Vergleichen: Kleinbuchstaben, ohne Satzzeichen, Leerraum zusammengezogen. */
export function normalizeQuestion(question) {
  if (typeof question !== 'string') return '';
  return question.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
}

// Derselbe Block: gleiche Blocknummer und gleicher Titel. Die Nummer allein reicht nicht, jedes Fach
// beginnt wieder bei 1. Karten ohne Blocknummer werden nie als Duplikat erkannt.
const sameBlock = (a, b) => a.blockId != null && a.blockId === b.blockId && (a.blockTitle ?? '') === (b.blockTitle ?? '');

/**
 * Wählt aus den neuen Karten die, die wirklich angelegt werden. Ändert nichts an `existing`.
 * @returns {{ cards: object[], skippedSameQuestion: number, skippedLimit: number }}
 */
export function pickNewCards(existing, incoming) {
  const seenIds = new Set(existing.map((c) => c.id));
  const questionsByCard = existing.filter((c) => normalizeQuestion(c.question) !== '');
  const picked = [];
  let skippedSameQuestion = 0;
  for (const card of incoming) {
    if (seenIds.has(card.id)) continue; // schon bekannt oder doppelt im selben Schub (wie bisher)
    seenIds.add(card.id);
    const q = normalizeQuestion(card.question);
    const duplicate = q !== '' && [...questionsByCard, ...picked].some((c) => sameBlock(c, card) && normalizeQuestion(c.question) === q);
    if (duplicate) { skippedSameQuestion += 1; continue; }
    picked.push(card);
  }
  const cards = picked.slice(0, MAX_NEW_CARDS_PER_COMPLETION);
  return { cards, skippedSameQuestion, skippedLimit: picked.length - cards.length };
}
