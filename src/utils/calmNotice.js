// Meldungen, die keinen Fehler bedeuten, sondern eine Pause oder ein „gerade voll“: Sie erscheinen im
// Fehlerbanner in einem neutralen Ton statt im orange-roten. Gleicher Wortlaut wie in server/aiErrors.js
// (BUDGET_ERROR, UNAVAILABLE_ERROR, OVERLOADED_ERROR), geprüft in tests/error-paths.test.js.
import { BUDGET_PAUSE_MESSAGE } from './budgetPause.js';

const CALM = new Set([
  BUDGET_PAUSE_MESSAGE,
  'Lumo ist gerade nicht erreichbar. Bitte versuch es später nochmal.',
  'Gerade ist viel los. Versuch es in ein paar Sekunden noch einmal.',
]);

export const isCalmNotice = (message) => typeof message === 'string' && CALM.has(message);
