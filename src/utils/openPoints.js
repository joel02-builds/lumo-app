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
