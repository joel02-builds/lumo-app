/**
 * Bewertungen der Kartenphase sofort sichern
 * ─────────────────────────────────────────────────────────────────────────────
 * Bis Dezember 2026 lagen die Bewertungen einer Runde nur im Arbeitsspeicher der Kartenphase. Neu laden, „frei
 * nachfragen“, Pause oder ein Absturz mitten in der Runde warfen sie weg.
 *
 * Jetzt steht jeder Tipp sofort als offene Runde im gespeicherten Stand:
 *   pendingRounds: [{ id, projectId, blockId, blockTitle, ratings: { Begriff: { q, at, card, reps } } }]
 * `card` und `reps` halten fest, welche Karteikarte beim Tipp gemeint war und wie oft sie da schon wiederholt war (keine:
 * null). Daran und nicht an der Uhrzeit ist später zu sehen, ob der Tipp schon zählt: Uhren werden verstellt.
 * Auf die Karteikarten wirkt er wie bisher, wenn die Runde endet – egal, wie sie endet. Ausrechnen und Entfernen der
 * Runde sind EIN Schritt im Reducer (APPLY_ROUND), darum zählt jede Bewertung genau einmal. Runden einer früheren Seite
 * (neu geladen, abgestürzt) werden beim Start nachgeholt, mit der Uhrzeit des Tipps (APPLY_LEFT_ROUNDS).
 *
 * Das Feld bleibt auf dem Gerät: serverSync.js nimmt es aus jeder Sicherung heraus. Fehlt es (alte Stände), ist nichts offen.
 *
 * Daneben führt der Reducer `ratingLog`: jede Bewertung dieser Seite, sobald sie an der Karte zählt, [{ card, q, at, round? }].
 * Nur im Arbeitsspeicher. storage.js braucht es, wenn die beiden Gerätespeicher einmal Verschiedenes enthalten (joinStores.js).
 */
import { findRateTarget } from './rateTarget.js';
import { reviewAt } from './fsrs.js';
import { cardReps } from './progress.js';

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
export function noteRating(rounds, cards, id, where, { concept, quality, at }) {
  const open = rounds.find((r) => r.id === id) ?? { id, ...where, ratings: {} };
  const card = findRateTarget(cards, concept, open);
  const next = { ...open, ratings: { ...open.ratings, [concept]: { q: quality, at, card: card?.id ?? null, reps: cardReps(card) } } };
  return [...rounds.filter((r) => r.id !== id), next];
}

/**
 * Karten sind weiter als vorher, aber nicht durch diese offenen Runden: als Karteikarte wiederholt, durch eine andere Runde, oder
 * IndexedDB antwortete erst nach Sekunden und kennt mehr. `reps` rückt mit. Sonst gälte der offene Tipp später als schon gezählt.
 */
export function keepOpen(rounds, before, after) {
  if (rounds.length === 0) return rounds;
  const [old, now] = [before, after].map((cards) => new Map(cards.map((c) => [c?.id, cardReps(c)])));
  const move = (r) => { const more = now.get(r.card) - old.get(r.card); return more > 0 && r.reps !== undefined ? { ...r, reps: r.reps + more } : r; };
  return rounds.map((round) => ({ ...round, ratings: Object.fromEntries(Object.entries(round.ratings).map(([concept, r]) => [concept, move(r)])) }));
}

/** Zählt diese Bewertung an der Karte schon? Dann hat ein anderer Tab die Runde nachgeholt. */
function isCounted(card, rating, { now, left }) {
  const { at } = rating; const last = time(card.lastReview);
  if (!left) return last === at; // in der laufenden Runde nur genau diese; eine spätere Wiederholung ist eine eigene
  // Seit dem Tipp wiederholt, oder die Karte entstand erst danach. Rechnet FSRS nicht (defekte Karte), steigt keine Zahl.
  if (rating.reps !== undefined) return rating.card !== card.id || cardReps(card) > rating.reps || time(card.lastReviewed) === at;
  return time(card.createdAt) > at || (last >= at && last <= now); // Runde ohne diese Angaben; last > now: Uhr war verstellt
}

/** Was sich an einer Karte ändert, wenn sie zu dieser Zeit so bewertet wird. */
export function review(card, q, when) {
  // K-01: vier Stufen (0 = Again bis 3 = Easy)
  const quality = Math.max(0, Math.min(3, Math.round(q)));
  const updated = reviewAt(card, quality, when);
  if (updated._algorithm === 'fallback') {
    // Kein Lerninhalt, keine Nutzerantworten – nur technische IDs
    console.warn('[Lumo/FSRS] Fallback verwendet.', 'cardId:', card.id, '| reason:', updated._fallbackReason ?? 'unknown');
  }
  return { ...updated, lastReviewed: when.toISOString() };
}

/**
 * Eine Runde auf die Karten anwenden (bis Dezember 2026 in App.jsx). Zuordnung wie bisher nur bei genau einer passenden
 * Karte (rateTarget.js). Unbeteiligte Karten bleiben dasselbe Objekt.
 */
function rateCards(state, round, { now, left = false }) {
  const updates = new Map(); const log = [];
  for (const [concept, rating] of Object.entries(round.ratings)) {
    // Der Tipp galt einer bestimmten Karte. Die bleibt es, auch wenn sie inzwischen gemeistert ist (die Gerätespeicher kamen zusammen).
    const card = findRateTarget(state.flashcards, concept, round) ?? state.flashcards.find((c) => c?.id && c.id === rating.card);
    if (!card || isCounted(card, rating, { now, left })) continue;
    const when = new Date(left ? Math.min(now, rating.at) : now); // nachgeholt: Uhrzeit des Tipps, nie eine künftige
    updates.set(card.id, review(card, rating.q, when));
    log.push({ card: card.id, q: rating.q, at: when.getTime(), reps: cardReps(card), round: round.id });
  }
  if (updates.size === 0) return state;
  const flashcards = state.flashcards.map((c) => (c && updates.has(c.id) ? { ...c, ...updates.get(c.id) } : c));
  return { ...state, flashcards, ratingLog: [...(state.ratingLog ?? []), ...log] };
}

/** Runden anwenden und entfernen, in einem Schritt. */
export function applyRounds(state, rounds, options) {
  return rounds.map((r) => r.id).reduce((s, id) => {
    const round = s.pendingRounds.find((r) => r.id === id); if (!round) return s;
    const rated = rateCards(s, round, options);
    return { ...rated, pendingRounds: keepOpen(s.pendingRounds.filter((r) => r.id !== id), s.flashcards, rated.flashcards) };
  }, state);
}
