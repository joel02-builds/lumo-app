import { modelAnswerOf } from './answerBox.js';

/** So viel nimmt der Server an (EVALUATE_CARD_ANSWER_REQ in server/validation.js). */
export const MAX_MODEL_ANSWER_CHARS = 1000;

/** Anfrage für die Bewertung der Antwort auf die Frage der Karte. Karten von früher haben keine Musterantwort: Anfrage wie bisher. */
export function cardEvaluationPayload(card, userAnswer) {
  const modelAnswer = modelAnswerOf(card).slice(0, MAX_MODEL_ANSWER_CHARS);
  return { concept: card.concept, explanation: card.explanation, question: card.question, ...(modelAnswer ? { modelAnswer } : {}), userAnswer };
}

/**
 * Anfrage für die Bewertung der Warum-Antwort
 * Die Musterantwort geht nicht mit: Sie gehört zu question, nicht zu why_question.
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
