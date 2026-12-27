/**
 * Server-State-Sync für Lumo
 * ────────────────────────────────────────────────────────────────────────────
 * Synchronisiert den App-State mit dem Server (SQLite via Cookie-basierte
 * anonyme User-ID). Funktioniert als zusätzlicher Layer über IndexedDB/localStorage.
 *
 * Strategie: "Local First, Server Second"
 * ─────────────────────────────────────────
 * 1. App startet sofort aus IndexedDB (< 5ms, keine Netzwerklatenz)
 * 2. Server-State wird async geladen und mit lokalem State gemergt (stateMerge.js)
 * 3. Änderungen werden debounced zum Server gespeichert (syncController.js)
 *
 * Warum nicht nur Server?
 * ────────────────────────
 * ADHS-Nutzer haben schlechte Internetz-Toleranz (Barkley 2011: geringe
 * Frustrationstoleranz). Offline-First ist nicht optional.
 *
 * Datenschutz:
 * ─────────────
 * • user_id = anonymer UUID (Cookie, kein Auth nötig)
 * • Kein Material/Text wird gespeichert (nur analysierter State)
 * • DSGVO-konform: kein personenbezogenes Datum
 */

export { mergeStates } from './stateMerge.js';

const BASE_URL = import.meta.env.VITE_API_URL || '';

/** Danach gilt eine Anfrage als gescheitert. Es läuft immer nur eine Sicherung; eine hängende hielte sonst alle weiteren auf. */
const REQUEST_TIMEOUT_MS = 60_000;
function deadline() {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), REQUEST_TIMEOUT_MS);
  return { signal: abort.signal, done: () => clearTimeout(timer) };
}

let lastSyncedAt = null;
let sending = Promise.resolve(); // die laufende Sicherung
let deleting = null;             // „Serverdaten löschen“ läuft gerade

// ─── Server-Kommunikation ─────────────────────────────────────────────────

async function fetchWithCookies(path, options = {}) {
  const limit = deadline(); // Antwortet der Server beim Laden nie, bliebe der Abgleich sonst aus, bis die Seite neu lädt.
  try {
    const res = await fetch(`${BASE_URL}${path}`, {
      ...options,
      signal: limit.signal,
      credentials: 'include', // Cookie bei jedem Request mitsenden
      headers: {
        'Content-Type': 'application/json',
        ...(options.headers || {}),
      },
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null; // Netzwerkfehler = stillschweigend ignorieren
  } finally {
    limit.done();
  }
}

/**
 * Lädt den Server-State für diesen User.
 * Gibt { state } oder null bei Fehler/Offline zurück.
 * Hinweis: userId wird serverseitig nicht mehr exponiert (S-08).
 */
export async function loadServerState() {
  const result = await fetchWithCookies('/api/state');
  return result;
}

/**
 * Speichert den State sofort. Entprellt und freigegeben wird in syncController.js.
 * replace: absichtlich verringerter Stand (Fach/Karte gelöscht, Backup importiert) → eigener Pfad.
 * sync: Nummer dieser Sicherung (syncController.js), damit der Server eine überholte erkennt.
 * @returns {Promise<'ok'|'stale'|'fail'|'held'>}  stale = der Server hat mehr oder Neueres und hat abgelehnt
 */
export async function sendServerState(state, options) {
  // Während die Serverdaten gelöscht werden, geht nichts hinaus: Käme es danach an, läge wieder etwas auf dem Server.
  if (deleting) { await deleting.catch(() => {}); return 'held'; }
  const run = post(state, options);
  sending = run;
  return run;
}

async function post(state, { replace = false, sync } = {}) {
  // Materialdaten nicht senden (zu groß), offene Bewertungen auch nicht (gehören dem Gerät, ratingJournal.js)
  const { fileBase64, materialText, pendingRounds, ...syncState } = state;
  const limit = deadline();
  try {
    const res = await fetch(`${BASE_URL}${replace ? '/api/state/replace' : '/api/state'}`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ state: syncState, sync }),
      signal: limit.signal,
    });
    if (res.status === 409) return 'stale';
    const body = res.ok ? await res.json() : null;
    if (!body?.ok) return 'fail';
    lastSyncedAt = Date.now();
    return 'ok';
  } catch {
    return 'fail';
  } finally {
    limit.done();
  }
}

export async function syncToServer(state) {
  return (await sendServerState(state)) === 'ok';
}

/**
 * Aktualisiert den Streak nach einer abgeschlossenen Session.
 */
export async function syncStreak() {
  const result = await fetchWithCookies('/api/state/streak', {
    method: 'POST',
  });
  return result?.streak || null;
}

/**
 * Löscht alle Server-Daten (Reset). Eine Sicherung, die gerade unterwegs ist, kommt erst an, sonst legte sie danach alles
 * wieder an.
 */
export async function deleteServerState() {
  deleting = sending.then(() => fetchWithCookies('/api/state', { method: 'DELETE' }));
  try { return await deleting; } finally { deleting = null; }
}

// Der Abgleich selbst (mergeStates) liegt in stateMerge.js, dort ohne Netzwerk und auch für localStorage/IndexedDB nutzbar.

export function getLastSyncedAt() {
  return lastSyncedAt;
}
