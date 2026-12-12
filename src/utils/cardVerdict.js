// Dreistufiges Urteil über eine Kartenantwort (Server: verdict in /api/evaluate-card-answer)
// ─────────────────────────────────────────────────────────────────────────────
// stimmt          = alle Kernpunkte der Musterantwort genannt (Folgerungen/Beispiele nicht verlangt)
// teilweise       = Kern erkennbar, mindestens ein Kernpunkt fehlt oder ist ungenau
// noch_nicht_ganz = Kern nicht getroffen
// Ein unbekannter Begriff („Kurz nachgefragt“) übersteuert die Überschrift, nicht das Urteil.
//
// Nur Anzeige. isGood (= stimmt) bleibt die einzige Größe, die die Wiederholungsrunde, die Selbsteinschätzung
// und FSRS kennen: verdict fließt dort nicht ein (tests/card-verdict.test.js prüft das). Ohne Rot, ohne Schuld.

export const VERDICTS = ['stimmt', 'teilweise', 'noch_nicht_ganz'];

/** Urteil aus der Server-Antwort; fehlt verdict (alter Server, Altdaten), kommt es aus isGood – nie „teilweise“ geraten. */
export function verdictOf(result) {
  if (VERDICTS.includes(result?.verdict)) return result.verdict;
  return result?.isGood === true ? 'stimmt' : 'noch_nicht_ganz';
}

/**
 * Überschrift und Symbol der Rückmeldung.
 * @param {{ verdict: string|null, unknownTerms?: string[] }} p  verdict null = technischer Fehler (kein Banner)
 * @returns {{ key: string, headline: string, icon: string }}
 */
export function verdictView({ verdict, unknownTerms = [] }) {
  if (unknownTerms.length > 0) return { key: 'nachgefragt', headline: 'Kurz nachgefragt', icon: '?' };
  if (verdict === 'stimmt') return { key: 'stimmt', headline: 'Stimmt.', icon: '✓' };
  if (verdict === 'teilweise') return { key: 'teilweise', headline: 'Fast – ein Punkt fehlt noch.', icon: '◐' };
  return { key: 'noch_nicht_ganz', headline: 'Noch nicht ganz.', icon: '↺' };
}
