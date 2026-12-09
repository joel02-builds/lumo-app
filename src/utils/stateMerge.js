/**
 * Karten zweier Stände zusammenführen (F009, Variante A)
 * ─────────────────────────────────────────────────────────────────────────────
 * mergeStates (serverSync.js) wählt den Stand mit mehr Fortschritt und ersetzt bisher ALLES durch
 * ihn. Dabei gingen Karten verloren, die nur der andere Stand kannte, und Wiederholungen von Karten,
 * die dort weiter waren (F2-05: Karte y fiel von 4 auf 1 Wiederholung, ihr Fälligkeitsdatum mit).
 *
 * Regel (wie beim Tab-Abgleich, tabSync.resolveSnapshots): Der Gewinner bleibt, wie er ist. Dazu:
 *   • je Karte (gleiche id) gilt die „weitere“ (mehr Wiederholungen, bei Gleichstand späteres
 *     lastReviewed) – als GANZES Kartenobjekt, keine Feld-Mischung; Fälligkeit, FSRS-Werte und Anzeige-
 *     difficulty bleiben so zusammen. Alt-Karten (SM-2, Zahl in difficulty) bleiben unverändert.
 *   • Karten, die nur der Verlierer kennt, werden angehängt (Reihenfolge des Gewinners bleibt).
 * Verändert die Eingaben nicht; gibt dieselbe Liste zurück, wenn sich nichts ändert.
 *
 * Grenze (bewusst): Es gibt keine Löschmarkierungen. Eine Karte, die auf einer Seite gelöscht wurde,
 * kommt zurück, wenn die andere Seite sie noch hat (Entwurf F009 Stufe 2, Szenario 12).
 */
import { cardReps } from './progress.js';

/** Ist `b` für dieselbe Karte „weiter“ als `a`? */
export function isFurther(a, b) {
  const ra = cardReps(a), rb = cardReps(b);
  if (rb !== ra) return rb > ra;
  const ta = Date.parse(a?.lastReviewed) || 0, tb = Date.parse(b?.lastReviewed) || 0;
  return tb > ta;
}

/** @returns {Array} die zusammengeführte Kartenliste; `winner` selbst, wenn nichts zu ändern ist */
export function mergeCardLists(winner, loser) {
  if (!Array.isArray(loser) || loser.length === 0) return winner;
  const base = Array.isArray(winner) ? winner : [];

  const loserById = new Map();
  for (const c of loser) if (c && c.id != null && !loserById.has(c.id)) loserById.set(c.id, c);

  let changed = false;
  const winnerIds = new Set();
  const merged = base.map((c) => {
    if (c && c.id != null) winnerIds.add(c.id);
    const o = c && c.id != null ? loserById.get(c.id) : undefined;
    if (o && isFurther(c, o)) { changed = true; return o; }
    return c;
  });
  for (const [id, c] of loserById) {
    if (!winnerIds.has(id)) { merged.push(c); changed = true; }
  }
  return changed ? merged : winner;   // Karten ohne id lassen sich nicht zuordnen und werden nicht übernommen
}

/**
 * Bringt `payloadCards` etwas, das `stateCards` fehlt? Eine unbekannte Karte, oder eine bekannte, die weiter ist
 * (bei gleicher Wiederholungszahl zählt das spätere lastReviewed). Reducer: dann nicht verwerfen.
 */
export function hasNewerCards(payloadCards, stateCards) {
  if (!Array.isArray(payloadCards) || payloadCards.length === 0) return false;
  const byId = new Map();
  for (const c of Array.isArray(stateCards) ? stateCards : []) if (c && c.id != null && !byId.has(c.id)) byId.set(c.id, c);
  return payloadCards.some((c) => {
    if (!c || c.id == null) return false;
    const mine = byId.get(c.id);
    return mine === undefined || isFurther(mine, c);
  });
}
