import { aspectOf, plainMarks } from './cardLimits.js';

// Welche Karteikarte bekommt die Bewertung der Sitzung? (docs/PLAN-KARTEN-IDENTITAET.md, Schritt 1)
// Vorher: die erste Karte mit gleichem Begriff, egal in welchem Fach, Block, welcher Art oder welchem Status.
// Jetzt: nur eine Karte, die eindeutig passt. Bei keiner oder mehreren wird nichts bewertet, die Karte
// bleibt normal fällig. Karten der Art „anwenden“ trifft die Sitzung nie, gemeisterte auch nicht.

// Groß- und Kleinschreibung und Anführungszeichen zählen nicht: Ältere Karten können gerade " oder »…« haben, neue haben immer „…“.
// Striche in Formeln zählen: f'(x) ist nicht f''(x) (plainMarks).
const sameAs = (text) => plainMarks(text).replace(/["„“”‟«»‚‘›‹]/g, '').replace(/\s+/g, ' ').toLowerCase().trim();
const conceptKey = (c) => sameAs(c?.concept || c?.front);

/**
 * @param {Array} cards   alle Karteikarten (state.flashcards)
 * @param {string} concept Begriff der Lernkarte
 * @param {{ blockId: *, blockTitle: string, projectId: string }} where aktueller Block und aktuelles Fach
 * @returns die einzige passende Karte oder null
 */
export function findRateTarget(cards, concept, { blockId, blockTitle, projectId } = {}) {
  const wanted = sameAs(concept);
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
