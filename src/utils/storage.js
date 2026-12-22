/**
 * Lumo Persistent Storage — IndexedDB-first, localStorage-Fallback
 *
 * Architektur:
 * ─────────────────────────────────────────────────────────────────
 * Primärer Layer: IndexedDB (haltbar, 50-80% Disk, nicht vom 7-Tage-Timer
 *                 betroffen, kann mit storage.persist() geschützt werden)
 * Fallback-Layer: localStorage (5MB, 7-Tage-Safari-Regel, Sync)
 *
 * Beim ersten Load: wenn IndexedDB leer, Migration aus localStorage
 * Bei jedem Save:   zuerst IDB, dann localStorage als Sicherheitskopie
 *
 * Eviction-Schutz:
 * navigator.storage.persist() muss einmal aufgerufen werden. Bei Erlaubnis
 * wird der Ursprung gegen automatische Eviction geschützt.
 *
 * Daten-Schema: lumo_v2 (IDB) / lumo_project (localStorage legacy)
 */
import { hasSavedValue } from './progress.js';

export const IDB_NAME = 'lumo_db';
const IDB_VERSION = 1;
const IDB_STORE = 'state';
const IDB_KEY = 'lumo_v2';
const LS_KEY = 'lumo_project';
const LS_PERSIST_FLAG = 'lumo_persist_requested';

// Merker „IndexedDB hinkt hinterher“ (Gegenprüfung 22.12.2026, Befund 5): localStorage wird sofort geschrieben,
// IndexedDB erst 300 ms später. Wer dazwischen neu lud, bekam aus IndexedDB zurück, was gerade gelöscht war.
// Der Merker steht, solange der letzte Stand noch nicht in IndexedDB liegt; dann gilt beim Start localStorage.
// Eigener Schlüssel statt Zeitstempel im Stand: Das Speicherformat bleibt, ohne Merker gilt alles wie bisher.
const IDB_BEHIND_KEY = 'lumo_idb_behind';
let idbKnown = false;   // erst wenn IndexedDB gelesen (oder geschrieben) ist, wissen wir, dass unser Stand der neuere ist
let behind = null;      // { data, token } des letzten Stands, der noch nach IndexedDB muss

// ─── IndexedDB Grundoperationen ───────────────────────────────────────────

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, IDB_VERSION);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = (e) => {
      const db = e.target.result;
      // Wird die Datenbank gelöscht (Einstellungen → Daten auf diesem Gerät löschen, auch aus einem
      // anderen Tab), schließen wir die Verbindung sofort. Sonst bliebe das Löschen blockiert.
      db.onversionchange = () => db.close();
      resolve(db);
    };
    req.onerror = (e) => reject(e.target.error);
  });
}

async function idbGet(key) {
  try {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(key);
      req.onsuccess = (e) => resolve(e.target.result ?? null);
      req.onerror = (e) => reject(e.target.error);
    });
  } catch {
    return undefined; // nicht lesbar (null = gelesen, aber leer)
  }
}

async function idbSet(key, value) {
  try {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const req = tx.objectStore(IDB_STORE).put(value, key);
      req.onsuccess = () => resolve(true);
      req.onerror = (e) => reject(e.target.error);
    });
  } catch {
    return false;
  }
}

async function idbDelete(key) {
  try {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const req = tx.objectStore(IDB_STORE).delete(key);
      req.onsuccess = () => resolve(true);
      req.onerror = () => resolve(false);
    });
  } catch {
    return false;
  }
}

// ─── Storage-Persist-Request ──────────────────────────────────────────────

const LS_PERSIST_ASKED_AT = 'lumo_persist_asked_at';
const PERSIST_RETRY_AFTER_MS = 7 * 24 * 60 * 60 * 1000;

function lsGet(key) { try { return localStorage.getItem(key); } catch { return null; } }
function lsSet(key, value) { try { localStorage.setItem(key, value); } catch { /* ignore */ } }

/**
 * Bittet den Browser um persistenten Speicher (Schutz vor Eviction). Safari iOS gewährt das
 * praktisch nur installierten Web-Apps.
 *
 * Regeln (F033):
 * – Ist der Speicher schon persistent (navigator.storage.persisted()), wird NICHT erneut angefragt.
 * – Wurde kürzlich (7 Tage) gefragt und abgelehnt, wird nicht erneut gefragt. Manche Browser
 *   (z. B. Firefox) zeigen bei persist() ihren EIGENEN Dialog; wir wiederholen ihn nicht bei jedem Start.
 *   Den Zeitpunkt merken wir VOR dem Aufruf: Schließt jemand den Tab mit offenem Dialog, kommt er
 *   nicht beim nächsten Laden wieder.
 * – Wir zeigen keinen eigenen Dialog. Jeder Fehler wird abgefangen (Ergebnis dann false).
 * – Der Aufrufer darf nicht darauf warten (siehe App.jsx): Das Promise kann offen bleiben,
 *   solange ein Browser-Dialog nicht beantwortet ist.
 *
 * @returns {Promise<boolean>} true = Speicher ist persistent
 */
export async function requestPersistentStorage() {
  try {
    const st = typeof navigator !== 'undefined' ? navigator.storage : undefined;
    if (!st?.persist) return false;

    if (typeof st.persisted === 'function' && (await st.persisted())) {
      lsSet(LS_PERSIST_FLAG, '1');
      return true;
    }
    // Ältere Browser ohne persisted(): das Flag einer früheren Zusage gilt weiter.
    if (typeof st.persisted !== 'function' && lsGet(LS_PERSIST_FLAG)) return true;

    const askedAt = Number(lsGet(LS_PERSIST_ASKED_AT));
    if (Number.isFinite(askedAt) && askedAt > 0 && Date.now() - askedAt < PERSIST_RETRY_AFTER_MS) return false;
    lsSet(LS_PERSIST_ASKED_AT, String(Date.now()));

    const granted = await st.persist();
    if (granted) lsSet(LS_PERSIST_FLAG, '1');
    return Boolean(granted);
  } catch {
    return false;
  }
}

/**
 * Gibt aktuellen Storage-Status zurück:
 * { layer: 'idb'|'localStorage'|'none', persisted: bool, usageBytes, quotaBytes }
 */
export async function getStorageStatus() {
  const status = { layer: 'none', persisted: false, usageBytes: 0, quotaBytes: 0 };
  try {
    if (navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      status.usageBytes = est.usage || 0;
      status.quotaBytes = est.quota || 0;
    }
    if (navigator.storage?.persisted) {
      status.persisted = await navigator.storage.persisted();
    }
  } catch { /* ignore */ }

  // Welcher Layer ist aktiv?
  try {
    const idbData = await idbGet(IDB_KEY);
    if (idbData) {
      status.layer = 'idb';
      return status;
    }
  } catch { /* ignore */ }
  try {
    if (typeof localStorage !== 'undefined' && localStorage.getItem(LS_KEY)) {
      status.layer = 'localStorage';
      return status;
    }
  } catch { /* ignore */ }
  return status;
}

// ─── Migration: localStorage → IndexedDB ─────────────────────────────────

async function migrateFromLocalStorage() {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (!data) return null;
    // Migration: Daten in IDB schreiben
    await idbSet(IDB_KEY, { ...data, _migratedAt: new Date().toISOString() });
    return data;
  } catch {
    return null;
  }
}

// ─── Öffentliche API ───────────────────────────────────────────────────────

/**
 * Lädt den gespeicherten Projektstand.
 * Reihenfolge: IDB → localStorage-Migration → null
 */
export async function loadProjectAsync() {
  // 0. localStorage ist nachweislich neuer. Ein Stand ohne Wert gewinnt nie gegen IndexedDB.
  // Sofort gelesen, vor jedem await: Der erste Speicher-Effekt der App läuft, während wir auf IDB warten.
  if (lsGet(IDB_BEHIND_KEY)) {
    const local = loadProjectSync();
    if (local) { idbKnown = true; return local; }
  }

  // 1. IDB versuchen
  let data = null;
  try {
    data = await idbGet(IDB_KEY);
    if (data !== undefined) idbKnown = true; // nur nach echtem Lesen, sonst gälte ein alter Stand als neuer
  } catch { /* IDB nicht verfügbar */ }

  // 2. Wenn IDB leer: aus localStorage migrieren
  if (!data) {
    data = await migrateFromLocalStorage();
  }

  return hasSavedValue(data) ? data : null;
}

/**
 * Synchroner Load für useReducer-Init (nur localStorage, IDB ist async).
 * Nach dem ersten Render wird loadProjectAsync() aufgerufen und state ggf. aktualisiert.
 */
export function loadProjectSync() {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    return hasSavedValue(data) ? data : null;
  } catch {
    return null;
  }
}

/**
 * Speichert den aktuellen Projektstand in IDB + localStorage.
 * Beide Layer werden beschrieben (defense in depth).
 */
export async function saveProjectAsync(data) {
  if (writesBlocked) return true; // beim Löschen der lokalen Daten: nichts zurückschreiben
  // IDB (primär)
  const seen = behind;
  const idbOk = await idbSet(IDB_KEY, data);
  if (idbOk) {
    idbKnown = true;
    // Nur wenn genau dieser Stand der letzte war (nicht, wenn inzwischen neu gespeichert wurde, auch in einem anderen Tab)
    if (behind?.data === data && lsGet(IDB_BEHIND_KEY) === behind.token) {
      try { localStorage.removeItem(IDB_BEHIND_KEY); } catch { /* gesperrt */ }
    }
  }

  // localStorage (Fallback/Sicherheitskopie), außer es kam während des Wartens ein neuerer Stand dazu:
  // Der steht dort schon, und dieser hier brächte z. B. eine eben gelöschte Karte zurück.
  if (behind !== seen) return idbOk;
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(data));
  } catch {
    // QuotaExceededError oder privater Modus — ignorieren
  }

  return idbOk;
}

/**
 * Synchroner Save für sofortige localStorage-Konsistenz
 * (wird von App.jsx in useEffect aufgerufen, async Save läuft parallel).
 */
export function saveProjectSync(data) {
  // Rückgabe: ob der Schreibvorgang geklappt hat (für den Hinweis „kann nichts speichern“).
  if (writesBlocked) return true; // beim Löschen der lokalen Daten: absichtlich nichts schreiben
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(data));
    // Vor dem ersten Lesen von IndexedDB keinen neuen Merker setzen, einen vorhandenen aber mitführen.
    behind = { data, token: idbKnown ? `${Date.now()}-${Math.random()}` : lsGet(IDB_BEHIND_KEY) };
    if (idbKnown) lsSet(IDB_BEHIND_KEY, behind.token);
    return true;
  } catch {
    // localStorage voll: Dort steht noch der ältere Stand, er darf nicht als neuer gelten.
    try { localStorage.removeItem(IDB_BEHIND_KEY); } catch { /* gesperrt */ }
    return false;
  }
}

// Während „Daten auf diesem Gerät löschen“ läuft (in diesem und in anderen Tabs), schreibt die App nichts,
// sonst schriebe der Speicher-Effekt den Stand sofort zurück (utils/localDataDelete.js).
let writesBlocked = false;
export const blockStorageWrites = () => { writesBlocked = true; };
export const unblockStorageWrites = () => { writesBlocked = false; };
export const areStorageWritesBlocked = () => writesBlocked;

// Ein importiertes Backup ist beim nächsten Start der neueste Stand: Weder der IndexedDB-Stand
// noch der Server-Stand dürfen es überschreiben (Prüfbericht 2026-12-03, Nr. 10). Der Schlüssel wird
// beim Import gesetzt und beim nächsten Start gelesen und sofort entfernt.
export const IMPORT_PENDING_KEY = 'lumo_import_pending';


/**
 * Löscht alle Projektdaten aus beiden Layern.
 */
export async function clearProjectAsync() {
  await idbDelete(IDB_KEY);
  try { localStorage.removeItem(LS_KEY); } catch { /* ignore */ }
  try { localStorage.removeItem(LS_PERSIST_FLAG); } catch { /* ignore */ }
}

// ─── Export / Import ──────────────────────────────────────────────────────

/**
 * Exportiert alle Lumo-Daten als JSON-Datei (Download im Browser).
 * Vollständiges Backup: Projekte, Blöcke, Karteikarten, Streaks, alles.
 */
export async function exportAllData() {
  const data = await idbGet(IDB_KEY) || (() => {
    try {
      const raw = localStorage.getItem(LS_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch { return null; }
  })();

  if (!data) throw new Error('Keine Daten zum Exportieren gefunden.');

  // Streak separat hinzufügen
  let streak = null;
  try {
    const raw = localStorage.getItem('lumo_streak');
    if (raw) streak = JSON.parse(raw);
  } catch { /* ignore */ }

  const exportData = {
    _lumoExport: true,
    _version: 2,
    _exportedAt: new Date().toISOString(),
    _appVersion: '1.0',
    projectData: data,
    streak,
  };

  const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  const date = new Date().toISOString().split('T')[0];
  a.download = `lumo-backup-${date}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Importiert eine zuvor exportierte Lumo-Backup-Datei.
 * Gibt den importierten Projekt-Stand zurück (muss in App-State übernommen werden).
 */
export async function importFromFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = async (e) => {
      try {
        const raw = JSON.parse(e.target.result);
        if (!raw._lumoExport) {
          reject(new Error('Keine gültige Lumo-Backup-Datei.'));
          return;
        }
        const data = raw.projectData;
        if (!data) {
          reject(new Error('Backup enthält keine Projektdaten.'));
          return;
        }
        await saveProjectAsync(data);
        if (raw.streak) {
          try { localStorage.setItem('lumo_streak', JSON.stringify(raw.streak)); } catch { /* ignore */ }
        }
        resolve(data);
      } catch (err) {
        reject(new Error('Backup-Datei konnte nicht gelesen werden: ' + err.message));
      }
    };
    reader.onerror = () => reject(new Error('Datei konnte nicht geöffnet werden.'));
    reader.readAsText(file);
  });
}

// ─── Legacy-Kompatibilität ────────────────────────────────────────────────
// Alte sync-Aufrufe in App.jsx und anderswo bleiben funktionsfähig.
// Neue async-Aufrufe kommen schrittweise hinzu.

export const loadProject = loadProjectSync;
export const saveProject = saveProjectSync;
export function clearProject() {
  try { localStorage.removeItem(LS_KEY); } catch { /* ignore */ }
  idbDelete(IDB_KEY).catch(() => {});
}
