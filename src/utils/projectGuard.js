// Schutz vor Überschreiben: Ein gespeichertes Fach darf beim Speichern keinen erledigten Block verlieren.
// Hintergrund: Nach neuem Material oder „Neu analysieren“ zeigte activeProjectId noch auf das alte Fach.
// Das nächste „Meine Fächer“ ersetzte es dann durch das neue (altes Onboarding-Problem, siehe
// docs/PLAN-KARTE-FACH.md, Schritt 0). Der Maßstab ist derselbe wie im Server (server/progressGuard.js):
// ein erledigter Block zählt über Nummer + Titel.
import { reportClientError } from './errorReport.js';

const completedKeys = (blocks) => new Set(
  (Array.isArray(blocks) ? blocks : []).filter((b) => b?.status === 'completed').map((b) => `${b.id}|${b.title}`),
);

/** Wie viele erledigte Blöcke des gespeicherten Fachs fehlen im aktuellen Stand (erledigt)? */
export function countLostCompletedBlocks(storedBlocks, currentBlocks) {
  const have = completedKeys(currentBlocks);
  let lost = 0;
  for (const key of completedKeys(storedBlocks)) if (!have.has(key)) lost += 1;
  return lost;
}

/** Neue Fach-Nummer: die Uhrzeit wie bisher, bei Kollision mit Zähler (nie eine vorhandene Nummer). */
export function freshProjectId(projects) {
  const used = new Set((projects || []).filter(Boolean).map((p) => p.id));
  const base = Date.now().toString();
  if (!used.has(base)) return base;
  let n = 2;
  while (used.has(`${base}-${n}`)) n += 1;
  return `${base}-${n}`;
}

/**
 * Wie viele erledigte Blöcke schützt diese Aktion gerade? 0 = der Schutz greift nicht. Bildet die frühen
 * Ausstiege des Reducers nach, damit die Logzeile nie von einem neuen Fach spricht, das nicht entsteht.
 * `state` ist der Stand VOR der Aktion.
 */
export function guardedBlocksFor(state, action) {
  if (action?.type !== 'SAVE_CURRENT_PROJECT' && action?.type !== 'RESET_TO_ONBOARDING') return 0;
  if (!(state.blocks || []).some(Boolean)) return 0; // leerer Arbeitsstand: es wird nichts gespeichert
  const stored = state.activeProjectId ? (state.projects || []).find((p) => p?.id === state.activeProjectId) : null;
  return stored ? countLostCompletedBlocks(stored.blocks, state.blocks) : 0;
}

let sentThisPage = false;

/**
 * Eine Logzeile ohne Inhalte, höchstens einmal je Seitenaufruf: feste Wörter und eine Zahl, kein Fachname,
 * kein Blocktitel, keine Datei. Läuft über denselben Weg wie alle Client-Fehler (POST /api/client-error).
 * Aufgerufen von App.jsx, nicht aus dem Reducer (CLAUDE.md §9 Punkt 7).
 */
export function reportProjectGuard(lostBlocks) {
  if (sentThisPage || !(lostBlocks > 0)) return;
  sentThisPage = true;
  reportClientError('error', `Fach-Schutz: ${lostBlocks} erledigte Blöcke nicht überschrieben, neues Fach angelegt`);
}

/** Nur für Tests. */
export function __resetProjectGuardForTesting() {
  sentThisPage = false;
}
