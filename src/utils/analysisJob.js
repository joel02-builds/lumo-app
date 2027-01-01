/**
 * Eine Analyse bestellen und abholen (Server: server/analyzeJobs.js)
 * ─────────────────────────────────────────────────────────────────────────────
 * Früher hing die Analyse an einer offenen Verbindung: Handy gesperrt, WLAN gewechselt oder Seite neu geladen, und sie war weg. Jetzt
 * schickt die App das Material mit einer Nummer, die sie selbst gewürfelt hat, und fragt damit alle paar Sekunden nach.
 *
 *   • Die Nummer stammt von der App, damit ein Tipp genau einen KI-Aufruf auslöst: Geht die erste Antwort verloren, fragt die App zuerst
 *     nach und sendet nur dann noch einmal, wenn der Server die Nummer nicht kennt. Dieselbe Nummer startet dort nie zweimal.
 *   • Eine Störung unterwegs (kein Netz, Zeitüberschreitung, Seite eines Proxys, Nachfrage-Limit) beendet nichts. Schluss ist nur mit
 *     einer Antwort des Servers: Ergebnis, Fehlermeldung oder „kenne ich nicht“ (abgelaufen, Neustart).
 *   • Die Uhr des Geräts spielt keine Rolle. Nach dem Entsperren oder zurück im Netz wird sofort gefragt.
 *   • Es fragt nur der aktive Tab (activeTab.js), sonst nähme ein Tab das Ergebnis an, der nichts speichern darf.
 */
export const ASK_EVERY_MS = 3000;
const ASK_TIMEOUT_MS = 15000;
const SLOW_ASK_TIMEOUT_MS = 30000; // nach einer Störung: Vielleicht ist das Netz nur langsam
const STALE_ASK_MS = 2000;    // Nachfrage älter als das, wenn das Handy aufwacht: Die Leitung ist vermutlich tot, neu fragen
const OFFLINE_AFTER = 2;      // so viele Störungen in Folge, bis die Warteseite davon spricht
const GIVE_UP_AFTER = 10;     // nur solange der Server den Auftrag noch nie bestätigt hat, sonst wartete man auf nichts. Zeit ohne Netz zählt nicht mit
const MAX_SENDS = 3;
const TOO_SLOW_MS = 100_000;  // riss ein so langes Hochladen ab, hilft ein neuer Versuch im selben Netz nicht
/** Ab dieser Größe sagt die Warteseite, dass noch hochgeladen wird. Darunter ist es in einem Augenblick vorbei. */
const SHOW_UPLOAD_FROM = 1024 * 1024;
export const UPLOAD_TOO_SLOW = 'Das Hochladen hat zu lange gedauert, dein Netz ist gerade zu langsam für diese Größe. Probier es im WLAN oder mit einer kleineren Datei.';
const LATE_START_ASKS = 2;    // nach dem Neuladen: Die Anfrage kann noch unterwegs sein, darum erst beim zweiten „kenne ich nicht“ glauben
const END_WAITS_MS = [0, 3000, 10_000, 30_000, 60_000];

const isOffline = () => typeof navigator !== 'undefined' && navigator.onLine === false;

/** Wartet `ms`, oder bis das Gerät aufwacht oder wieder Netz hat. → { done, stop } */
function pause(ms, wakeUps) {
  let stop;
  const done = new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    stop = () => { clearTimeout(timer); wakeUps.delete(stop); resolve(); };
    wakeUps.add(stop);
  });
  return { done, stop };
}

/** `fn` bei allem, was heißt: Hier geht es weiter. → abmelden */
function onWake(fn) {
  const visible = () => { if (document.visibilityState === 'visible') fn(); };
  window.addEventListener('online', fn); window.addEventListener('pageshow', fn); document.addEventListener('visibilitychange', visible);
  return () => { window.removeEventListener('online', fn); window.removeEventListener('pageshow', fn); document.removeEventListener('visibilitychange', visible); };
}

/** Auftrag abschließen: Ergebnis gesichert oder Analyse verlassen. Kommt das nicht an, noch ein paar Mal; danach räumt der Server selbst auf. */
export async function endAnalysis(jobId, api) {
  const wakeUps = new Set(); const off = onWake(() => { for (const stop of [...wakeUps]) stop(); });
  try {
    for (const ms of END_WAITS_MS) {
      if (ms) await pause(ms, wakeUps).done;
      try { await api.endAnalysis(jobId); return; } catch { /* nächster Versuch */ }
    }
  } finally { off(); }
}

/**
 * @param payload     Material und Ziel; null = nach einem Neuladen, dann wird nur abgeholt
 * @param onProgress  ({ state: 'uploading'|'waiting'|'running', long, offline, size }) – size: Bytes, die hinausgehen
 * @param onDone      (data, order) – order: wofür bestellt wurde, siehe ANALYSIS_SUCCESS
 * @param onError     (err) – Meldung des Servers oder: kam nie an
 * @param onGone      ()    – der Server kennt den Auftrag nicht mehr
 * @returns {{ cancel: () => void }} cancel: „Zurück“ und Wortmarke. Danach passiert nichts mehr, und der KI-Aufruf endet.
 */
export function followAnalysis({ jobId, payload, api, isActive = () => true, onProgress = () => {}, onDone, onError, onGone }) {
  let stopped = false; let confirmed = false; let failures = 0; let unreachable = 0; let sends = 0; let unknown = 0; let lastError = null;
  let ask = null; // laufende Nachfrage: { controller, at, woken }
  const wakeUps = new Set();
  const off = onWake(() => {
    if (ask && Date.now() - ask.at > STALE_ASK_MS) { ask.woken = true; ask.controller.abort(); }
    for (const stop of [...wakeUps]) stop();
  });
  const sending = new AbortController();
  const finish = () => { stopped = true; off(); for (const stop of [...wakeUps]) stop(); };
  const end = (fn, ...args) => { finish(); fn(...args); };

  // Was beim Hochladen unterwegs ist: die Dateien als base64
  const size = (payload?.files ?? []).reduce((sum, f) => sum + (f.base64?.length ?? 0), 0);
  async function send() {
    sends += 1;
    const startedAt = performance.now();
    if (size > SHOW_UPLOAD_FROM) onProgress({ state: 'uploading', offline: false, size: size * 0.75 });
    try {
      const { state, long } = await api.startAnalysis({ ...payload, jobId }, { signal: sending.signal });
      if (stopped) return;
      if (state === 'accepted') { confirmed = true; failures = 0; onProgress({ state: 'running', long, offline: false }); }
    } catch (err) {
      if (stopped) return;
      // Der Server hat geantwortet (falsches Material, Limit, voll), oder es ging gar nichts hinaus: Das ist das Ergebnis.
      if (err.fromServer || (err.offline && sends === 1)) { end(onError, err); return; }
      failures += 1; lastError = err;
      if (size > SHOW_UPLOAD_FROM && (err.timedOut || performance.now() - startedAt > TOO_SLOW_MS)) { lastError = new Error(UPLOAD_TOO_SLOW); sends = MAX_SENDS; }
    }
  }

  /** → true: gleich weiter, ohne Pause */
  async function askOnce() {
    const controller = new AbortController(); const mine = { controller, at: Date.now() }; ask = mine;
    const timer = setTimeout(() => controller.abort(), failures ? SLOW_ASK_TIMEOUT_MS : ASK_TIMEOUT_MS);
    let job;
    try { job = await api.askAnalysis(jobId, { signal: controller.signal }); } catch (err) {
      if (stopped) return true;
      if (mine.woken) return true; // aufgewacht: sofort neu fragen
      failures += 1; lastError ??= err;
      if (!isOffline()) unreachable += 1;
      if (failures >= OFFLINE_AFTER || isOffline()) onProgress({ offline: true });
      if (payload && !confirmed && unreachable >= GIVE_UP_AFTER) { endAnalysis(jobId, api); end(onError, lastError); }
      return stopped;
    } finally { clearTimeout(timer); if (ask === mine) ask = null; }
    if (stopped) return true;
    failures = 0; unreachable = 0;
    if (!isActive()) return false; // ein anderer Tab hat übernommen, während die Antwort unterwegs war: Er entscheidet, was sie heißt
    if (job.state === 'unknown') {
      if (payload && !confirmed) {
        if (sends < MAX_SENDS) { onProgress({ offline: false }); await send(); return stopped; }
        endAnalysis(jobId, api); end(onError, lastError); return true;
      }
      unknown += 1;
      if (confirmed || unknown >= LATE_START_ASKS) { endAnalysis(jobId, api); end(onGone); return true; }
      return false;
    }
    confirmed = true;
    if (job.state !== 'done') { onProgress({ state: job.state, long: job.long, offline: false }); return false; }
    if (job.error) { endAnalysis(jobId, api); end(onError, job.error); } else end(onDone, job.data, job.order);
    return true;
  }

  (async () => {
    if (payload) await send();
    let atOnce = !payload || !confirmed;
    while (!stopped) {
      if (!atOnce) await pause(ASK_EVERY_MS, wakeUps).done;
      if (stopped) return;
      atOnce = isActive() ? await askOnce() : false;
    }
  })();

  return {
    cancel() {
      if (stopped) return;
      finish(); sending.abort(); ask?.controller.abort();
      endAnalysis(jobId, api);
    },
  };
}
