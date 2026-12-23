/**
 * Lokale Daten löschen (Einstellungen → „Daten auf diesem Gerät löschen“)
 * ─────────────────────────────────────────────────────────────────────────────
 * Löscht, in dieser Reihenfolge:
 *   1. IndexedDB „lumo_db“ (der Hauptspeicher)
 *   2. alle localStorage-Schlüssel „lumo_*“ (Projekt, beide Notiz-Schemata, Streak, Zustimmung, Merker)
 *   3. sessionStorage
 * Der Service-Worker-Cache (App-Hülle) bleibt, ebenso das Cookie lumo_uid (httpOnly, nur der Server kann
 * es entfernen: „Serverdaten löschen“).
 *
 * Kein halber Zustand ohne Hinweis:
 *   • Zuerst IndexedDB. Scheitert oder blockiert sie (anderer Tab hält sie offen), wird NICHTS weiter
 *     gelöscht – sonst käme der Stand beim nächsten Start still aus IndexedDB zurück.
 *   • Scheitert danach ein Schlüssel, steht er in `failed`; der Aufrufer zeigt das an und bietet
 *     „nochmal versuchen“ an (löscht, was übrig ist).
 *   • Während des Löschens schreibt die App nichts mehr (blockStorageWrites), sonst schriebe der
 *     Speicher-Effekt den Stand sofort wieder zurück. Scheitert das Löschen, wird das Schreiben wieder
 *     freigegeben.
 *   • Andere offene Tabs hören auf einen BroadcastChannel: bei „start“ hören sie auf zu schreiben, bei
 *     „done“ laden sie neu (außer einem abgelösten, activeTab.js), bei „failed“ schreiben sie wieder.
 */
import { IDB_NAME, blockStorageWrites, unblockStorageWrites } from './storage.js';
import { isActiveTab } from './activeTab.js';

export const KEY_PREFIX = 'lumo_';
export const CHANNEL_NAME = 'lumo-local-delete';
const IDB_TIMEOUT_MS = 4000;

/** @returns {Promise<'ok'|'none'|'blocked'|'error'>} */
export function deleteIndexedDb(idb = globalThis.indexedDB, name = IDB_NAME, timeoutMs = IDB_TIMEOUT_MS) {
  return new Promise((resolve) => {
    if (!idb) { resolve('none'); return; }
    let settled = false;
    const done = (v) => { if (!settled) { settled = true; clearTimeout(timer); resolve(v); } };
    const timer = setTimeout(() => done('blocked'), timeoutMs);
    try {
      const req = idb.deleteDatabase(name);
      req.onsuccess = () => done('ok');
      req.onerror = () => done('error');
      // Ein anderer Tab hält die Datenbank noch offen. Er schließt sie bei versionchange (storage.js);
      // bis dahin warten wir (Zeitgrenze oben), danach gilt es als blockiert.
      req.onblocked = () => { /* warten */ };
    } catch {
      done('error');
    }
  });
}

/** Entfernt alle Schlüssel mit Präfix. @returns {{ removed: number, failed: string[] }} */
export function clearPrefixedKeys(storage, prefix = KEY_PREFIX) {
  const failed = [];
  let removed = 0;
  let keys = [];
  try {
    for (let i = 0; i < storage.length; i++) { const k = storage.key(i); if (k && k.startsWith(prefix)) keys.push(k); }
  } catch { return { removed: 0, failed: ['(Schlüsselliste nicht lesbar)'] }; }
  for (const k of keys) {
    try { storage.removeItem(k); removed++; } catch { failed.push(k); }
  }
  // Nachprüfen: steht noch etwas da?
  try {
    for (let i = 0; i < storage.length; i++) { const k = storage.key(i); if (k && k.startsWith(prefix) && !failed.includes(k)) failed.push(k); }
  } catch { /* nicht prüfbar */ }
  return { removed, failed };
}

function openChannel() {
  try { return typeof BroadcastChannel === 'function' ? new BroadcastChannel(CHANNEL_NAME) : null; } catch { return null; }
}
const announce = (type) => { const ch = openChannel(); try { ch?.postMessage({ type }); } catch { /* egal */ } try { ch?.close(); } catch { /* egal */ } };

/**
 * @returns {Promise<{ ok: boolean, failed: string[], reason?: 'indexeddb-blocked'|'indexeddb-error' }>}
 */
/**
 * Hat der Server das Löschen wirklich bestätigt? deleteServerState() wirft nie: Bei Netzfehler liefert es null,
 * bei Serverfehler { ok: false } (auch mit HTTP 200). Nur { ok: true } zählt (dieselbe Prüfung wie in den Einstellungen, #96).
 */
export const serverDeleteConfirmed = (result) => result?.ok === true;

export async function deleteLocalData({ storage = globalThis.localStorage, session = globalThis.sessionStorage, idb = globalThis.indexedDB, timeoutMs = IDB_TIMEOUT_MS } = {}) {
  blockStorageWrites();
  announce('start');
  const failed = [];

  const idbResult = await deleteIndexedDb(idb, IDB_NAME, timeoutMs);
  if (idbResult === 'blocked' || idbResult === 'error') {
    // Nichts weiter anfassen: kein halber Zustand
    unblockStorageWrites();
    announce('failed');
    return { ok: false, failed: ['IndexedDB'], reason: idbResult === 'blocked' ? 'indexeddb-blocked' : 'indexeddb-error' };
  }

  const ls = clearPrefixedKeys(storage);
  if (ls.failed.length) failed.push('localStorage: ' + ls.failed.join(', '));

  try { session?.clear(); } catch { failed.push('sessionStorage'); }

  if (failed.length) {
    unblockStorageWrites();
    announce('failed');
    return { ok: false, failed };
  }
  announce('done');
  return { ok: true, failed: [] };
}

/** Für App.jsx: andere Tabs hören auf das Löschen. Rückgabe: abmelden. */
export function listenForLocalDelete({ onStart = blockStorageWrites, onDone, onFailed = unblockStorageWrites } = {}) {
  const ch = openChannel();
  if (!ch) return () => {};
  ch.onmessage = (e) => {
    if (e?.data?.type === 'start') onStart?.();
    else if (e?.data?.type === 'done') { if (isActiveTab()) onDone?.(); } // ein abgelöster Tab übernähme beim Neuladen
    else if (e?.data?.type === 'failed') onFailed?.();
  };
  return () => { try { ch.close(); } catch { /* egal */ } };
}
