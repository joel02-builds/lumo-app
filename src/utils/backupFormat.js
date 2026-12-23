/**
 * Backup-Dateien lesen und prüfen (rein, ohne Browser-Abhängigkeiten)
 * ─────────────────────────────────────────────────────────────────────────────
 * Es gibt zwei Formate, beide von der App selbst geschrieben:
 *   v1  { version: '1.0', exportedAt, project, streak, notes }          → projectExport.js (Einstellungen)
 *   v2  { _lumoExport: true, _version: 2, projectData, streak, notes }  → storage.js exportAllData (notes seit Dez. 2026)
 * Vorher nahm der Import in den Einstellungen nur v1 und schrieb den Inhalt ungeprüft in den
 * Speicher: eine Datei mit „project: {}“ ersetzte den ganzen Stand, und „notes“ durfte beliebige
 * Schlüssel schreiben (auch lumo_project oder lumo_cookie_consent).
 *
 * parseBackup liest beide Formate und prüft die Form, bevor irgendetwas geschrieben wird:
 *   • project: ein Objekt mit einer Liste „blocks“ oder „projects“ (jeder gespeicherte Stand hat sie);
 *     „flashcards“, falls vorhanden, ebenfalls eine Liste
 *   • leere Einträge (null) in den Listen werden entfernt – sie stammen aus beschädigten Ständen
 *     und lassen die App sonst beim Start abstürzen; alles andere bleibt unverändert
 *   • notes: nur Schlüssel der Form lumo_note_… mit Text als Wert, dazu lumo_notes (Blocknotizen älterer App-Versionen,
 *     ein Eintrag mit allen Texten als JSON); alles andere wird verworfen
 *   • streak: nur ein Objekt
 *   • neuere Formate (v3 und höher) werden ruhig abgelehnt, statt falsch gelesen
 */

export const BACKUP_INVALID_ERROR = 'Ungültige Backup-Datei.';
export const BACKUP_NEWER_ERROR = 'Diese Backup-Datei stammt aus einer neueren Lumo-Version. Aktualisiere die App und versuch es nochmal.';

const NOTE_KEY_RE = /^lumo_note_[\s\S]{1,200}$/;
const MAX_NOTE_CHARS = 200_000;

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
/** Blocknotizen älterer App-Versionen: nur Texte, sonst null. */
function cleanBlockNotes(raw) {
  try {
    const all = JSON.parse(raw);
    const texts = Object.entries(isPlainObject(all) ? all : {}).filter(([, text]) => typeof text === 'string' && text.length <= MAX_NOTE_CHARS);
    return texts.length ? JSON.stringify(Object.fromEntries(texts)) : null;
  } catch { return null; }
}
const cleanList = (list) => list.filter((x) => isPlainObject(x));

/** Kopie des Stands ohne leere Einträge in den Listen; sonst unverändert. */
function cleanProject(project) {
  const out = { ...project };
  if (Array.isArray(out.blocks)) out.blocks = cleanList(out.blocks);
  if (Array.isArray(out.flashcards)) out.flashcards = cleanList(out.flashcards);
  if (Array.isArray(out.projects)) {
    out.projects = cleanList(out.projects).map((p) => (Array.isArray(p.blocks) ? { ...p, blocks: cleanList(p.blocks) } : p));
  }
  return out;
}

function validProject(project) {
  if (!isPlainObject(project)) return false;
  if (!Array.isArray(project.blocks) && !Array.isArray(project.projects)) return false;
  for (const key of ['blocks', 'projects', 'flashcards']) {
    if (project[key] !== undefined && project[key] !== null && !Array.isArray(project[key])) return false;
  }
  return true;
}

/**
 * @param {unknown} data bereits als JSON gelesene Datei
 * @returns {{ format: 'v1'|'v2', project: object, streak: object|null, notes: Record<string,string>, skippedNotes: number }}
 * @throws {Error} mit ruhiger deutscher Meldung
 */
export function parseBackup(data) {
  if (!isPlainObject(data)) throw new Error(BACKUP_INVALID_ERROR);

  let format;
  let rawProject;
  if (data._lumoExport === true) {
    format = 'v2';
    if (Number(data._version) > 2) throw new Error(BACKUP_NEWER_ERROR);
    rawProject = data.projectData;
  } else if (data.version && data.project) {
    format = 'v1';
    // „1.0“, „1.2“ … sind v1; ab Hauptversion 2 liegt ein anderes Format vor
    if (Number.parseInt(String(data.version), 10) >= 2) throw new Error(BACKUP_NEWER_ERROR);
    rawProject = data.project;
  } else {
    throw new Error(BACKUP_INVALID_ERROR);
  }
  if (!validProject(rawProject)) throw new Error(BACKUP_INVALID_ERROR);

  const notes = {};
  let skippedNotes = 0;
  if (isPlainObject(data.notes)) {
    for (const [key, value] of Object.entries(data.notes)) {
      const text = key === 'lumo_notes' ? cleanBlockNotes(value) : NOTE_KEY_RE.test(key) && typeof value === 'string' && value.length <= MAX_NOTE_CHARS ? value : null;
      if (text === null) skippedNotes++;
      else notes[key] = text;
    }
  }

  return {
    format,
    project: cleanProject(rawProject),
    streak: isPlainObject(data.streak) ? data.streak : null,
    notes,
    skippedNotes,
  };
}
