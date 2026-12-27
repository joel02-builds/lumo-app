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
 * Absichtliches Löschen (Fach, Karte) erklärt sich durch die Löschmarkierungen im Stand (src/utils/deletions.js) und gilt
 * dann nicht als Verlust. Backup-Import und alte App-Versionen nehmen den Weg POST /api/state/replace.
 *
 * Bewusst ohne Fortschritts-„Summe“: Fachwechsel verschieben Blöcke zwischen „aktiv“ und „gespeichert“ und dürfen nicht wie
 * ein Verlust aussehen.
 */
import { applyMarks, joinMarks, withoutPresent } from '../src/utils/deletions.js';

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

/** `sync` aus einer Anfrage: Kennung des Browsers und steigende Nummer der Sicherung. Fehlt bei alten App-Versionen → null. */
export function cleanSync(value) {
  const { by, seq } = value && typeof value === 'object' ? value : {};
  return typeof by === 'string' && by.length > 0 && by.length <= 64 && Number.isSafeInteger(seq) && seq > 0 ? { by, seq } : null;
}

/**
 * Was soll nach einer Sicherung in der Datenbank stehen? Die Nummer der Sicherung liegt als `_sync` mit im Stand (keine
 * Migration nötig) und verlässt den Server nur neben ihm, nie darin.
 * @returns {{ reject: 'outdated' | 'less_progress' } | { state: object }}
 */
export function planSave(stored, incoming, { sync = null, replace = false } = {}) {
  const { _sync: last, ...before } = stored || {};
  const { _sync: _notFromClient, ...sent } = incoming;
  // Unterwegs überholt: Eine jüngere Sicherung desselben Browsers ist schon da.
  if (sync && last?.by === sync.by && sync.seq <= last.seq) return { reject: 'outdated' };

  // Was gelöscht ist, bleibt gelöscht, auch wenn ein anderer Tab es noch mitschickt. Alte App-Versionen (ohne `sync`) kennen
  // keine Markierungen: Die gespeicherten bleiben, außer sie ersetzen den Stand bewusst. Kommt ein Backup, das hier noch
  // unbekannt ist, gelten nur seine eigenen: Alles Frühere war vorher, auch wenn eine falsche Uhr etwas anderes sagt.
  const isNewBackup = sent.restoredAt > 0 && sent.restoredAt !== before.restoredAt;
  const marks = isNewBackup ? joinMarks(sent) : joinMarks(!sync && replace ? withoutPresent(before, sent) : before, sent);
  const next = applyMarks(sent, marks);
  if (!replace && lostProgress(applyMarks(before, marks), next)) return { reject: 'less_progress' };
  return { state: sync ? { ...next, _sync: sync } : next };
}
