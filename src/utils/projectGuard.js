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
 * Zu welchem Fach gehört die Arbeit im Arbeitsstand? Die vorhandene Nummer, sonst (oder wenn sie noch auf ein
 * ANDERES Fach mit erledigten Blöcken zeigt, die dem Arbeitsstand fehlen) eine neue. Schreibt nichts.
 * @returns {{ id: string, lostBlocks: number }}
 */
export function activeIdForWork(state) {
  const id = state.activeProjectId;
  const stored = id ? (state.projects || []).find((p) => p?.id === id) : null;
  const lostBlocks = stored ? countLostCompletedBlocks(stored.blocks, state.blocks) : 0;
  return { id: !id || lostBlocks > 0 ? freshProjectId(state.projects) : id, lostBlocks };
}

/**
 * Eine Logzeile ohne Inhalte: feste Wörter und eine Zahl, kein Fachname, kein Blocktitel, keine Datei.
 * Läuft über denselben Weg wie alle Client-Fehler (POST /api/client-error, höchstens 5 je Seitenaufruf,
 * gleiche Meldung nur einmal).
 */
export function reportProjectGuard(lostBlocks) {
  reportClientError('error', `Fach-Schutz: ${lostBlocks} erledigte Blöcke nicht überschrieben, neues Fach angelegt`);
}
