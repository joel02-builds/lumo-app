/**
 * Zugangstor für /api/analyze: wenige gleichzeitig, dahinter eine Warteschlange
 * ─────────────────────────────────────────────────────────────────────────────
 * Seit die Analyse ein Auftrag ist (analyzeJobs.js), gibt es zwei Tore:
 *   Hochladen (analyzeGateConfig): 3 Anfragen werden gleichzeitig gelesen, bis zu 10 warten höchstens 25 s darauf, noch ungelesen.
 *   KI-Aufruf (jobGateConfig): 3 Analysen laufen, bis zu 6 warten. Sie halten ihr Material schon im Arbeitsspeicher, zusammen höchstens MAX_HELD_BYTES (analyzeBody.js).
 *     Eine Analyse darf 4 Minuten dauern. 8 Minuten Warten und 4 Minuten Rechnen lassen von den 15 Minuten eines Auftrags noch 3 zum Abholen.
 *
 * Vorher (P-BE-05): Sind 3 Analysen aktiv, bekam jede weitere Anfrage sofort 429. Beim Lasttest
 * (#85, 20 Nutzer starten gleichzeitig) scheiterten dadurch 15 von 20, und jeder Wiederholungs-
 * versuch zählte zusätzlich gegen das Stundenlimit.
 *
 * Darum: bis zu MAX_WAITING Anfragen warten der Reihe nach (FIFO) höchstens MAX_WAIT_MS auf einen
 * freien Platz: Ein normaler Spitzenmoment (mehrere Nutzer starten gleichzeitig) dauert etwas länger
 * statt zu scheitern.
 *
 * Die Schutzwirkung bleibt: höchstens MAX_ACTIVE gleichzeitig (RAM bei großen PDF-Uploads, P-BE-05).
 * Ist auch die Warteschlange voll oder läuft die Wartezeit ab, kommt wie bisher ein ruhiges 429 –
 * und die Anfrage zählt nicht gegen das Stundenlimit (Route erstattet).
 *
 * Reine Logik ohne Express, damit sie ohne Netz getestet werden kann (tests/analyze-queue.test.js).
 */

/** Einstellungen; die Wartezeit wird beim Anlegen gelesen (ES-Importe laufen vor Testcode). */
function configOf(maxWaiting, defaultWaitMs) {
  // Nur für Tests verkürzbar (Umgebungsvariable); ein Wert ≤ 0 oder keine Zahl ergibt den Standard.
  const fromEnv = Number(process.env.ANALYZE_QUEUE_WAIT_MS);
  return { maxActive: 3, maxWaiting, maxWaitMs: fromEnv > 0 ? fromEnv : defaultWaitMs };
}
/** Anfragen, deren Material gerade ankommt. */
export const analyzeGateConfig = () => configOf(10, 25_000);
/** Analysen bei der KI. */
export const jobGateConfig = () => configOf(6, 8 * 60_000);

export function createAnalyzeGate({ maxActive, maxWaiting, maxWaitMs } = analyzeGateConfig()) {
  let active = 0;
  const queue = []; // Wartende, älteste zuerst

  function drain() {
    while (active < maxActive && queue.length > 0) {
      const w = queue.shift();
      clearTimeout(w.timer);
      active++;
      w.granted = true;
      w.settle(true);
    }
  }

  /**
   * Ergebnis:
   *   { state: 'full' }                       Warteschlange voll, sofort abweisen
   *   { state: 'granted'|'queued', wait, leave }
   *     wait:  Promise<boolean>  true = Platz bekommen, false = Wartezeit abgelaufen oder verlassen
   *     leave: gibt den Platz zurück bzw. verlässt die Warteschlange; mehrfach aufrufbar
   */
  function acquire() {
    const w = { granted: false, left: false, timer: null, settle: null };
    if (active < maxActive) {
      active++;
      w.granted = true;
      w.wait = Promise.resolve(true);
      w.state = 'granted';
    } else if (queue.length >= maxWaiting) {
      return { state: 'full' };
    } else {
      w.state = 'queued';
      w.wait = new Promise((resolve) => { w.settle = resolve; });
      w.timer = setTimeout(() => {
        const i = queue.indexOf(w);
        if (i !== -1) queue.splice(i, 1);
        w.settle(false);
      }, maxWaitMs);
      w.timer.unref?.();
      queue.push(w);
    }
    const leave = () => {
      if (w.left) return;
      w.left = true;
      if (w.granted) {
        active--;
        drain();
        return;
      }
      const i = queue.indexOf(w);
      if (i !== -1) queue.splice(i, 1);
      clearTimeout(w.timer);
      w.settle?.(false);
    };
    return { state: w.state, wait: w.wait, leave };
  }

  return { acquire, isFull: () => active >= maxActive && queue.length >= maxWaiting, active: () => active, waiting: () => queue.length };
}
