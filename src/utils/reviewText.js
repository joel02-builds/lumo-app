// Sitzungsende: wann kommen die Karten wieder? Vorher stand dort der Median aller Kartenabstände, neue Karten
// ohne FSRS-Werte wurden dabei übersprungen. Ergebnis: „in etwa zwei Wochen“, während das Dashboard für
// dieselben Karten „heute fällig“ zeigte. Jetzt gilt dieselbe Regel wie im Dashboard (isDueForReview: ohne
// Termin ist eine Karte sofort fällig). Ohne Kartenzahl, damit nichts Druck macht.
import { isDueForReview } from './fsrs.js';
import { daysUntilDate } from './examDays.js';

function whenText(days) {
  if (days <= 0) return 'später heute';
  if (days === 1) return 'morgen';
  if (days <= 7) return `in ${days} Tagen`;
  if (days <= 10) return 'in etwa einer Woche';
  if (days <= 17) return 'in etwa zwei Wochen';
  if (days <= 45) return 'in ein paar Wochen';
  return 'in ein paar Monaten';
}

/**
 * @param {object[]} cards Karten, die am Sitzungsende angezeigt werden
 * @returns {{ before: string, when: string, after: string } | null}  null = kein Hinweis
 */
export function reviewNotice(cards, now = new Date()) {
  const open = (cards || []).filter((c) => c && c.status !== 'mastered');
  if (!open.length) return null;
  const one = open.length === 1;

  const due = open.filter((c) => isDueForReview(c));
  if (due.length === open.length) {
    return { before: one ? 'Deine Karte liegt' : 'Deine Karten liegen', when: 'jetzt bereit', after: ', wann immer du magst.' };
  }
  if (due.length > 0) {
    return { before: 'Ein Teil deiner Karten liegt', when: 'jetzt schon bereit', after: ', der Rest kommt später wieder.' };
  }
  const dates = open.map((c) => new Date(c.fsrs?.due || c.nextReview)).filter((d) => !Number.isNaN(d.getTime()));
  if (!dates.length) return null;
  const next = new Date(Math.min(...dates));
  return {
    before: one ? 'Deine Karte kommt' : 'Die nächsten Karten kommen',
    when: whenText(daysUntilDate(next, now)),
    after: ' wieder.',
  };
}
