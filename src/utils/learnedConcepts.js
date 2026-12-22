// Die KI legt zum Einstieg oft eine Karte „Überblick“ an. Sie führt in den Block ein und ist kein eigenes
// Konzept – als „gelerntes Konzept“ gezählt hat sie Anzeige und Prozentwert verfälscht. Nur für Anzeigen:
// Gespeicherte Karten und Anfragen an die KI bleiben unverändert.
export function learnedConcepts(cards) {
  const nameOf = (card) => (typeof card === 'string' ? card : card?.concept);
  return (Array.isArray(cards) ? cards : []).filter((card) => card && String(nameOf(card) ?? '').trim() !== 'Überblick');
}
