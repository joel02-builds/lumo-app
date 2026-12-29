/**
 * fetch für Tests, das die Analyse wie eine einzelne Anfrage aussehen lässt: startet den Auftrag, fragt nach, bis er fertig ist, und gibt
 * dessen Ergebnis als Response zurück (server/analyzeJobs.js). Jede andere Adresse geht unverändert an fetch.
 * Ein abgebrochenes `signal` heißt „Zurück“: Der Auftrag wird beendet. Ohne Wartezeit zwischen den Nachfragen, damit es auch mit
 * angehaltenen Timern läuft; die Messskripte (scripts/) geben `pauseMs` an.
 */
import { randomBytes } from 'node:crypto';

export const newJobId = () => randomBytes(32).toString('hex');
const realFetch = globalThis.fetch;

export async function fetchAnalysis(url, options = {}) {
  const { pathname, origin } = new URL(url);
  let body; try { body = JSON.parse(options.body); } catch { /* absichtlich kaputt oder ein Strom */ }
  if (pathname !== '/api/analyze' || !body || typeof body !== 'object') return realFetch(url, options);
  const { signal, pauseMs, ...rest } = options;
  const jobId = body.jobId ?? newJobId();
  const ask = (path) => realFetch(origin + path, { method: 'POST', headers: { ...options.headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ jobId }) }).then((r) => r.json());
  const left = () => { if (signal?.aborted) throw signal.reason; };
  const leave = () => ask('/api/analysis/end').catch(() => {});
  signal?.addEventListener('abort', leave, { once: true });
  const started = await realFetch(url, { ...rest, body: JSON.stringify({ ...body, jobId }) });
  left();
  if (started.status !== 202) return started;
  await started.json();
  for (;;) {
    const { data } = await ask('/api/analysis/status');
    left();
    if (data.state === 'unknown') throw new Error('Auftrag unbekannt');
    if (data.state === 'done') {
      signal?.removeEventListener('abort', leave);
      await leave();
      const { status, body: answer } = data.result;
      const headers = new Headers(started.headers); headers.delete('content-length'); headers.delete('content-encoding');
      if (answer.retryAfter) headers.set('retry-after', String(answer.retryAfter));
      return new Response(JSON.stringify(answer), { status, headers });
    }
    await new Promise((r) => (pauseMs ? setTimeout(r, pauseMs) : setImmediate(r)));
  }
}
