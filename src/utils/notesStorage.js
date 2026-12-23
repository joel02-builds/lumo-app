import { isActiveTab, markChanged } from './activeTab.js';

const NOTES_KEY = 'lumo_notes';

function readAll() {
  try {
    const raw = localStorage.getItem(NOTES_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function loadNote(blockId) {
  return readAll()[blockId] || '';
}

export function saveNote(blockId, text) {
  if (!isActiveTab()) return;
  try {
    const all = readAll();
    all[blockId] = text;
    localStorage.setItem(NOTES_KEY, JSON.stringify(all));
    markChanged();
  } catch {
    // localStorage kann z. B. im privaten Modus fehlschlagen – dann einfach nicht persistieren.
  }
}

// Block-IDs starten bei jedem neuen Projekt wieder bei 1 – ohne dieses Cleanup
// würden alte Notizen eines früheren Projekts in einem neuen Block wieder auftauchen.
export function clearAllNotes() {
  if (!isActiveTab()) return;
  try {
    localStorage.removeItem(NOTES_KEY);
    markChanged();
  } catch {
    // ignore
  }
}
