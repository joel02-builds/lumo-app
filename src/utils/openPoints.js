/**
 * Was nach der Bewertung am Blockende noch offen ist: fehlende Punkte und falsch Genanntes
 * ─────────────────────────────────────────────────────────────────────────────
 * Seit Dez 2026 steht etwas falsch Genanntes nur noch unter misconceptions und nicht mehr zusätzlich unter uncertainPoints
 * (EVALUATE_UNDERSTANDING_SYSTEM). Es muss aber weiter wiederholt werden: Sonst gäbe es gerade dafür keine Karteikarte, und der
 * Lernstand zeigte neben „Wiederholen“ 100 %. Ohne misconceptions (alte Antworten) kommt dasselbe heraus wie bisher.
 */
export function openPoints(result) {
  return [...(result?.uncertainPoints || []), ...(result?.misconceptions || [])];
}

export const OPEN_POINTS_TITLE = 'Das war bei dir noch offen';

/** Die offenen Punkte, die am Block gespeichert sind (BLOCK_FINISHED), für die Anzeige unter dem Lernzettel. */
export const storedOpenPoints = (block) => (Array.isArray(block?.uncertainPoints) ? block.uncertainPoints : []).filter((p) => typeof p === 'string' && p.trim());

/** Dasselbe als Text zum Kopieren und Herunterladen, '' ohne offene Punkte. */
export const openPointsText = (points) => (points.length ? `\n\n${OPEN_POINTS_TITLE}:\n${points.map((p) => `- ${p}`).join('\n')}` : '');
