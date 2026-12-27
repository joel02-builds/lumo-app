/**
 * Notizen: ein Schlüssel in localStorage je Fach, Block und (auf den Lernkarten) Begriff. Sie stehen nicht im gespeicherten
 * Stand: Notizen bleiben auf dem Gerät und im Backup, an den Server gehen sie nicht.
 *   lumo_note_fach_<Fach>_<Block>             Notizen zum Block („frei nachfragen“)
 *   lumo_note_fach_<Fach>_<Block>_<Begriff>   Notiz auf einer Lernkarte
 *
 * Bis Dezember 2026 fehlte das Fach: `lumo_notes` (alle Blöcke in einem Eintrag) und `lumo_note_<Block>_<Begriff>`.
 * Blocknummern beginnen in jedem Fach bei 1, also stand dieselbe Notiz auch im nächsten Fach. Zu welchem sie gehört, ist
 * nicht mehr zu erkennen. Diese Schlüssel bleiben deshalb, wie sie sind; lesbar sind sie in den Einstellungen.
 */
import { isActiveTab, markChanged } from './activeTab.js';

const PREFIX = 'lumo_note';
const WITH_SUBJECT = `${PREFIX}_fach_`;
const OLD_BLOCK_NOTES = 'lumo_notes';
const MAX_CONCEPT_CHARS = 150; // der Backup-Import nimmt nur Schlüssel bis 200 Zeichen an (backupFormat.js)

const prefixOf = (projectId) => `${WITH_SUBJECT}${projectId || ''}_`;
/** Ohne `concept` ist die Notiz zum ganzen Block gemeint. */
const keyOf = ({ projectId, blockId, concept }) => prefixOf(projectId) + blockId + (concept === undefined ? '' : `_${String(concept).slice(0, MAX_CONCEPT_CHARS)}`);

export function loadNote(place) {
  try { return localStorage.getItem(keyOf(place)) || ''; } catch { return ''; }
}

export function saveNote(place, text) {
  if (!isActiveTab()) return;
  try {
    if (text.trim()) localStorage.setItem(keyOf(place), text);
    else localStorage.removeItem(keyOf(place));
    markChanged();
  } catch {
    // localStorage kann z. B. im privaten Modus fehlschlagen – dann einfach nicht persistieren.
  }
}

/** Alle Notizen, so wie sie gespeichert sind, alte und neue (für das Backup). Wirft bei gesperrtem Speicher. */
export function allNotes() {
  const notes = {};
  for (let i = 0; i < localStorage.length; i += 1) {
    const key = localStorage.key(i);
    if (key?.startsWith(PREFIX)) notes[key] = localStorage.getItem(key);
  }
  return notes;
}

/** Ein Fach wird gelöscht: Seine Notizen gehen mit, sonst nichts. */
export function deleteNotesOf(projectId) {
  if (!projectId || !isActiveTab()) return;
  try {
    for (const key of Object.keys(allNotes())) if (key.startsWith(prefixOf(projectId))) localStorage.removeItem(key);
  } catch { /* gesperrt */ }
}

/** Die alten Blocknotizen als { <Block>: Text }, leer bei kaputtem Inhalt. */
export function oldBlockNotes() {
  try {
    const all = JSON.parse(localStorage.getItem(OLD_BLOCK_NOTES));
    return all && typeof all === 'object' && !Array.isArray(all) ? all : {};
  } catch { return {}; }
}

/** Gibt es Notizen aus der Zeit, als das Fach noch nicht im Schlüssel stand? */
export function hasOldNotes() {
  return looseNotes([], { onlyOld: true }).length > 0;
}

/**
 * Notizen, die in keinem der genannten Fächer zu sehen sind: aus älteren App-Versionen, oder ihr Fach gibt es nicht mehr
 * (z. B. nach einem eingespielten Backup).
 * @returns {{ key: string, block: string, concept: string, text: string }[]}
 */
export function looseNotes(subjectIds, { onlyOld = false } = {}) {
  let stored;
  try { stored = allNotes(); } catch { return []; }
  const found = Object.entries(oldBlockNotes()).map(([block, text]) => ({ key: `${OLD_BLOCK_NOTES} ${block}`, block, concept: '', text }));
  for (const [key, text] of Object.entries(stored)) {
    if (key === OLD_BLOCK_NOTES) continue;
    const hasSubject = key.startsWith(WITH_SUBJECT);
    if (hasSubject && (onlyOld || subjectIds.some((id) => key.startsWith(prefixOf(id))))) continue;
    const [, block, concept = ''] = /^([^_]*)_?([\s\S]*)$/.exec(hasSubject ? key.slice(WITH_SUBJECT.length).replace(/^[^_]*_/, '') : key.slice(PREFIX.length + 1));
    found.push({ key, block, concept, text });
  }
  return found
    .filter((n) => typeof n.text === 'string' && n.text.trim())
    .sort((a, b) => a.block.localeCompare(b.block, 'de', { numeric: true }) || a.concept.localeCompare(b.concept, 'de'));
}
