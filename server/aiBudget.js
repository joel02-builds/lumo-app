/**
 * Tagesbudget für KI-Aufrufe
 * ─────────────────────────────────────────────────────────────────────────────
 * Bremst VOR dem Nutzungslimit des Anthropic-Kontos: Ist das Konto-Limit erreicht, steht die App
 * tagelang; das Tagesbudget öffnet am nächsten Tag wieder von selbst.
 *
 * Der Zähler liegt nur im Arbeitsspeicher: Jeder Neustart und jedes Deploy setzt ihn auf 0 zurück,
 * und mehrere Server-Instanzen zählen getrennt. Das Konto-Limit in der Anthropic-Console bleibt
 * deshalb die letzte Grenze. Ein "Tag" ist ein UTC-Tag (Wechsel um 01:00 bzw. 02:00 deutscher Zeit).
 *
 * Vor jedem Aufruf wird sein geschätzter Höchstpreis reserviert und danach durch die echten Kosten
 * ersetzt. Sonst könnten parallele Aufrufe die Grenze gemeinsam überrennen. Ein Aufruf startet nur, wenn
 * verbraucht + reserviert + sein Höchstpreis ins Budget passt. Überschritten wird es also nur, wenn eine Schätzung
 * zu niedrig war (z. B. ein PDF ohne zählbare Seiten).
 *
 * Passt er allein wegen der Reservierungen nicht, ist der Tag nicht zu Ende: Laufende Aufrufe kosten meist viel weniger als
 * ihr Höchstpreis (acht geschätzte Analysen belegten 3 $, ausgegeben war fast nichts). Dafür gibt es AiBudgetBusyError.
 */

// Preise in $ je 1 Mio. Tokens – gelten nur für dieses Modell (MODEL in server/index.js).
export const PRICE_MODEL = 'claude-sonnet-4-6';
const USD_PER_MTOK = { input: 3, output: 15, cacheWrite: 3.75, cacheRead: 0.3 };

export const DEFAULT_DAILY_BUDGET_USD = 3;
const WARN_AT = 0.8;
const CHARS_PER_TOKEN = 3; // bewusst eher zu viele Tokens schätzen
// PDF/Bild ohne Antwort der API: Seitenzahl unbekannt, daher grob aus der base64-Länge, gedeckelt.
const BASE64_CHARS_PER_TOKEN = 50;
const MAX_TOKENS_PER_FILE = 200_000;

export function costUsd(usage) {
  return (
    (usage?.input_tokens || 0) * USD_PER_MTOK.input +
    (usage?.output_tokens || 0) * USD_PER_MTOK.output +
    (usage?.cache_creation_input_tokens || 0) * USD_PER_MTOK.cacheWrite +
    (usage?.cache_read_input_tokens || 0) * USD_PER_MTOK.cacheRead
  ) / 1_000_000;
}

/** DAILY_AI_BUDGET_USD; fehlt oder unlesbar → Standard. 0 schaltet die KI bewusst ab. */
export function limitFromEnv(raw) {
  const n = typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : NaN;
  return Number.isFinite(n) && n >= 0 ? n : DEFAULT_DAILY_BUDGET_USD;
}

export function estimateTokensFromChars(chars) {
  return Math.ceil(chars / CHARS_PER_TOKEN);
}

/**
 * Schätzt die Eingabe-Tokens aus den Längen – liest keine Inhalte aus.
 * knownFileTokens (optional): bekannte Schätzung für alle Dateien zusammen, z. B. nach Seitenzahl
 * (server/pdfPages.js). Bytes sind bei PDFs ein schlechter Ersatz für Seiten (Text-PDF: viele Seiten
 * je MB, Scan: wenige); eine bekannte Seitenzahl übersteuert darum die Näherung nach Base64-Länge.
 */
export function estimateInputTokens({ system = '', userContent = '', schema = null, knownFileTokens = null }) {
  let chars = String(system).length + (schema ? JSON.stringify(schema).length : 0);
  let fileTokens = 0;
  if (typeof userContent === 'string') {
    chars += userContent.length;
  } else {
    for (const block of userContent || []) {
      if (typeof block?.text === 'string') chars += block.text.length;
      const data = block?.source?.data;
      if (typeof data === 'string') {
        fileTokens += Math.min(MAX_TOKENS_PER_FILE, Math.ceil(data.length / BASE64_CHARS_PER_TOKEN));
      }
    }
  }
  if (Number.isFinite(knownFileTokens) && knownFileTokens >= 0) fileTokens = knownFileTokens;
  return estimateTokensFromChars(chars) + fileTokens;
}

export class AiBudgetError extends Error {
  constructor() {
    super('ai_budget_reached');
    this.name = 'AiBudgetError';
  }
}

/** Nur zurückgelegt, noch nicht ausgegeben: Ein neuer Versuch in ein paar Sekunden kann gelingen. */
export class AiBudgetBusyError extends Error {
  constructor() {
    super('ai_budget_reserved');
    this.name = 'AiBudgetBusyError';
  }
}

export function createAiBudget({ limitUsd, now = () => new Date(), log = console.log }) {
  let day = null;
  let spentUsd = 0;
  let reservedUsd = 0;
  let openCalls = 0;
  let warned = false;

  function rollDay() {
    const today = now().toISOString().slice(0, 10);
    if (today === day) return;
    day = today;
    spentUsd = 0;
    warned = false;
  }

  return {
    /** Wirft AiBudgetError (Budget erreicht) oder AiBudgetBusyError (nur reserviert). Gibt settle(echteKosten) zurück. */
    reserve(estimateUsd) {
      rollDay();
      if (limitUsd <= 0 || spentUsd + estimateUsd > limitUsd) throw new AiBudgetError();
      if (spentUsd + reservedUsd + estimateUsd > limitUsd) throw new AiBudgetBusyError();
      reservedUsd += estimateUsd;
      openCalls++;
      let settled = false;
      return function settle(actualUsd) {
        if (settled) return;
        settled = true;
        openCalls--;
        // ohne offene Aufrufe exakt 0, statt eines Rundungsrests
        reservedUsd = openCalls === 0 ? 0 : reservedUsd - estimateUsd;
        rollDay(); // Aufrufe über Mitternacht zählen zum neuen Tag
        spentUsd += actualUsd;
        if (!warned && limitUsd > 0 && spentUsd >= WARN_AT * limitUsd) {
          warned = true;
          const round = (v) => Math.round(v * 10_000) / 10_000;
          log('[AI-BUDGET]', JSON.stringify({ level: 'warn', day, spent_usd: round(spentUsd), limit_usd: limitUsd }));
        }
      };
    },
    snapshot() {
      rollDay();
      return { day, spentUsd, reservedUsd, limitUsd };
    },
  };
}
