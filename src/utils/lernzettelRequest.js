// Ein Lernzettel pro Eingabe: Zwei Stellen zeigen ihn ("▸ Lernzettel anzeigen" im Block-Abschluss und
// der Lernzettel-Screen danach). Ohne gemeinsamen Speicher kostete jeder Aufruf und jedes erneute
// Aufklappen eine weitere KI-Anfrage. Nur im Arbeitsspeicher, nach einem Neuladen leer.
import { lumoApi } from '../api/lumo.js';

const cache = new Map();

export function requestLernzettel({ blockTitle, blockContent, cards, goalType }, fetcher = lumoApi.generateLernzettel) {
  const payload = { blockTitle, blockContent, cards: cards || [], goalType };
  const key = JSON.stringify([blockTitle, blockContent, payload.cards, goalType || '']);
  if (cache.has(key)) return cache.get(key);
  // Fehler und leere Antworten nicht merken, sonst gäbe es keinen neuen Versuch.
  const request = Promise.resolve(fetcher(payload)).then(
    (data) => { if (!data) cache.delete(key); return data; },
    (err) => { cache.delete(key); throw err; },
  );
  cache.set(key, request);
  return request;
}
