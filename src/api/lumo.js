import { limitCards, limitTexts } from '../utils/requestLimits.js';

const NETWORK_ERROR = 'Lumo kommt gerade nicht durch. Prüf kurz deine Internetverbindung und versuch es nochmal.';
const GENERIC_ERROR = 'Hier ist gerade etwas schiefgelaufen. Lass es uns nochmal versuchen.';
const TIMEOUT_ERROR = 'Lumo braucht einen Moment länger. Warte kurz oder versuch es nochmal.';
const OFFLINE_ERROR = 'Du bist gerade offline. Lumo braucht eine Verbindung zum Lernen.';

const TIMEOUT_MS = 60000; // H-02: auf 60s erhöht (server-seitig 55s)
const CARDS_TIMEOUT_MS = 95000; // nur generate-cards (server-seitig 90s)
// Nur /api/analyze: der Server lässt Analysen bis zu 25 s warten (server/analyzeGate.js), danach
// bis zu 55 s analysieren. 25 + 55 + 5 s Reserve; unter Cloudflares 125 s Lesezeitgrenze.
const ANALYZE_TIMEOUT_MS = 85000;

async function post(path, body, timeoutMs = TIMEOUT_MS, externalSignal) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error(OFFLINE_ERROR);
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  // Abbruch durch den Aufrufer (Bildschirm verlassen). Bleibt bis nach dem Lesen der Antwort aktiv.
  const abortFromCaller = () => controller.abort();
  if (externalSignal?.aborted) abortFromCaller();
  externalSignal?.addEventListener('abort', abortFromCaller, { once: true });

  let res;
  try {
    res = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (err) {
    if (err.name === 'AbortError') {
      // Selbst verlassen ist kein Fehler und kein Timeout.
      if (externalSignal?.aborted) throw err;
      throw new Error(TIMEOUT_ERROR);
    }
    throw new Error(NETWORK_ERROR);
  } finally {
    clearTimeout(timeoutId);
  }

  if (!res.ok) {
    let message = GENERIC_ERROR;
    let retryAfter = null;
    try {
      const errBody = await res.json();
      if (errBody?.error) message = errBody.error;
      if (typeof errBody?.retryAfter === 'number') retryAfter = errBody.retryAfter;
    } catch {
      // keep generic message
    }
    // status + retryAfter mitgeben: bei 429 (Server ausgelastet) kann die UI
    // sagen, wann ein neuer Versuch sinnvoll ist, statt nur "Fehler".
    const err = new Error(message);
    err.status = res.status;
    err.retryAfter = retryAfter;
    throw err;
  }

  let json;
  try {
    json = await res.json();
  } catch {
    throw new Error(GENERIC_ERROR);
  }
  return json.data;
}

export const lumoApi = {
  analyzeMaterial: (payload, { signal } = {}) => post('/api/analyze', payload, ANALYZE_TIMEOUT_MS, signal),
  explainChat: (payload) => post('/api/explain-chat', payload),
  getUnderstandingHint: (payload) => post('/api/understanding-hint', payload),
  evaluateUnderstanding: (payload) => post('/api/evaluate-understanding', payload),
  generateCards: (payload, { signal } = {}) => post('/api/generate-cards', payload, CARDS_TIMEOUT_MS, signal),
  evaluateCardAnswer: (payload) => post('/api/evaluate-card-answer', payload),
  generateLernzettel: (payload) => post('/api/generate-lernzettel', { ...payload, cards: limitCards(payload.cards) }),
  reexplain: (payload) => post('/api/reexplain', payload),
  explainTerm: (payload) => post('/api/explain-term', payload),
  generateConceptMap: (payload) => post('/api/generate-concept-map', { ...payload, cards: limitCards(payload.cards) }),
  generateFlashcards: ({ blockTitle, uncertainConcepts, blockContent }) =>
    post('/api/generate-flashcards', { blockTitle, uncertainConcepts: limitTexts(uncertainConcepts), blockContent }),
  getYoutubeVideos: ({ concept, blockTitle }) =>
    post('/api/youtube-videos', { concept, blockTitle }),
};
