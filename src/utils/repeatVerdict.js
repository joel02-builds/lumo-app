// Urteil einer Wiederholungskarte für retryResults.
// Mit unbekanntem Begriff gibt es KEIN Urteil (null): Die Rückfrage allein darf nie als "wrong"
// gelten. Der Server setzt dann zwar isGood=false (Anzeige "Kurz nachgefragt"), ob die Antwort
// sonst falsch war, lässt sich daraus aber nicht ablesen.
export function repeatVerdict(isGood, unknownTerms) {
  if (unknownTerms?.length > 0) return null;
  return isGood ? 'right' : 'wrong';
}
