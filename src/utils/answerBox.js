// Box unter der Sprechblase in der Karten-Rückmeldung: Nach einer nicht guten Antwort oder wenn die
// Bewertung technisch nicht klappte, zeigt sie „Hier die Antwort“ (wie in der Wiederholungsrunde, F025): die
// Musterantwort auf genau die gestellte Frage. Karten von früher haben keine, dann wie bisher die Erklärung der
// Karte. Bei einer guten Antwort gibt es keine Box.

const plain = (text) => (typeof text === 'string' ? text.replace(/\*\*/g, '').trim() : '');

/** Die Musterantwort einer Karte oder ''. */
export const modelAnswerOf = (card) => plain(card?.model_answer);

/** Was unter „Hier die Antwort“ steht. */
export const answerText = (card) => modelAnswerOf(card) || plain(card?.explanation);

/** Text der Box oder '' (keine Box). */
export function answerBoxText({ isGood, evalFailed = false, card }) {
  if (isGood === true && !evalFailed) return '';
  return answerText(card);
}
