// Eine Anfrage, die man verlassen kann (Karten erzeugen, Material analysieren). Nach cancel() passiert nichts mehr: keine Karten,
// keine Fehlermeldung, kein Speichern – auch dann nicht, wenn die Antwort schon unterwegs war.
// cancel() bricht außerdem die Anfrage ab; der Server beendet dann den KI-Aufruf (#62).
export function startCardRequest({ payload, request, onCards, onError }) {
  const controller = new AbortController();
  let cancelled = false;
  request(payload, { signal: controller.signal })
    .then((data) => { if (!cancelled) onCards(data); })
    .catch((err) => { if (!cancelled) onError(err); });
  return function cancel() {
    if (cancelled) return;
    cancelled = true;
    controller.abort();
  };
}
