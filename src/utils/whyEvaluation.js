/**
 * Anfrage für die Bewertung der Warum-Antwort
 * Die KI braucht die Erklärung der Karte als Maßstab. Vorher stand an ihrer Stelle noch einmal die
 * Frage – der Server baute daraus „Erklärung: <Begriff> bedeutet: <Frage>“, und die Antwort wurde
 * ohne richtige Vorlage beurteilt.
 */
export function whyEvaluationPayload(card, userAnswer) {
  return {
    concept: card.concept,
    explanation: card.explanation,
    question: card.why_question,
    userAnswer,
  };
}
