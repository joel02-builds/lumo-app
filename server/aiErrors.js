/**
 * Fehlerklassen der KI-Aufrufe → passende Nutzermeldung
 * ─────────────────────────────────────────────────────────────────────────────
 * Vorher: Alles außer Timeout und max_tokens wurde zur selben Meldung ("kleines Problem"),
 * und max_tokens hieß "Material zu umfangreich" – obwohl die Ausgabe der Analyse nicht von
 * der Eingabegröße abhängt (sie ist durch den Prompt begrenzt). Ein wirklich zu großes
 * Material (Anthropic antwortet dann mit 400/413) bekam dagegen nur die generische Meldung.
 *
 * Klassen:
 *   input_too_long   Eingabe zu groß (400 "prompt is too long", 413, zu viele PDF-Seiten)
 *   output_too_long  Claude hat zu viel geschrieben (stop_reason max_tokens) – kein Nutzerfehler
 *   overloaded       429 / 529 / rate_limit / overloaded
 *   config           401 / 403 / 404 (Schlüssel, Rechte, Modellname) – Betreiberproblem
 *   billing          Guthaben leer, Nutzungslimit erreicht oder Zahlungsproblem (400, 402) – Betreiberproblem
 *   budget           unser eigenes Tagesbudget ist erreicht (server/aiBudget.js), kein API-Aufruf
 *   budget_busy      der Rest des Tagesbudgets ist nur für laufende Aufrufe reserviert, kein API-Aufruf; gleich noch einmal
 *   timeout          unser 55-s-Timer oder SDK-Timeout
 *   parse            leere oder nicht lesbare Antwort
 *   refused          das Modell hat die Antwort verweigert (stop_reason refusal): Inhalt, kein Serverfehler
 *   client_abort     der Nutzer hat verlassen (Abbruch-Signal), kein Fehler – nur fürs Log (Nr. 24)
 *   network          Verbindung zur API nicht zustande gekommen oder unterwegs abgerissen
 *   other            alles andere
 *
 * Die Zuordnung liest nur technische Felder (Fehlerklasse des SDK, status, name, Fehlertyp,
 * Meldung der API) – keine Nutzerinhalte.
 */

import Anthropic from '@anthropic-ai/sdk';

export const FRIENDLY_ERROR = 'Lumo hat gerade ein kleines Problem. Versuch es gleich nochmal.';
export const TIMEOUT_ERROR = 'Lumo braucht einen Moment länger. Warte kurz oder versuch es nochmal.';
export const INPUT_TOO_LONG_ERROR = 'Das Material ist zu umfangreich. Teile es in kleinere Abschnitte auf.';
export const OUTPUT_TOO_LONG_ERROR = 'Lumo hat zu viel auf einmal geschrieben. Versuch es noch einmal.';
// Kein Vorwurf, kein „verboten“: nur der Hinweis, dass dieser Text gerade nicht geht, und ein Ausweg.
export const REFUSED_ERROR = 'Mit diesem Text kann ich gerade nicht arbeiten. Versuch einen anderen Abschnitt oder formuliere ihn in eigenen Worten.';
export const OVERLOADED_ERROR = 'Gerade ist viel los. Versuch es in ein paar Sekunden noch einmal.';
// Ruhig und ohne jedes Detail: Ein neuer Versuch "gleich" würde bei leerem Guthaben nicht helfen.
export const UNAVAILABLE_ERROR = 'Lumo ist gerade nicht erreichbar. Bitte versuch es später nochmal.';

export const BUDGET_ERROR = 'Lumo macht für heute Pause. Morgen geht es weiter.';

// Nur Meldungen, die wirklich "Eingabe zu groß" bedeuten. Andere 400er (z. B. Schemafehler)
// sind KEIN Materialproblem und bleiben generisch.
const INPUT_TOO_LONG_RE = /prompt is too long|too long|too large|maximum of \d+ (pdf )?pages|exceeds? the (maximum|limit)|too many (tokens|pages)|request_too_large/i;
const TIMEOUT_RE = /timeout|timed out/i;
// Auch das selbst gesetzte Konto-/Workspace-Limit (HTTP 400): Zugriff kommt erst Tage später zurück.
const BILLING_RE = /credit balance|billing|reached your specified (workspace )?API usage limits/i;
// Dieselben Absagen erst im laufenden Datenstrom: Die Antwort begann mit 200, das SDK kennt dann keinen Status.
// Ohne Status zählt nur der volle Wortlaut am Anfang der Meldung (29.12.2026 mit echter KI gesehen).
const STREAM_BILLING_RE = /^(Your credit balance is too low to access the Anthropic API|You have reached your specified (workspace )?API usage limits)/;
// Abriss nach Antwortbeginn: Dafür hat das SDK keine eigene Klasse, nur diese Meldungen (Version 0.117.1,
// tests/ai-network.test.js wird rot, wenn sie sich ändern).
const STREAM_CUT_RE = /^(terminated$|stream ended without producing a Message|request ended without sending any chunks)/;

/** Meldungstext der Anthropic-API (aus err.message und dem Fehlerkörper), nur zum Zuordnen. */
function apiText(err) {
  const body = err?.error?.error?.message ?? err?.error?.message ?? '';
  return `${err?.message ?? ''} ${body}`;
}

/** @returns {'input_too_long'|'output_too_long'|'overloaded'|'config'|'billing'|'budget'|'budget_busy'|'timeout'|'parse'|'refused'|'client_abort'|'network'|'other'} */
export function classifyAiError(err) {
  if (!err) return 'other';
  if (err.name === 'AiBudgetError') return 'budget';
  if (err.name === 'AiBudgetBusyError') return 'budget_busy';
  // Verlassen (Ausweg im Warte-Bildschirm): Ob der Nutzer gegangen ist, weiß askLumo am Abbruch-Signal und
  // meldet ClientAbortError. Am SDK-Fehler selbst ist es nicht zu erkennen (name „Error“).
  // Unser eigener Timeout kommt vorher als request_timeout an und bleibt „timeout“.
  if (err.name === 'ClientAbortError') return 'client_abort';
  if (err.message === 'max_tokens_exceeded') return 'output_too_long';
  // Vor „network“: Der Timeout des SDK ist eine Unterklasse des Verbindungsfehlers.
  if (err instanceof Anthropic.APIConnectionTimeoutError || TIMEOUT_RE.test(err.name || '') || TIMEOUT_RE.test(err.message || '')) return 'timeout';
  if (err.message === 'ai_refusal') return 'refused';
  if (err.message === 'json_parse_error' || err.message === 'broken_quote' || err.message === 'empty_response') return 'parse';

  const status = err.status;
  const type = err?.error?.error?.type ?? err?.error?.type ?? '';
  if (status === 402 || type === 'billing_error' || (status === 400 && BILLING_RE.test(apiText(err)))) return 'billing';
  if (err instanceof Anthropic.APIError && status === undefined && type === 'invalid_request_error' && STREAM_BILLING_RE.test(err.error?.error?.message ?? '')) return 'billing';
  if (status === 413) return 'input_too_long';
  if (status === 400 && INPUT_TOO_LONG_RE.test(apiText(err))) return 'input_too_long';
  if (status === 429 || status === 529 || type === 'overloaded_error' || type === 'rate_limit_error') return 'overloaded';
  if (status === 401 || status === 403 || status === 404) return 'config';
  if (err instanceof Anthropic.APIConnectionError) return 'network';
  if (err instanceof Anthropic.AnthropicError && STREAM_CUT_RE.test(err.message || '')) return 'network';
  return 'other';
}

/**
 * Nutzermeldung zur Klasse. Konfigurationsfehler werden nur in Entwicklung konkret benannt;
 * in Produktion bleibt es generisch (keine Hinweise auf Schlüssel, Modell oder Infrastruktur).
 */
export function userMessageFor(klass, err, { isProd }) {
  switch (klass) {
    case 'input_too_long': return INPUT_TOO_LONG_ERROR;
    case 'output_too_long': return OUTPUT_TOO_LONG_ERROR;
    case 'overloaded':
    case 'budget_busy': return OVERLOADED_ERROR;
    case 'timeout': return TIMEOUT_ERROR;
    case 'refused': return REFUSED_ERROR;
    case 'billing': return UNAVAILABLE_ERROR;
    case 'budget': return BUDGET_ERROR;
    case 'config': {
      if (isProd) return FRIENDLY_ERROR;
      const s = err?.status;
      if (s === 401) return 'Konfigurationsproblem (HTTP 401): Anthropic lehnt den API-Schlüssel ab. Prüfe ANTHROPIC_API_KEY (auch eine in der Umgebung schon gesetzte Variable überschreibt die .env nicht).';
      if (s === 403) return 'Konfigurationsproblem (HTTP 403): Zugriff verweigert. Prüfe die Berechtigungen des API-Schlüssels.';
      return 'Konfigurationsproblem (HTTP 404): Modell oder Endpunkt nicht gefunden. Prüfe MODEL in server/index.js und ANTHROPIC_BASE_URL.';
    }
    default: return FRIENDLY_ERROR;
  }
}
