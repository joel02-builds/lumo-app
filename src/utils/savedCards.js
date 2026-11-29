// Gespeicherte Karten eines Blocks wiederverwenden statt bei jedem Start neu zu erzeugen
// (jede Erzeugung ist ein bezahlter KI-Aufruf und dauert oft 20–50 s).
// Nur vollständige Karten; bei allem anderen wird neu erzeugt. Liest nur, ändert nichts.
const filled = (v) => typeof v === 'string' && v.trim().length > 0;

export function getReusableCards(block) {
  const cards = block?.cards;
  if (!Array.isArray(cards) || cards.length === 0) return null;
  const complete = cards.every((c) => c && filled(c.concept) && filled(c.explanation) && filled(c.question));
  return complete ? cards : null;
}
