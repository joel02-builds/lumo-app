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
 *   5. Es läuft immer nur eine Sicherung. Jede trägt eine Nummer (`sync`: Kennung dieses Browsers und steigende Zahl);
 *      der Server lehnt eine ältere ab, die unterwegs überholt wurde.
 *   6. Liegt auf dem Server ein Stand, den dieser Browser selbst geschickt hat und auf dem der hiesige aufbaut, gibt es
 *      nichts abzugleichen: Der hiesige gilt ganz. Sonst brächte der ältere eigene Stand Gelöschtes, ein altes
 *      Prüfungsdatum oder ein überholtes Ergebnis zurück.
 *
 * Ohne Browser-Globals testbar: alles wird übergeben.
 */
import { doneIn, doneKey, hasSavedValue } from './progress.js';

export const REPLACE_KEY = 'lumo_sync_replace';
export const SENT_KEY = 'lumo_sync_sent';
export const KNOWN_KEY = 'lumo_sync_known';
const PROJECT_KEY = 'lumo_project';
export const SYNC_DEBOUNCE_MS = 2000;
export const SYNC_RETRY_MS = 15_000;

/** Zähler, den der Server führt, und offene Bewertungen, die auf dem Gerät bleiben – für „hat sich etwas geändert?“ unwichtig. */
const comparable = (s) => JSON.stringify(s ? { ...s, blocksAnalyzedTotal: 0, streak: undefined, pendingRounds: undefined } : s);

const cleanSync = (v) => (v && typeof v.by === 'string' && v.by && Number.isSafeInteger(v.seq) && v.seq > 0 ? { by: v.by, seq: v.seq } : null);
const newWriterId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

export function createSyncController({
  load,          // () => Promise<{ state, sync? } | null>   (null = nicht erreichbar)
  send,          // (snapshot, { replace, sync }) => Promise<'ok' | 'stale' | 'fail' | 'held'>   (held = Serverdaten werden gerade gelöscht)
  merge,         // (localSnapshot, serverState, { isFirst, isHereNewer }) => snapshot   (isFirst: erster Abgleich mit dem Stand einer App-Version ohne Nummern)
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
  let pending = null;       // Server-Antwort, die auf eine ruhige Ansicht wartet
  let timer = null;
  let latest = null;
  let failedAt = -Infinity;
  let armed = false;        // erst nach connect(): vorher ist der lokale Stand noch nicht fertig geladen
  let staleRetried = false;
  let confirmed = null;     // zuletzt vom Server angenommener Stand
  let sending = false;      // eine Sicherung ist unterwegs
  let again = false;        // … und inzwischen gibt es einen neueren Stand
  let mustMerge = false;    // der Server hat abgelehnt: Er weiß etwas, das hier fehlt
  let serverSeq = 0;
  // Blockergebnisse, die es hier schon gab, als der Server gefragt wurde: Neue sind jünger als seine Antwort, auch wenn die Uhr nachgeht.
  // War er nicht erreichbar, gilt das bis zur nächsten Antwort, auch über Neuladen hinweg (KNOWN_KEY). Vorher sendet hier niemand.
  let known = new Set();

  const read = (key) => { try { return storage.getItem(key); } catch { return null; } };
  const readSent = () => { try { return cleanSync(JSON.parse(read(SENT_KEY))); } catch { return null; } };
  const readKnown = () => { try { const v = JSON.parse(read(KNOWN_KEY)); return Array.isArray(v) ? new Set(v) : null; } catch { return null; } };
  /** Ab jetzt darf gesendet werden: Der Stand hier und der auf dem Server sind abgeglichen. */
  const setReady = () => { status = 'ready'; try { storage.removeItem(KNOWN_KEY); } catch { /* Speicher gesperrt */ } };
  // Bis zu welcher Sicherung steckt alles im Stand dieser Seite? Gelesen, wenn auch der gespeicherte Stand gelesen wird.
  let mine = readSent();

  /** Die nächste Nummer. Sie steigt auch dann, wenn die Uhr zurückgestellt wurde oder ein anderer Tab gesendet hat. */
  function nextSync(snapshot) {
    const stored = readSent();
    if ((stored?.seq ?? 0) > (mine?.seq ?? 0)) mustMerge = true; // ein anderer Tab hat gesendet
    mine = { by: stored?.by ?? mine?.by ?? newWriterId(), seq: Math.max(now(), (stored?.seq ?? 0) + 1, (mine?.seq ?? 0) + 1, serverSeq + 1) };
    // Schon vor dem Senden merken, die Antwort kann verloren gehen. Aber nur, wenn localStorage genau diesen Stand hält:
    // Ist der Speicher voll, beginnt der nächste Start mit einem älteren, und der muss abgleichen.
    if (read(PROJECT_KEY) === JSON.stringify(snapshot)) { try { storage.setItem(SENT_KEY, JSON.stringify(mine)); } catch { /* Speicher voll */ } }
    return mine;
  }
  const isOwnOlderState = (sync) => !mustMerge && Boolean(mine) && sync?.by === mine.by && sync.seq <= mine.seq;

  const flag = () => read(REPLACE_KEY) === '1';
  const setFlag = (on) => { try { if (on) storage.setItem(REPLACE_KEY, '1'); else storage.removeItem(REPLACE_KEY); } catch { /* Speicher gesperrt */ } };

  function schedule(snapshot) {
    latest = snapshot;
    clearTimeout(timer);
    timer = setTimeout(flush, debounceMs);
  }

  async function flush() {
    timer = null;
    if (status !== 'ready' || !latest || !allowed()) return;
    if (sending) { again = true; return; }
    const replace = flag();
    const snapshot = latest;
    const content = comparable(snapshot);
    if (!replace && content === confirmed) return; // nur eine Bewertung mitten in der Runde: nichts Neues für den Server
    confirmed = null; // geht die Antwort verloren, ist offen, was auf dem Server liegt
    sending = true;
    let result = 'fail';
    try { result = await send(snapshot, { replace, sync: nextSync(snapshot) }); } catch { /* wie nicht erreichbar */ }
    sending = false;
    const newer = again;
    again = false;
    if (result === 'held') { schedule(latest); return; } // danach entscheidet die Einwilligung
    if (result === 'stale' && !staleRetried) {
      staleRetried = true;
      mustMerge = true;
      status = 'idle';
      await connect();
      return;
    }
    if (result === 'ok') {
      staleRetried = false;
      confirmed = content;
      if (replace && latest === snapshot) setFlag(false);
    } else {
      onError();
    }
    if (newer) flush();
  }

  function tryApply() {
    if (status !== 'waiting') return;
    const local = getSnapshot();
    if (isOwnOlderState(pending.sync) && hasSavedValue(local)) { pending = null; setReady(); schedule(local); return; }
    if (!canApply()) return;
    const { state: server, sync } = pending;
    const merged = merge(local, server, { isFirst: !mine && !sync, isHereNewer: (b) => !known.has(doneKey(b)) });
    pending = null;
    mustMerge = false;
    setReady();
    if (merged && comparable(merged) !== comparable(local)) apply(merged); // der Speicher-Effekt ruft danach save()
    else schedule(local);
  }

  async function connect() {
    if (status !== 'idle' || !allowed()) return;
    armed = true;
    // Absichtlich verringerter Stand, der noch nicht oben ist: nicht mit dem alten Server-Stand mischen,
    // sonst käme Gelöschtes zurück. Nach einer Ablehnung wird geladen, aber nur, um die Nummer des Servers zu kennen.
    const replacing = flag();
    if (replacing && !mustMerge) { setReady(); schedule(getSnapshot()); return; }
    status = 'loading';
    known = readKnown() ?? new Set(doneIn(getSnapshot()));
    try { storage.setItem(KNOWN_KEY, JSON.stringify([...known])); } catch { /* Speicher voll: gilt nur auf dieser Seite */ }
    let result = null;
    try { result = await load(); } catch { result = null; }
    if (!result) { status = 'idle'; failedAt = now(); return; }
    const sync = cleanSync(result.sync);
    serverSeq = sync?.seq ?? 0;
    if (replacing || !result.state) { setReady(); schedule(getSnapshot()); return; }
    onServerState(result.state);
    pending = { state: result.state, sync };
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
      if (armed && status === 'idle' && Math.abs(now() - failedAt) >= retryMs) connect(); // auch wenn die Uhr zurückgestellt wurde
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
