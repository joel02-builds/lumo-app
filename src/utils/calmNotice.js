// Meldungen, die keinen Fehler bedeuten, sondern eine Pause oder ein „gerade voll“: Sie erscheinen im
// Fehlerbanner in einem neutralen Ton statt im orange-roten. Gleicher Wortlaut wie in server/aiErrors.js
// (BUDGET_ERROR, UNAVAILABLE_ERROR, OVERLOADED_ERROR), geprüft in tests/error-paths.test.js.
import { BUDGET_PAUSE_MESSAGE } from './budgetPause.js';

/** Der Server kennt die Analyse nicht mehr (Neustart, oder das Handy lag zu lange weg), das Material steht aber noch im Formular. */
export const ANALYSIS_GONE_TEXT = 'Diese Analyse ist leider nicht mehr da. Dein Material steht noch hier, du kannst sie gleich noch einmal starten.';
/** Diese Seite ist älter als der Server (RELOAD_TEXT in server/index.js): Ein neuer Versuch bringt nichts, neu laden schon. */
const RELOAD_TEXT = 'Es gibt eine neue Version von Lumo. Lade die Seite neu und tippe auf „Neu laden“, falls oben eine Leiste erscheint. Dann kannst du dein Material hochladen.';

const CALM = new Set([
  BUDGET_PAUSE_MESSAGE,
  'Lumo ist gerade nicht erreichbar. Bitte versuch es später nochmal.',
  'Gerade ist viel los. Versuch es in ein paar Sekunden noch einmal.',
  'Gerade analysiere ich schon mehrere Unterlagen. Versuch es in ein paar Minuten nochmal.', // ANALYZE_BUSY in server/index.js
  ANALYSIS_GONE_TEXT,
  RELOAD_TEXT,
]);

// Meldungen, bei denen „Nochmal versuchen“ nichts bringt: Tagespause (erst morgen wieder) und Rate-Limit
// mit Wartezeit in Minuten (server/rateLimits.js: analyzeLimitText, busyText). Kurze Wartezeiten
// („in ein paar Sekunden“) behalten den Knopf.
const WAIT_MINUTES_RE = /In etwa \d+ Minuten? geht es weiter\.$/;
// Nr. 28: Auch Wartezeiten sind kein Fehler – Rate-Limit (Minuten) und „KI-Plätze belegt“ (Sekunden,
// server/index.js sendFriendlyError) erscheinen im ruhigen Stil.
const CAPACITY_TEXT = 'Gerade lernen viele gleichzeitig. Warte ein paar Sekunden, dann geht es weiter.';

// In diesem Material war kein Lernstoff zu lesen (server/materialUtils.js, noContentText): Dasselbe noch einmal zu senden ändert nichts.
const NO_CONTENT = new Set([
  'In dieser Datei konnte ich keinen Lernstoff lesen. Probier eine andere Datei oder füge den Text direkt ein.',
  'Darin konnte ich keinen Lernstoff lesen. Füge einen anderen Text ein oder lade eine Datei hoch.',
]);

const COUNTDOWN_RE = / \(noch \d+ s\)$/; // hängt die Warteseite an, solange ein neuer Versuch noch nicht lohnt

export const isCalmNotice = (message) => {
  if (typeof message !== 'string') return false;
  const text = message.replace(COUNTDOWN_RE, '');
  return CALM.has(text) || NO_CONTENT.has(text) || text === CAPACITY_TEXT || WAIT_MINUTES_RE.test(text);
};

/** 429 mit Wartezeit in Minuten: die Server-Meldung (ruhig, ohne „Nochmal versuchen“), sonst ''. */
export const longWaitText = (err) =>
  (err?.status === 429 && typeof err.message === 'string' && WAIT_MINUTES_RE.test(err.message) ? err.message : '');
export const offersRetry = (message) =>
  !(message === BUDGET_PAUSE_MESSAGE || message === RELOAD_TEXT || NO_CONTENT.has(message) || (typeof message === 'string' && WAIT_MINUTES_RE.test(message)));
