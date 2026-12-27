/**
 * Server-State-Sync für Lumo
 * ────────────────────────────────────────────────────────────────────────────
 * Synchronisiert den App-State mit dem Server (SQLite via Cookie-basierte
 * anonyme User-ID). Funktioniert als zusätzlicher Layer über IndexedDB/localStorage.
 *
 * Strategie: "Local First, Server Second"
 * ─────────────────────────────────────────
 * 1. App startet sofort aus IndexedDB (< 5ms, keine Netzwerklatenz)
 * 2. Server-State wird async geladen und mit lokalem State gemergt
 * 3. Der neuere/vollständigere State gewinnt (timestamp-basiert)
 * 4. Änderungen werden debounced zum Server gespeichert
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

import { countProgress } from './progress.js';
import { isEmptyState, isUnknownSubject, keepProgress, mergeCardLists } from './stateMerge.js';

const BASE_URL = import.meta.env.VITE_API_URL || '';

let lastSyncedAt = null;

// ─── Server-Kommunikation ─────────────────────────────────────────────────

async function fetchWithCookies(path, options = {}) {
  try {
    const res = await fetch(`${BASE_URL}${path}`, {
      ...options,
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
 * @returns {Promise<'ok'|'stale'|'fail'>}  stale = der Server hat mehr und hat abgelehnt
 */
export async function sendServerState(state, { replace = false } = {}) {
  // Materialdaten nicht senden (zu groß), offene Bewertungen auch nicht (gehören dem Gerät, ratingJournal.js)
  const { fileBase64, materialText, pendingRounds, ...syncState } = state;
  try {
    const res = await fetch(`${BASE_URL}${replace ? '/api/state/replace' : '/api/state'}`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ state: syncState }),
    });
    if (res.status === 409) return 'stale';
    const body = res.ok ? await res.json() : null;
    if (!body?.ok) return 'fail';
    lastSyncedAt = Date.now();
    return 'ok';
  } catch {
    return 'fail';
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
 * Löscht alle Server-Daten (Reset).
 */
export async function deleteServerState() {
  return await fetchWithCookies('/api/state', { method: 'DELETE' });
}

// ─── State-Merge-Logik ────────────────────────────────────────────────────

/**
 * Mergt lokalen und Server-State — neuerer gewinnt.
 * Strategie: Zählt abgeschlossene Blöcke als Fortschritts-Signal.
 *
 * Warum keine pure timestamp-Strategie?
 * → Timestamps können falsch sein (Uhrzeitwechsel, andere Zeitzone).
 * → Fortschritt (Blöcke abgeschlossen) ist robuster.
 */
export function mergeStates(localState, serverState) {
  if (!serverState) return localState;
  if (!localState) return serverState;
  // Leerer oder frischer lokaler Stand: nie gegen einen vorhandenen Server-Stand gewinnen.
  if (isEmptyState(localState) && !isEmptyState(serverState)) {
    console.log('[Sync] Lokaler Stand ist leer — Server gewinnt');
    return serverState;
  }

  const localProgress = countProgress(localState);
  const serverProgress = countProgress(serverState);

  // F009 Variante A: Der Gewinner bleibt, wie er ist – aber Karten, die nur der andere Stand kennt,
  // und Karten, die dort mehr Wiederholungen haben, gehen nicht mehr verloren (stateMerge.js).

  // Server hat mehr Fortschritt → Server-State bevorzugen. Ausnahme: Hier liegt ein Fach vorne, das der
  // Server noch gar nicht kennt (gerade angelegt) – dann bleibt es vorne und das vom Server kommt dazu.
  if (serverProgress > localProgress && !isUnknownSubject(localState, serverState)) {
    console.log('[Sync] Server-State hat mehr Fortschritt — Server gewinnt');
    const cards = mergeCardLists(serverState.flashcards, localState.flashcards);
    return keepProgress(cards === serverState.flashcards ? serverState : { ...serverState, flashcards: cards }, localState);
  }

  // Lokal hat mehr Fortschritt → Lokal-State, aber Server-Streak mergen
  // (Gleicher Fortschritt → Lokal bevorzugen, frischer)
  if (localProgress > serverProgress) {
    console.log('[Sync] Lokaler State hat mehr Fortschritt — Lokal gewinnt');
  }
  const cards = mergeCardLists(localState.flashcards, serverState.flashcards);
  return keepProgress({
    ...localState,
    ...(cards === localState.flashcards ? {} : { flashcards: cards }),
    streak: mergeStreak(localState.streak, serverState.streak),
  }, serverState);
}

// countProgress liegt seit F009 in progress.js (gemeinsam mit dem Tab-Abgleich genutzt).

function mergeStreak(localStreak, serverStreak) {
  if (!localStreak && !serverStreak) return undefined;
  if (!localStreak) return serverStreak;
  if (!serverStreak) return localStreak;
  // Höherer Streak gewinnt
  return (localStreak.days || 0) >= (serverStreak.days || 0) ? localStreak : serverStreak;
}

export function getLastSyncedAt() {
  return lastSyncedAt;
}
