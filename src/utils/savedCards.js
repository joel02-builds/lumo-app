// Gespeicherte Karten eines Blocks wiederverwenden statt bei jedem Start neu zu erzeugen
// (jede Erzeugung ist ein bezahlter KI-Aufruf und dauert oft 20–50 s).
// Nur vollständige Karten; bei allem anderen wird neu erzeugt. Liest nur, ändert nichts.
import { safeVisual } from './aiResponse.js';

const filled = (v) => typeof v === 'string' && v.trim().length > 0;

export function getReusableCards(block) {
  const cards = block?.cards;
  if (!Array.isArray(cards) || cards.length === 0) return null;
  const complete = cards.every((c) => c && filled(c.concept) && filled(c.explanation) && filled(c.question));
  if (!complete) return null;
  // Gespeicherte Karten laufen nicht durch lumoApi: Bild-Daten hier gleich absichern (nur im Speicher, nichts wird geschrieben).
  const safe = cards.map(safeVisual);
  return safe.every((c, i) => c === cards[i]) ? cards : safe;
}
