/**
 * Bewertungen der Kartenphase sofort sichern
 * ─────────────────────────────────────────────────────────────────────────────
 * Bis Dezember 2026 lagen die Bewertungen einer Runde nur im Arbeitsspeicher der Kartenphase. Neu laden, „frei
 * nachfragen“, Pause oder ein Absturz mitten in der Runde warfen sie weg.
 *
 * Jetzt steht jeder Tipp sofort als offene Runde im gespeicherten Stand:
 *   pendingRounds: [{ id, projectId, blockId, blockTitle, ratings: { Begriff: { q, at } } }]
 * Auf die Karteikarten wirkt er wie bisher, wenn die Runde endet – egal, wie sie endet. Ausrechnen und Entfernen der
 * Runde sind EIN Schritt im Reducer (APPLY_ROUND), darum zählt jede Bewertung genau einmal. Runden einer früheren Seite
 * (neu geladen, abgestürzt) werden beim Start nachgeholt, mit der Uhrzeit des Tipps (APPLY_LEFT_ROUNDS).
 *
 * Das Feld bleibt auf dem Gerät: serverSync.js nimmt es aus jeder Sicherung heraus. Fehlt es (alte Stände), ist nichts offen.
 */
import { findRateTarget } from './rateTarget.js';
import { reviewAt } from './fsrs.js';

// Kennung dieser Seite: Eine Runde, die hier begonnen hat, läuft womöglich noch und ist nicht „übrig geblieben“.
const PAGE = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
let count = 0;
export const newRoundId = () => `${PAGE}-${(count += 1)}`;
export const isOwnRound = (round) => String(round?.id).startsWith(PAGE);

const time = (iso) => Date.parse(iso) || 0;
const isObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

/** Runden aus dem Speicher: Kaputtes übergehen, nie abstürzen. */
export function cleanRounds(value) {
  if (!Array.isArray(value)) return [];
  return value.flatMap((round) => {
    if (!isObject(round) || !round.id || !isObject(round.ratings)) return [];
    const ratings = Object.entries(round.ratings).filter(([, r]) => Number.isFinite(r?.q) && Number.isFinite(r?.at));
    return ratings.length ? [{ ...round, ratings: Object.fromEntries(ratings) }] : [];
  });
}

/** Bewertung eintragen. Je Runde und Begriff zählt die letzte. `where`: Fach und Block, sie gelten ab dem ersten Tipp. */
export function noteRating(rounds, id, where, { concept, quality, at }) {
  const open = rounds.find((r) => r.id === id) ?? { id, ...where, ratings: {} };
  const next = { ...open, ratings: { ...open.ratings, [concept]: { q: quality, at } } };
  return [...rounds.filter((r) => r.id !== id), next];
}

/** Zählt diese Bewertung an der Karte schon? Dann hat ein anderer Tab die Runde nachgeholt. */
function isCounted(card, at, { now, left }) {
  const last = time(card.lastReview);
  if (!left) return last === at; // in der laufenden Runde nur genau diese; eine spätere Wiederholung ist eine eigene
  return time(card.createdAt) > at || (last >= at && last <= now); // last > now: Die Uhr war verstellt, lieber zählen
}

/**
 * Eine Runde auf die Karten anwenden (bis Dezember 2026 in App.jsx). Zuordnung wie bisher nur bei genau einer passenden
 * Karte (rateTarget.js). Unbeteiligte Karten bleiben dasselbe Objekt.
 */
function rateCards(cards, round, { now, left }) {
  const updates = new Map();
  for (const [concept, { q, at }] of Object.entries(round.ratings)) {
    const card = findRateTarget(cards, concept, round);
    if (!card || isCounted(card, at, { now, left })) continue;
    // K-01: vier Stufen (0 = Again bis 3 = Easy)
    const quality = Math.max(0, Math.min(3, Math.round(q)));
    // Nachgeholt: Uhrzeit des Tipps, aber nie vor der letzten Wiederholung (FSRS rechnet nicht rückwärts).
    const when = new Date(left ? Math.min(now, Math.max(at, time(card.fsrs?.last_review))) : now);
    const updated = reviewAt(card, quality, when);
    if (updated._algorithm === 'fallback') {
      // Kein Lerninhalt, keine Nutzerantworten – nur technische IDs
      console.warn('[Lumo/FSRS] Fallback verwendet.', 'cardId:', card.id, '| reason:', updated._fallbackReason ?? 'unknown');
    }
    updates.set(card.id, { ...updated, lastReviewed: when.toISOString() });
  }
  return updates.size === 0 ? cards : cards.map((c) => (c && updates.has(c.id) ? { ...c, ...updates.get(c.id) } : c));
}

/** Runden anwenden und entfernen, in einem Schritt. */
export function applyRounds(state, rounds, { now, left = false }) {
  if (rounds.length === 0) return state;
  const flashcards = rounds.reduce((cards, round) => rateCards(cards, round, { now, left }), state.flashcards);
  return { ...state, flashcards, pendingRounds: state.pendingRounds.filter((r) => !rounds.includes(r)) };
}
