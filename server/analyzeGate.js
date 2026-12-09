/**
 * Zugangstor für /api/analyze: wenige gleichzeitige Analysen, dahinter eine kurze Warteschlange
 * ─────────────────────────────────────────────────────────────────────────────
 * Vorher (P-BE-05): Sind 3 Analysen aktiv, bekam jede weitere Anfrage sofort 429. Beim Lasttest
 * (#85, 20 Nutzer starten gleichzeitig) scheiterten dadurch 15 von 20, und jeder Wiederholungs-
 * versuch zählte zusätzlich gegen das Stundenlimit.
 *
 * Jetzt: bis zu MAX_WAITING Anfragen warten der Reihe nach (FIFO) höchstens MAX_WAIT_MS auf einen
 * freien Platz. Das ist kurz genug, dass die Verbindung nicht hängt (Cloudflare 125 s, Client-Timeout
 * siehe ANALYZE_TIMEOUT_MS in src/api/lumo.js), und lang genug, dass ein normaler Spitzenmoment
 * (mehrere Nutzer starten gleichzeitig) einfach etwas länger dauert statt zu scheitern.
 *
 * Die Schutzwirkung bleibt: höchstens MAX_ACTIVE Analysen gleichzeitig (RAM bei großen PDF-Uploads,
 * P-BE-05); wartende Anfragen haben ihren Body noch nicht gelesen (Admission vor express.json) und
 * kosten daher fast nichts. Ist auch die Warteschlange voll oder läuft die Wartezeit ab, kommt wie
 * bisher ein ruhiges 429 – und die Anfrage zählt nicht gegen das Stundenlimit (Route erstattet).
 *
 * Reine Logik ohne Express, damit sie ohne Netz getestet werden kann (tests/analyze-queue.test.js).
 */

const DEFAULT_MAX_WAIT_MS = 25_000;

/** Einstellungen; die Wartezeit wird beim Anlegen gelesen (ES-Importe laufen vor Testcode). */
export function analyzeGateConfig() {
  // Nur für Tests verkürzbar (Umgebungsvariable); ein Wert ≤ 0 oder keine Zahl ergibt den Standard.
  const fromEnv = Number(process.env.ANALYZE_QUEUE_WAIT_MS);
  return { maxActive: 3, maxWaiting: 10, maxWaitMs: fromEnv > 0 ? fromEnv : DEFAULT_MAX_WAIT_MS };
}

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

  return { acquire, active: () => active, waiting: () => queue.length };
}
