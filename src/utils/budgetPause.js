// Tagesbudget erreicht: Der Server antwortet mit 503 und diesem Satz (BUDGET_ERROR in
// server/aiErrors.js). Wege, die sonst einen Ersatztext zeigen oder still bleiben, zeigen dann ihn –
// sonst wirkt es wie ein Fehler oder wie ein Urteil über die Antwort.
export const BUDGET_PAUSE_MESSAGE = 'Lumo macht für heute Pause. Morgen geht es weiter.';

export const isBudgetPause = (err) => err?.status === 503 && err?.message === BUDGET_PAUSE_MESSAGE;

export const pauseOr = (err, fallback) => (isBudgetPause(err) ? BUDGET_PAUSE_MESSAGE : fallback);
