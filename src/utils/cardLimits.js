// Karteninflation: Wer denselben Block mehrmals abschließt, bekam jedes Mal neue Karten (10 Abschlüsse
// = 40 Karten, alle sofort fällig). Drei Regeln, die nichts löschen oder ändern, sie legen nur nicht an:
//  1. Eine neue Karte mit derselben Frage wie eine vorhandene Karte desselben Blocks entsteht nicht.
//  2. Ebenso nicht, wenn im selben Fach und Block schon eine OFFENE Karte mit gleichem Begriff und gleicher
//     Art liegt (docs/PLAN-KARTEN-IDENTITAET.md, Schritt 3). Erkannt werden nur gleiche normalisierte Begriffe.
//  3. Ein Abschluss legt höchstens MAX_NEW_CARDS_PER_COMPLETION neue Karten an.
// Eine Obergrenze je Block gibt es bewusst nicht: Ohne Messung am echten Modell ist offen, ob sie nötig ist.
export const MAX_NEW_CARDS_PER_COMPLETION = 5;

const START = '(?<=^|[\\s([{*–\\u2014-])';
const QUOTED = [new RegExp(`${START}["„“”‟«»]+([^"„“”‟«»]+)["“”«»]+(?![\\p{L}\\p{N}(])`, 'gu'), new RegExp(`${START}['‚‘’›‹]([^'‚‘’›‹]+)['‘’‹›](?![\\p{L}\\p{N}('‘’])`, 'gu')];
// Striche hinter einem Formelzeichen oder vor einer Klammer: f', f''(x), sin'(x), 24". Ein Apostroph (geht's, Hans') ist keiner.
const PRIMES = /(?:(?<=(?<![\p{L}\p{N}])\p{L}[\p{N}₀-₉]*|\p{N}|[)\]}])['’‘´′″"“”]+(?!\p{L}{2})|(?<=\p{L})['’‘´′″"“”]+(?=\()|(?<=\p{L})(?:''|’’|´´|‘‘|′′|″)['’´′]*)/gu;

/**
 * Zitatzeichen weg, Striche einer Formel einheitlich als ′: f'(x) und f''(x) sind verschieden, f''(x), f’’(x) und f"(x) dasselbe.
 * Nur zum Vergleichen, gespeichert wird das nie.
 */
export function plainMarks(text) {
  const unquoted = QUOTED.reduce((t, re) => t.replace(re, '$1'), String(text ?? ''));
  return unquoted.replace(PRIMES, (marks) => [...marks].map((m) => (/[″"“”]/.test(m) ? '′′' : '′')).join(''));
}

/** Frage zum Vergleichen: Kleinbuchstaben, ohne Satzzeichen, Leerraum zusammengezogen. Striche und + = < > # zählen (n + 1, C++). */
export function normalizeQuestion(question) {
  if (typeof question !== 'string') return '';
  return plainMarks(question).toLowerCase().replace(/[+=<>≤≥≠±#]/g, ' $& ').replace(/[^\p{L}\p{N}′+=<>≤≥≠±#\s]/gu, ' ').replace(/\s+/g, ' ').trim();
}

// Derselbe Block: gleiche Blocknummer und gleicher Titel. Die Nummer allein reicht nicht, jedes Fach
// beginnt wieder bei 1. Karten ohne Blocknummer werden nie als Duplikat erkannt.
const sameBlock = (a, b) => a.blockId != null && a.blockId === b.blockId && (a.blockTitle ?? '') === (b.blockTitle ?? '');

/** Art einer Karte. Alte Karten haben keine: „verstehen“. */
export const aspectOf = (card) => (card?.aspect === 'anwenden' ? 'anwenden' : 'verstehen');

// Offen und im selben Fach: nicht gemeistert, projectId passt oder fehlt (alte Karte).
const openInSubject = (c, projectId) => c.status !== 'mastered' && (!c.projectId || c.projectId === projectId);

/** Offene Karteikarten eines Blocks im aktuellen Fach: die Sperre prüft sie, der Prompt bekommt sie genannt. */
export function openCardsOfBlock(cards, block, projectId) {
  const probe = { blockId: block?.id, blockTitle: block?.title };
  return (cards || []).filter((c) => c && sameBlock(c, probe) && openInSubject(c, projectId));
}

/**
 * Wählt aus den neuen Karten die, die wirklich angelegt werden. Ändert nichts an `existing`.
 * `projectId` ist das Fach, das die neuen Karten bekommen werden.
 * @returns {{ cards: object[], skippedSameQuestion: number, skippedSameConcept: number, skippedLimit: number }}
 */
export function pickNewCards(existing, incoming, projectId) {
  const seenIds = new Set(existing.map((c) => c.id));
  const questionsByCard = existing.filter((c) => normalizeQuestion(c.question) !== '');
  const picked = [];
  let skippedSameQuestion = 0;
  let skippedSameConcept = 0;
  for (const card of incoming) {
    if (seenIds.has(card.id)) continue; // schon bekannt oder doppelt im selben Schub (wie bisher)
    seenIds.add(card.id);
    const q = normalizeQuestion(card.question);
    const duplicate = q !== '' && [...questionsByCard, ...picked].some((c) => sameBlock(c, card) && normalizeQuestion(c.question) === q);
    if (duplicate) { skippedSameQuestion += 1; continue; }
    const concept = normalizeQuestion(card.concept);
    if (concept !== '' && [...existing, ...picked].some((c) => sameBlock(c, card) && openInSubject(c, projectId)
      && normalizeQuestion(c.concept) === concept && aspectOf(c) === aspectOf(card))) { skippedSameConcept += 1; continue; }
    picked.push(card);
  }
  const cards = picked.slice(0, MAX_NEW_CARDS_PER_COMPLETION);
  return { cards, skippedSameQuestion, skippedSameConcept, skippedLimit: picked.length - cards.length };
}
