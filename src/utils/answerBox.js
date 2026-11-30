// Box unter der Sprechblase in der Karten-Rückmeldung: Nach einer nicht guten Antwort zeigt sie die
// Erklärung der Karte („Hier die Antwort“, wie in der Wiederholungsrunde, F025). Vorher wiederholte sie
// feedback – derselbe Satz stand zweimal da, und „Vergleiche mit der Musterantwort“ zeigte ins Leere.
import { BUDGET_PAUSE_MESSAGE } from './budgetPause.js';

/** Text der Box oder '' (keine Box): gute Antwort, Budget-Pause (nichts bewertet), Karte ohne Erklärung. */
export function answerBoxText({ isGood, feedback, card }) {
  if (isGood || feedback === BUDGET_PAUSE_MESSAGE) return '';
  const explanation = card?.explanation;
  return typeof explanation === 'string' ? explanation.replace(/\*\*/g, '').trim() : '';
}
