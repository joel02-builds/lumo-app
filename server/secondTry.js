/**
 * Unlesbare KI-Antwort: einmal neu anfragen
 * ─────────────────────────────────────────────────────────────────────────────
 * In der Messung vom 27.12.2026 war 1 von 9 Kartenantworten regulär beendet (`end_turn`, weit unter max_tokens) und trotzdem
 * kein lesbares JSON. Die Dokumentation der Schnittstelle nennt das selten, das benutzte Modell meldet es nicht eigens, und sie
 * rät, dieselbe Anfrage noch einmal zu schicken. Ohne das sah der Nutzer eine Fehlermeldung.
 *
 * Dasselbe gilt für eine lesbare Antwort, in der ein Text mitten in einem Zitat endet (quotes.js).
 *
 * Nur bei diesen beiden Fehlern und nur einmal: Abgeschnittene, verweigerte oder abgelehnte Antworten werden nicht besser. Der zweite
 * Versuch dauert etwa so lang wie der erste und muss in dieselbe Zeitgrenze passen, sonst gibt der Browser vorher auf.
 */

/** Restzeit für den zweiten Versuch in ms, 0 = keinen starten */
export function secondTryMs(err, elapsedMs, timeoutMs) {
  const left = timeoutMs - elapsedMs;
  return ['json_parse_error', 'broken_quote'].includes(err?.message) && left >= elapsedMs ? left : 0;
}

/** Form einer unlesbaren Antwort fürs Log: nur Zahlen, nie Inhalt. Offene Klammern > 0 = mittendrin zu Ende. */
export function jsonShape(text) {
  let open = 0; let inString = false;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (inString) { if (c === '\\') i += 1; else if (c === '"') inString = false; }
    else if (c === '"') inString = true;
    else if (c === '{' || c === '[') open += 1;
    else if (c === '}' || c === ']') open -= 1;
  }
  return { json_chars: text.length, json_open: open, json_ends: Number(/[}\]]\s*$/.test(text)) };
}
