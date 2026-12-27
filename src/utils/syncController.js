/**
 * Wann darf die App zum Server schreiben? (Schutz vor Sync-Datenverlust)
 * ─────────────────────────────────────────────────────────────────────────────
 * Vorher plante der Speicher-Effekt 2 s nach dem Start einen POST, egal ob die Server-Antwort schon da
 * war. Ein leerer oder alter lokaler Stand überschrieb so den Server (Render Free antwortet oft erst
 * nach vielen Sekunden), und nach einem verlorenen lokalen Speicher wurde nach „Ja, gerne“ gar nicht
 * mehr geladen.
 *
 * Regeln:
 *   1. Gesendet wird erst, wenn die erste Server-Antwort ausgewertet ist.
 *   2. Ausgewertet wird nur in einer ruhigen Ansicht (canApply). Während Lerneinheit, Karteikarten oder
 *      Analyse wartet die Antwort; solange geht nichts zum Server.
 *   3. Lehnt der Server einen Stand ab (er hat mehr), wird neu geladen, abgeglichen und einmal erneut
 *      gesendet.
 *   4. Absichtliches Verringern (Fach oder Karte löschen, Backup importieren) läuft über einen eigenen
 *      Pfad. Die Markierung liegt in localStorage und übersteht das Schließen der App.
 *
 * Ohne Browser-Globals testbar: alles wird übergeben.
 */
export const REPLACE_KEY = 'lumo_sync_replace';
export const SYNC_DEBOUNCE_MS = 2000;
export const SYNC_RETRY_MS = 15_000;

/** Zähler, den der Server führt, und offene Bewertungen, die auf dem Gerät bleiben – für „hat sich etwas geändert?“ unwichtig. */
const comparable = (s) => JSON.stringify(s ? { ...s, blocksAnalyzedTotal: 0, streak: undefined, pendingRounds: undefined } : s);

export function createSyncController({
  load,          // () => Promise<{ state } | null>   (null = nicht erreichbar)
  send,          // (snapshot, { replace }) => Promise<'ok' | 'stale' | 'fail'>
  merge,         // (localSnapshot, serverState) => snapshot
  getSnapshot,   // () => aktueller Stand der App
  canApply,      // () => boolean: darf die Ansicht jetzt neue Daten bekommen?
  apply,         // (mergedSnapshot) => void
  allowed,       // () => boolean: Einwilligung da und Schreiben nicht gesperrt?
  onServerState = () => {},
  onError = () => {},
  storage,
  debounceMs = SYNC_DEBOUNCE_MS,
  retryMs = SYNC_RETRY_MS,
  now = () => Date.now(),
}) {
  let status = 'idle';      // idle | loading | waiting | ready
  let pending = null;       // Server-Stand, der auf eine ruhige Ansicht wartet
  let timer = null;
  let latest = null;
  let failedAt = -Infinity;
  let armed = false;        // erst nach connect(): vorher ist der lokale Stand noch nicht fertig geladen
  let staleRetried = false;
  let confirmed = null;     // zuletzt vom Server angenommener Stand

  const flag = () => { try { return storage.getItem(REPLACE_KEY) === '1'; } catch { return false; } };
  const setFlag = (on) => { try { if (on) storage.setItem(REPLACE_KEY, '1'); else storage.removeItem(REPLACE_KEY); } catch { /* Speicher gesperrt */ } };

  function schedule(snapshot) {
    latest = snapshot;
    clearTimeout(timer);
    timer = setTimeout(flush, debounceMs);
  }

  async function flush() {
    timer = null;
    if (status !== 'ready' || !latest || !allowed()) return;
    const replace = flag();
    const snapshot = latest;
    const content = comparable(snapshot);
    if (!replace && content === confirmed) return; // nur eine Bewertung mitten in der Runde: nichts Neues für den Server
    confirmed = null; // geht die Antwort verloren, ist offen, was auf dem Server liegt
    const result = await send(snapshot, { replace });
    if (result === 'ok') {
      staleRetried = false;
      confirmed = content;
      if (replace && latest === snapshot) setFlag(false);
      return;
    }
    if (result === 'stale' && !staleRetried) {
      staleRetried = true;
      status = 'idle';
      await connect();
      return;
    }
    onError();
  }

  function tryApply() {
    if (status !== 'waiting' || !canApply()) return;
    const local = getSnapshot();
    const server = pending;
    const merged = merge(local, server);
    pending = null;
    status = 'ready';
    if (merged && comparable(merged) !== comparable(local)) apply(merged); // der Speicher-Effekt ruft danach save()
    else schedule(local);
  }

  async function connect() {
    if (status !== 'idle' || !allowed()) return;
    armed = true;
    // Absichtlich verringerter Stand, der noch nicht oben ist: nicht mit dem alten Server-Stand mischen,
    // sonst käme Gelöschtes zurück.
    if (flag()) { status = 'ready'; schedule(getSnapshot()); return; }
    status = 'loading';
    let result = null;
    try { result = await load(); } catch { result = null; }
    if (!result) { status = 'idle'; failedAt = now(); return; }
    if (!result.state) { status = 'ready'; schedule(getSnapshot()); return; }
    onServerState(result.state);
    pending = result.state;
    status = 'waiting';
    tryApply();
  }

  return {
    /** Erst aufrufen, wenn IndexedDB gelesen und die Einwilligung da ist. */
    connect,
    /** Vom Speicher-Effekt bei jeder Änderung. */
    save(snapshot) {
      if (!allowed()) return;
      if (status === 'ready') { schedule(snapshot); return; }
      if (armed && status === 'idle' && now() - failedAt >= retryMs) connect();
    },
    /** Ansicht hat gewechselt: eine wartende Antwort jetzt vielleicht übernehmen. */
    screenChanged: tryApply,
    /** Wieder online: sofort erneut versuchen. */
    online() { failedAt = -Infinity; if (armed) connect(); },
    /**
     * Vor einer absichtlichen Verringerung aufrufen. `force` für den Backup-Import (der Import ist der
     * neue Stand, auch bevor der Server geantwortet hat). Ohne force gilt die Markierung nur, wenn der
     * Server-Stand schon abgeglichen ist – sonst würde nie Gesehenes überschrieben.
     */
    markReplace({ force = false } = {}) {
      if (!allowed()) return;
      if (force || status === 'ready') setFlag(true);
    },
    status: () => status,
  };
}
