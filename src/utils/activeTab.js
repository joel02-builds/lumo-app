/**
 * Nur ein aktiver Tab
 * ─────────────────────────────────────────────────────────────────────────────
 * Zwei offene Tabs (oder Browser und installierte App) halten je einen eigenen Stand im Arbeitsspeicher. tabSync.js kann
 * daraus nur raten, welcher weiter ist: Eine Analyse landete im Fach des anderen Tabs, Karten und Bewertungen gingen
 * verloren, der Pausen-Merker verschwand.
 *
 * Deshalb schreibt immer nur einer: der zuletzt geöffnete. In localStorage steht dafür `<Tab>.<Inhalt>`:
 *   • <Tab> ist die Kennung der Seite, die übernommen hat. Sie wird direkt vor JEDEM Schreiben verglichen (localStorage,
 *     IndexedDB, Server, Notizen, Streak). Steht dort eine andere, schreibt diese Seite nichts mehr und zeigt
 *     components/InactiveTabNotice.jsx.
 *   • <Inhalt> ändert sich mit jeder gespeicherten Änderung. Ist er bei „Hier weitermachen“ noch derselbe, geht es ohne
 *     Neuladen weiter (laufende Analyse, angefangener Text). Sonst lädt die Seite neu und zeigt den neuesten Stand.
 *
 * Die Kennung lebt nur im Arbeitsspeicher: sessionStorage würde beim Duplizieren eines Tabs mitkopiert.
 *
 * Niemand wird ausgesperrt: Fehlt der Eintrag oder ist der Speicher gesperrt, gilt jeder Tab als aktiv, wie vorher.
 * Ein Tab mit einer älteren App-Version kennt den Eintrag nicht und schreibt weiter. Dafür bleibt tabSync.js.
 */
export const ACTIVE_TAB_KEY = 'lumo_active_tab';

let me = null;         // Kennung dieser Seite; null = nie angemeldet (Tests, Skripte): gilt als aktiv
let content = null;    // Kennung des Inhalts, auf dem diese Seite aufbaut
let lost = false;      // ein anderer Tab hat übernommen; bleibt so bis „Hier weitermachen“
let stuck = null;      // fremder Eintrag, der sich nicht ersetzen ließ: Er zählt nicht, sonst wäre dieser Tab ausgesperrt
let notify = () => {};

const newId = () => Math.random().toString(36).slice(2, 10).padEnd(8, '0'); // immer gleich lang: Das passt auch in einen vollen Speicher
const read = () => { try { return localStorage.getItem(ACTIVE_TAB_KEY); } catch { return null; } };
const contentOf = (entry) => entry?.split('.')[1] || null;

function write() {
  stuck = null;
  for (let tries = 0; tries < 2; tries += 1) {
    try { localStorage.setItem(ACTIVE_TAB_KEY, `${me}.${content}`); return; } catch { /* voll oder gesperrt */ }
    try { localStorage.removeItem(ACTIVE_TAB_KEY); } catch { /* gesperrt */ }
  }
  stuck = read();
}

/** Diese Seite übernimmt. Beim Start, bevor der gespeicherte Stand gelesen wird. */
export function claimTab() {
  me = newId();
  content = contentOf(read()) ?? newId();
  lost = false;
  write();
}

/** Darf diese Seite schreiben? Direkt vor jedem Schreiben fragen. */
export function isActiveTab() {
  if (me === null || lost) return !lost;
  const entry = read();
  if (entry !== null && entry !== stuck && !entry.startsWith(`${me}.`)) { lost = true; notify(false); }
  return !lost;
}

/** Nach jedem Schreiben, das für andere Tabs etwas geändert hat. */
export function markChanged() {
  if (me === null || !isActiveTab()) return;
  content = newId();
  write();
}

/** „Hier weitermachen“. Bis zum Neuladen bleibt die Seite abgelöst, damit ihr alter Stand nichts mehr überschreibt. */
export function continueHere() {
  if (contentOf(read()) !== content) { window.location.reload(); return; }
  lost = false;
  write();
  notify(true);
}

/**
 * Für App.jsx: `onChange(aktiv)` bei jedem Wechsel. Ein eingefrorener Tab verpasst das storage-Ereignis, deshalb auch
 * beim Zurückkommen prüfen. Rückgabe: abmelden.
 */
export function watchActiveTab(onChange) {
  notify = onChange;
  const check = () => onChange(isActiveTab());
  const onStorage = (e) => { if (e.key === ACTIVE_TAB_KEY) check(); };
  window.addEventListener('storage', onStorage);
  window.addEventListener('focus', check);
  window.addEventListener('pageshow', check);
  document.addEventListener('visibilitychange', check);
  check();
  return () => {
    notify = () => {};
    window.removeEventListener('storage', onStorage);
    window.removeEventListener('focus', check);
    window.removeEventListener('pageshow', check);
    document.removeEventListener('visibilitychange', check);
  };
}

/**
 * Im Hintergrund geladen (Browserstart, „in neuem Tab öffnen“, neue Version lädt alle Tabs neu), während Lumo schon
 * woanders lief? Dann soll diese Seite nicht übernehmen, bevor man sie ansieht (components/StartWhenSeen.jsx).
 */
export const isWaitingInBackground = () => {
  try { return document.visibilityState === 'hidden' && read() !== null; } catch { return false; }
};
