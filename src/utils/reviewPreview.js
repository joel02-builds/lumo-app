/**
 * Zeit bis zur nächsten Wiederholung, als kurzer Text (Prüfbericht 2026-12-03, Nr. 15 und 14).
 *
 * Vorher rechnete die Vorschau mit `interval || 1` und zeigte „1 Tag“, obwohl FSRS die Karte in
 * 10 Minuten wieder vorlegt; die Karte selbst zeigte „In 1 Tagen“. Jetzt zählt nur `nextReview`
 * (das FSRS-Ergebnis). Nur Anzeige: Es wird nichts gespeichert.
 *
 * dative: true für „In 3 Tagen“, sonst „3 Tage“ (Bewertungsknopf).
 */
const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const WEEKS_FROM_DAYS = 30;
const MONTHS_FROM_DAYS = 60;

export function formatUntil(due, now = new Date(), { dative = false } = {}) {
  const ms = new Date(due).getTime() - new Date(now).getTime();
  if (!Number.isFinite(ms)) return null;
  if (ms <= 0) return null; // fällig: Aufrufer zeigt „Heute fällig“ o. Ä.
  if (ms < HOUR) return `${Math.max(1, Math.round(ms / MIN))} Min.`;
  if (ms < DAY) return `${Math.round(ms / HOUR)} Std.`;
  const days = Math.round(ms / DAY);
  if (days === 1) return '1 Tag';
  if (days < WEEKS_FROM_DAYS) return `${days} ${dative ? 'Tagen' : 'Tage'}`;
  if (days < MONTHS_FROM_DAYS) return `${Math.round(days / 7)} Wochen`;
  return `${Math.round(days / 30)} ${dative ? 'Monaten' : 'Monate'}`;
}
