/**
 * Analyse als Auftrag: Die Anfrage startet nur, das Ergebnis holt die App ab
 * ─────────────────────────────────────────────────────────────────────────────
 * Vorher hing die Analyse an einer einzigen offenen Verbindung. 15 Seiten brauchten 84 von 90 erlaubten Sekunden
 * (docs/MESSUNG-2026-12-29.md), und länger ging nicht, weil Cloudflare nach 125 s abbricht. Wer das Handy sperrte oder neu lud,
 * verlor eine schon bezahlte Analyse.
 *
 * Die Nummer erfindet die App (32 zufällige Bytes) und merkt sie sich, BEVOR sie sendet. Nur so findet sie den Auftrag auch dann,
 * wenn die erste Antwort verloren geht oder die Seite beim Hochladen neu lädt. Dieselbe Nummer startet nie zweimal. Wer sie nicht kennt,
 * kommt nicht heran; an das Cookie ist sie nicht gebunden, weil die Einwilligung während der Analyse kommen oder gehen kann.
 *
 * Alles liegt nur im Arbeitsspeicher und höchstens JOB_LIFETIME_MS lang: Ein Neustart leert es. Ein ausgeliefertes Ergebnis bleibt
 * liegen, bis die App es bestätigt (`end`): Wird das Handy genau dann gesperrt, war es sonst weg. `work` hält das Material, darum
 * fällt es sofort nach dem KI-Aufruf weg, und es darf nie die Anfrage (req) festhalten.
 *
 * Reine Logik ohne Express (tests/analyze-jobs.test.js). Die Nummer steht nie in einer Adresse und nie im Log.
 */
import { createAnalyzeGate, jobGateConfig } from './analyzeGate.js';

export const JOB_LIFETIME_MS = 15 * 60 * 1000;
/** Laufende, wartende und noch nicht abgeholte zusammen. Ein Ergebnis ist etwa 10 bis 30 KB groß. */
export const MAX_JOBS = 100;
const MAX_ENDED = 1000;

export const isJobNumber = (value) => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);

export function createAnalyzeJobs({ gate = createAnalyzeGate(jobGateConfig()), lifetimeMs = JOB_LIFETIME_MS, maxJobs = MAX_JOBS } = {}) {
  const jobs = new Map(); // Nummer → { state: 'waiting'|'running'|'done', info, result, controller, timer }
  /** Beendete Nummern. „Zurück“ kann die Startanfrage überholen: Kommt sie danach noch an, startet nichts mehr. */
  const ended = new Map();

  const later = (fn) => { const timer = setTimeout(fn, lifetimeMs); timer.unref?.(); return timer; };

  function forget(number) {
    const job = jobs.get(number);
    if (!job) return;
    clearTimeout(job.timer);
    jobs.delete(number);
    job.controller.abort(); // läuft er noch, endet damit der KI-Aufruf
  }

  async function run(job, ticket) {
    try {
      const hasSlot = await ticket.wait;
      if (job.controller.signal.aborted) return;
      if (hasSlot) job.state = 'running';
      job.result = hasSlot ? await job.work.run(job.controller.signal) : job.work.busy();
    } catch {
      job.result = job.work.failed(); // fängt `run` alles selbst ab, kommt hier nichts an
    } finally {
      job.work.release?.();
      job.work = null; // das Material
      job.state = 'done';
      ticket.leave();
    }
  }

  return {
    /** Nimmt gerade noch einer an? Vor dem Lesen der Anfrage gefragt, damit eine Absage kein Hochladen kostet. */
    isFull: () => jobs.size >= maxJobs || gate.isFull(),
    /**
     * @param work { run(signal), busy(), failed(), release() } – jeweils → { status, body }; `run` wirft nicht.
     * @returns {'started'|'known'|'ended'|'full'}
     */
    start(number, info, work) {
      if (ended.has(number)) return 'ended';
      if (jobs.has(number)) return 'known';
      const ticket = jobs.size >= maxJobs ? { state: 'full' } : gate.acquire();
      if (ticket.state === 'full') return 'full';
      const controller = new AbortController();
      const job = { state: ticket.state === 'granted' ? 'running' : 'waiting', info, work, result: null, controller, timer: later(() => forget(number)) };
      controller.signal.addEventListener('abort', () => { if (job.state === 'waiting') ticket.leave(); }, { once: true });
      jobs.set(number, job);
      run(job, ticket);
      return 'started';
    },
    /** null = unbekannt: erfunden, abgelaufen, beendet oder aus der Zeit vor einem Neustart. */
    look(number) {
      const job = jobs.get(number);
      return job ? { state: job.state, info: job.info, result: job.result } : null;
    },
    /** Abgeholt oder verlassen: löschen, und was noch läuft, abbrechen. */
    end(number) {
      forget(number);
      clearTimeout(ended.get(number));
      ended.set(number, later(() => ended.delete(number)));
      if (ended.size > MAX_ENDED) { const [oldest, timer] = ended.entries().next().value; clearTimeout(timer); ended.delete(oldest); }
    },
    /** Nur für Tests: wie ein Neustart des Servers. */
    clear() { for (const number of [...jobs.keys()]) forget(number); for (const timer of ended.values()) clearTimeout(timer); ended.clear(); },
    running: () => gate.active(),
    waiting: () => gate.waiting(),
    size: () => jobs.size,
  };
}
