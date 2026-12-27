// Doppeltippen: Wechselt nach dem ersten Tipp der Bildschirm, trifft der zweite den Knopf, der jetzt an derselben
// Stelle liegt. Gemessen bei 375 px: „Nein, nochmal“ → „frei nachfragen“ (Bewertungen der Runde weg), „Pause“ →
// Einstellungen. Verschluckt wird nur ein Tipp kurz nach dem letzten, an fast derselben Stelle, auf einem ANDEREN
// Knopf. Kartenwechsel dauern 300 ms, ein bewusster Tipp auf der nächsten Karte kommt also immer durch.
export const DOUBLE_TAP_MS = 300;
const SAME_SPOT_PX = 30;

/** Liefert eine Prüfung für Klick-Ereignisse: true = zweiter Tipp eines Doppeltipps, bitte verschlucken. */
export function createDoubleTapGuard() {
  let last = null;
  return function isStrayTap(event) {
    // Tastatur, Klicks aus dem Code und Hilfsprogramme: Ohne Zähler oder ohne Stelle (0/0) ist es kein Finger. Sonst lägen
    // für den Schutz alle Knöpfe an derselben Stelle.
    if (!event.detail || (!event.clientX && !event.clientY)) return false;
    const tap = { at: event.timeStamp, x: event.clientX, y: event.clientY, button: event.target?.closest?.('button') ?? null };
    const stray = last !== null
      && tap.at - last.at < DOUBLE_TAP_MS
      && Math.abs(tap.x - last.x) <= SAME_SPOT_PX && Math.abs(tap.y - last.y) <= SAME_SPOT_PX
      && tap.button !== last.button;
    if (!stray) last = tap;
    return stray;
  };
}
