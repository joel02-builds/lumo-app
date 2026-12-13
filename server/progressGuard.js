/**
 * Schutz vor Überschreiben mit weniger Fortschritt (POST /api/state)
 * ─────────────────────────────────────────────────────────────────────────────
 * Der Server speichert einen Stand je Sitzung und hat ihn bisher blind ersetzt. Ein leerer, alter oder
 * frisch gestarteter Client konnte so den Lernstand löschen.
 *
 * Abgelehnt wird, wenn dem neuen Stand etwas fehlt, das im gespeicherten steht und das die App beim
 * normalen Benutzen nie wegnimmt:
 *   • alles (keine Blöcke, Fächer und Karten mehr),
 *   • ein erledigter Block (Nummer + Titel, im aktiven Fach oder in einem gespeicherten),
 *   • abgeschlossene Sitzungen (Zähler),
 *   • Wiederholungen einer Karte oder eine wiederholte Karte selbst.
 *     Ausnahme: Die Zählung beginnt neu (höchstens 1) UND die Karte wurde später wiederholt. Das macht
 *     FSRS selbst, wenn eine Karte defekt ist (fsrs.js: fsrs = null) – sonst käme die defekte immer zurück.
 * Absichtliches Löschen (Fach, Karte, Backup-Import) nimmt den Weg POST /api/state/replace.
 *
 * Bewusst ohne Abhängigkeiten und ohne Fortschritts-„Summe“: Fachwechsel verschieben Blöcke zwischen
 * „aktiv“ und „gespeichert“ und dürfen nicht wie ein Verlust aussehen.
 */
const list = (v) => (Array.isArray(v) ? v.filter(Boolean) : []);

function completedKeys(state) {
  const keys = new Set();
  for (const blocks of [list(state.blocks), ...list(state.projects).map((p) => list(p.blocks))]) {
    for (const b of blocks) if (b.status === 'completed') keys.add(`${b.id}|${b.title}`);
  }
  return keys;
}

const reps = (card) => {
  const n = card?.fsrs?.reps ?? card?.reps;
  return Number.isFinite(n) && n > 0 ? n : 0;
};

const reviewedAt = (card) => Date.parse(card?.lastReviewed) || 0; // setzt der Reducer bei jeder Bewertung

const isEmpty = (s) => list(s.blocks).length === 0 && list(s.projects).length === 0 && list(s.flashcards).length === 0;

/** @returns {null | 'leer' | 'erledigte-bloecke' | 'sitzungen' | 'karten'} was fehlen würde */
export function lostProgress(stored, incoming) {
  if (!stored || typeof stored !== 'object') return null;
  if (isEmpty(incoming) && !isEmpty(stored)) return 'leer';

  const have = completedKeys(incoming);
  for (const key of completedKeys(stored)) if (!have.has(key)) return 'erledigte-bloecke';

  if ((Number(incoming.sessionsTotal) || 0) < (Number(stored.sessionsTotal) || 0)) return 'sitzungen';

  const incomingCards = new Map(list(incoming.flashcards).map((c) => [c.id, c]));
  for (const card of list(stored.flashcards)) {
    const before = reps(card);
    if (before === 0 || card.id == null) continue;
    const next = incomingCards.get(card.id);
    if (!next) return 'karten';
    const after = reps(next);
    const restarted = after <= 1 && reviewedAt(next) > reviewedAt(card);
    if (after < before && !restarted) return 'karten';
  }
  return null;
}
