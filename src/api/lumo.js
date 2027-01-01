import { limitCards, limitTexts, limitExisting } from '../utils/requestLimits.js';
import {
  checkAnalysis, checkCardAnswer, checkCards, checkConceptMap, checkHint, checkLernzettel, checkReply, checkTerm, checkUnderstanding,
} from '../utils/aiResponse.js';

const NETWORK_ERROR = 'Lumo kommt gerade nicht durch. Prüf kurz deine Internetverbindung und versuch es nochmal.';
const GENERIC_ERROR = 'Hier ist gerade etwas schiefgelaufen. Lass es uns nochmal versuchen.';
const TIMEOUT_ERROR = 'Lumo braucht einen Moment länger. Warte kurz oder versuch es nochmal.';
const OFFLINE_ERROR = 'Du bist gerade offline. Lumo braucht eine Verbindung zum Lernen.';

const TIMEOUT_MS = 60000; // H-02: auf 60s erhöht (server-seitig 55s)
const CARDS_TIMEOUT_MS = 95000; // nur generate-cards (server-seitig 90s)
/**
 * Nur der Start einer Analyse: Material hochladen, dazu höchstens 25 s auf einen Platz warten (server/analyzeGate.js). Die Antwort kommt
 * gleich danach, die Analyse selbst läuft als Auftrag weiter (utils/analysisJob.js). Je größer, desto mehr Zeit: 20 MB sind unterwegs
 * 28 MB und brauchen bei 1 Mbit/s fast vier Minuten. Nach 300 s beendet Node die Anfrage selbst (requestTimeout), darum vorher Schluss.
 */
export const uploadTimeoutMs = (chars) => Math.min(290_000, 120_000 + Math.round(chars / 100)); // 100 Zeichen je ms: 0,8 Mbit/s

/** Antwort des Servers, die kein Ergebnis ist → Fehler mit seiner Meldung. */
function errorFrom(status, body) {
  // status + retryAfter mitgeben: bei 429 (Server ausgelastet) kann die UI
  // sagen, wann ein neuer Versuch sinnvoll ist, statt nur "Fehler".
  return Object.assign(new Error(body?.error || GENERIC_ERROR), {
    status,
    retryAfter: typeof body?.retryAfter === 'number' ? body.retryAfter : null,
    fromServer: Boolean(body?.error), // die Meldung stammt von Lumo, nicht von einem Proxy unterwegs
  });
}

// check: prüft die Form der Antwort (utils/aiResponse.js). Leer oder fehlerhaft → ruhige Standardmeldung.
// keepalive: Die Anfrage darf die Seite überleben (nur für kleine Anfragen).
async function post(path, body, timeoutMs = TIMEOUT_MS, externalSignal, check, keepalive = false) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw Object.assign(new Error(OFFLINE_ERROR), { offline: true });
  }

  const text = JSON.stringify(body);
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), typeof timeoutMs === 'function' ? timeoutMs(text.length) : timeoutMs);
  // Abbruch durch den Aufrufer (Bildschirm verlassen). Bleibt bis nach dem Lesen der Antwort aktiv.
  const abortFromCaller = () => controller.abort();
  if (externalSignal?.aborted) abortFromCaller();
  externalSignal?.addEventListener('abort', abortFromCaller, { once: true });

  let res;
  try {
    res = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: text,
      signal: controller.signal,
      ...(keepalive && { keepalive }),
    });
  } catch (err) {
    if (err.name === 'AbortError') {
      // Selbst verlassen ist kein Fehler und kein Timeout.
      if (externalSignal?.aborted) throw err;
      throw Object.assign(new Error(TIMEOUT_ERROR), { timedOut: true });
    }
    throw new Error(NETWORK_ERROR);
  } finally {
    clearTimeout(timeoutId);
  }

  if (!res.ok) {
    let errBody = null;
    try { errBody = await res.json(); } catch { /* keine Antwort von Lumo: allgemeine Meldung */ }
    throw errorFrom(res.status, errBody);
  }

  let json;
  try {
    json = await res.json();
  } catch {
    throw new Error(GENERIC_ERROR);
  }
  if (!check) return json.data;
  const checked = check(json?.data);
  if (checked == null) throw new Error(GENERIC_ERROR);
  return checked;
}

/** Stand eines Auftrags → { state, long, order, data } oder mit `error`, so wie ihn die Analyse selbst gemeldet hätte. */
function readJob(job) {
  if (!['waiting', 'running', 'done', 'unknown'].includes(job?.state)) return null;
  if (job.state !== 'done') return job;
  const { status, body } = job.result || {};
  const data = status === 200 ? checkAnalysis(body?.data) : null;
  return data ? { ...job, data } : { ...job, error: errorFrom(status, status === 200 ? null : body) };
}

export const lumoApi = {
  // Analyse als Auftrag, nur über utils/analysisJob.js. Die Nummer steht immer im Body: Adressen landen in Logs.
  startAnalysis: (payload, { signal } = {}) => post('/api/analyze', payload, uploadTimeoutMs, signal, (d) => (d?.jobId === payload.jobId ? d : null)),
  askAnalysis: (jobId, { signal } = {}) => post('/api/analysis/status', { jobId }, TIMEOUT_MS, signal, readJob),
  endAnalysis: (jobId) => post('/api/analysis/end', { jobId }, TIMEOUT_MS, undefined, undefined, true),
  explainChat: (payload) => post('/api/explain-chat', payload, TIMEOUT_MS, undefined, checkReply),
  getUnderstandingHint: (payload) => post('/api/understanding-hint', payload, TIMEOUT_MS, undefined, checkHint),
  evaluateUnderstanding: (payload) => post('/api/evaluate-understanding', payload, TIMEOUT_MS, undefined, checkUnderstanding),
  generateCards: (payload, { signal } = {}) => post('/api/generate-cards', payload, CARDS_TIMEOUT_MS, signal, checkCards),
  evaluateCardAnswer: (payload) => post('/api/evaluate-card-answer', payload, TIMEOUT_MS, undefined, checkCardAnswer),
  generateLernzettel: (payload) => post('/api/generate-lernzettel', { ...payload, cards: limitCards(payload.cards) }, TIMEOUT_MS, undefined, checkLernzettel),
  reexplain: (payload) => post('/api/reexplain', payload, TIMEOUT_MS, undefined, checkReply),
  explainTerm: (payload) => post('/api/explain-term', payload, TIMEOUT_MS, undefined, checkTerm),
  generateConceptMap: (payload) => post('/api/generate-concept-map', { ...payload, cards: limitCards(payload.cards) }, TIMEOUT_MS, undefined, checkConceptMap),
  generateFlashcards: ({ blockTitle, uncertainConcepts, blockContent, existingCards }) =>
    post('/api/generate-flashcards', { blockTitle, uncertainConcepts: limitTexts(uncertainConcepts), blockContent, existingCards: limitExisting(existingCards) }),
  getYoutubeVideos: ({ concept, blockTitle }) =>
    post('/api/youtube-videos', { concept, blockTitle }),
};
