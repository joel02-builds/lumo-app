// Anzeigen nur für das aktuelle Fach (docs/PLAN-KARTE-FACH.md, Schritt 2). Reine Filter: nichts wird
// geschrieben, die Karten-Objekte bleiben dieselben.
//
// Ausgeblendet wird eine Karte nur, wenn sie nachweislich zu einem ANDEREN gespeicherten Fach gehört.
// Karten ohne projectId (alt) und Karten, deren Fach es nicht (mehr) gibt, bleiben sichtbar wie bisher:
// So verschwindet keine Karte aus allen Ansichten (auch nach dem Löschen eines Fachs oder einer
// Wiederherstellung als „<nummer>-sync“, solange das Original weg ist).

import { getSubjectColor } from './subjectColors.js';
import { subjectLabel } from './topic.js';

/**
 * Zu welchem Fach gehört eine Karte beim Anzeigen? → (karte) => { key, name, color }. Gruppiert wird nach dem Fach, nicht nach der
 * Kategorie der KI: Zwei Fächer aus der Medizin bleiben getrennt. `subjects`: subjectsForDisplay, das offene zuerst.
 * Alte Karten kennen ihr Fach nicht. Passt ihr Block (Nummer und Titel) zu genau einem Fach, stehen sie dort, sonst unter ihrer
 * Kategorie. Zugeordnet wird nur die Anzeige, an den Karten ändert sich nichts.
 */
export function cardGroups(subjects) {
  const list = (subjects || []).filter((s) => s?.blocks?.length);
  const groupOf = (s) => ({ key: `fach ${s.id ?? ''}`, name: s.name, color: s.color });
  const isFrom = (card) => (s) => s.blocks.some((b) => String(b?.id) === String(card.blockId ?? card.block_id) && b?.title === card.blockTitle);
  return (card) => {
    const own = card?.projectId && list.find((s) => s.id === card.projectId);
    if (own) return groupOf(own);
    const fitting = list.filter(isFrom(card ?? {}));
    if (fitting.length > 0 && (fitting.length === 1 || fitting[0] === subjects[0])) return groupOf(fitting[0]);
    const label = subjectLabel(card?.subject) || 'Ältere Karten';
    return { key: `alt ${label.toLowerCase()}`, name: list.some((s) => s.name === label) ? `${label} (ältere Karten)` : label, color: card?.subjectColor || getSubjectColor(card?.subject) };
  };
}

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
