import { aspectOf } from './cardLimits.js';

// Welche Karteikarte bekommt die Bewertung der Sitzung? (docs/PLAN-KARTEN-IDENTITAET.md, Schritt 1)
// Vorher: die erste Karte mit gleichem Begriff, egal in welchem Fach, Block, welcher Art oder welchem Status.
// Jetzt: nur eine Karte, die eindeutig passt. Bei keiner oder mehreren wird nichts bewertet, die Karte
// bleibt normal fällig. Karten der Art „anwenden“ trifft die Sitzung nie, gemeisterte auch nicht.

// Gleiche Normalisierung wie bisher in App.jsx.
const conceptKey = (c) => (c?.concept || c?.front || '').toLowerCase().trim();

/**
 * @param {Array} cards   alle Karteikarten (state.flashcards)
 * @param {string} concept Begriff der Lernkarte
 * @param {{ blockId: *, blockTitle: string, projectId: string }} where aktueller Block und aktuelles Fach
 * @returns die einzige passende Karte oder null
 */
export function findRateTarget(cards, concept, { blockId, blockTitle, projectId } = {}) {
  const wanted = String(concept ?? '').toLowerCase().trim();
  if (!wanted || blockId == null) return null;
  const hits = (cards || []).filter((c) => {
    if (!c || conceptKey(c) !== wanted) return false;
    if (c.status === 'mastered' || aspectOf(c) !== 'verstehen') return false;
    if (c.blockId == null || c.blockId !== blockId) return false;
    // Neue Karte: das Fach muss das aktuelle sein. Alte Karte ohne Fach: nur bei gleichem Blocktitel.
    return c.projectId ? c.projectId === projectId : (c.blockTitle ?? '') === (blockTitle ?? '');
  });
  return hits.length === 1 ? hits[0] : null;
}
