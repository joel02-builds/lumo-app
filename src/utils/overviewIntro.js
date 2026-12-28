// Die Überblickskarte ist keine eigene Station mehr: Steht sie vorn und folgt mindestens eine weitere Karte, erscheint ihr
// Text als Einleitung über der ersten Lernkarte. Nur Anzeige: Die gespeicherte Liste und ihre Reihenfolge bleiben, wie sie sind.

/** Die Überblickskarte, die als Einleitung gezeigt wird, sonst null (kein Überblick vorn, oder er ist die einzige Karte). */
export function introOf(cards) {
  const [first, second] = Array.isArray(cards) ? cards : [];
  return second && String(first?.concept ?? '').trim() === 'Überblick' ? first : null;
}

/** Stelle der ersten Lernkarte in der Liste. Zähler und Punkte ziehen sie ab. */
export const firstCardIndex = (cards) => (introOf(cards) ? 1 : 0);
