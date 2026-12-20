// Anzeigen nur für das aktuelle Fach (docs/PLAN-KARTE-FACH.md, Schritt 2). Reine Filter: nichts wird
// geschrieben, die Karten-Objekte bleiben dieselben.
//
// Ausgeblendet wird eine Karte nur, wenn sie nachweislich zu einem ANDEREN gespeicherten Fach gehört.
// Karten ohne projectId (alt) und Karten, deren Fach es nicht (mehr) gibt, bleiben sichtbar wie bisher:
// So verschwindet keine Karte aus allen Ansichten (auch nach dem Löschen eines Fachs oder einer
// Wiederherstellung als „<nummer>-sync“, solange das Original weg ist).

/** Alle Karten, die im aktuellen Fach angezeigt werden. */
export function cardsOfSubject(cards, activeProjectId, projects) {
  const other = new Set((projects || []).filter(Boolean).map((p) => p.id));
  other.delete(activeProjectId);
  return (cards || []).filter((c) => c && !(c.projectId && other.has(c.projectId)));
}

/**
 * Karten eines Blocks, für Zähler. `cards` sind schon auf das Fach gefiltert. Jede Analyse zählt ihre Blöcke
 * ab 1: Eine Karte ohne Fach (oder mit fremder, verwaister Nummer) zählt nur, wenn auch ihr Blocktitel passt.
 */
export function cardsOfBlock(cards, block, activeProjectId) {
  if (block?.id == null) return [];
  return (cards || []).filter((c) => c && String(c.blockId ?? c.block_id) === String(block.id)
    && ((c.projectId && c.projectId === activeProjectId) || !c.blockTitle || c.blockTitle === block.title));
}
