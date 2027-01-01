/**
 * Tab-Abgleich (F009 Stufe 1) – zwei Tabs / Browser + PWA überschreiben sich nicht mehr
 * ─────────────────────────────────────────────────────────────────────────────
 * Problem: Jeder Tab hält seinen State im Speicher und schrieb ihn bei JEDER Änderung
 * blind nach localStorage, IndexedDB und zum Server. Ein Tab mit altem Stand
 * überschrieb so den neueren Stand des anderen Tabs (Block-Fortschritt, FSRS-Karten).
 *
 * Lösung, nur im Client, Speicherformat des Projekts (`lumo_project`) UNVERÄNDERT:
 *   • Zusätzlich gibt es einen eigenen kleinen Schlüssel `lumo_project_rev` mit einer
 *     zufälligen Revisions-Kennung. Wer schreibt, setzt eine neue Kennung.
 *   • Jeder Tab merkt sich, welche Kennung er zuletzt selbst geschrieben oder
 *     übernommen hat (`lastSeen`). Weicht die gespeicherte Kennung davon ab, hat ein
 *     anderer Tab seitdem geschrieben → dieser Tab ist veraltet.
 *   • Ein veralteter Tab schreibt NICHT blind. Er vergleicht per countProgress, welcher
 *     Stand mehr Fortschritt hat (Gleichstand → der gespeicherte, weil neuer). Der
 *     Gewinner bleibt unverändert; nur wenn der Verlierer für DIESELBE Karten-ID mehr
 *     Wiederholungen hat, wird diese eine Karte übernommen (ganzes Kartenobjekt, keine
 *     Feld-Mischung, Reihenfolge des Gewinners bleibt).
 *   • Tab-lokale Fortschritte in anderen Blöcken werden nicht gemischt – das wäre ein
 *     echter Merge (Stufe 2, braucht Versionszähler am Server).
 *   • Gelöschtes wird vorher auf beiden Seiten entfernt (deletions.js). Hat ein Tab ein Backup eingespielt, gilt dessen
 *     Stand ganz: Der andere stammt noch aus der Zeit davor.
 *
 * Seit Dez 2026 schreibt nur noch ein Tab (activeTab.js). Dieser Abgleich bleibt für Tabs, in denen noch eine ältere
 * App-Version läuft, und für Browser, in denen der Eintrag des aktiven Tabs nicht geschrieben werden kann.
 *
 * Rein und ohne Browser-Globals testbar: `storage` wird übergeben.
 */
import { countProgress, hasSavedValue } from './progress.js';
import { isFurther } from './stateMerge.js';
import { applyMarks, isRestoredAfter, joinMarks } from './deletions.js';
import { withNewestNames } from './subjectNames.js';

export const PROJECT_KEY = 'lumo_project';
export const REV_KEY = 'lumo_project_rev';

let revCounter = 0;
const newRev = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}-${(revCounter++).toString(36)}`;

function safeGet(storage, key) {
  try { return storage.getItem(key); } catch { return null; }
}

/** Gespeicherten Stand lesen. null, wenn nichts Brauchbares (leer, kaputt). Auch ein Stand ohne Fach zählt: letztes Fach gelöscht. */
function readStoredSnapshot(storage) {
  try {
    const data = JSON.parse(storage.getItem(PROJECT_KEY));
    return hasSavedValue(data) ? data : null;
  } catch {
    return null;
  }
}

// isFurther liegt seit F009 Variante A in stateMerge.js (gemeinsam mit dem Abgleich beim Start).

/**
 * Gewinner-Stand + beste Karten des Verlierers (gleiche ID).
 * Verändert die Eingaben nicht. Gibt dasselbe Objekt zurück, wenn nichts ersetzt wird.
 */
export function resolveSnapshots(ownSnapshot, storedSnapshot) {
  if (isRestoredAfter(storedSnapshot, ownSnapshot)) return storedSnapshot;
  if (isRestoredAfter(ownSnapshot, storedSnapshot)) return ownSnapshot;
  const winner = pickSnapshot(ownSnapshot, storedSnapshot);
  return withNewestNames(withNewestNames(winner, ownSnapshot), storedSnapshot);
}
function pickSnapshot(ownSnapshot, storedSnapshot) {
  const marks = joinMarks(ownSnapshot, storedSnapshot);
  const stored = applyMarks(storedSnapshot, marks);
  const mine = applyMarks(ownSnapshot, marks);
  const base = countProgress(stored) >= countProgress(mine) ? stored : mine;
  const other = base === stored ? mine : stored;
  if (!Array.isArray(base.flashcards) || !Array.isArray(other.flashcards)) return base;

  const otherById = new Map();
  for (const c of other.flashcards) if (c && c.id != null) otherById.set(c.id, c);

  let changed = false;
  const cards = base.flashcards.map((c) => {
    const o = c && c.id != null ? otherById.get(c.id) : undefined;
    if (o && isFurther(c, o)) { changed = true; return o; }
    return c;
  });
  return changed ? { ...base, flashcards: cards } : base;
}

/** Nach einem Backup-Import: Andere Tabs merken, dass sich der Stand geändert hat, und überschreiben ihn nicht. */
export function announceNewState(storage = globalThis.localStorage) {
  try { storage.setItem(REV_KEY, newRev()); } catch { /* Speicher voll/gesperrt */ }
}

/**
 * @param {{ storage?: Storage }} [opts]
 * Fällt bei fehlendem/kaputtem Speicher auf „immer schreiben“ zurück (altes Verhalten).
 */
export function createTabSync({ storage } = {}) {
  let store = storage;
  if (!store) {
    try { store = globalThis.localStorage; } catch { store = null; }
  }
  if (!store) {
    return { beforeSave: () => ({ action: 'write', adopt: false }), afterSave: () => false, checkIncoming: () => ({ adopt: false }) };
  }

  let lastSeen = safeGet(store, REV_KEY);
  let echo = null;       // JSON eines gerade übernommenen Stands: das Zurückspeichern überspringen
  let prevProject = null;

  /** Stand eines anderen Tabs gegen den eigenen abwägen (nur aufrufen, wenn veraltet). */
  function resolveStale(snapshot, raw) {
    const stored = readStoredSnapshot(store);
    lastSeen = raw;
    if (!stored) return { action: 'write', adopt: false };
    const mineJson = JSON.stringify(snapshot);
    const storedJson = JSON.stringify(stored);
    if (mineJson === storedJson) return { action: 'skip', adopt: false }; // schon identisch
    const merged = resolveSnapshots(snapshot, stored);
    const mergedJson = JSON.stringify(merged);
    if (mergedJson === mineJson) return { action: 'write', adopt: false }; // eigener Stand gewinnt unverändert
    // Eigener State muss sich ändern → übernehmen. Das Zurückschreiben überspringen wir nur,
    // wenn der Stand bereits exakt so gespeichert ist; sonst schreibt der nächste Lauf das Ergebnis.
    echo = mergedJson === storedJson ? mergedJson : null;
    return { action: 'skip', adopt: true, snapshot: merged };
  }

  return {
    /**
     * Vor jedem Speichern aufrufen.
     * → { action: 'write' | 'skip', adopt: boolean, snapshot?: object }
     *   adopt=true: State per ADOPT_SNAPSHOT auf `snapshot` setzen.
     *   action='skip': diesmal weder localStorage noch IndexedDB noch Server beschreiben.
     */
    beforeSave(snapshot) {
      const raw = safeGet(store, REV_KEY);
      if (echo !== null) {
        const same = JSON.stringify(snapshot) === echo;
        echo = null;
        if (same) { lastSeen = raw; return { action: 'skip', adopt: false }; }
      }
      if (raw === lastSeen) {
        prevProject = safeGet(store, PROJECT_KEY);
        return { action: 'write', adopt: false };
      }
      const res = resolveStale(snapshot, raw);
      if (res.action === 'write') prevProject = safeGet(store, PROJECT_KEY);
      return res;
    },

    /** Direkt nach dem localStorage-Write aufrufen. Neue Revision nur, wenn sich der Inhalt änderte (Rückgabe). */
    afterSave() {
      if (safeGet(store, PROJECT_KEY) === prevProject) return false; // nichts geändert → kein Lärm für andere Tabs
      try {
        const rev = newRev();
        store.setItem(REV_KEY, rev);
        lastSeen = rev;
      } catch { /* Speicher voll/gesperrt – dann gibt es auch keinen Abgleich */ }
      return true;
    },

    /** Bei storage-Event / Tab wieder sichtbar: veraltet? Dann Stand übernehmen (kein Schreiben). */
    checkIncoming(snapshot) {
      const raw = safeGet(store, REV_KEY);
      if (raw === lastSeen) return { adopt: false };
      const res = resolveStale(snapshot, raw);
      return res.adopt ? { adopt: true, snapshot: res.snapshot } : { adopt: false };
    },
  };
}
