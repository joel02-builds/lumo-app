// Lernkarten eines Blocks erzeugen lassen: genau ein (bezahlter) Aufruf pro Blockstart, vom Tipp auf die Stimmung an.
// Der Aufruf gehört zur Sitzung, nicht zu einer Ansicht: So läuft er weiter, während die Warteseite die Aufwärmfrage zeigt.
import { useCallback, useEffect, useRef, useState } from 'react';
import { lumoApi } from '../api/lumo.js';
import { startCardRequest } from '../utils/cardRequest.js';

// Kurze Wartezeit (z. B. KI-Plätze belegt): kleiner Zähler. Lange Wartezeit (Rate-Limit, Minuten):
// kein Sekunden-Countdown und kein „Nochmal versuchen“ (offersRetry in calmNotice.js) – die Meldung nennt die Minuten.
const SHORT_RETRY_MAX_S = 30;

/**
 * status: 'idle' (noch nichts angefragt) | 'loading' | 'ready' | 'error'
 * onCards(cards) kommt einmal, sobald die Antwort da ist. Verlassen (cancel, Abbau der Ansicht) bricht die Anfrage ab, danach
 * passiert nichts mehr. So landet eine späte Antwort nie in einem anderen Block oder Fach.
 */
export function useBlockCards(onCards) {
  const [load, setLoad] = useState({ status: 'idle', error: '' });
  const [retryWait, setRetryWait] = useState(0); // Sekunden bis zum nächsten sinnvollen Versuch (nur bei 429)
  const payloadRef = useRef(null);
  const busyRef = useRef(false); // sofort gesetzt: Doppeltippen löst keinen zweiten Aufruf aus
  const cancelRef = useRef(() => {});

  function request() {
    if (busyRef.current) return;
    busyRef.current = true;
    setRetryWait(0);
    setLoad({ status: 'loading', error: '' });
    cancelRef.current = startCardRequest({
      payload: payloadRef.current,
      request: lumoApi.generateCards,
      onCards: (data) => {
        onCards(data.cards);
        setLoad({ status: 'ready', error: '' }); // busyRef bleibt gesetzt: Die Karten sind da, mehr Aufrufe gibt es nicht
      },
      onError: (err) => {
        busyRef.current = false;
        setRetryWait(err.status === 429 && err.retryAfter > 0 && err.retryAfter <= SHORT_RETRY_MAX_S ? err.retryAfter : 0);
        setLoad({ status: 'error', error: err.message });
      },
    });
  }

  function start(payload) {
    if (payloadRef.current) return;
    payloadRef.current = payload;
    request();
  }

  const cancel = useCallback(() => cancelRef.current(), []);
  useEffect(() => cancel, [cancel]);

  // Countdown für die Wartezeit nach einem 429
  useEffect(() => {
    if (retryWait <= 0) return undefined;
    const t = setTimeout(() => setRetryWait((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [retryWait]);

  return { ...load, retryWait, start, retry: request, cancel };
}
