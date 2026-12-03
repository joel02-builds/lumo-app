// Box unter der Sprechblase in der Karten-Rückmeldung: Nach einer nicht guten Antwort oder wenn die
// Bewertung technisch nicht klappte, zeigt sie die Erklärung der Karte („Hier die Antwort“, wie in der
// Wiederholungsrunde, F025). Bei einer guten Antwort gibt es keine Box.

/** Text der Box oder '' (keine Box). */
export function answerBoxText({ isGood, evalFailed = false, card }) {
  if (isGood === true && !evalFailed) return '';
  const explanation = card?.explanation;
  return typeof explanation === 'string' ? explanation.replace(/\*\*/g, '').trim() : '';
}
