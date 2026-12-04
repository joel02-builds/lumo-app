/**
 * Anzeige-Schwierigkeit einer Karteikarte: 'leicht' | 'mittel' | 'schwer'.
 *
 * Bis Dezember 2026 hat calculateNextReview das Feld `difficulty` mit dem FSRS-Wert (Zahl 1–10)
 * überschrieben. Die Karte zeigte dann z. B. „2.11810397“ statt „leicht“. Seit dem Fix steht der
 * FSRS-Wert nur noch unter `fsrs.difficulty`.
 *
 * Gespeicherte Karten mit Zahl werden bewusst NICHT umgeschrieben (keine Migration, echte Nutzerdaten):
 * Die Zahl wird hier nur für die Anzeige übersetzt. Die Planung liest ausschließlich `card.fsrs`,
 * die Fälligkeiten ändern sich dadurch nicht (tests/fsrs-difficulty.test.js).
 */
export const DIFFICULTY_LEVELS = ['leicht', 'mittel', 'schwer'];

// FSRS-Difficulty reicht von 1 (leicht) bis 10 (schwer); Startwert nach „Gut“ liegt bei etwa 5.
const FSRS_EASY_BELOW = 4;
const FSRS_HARD_FROM = 7;
const FALLBACK_LEVEL = 'mittel';

export function displayDifficulty(card) {
  const value = card?.difficulty;
  if (DIFFICULTY_LEVELS.includes(value)) return value;
  const n = typeof value === 'number' ? value : Number.parseFloat(value);
  if (!Number.isFinite(n)) return FALLBACK_LEVEL;
  if (n < FSRS_EASY_BELOW) return 'leicht';
  if (n < FSRS_HARD_FROM) return 'mittel';
  return 'schwer';
}

/** Sortierschlüssel: schwer zuerst (0), dann mittel (1), dann leicht (2). */
export function difficultyRank(card) {
  return { schwer: 0, mittel: 1, leicht: 2 }[displayDifficulty(card)];
}
