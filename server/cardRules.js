/**
 * Karten-Regeln je Stimmung – serverseitig erzwungen
 * ─────────────────────────────────────────────────────────────────────────────
 * Der Prompt (server/prompts.js → getCardSystem) bittet das Modell um eine Kartenzahl und darum, bei
 * schlechter Stimmung auf why_question und pretest_question zu verzichten. Gemessen hielt das Modell
 * das nicht zuverlässig ein (Golden Set für generate-cards). Wer müde oder überfordert ist, bekommt
 * dann zu viele Karten und zusätzliche Fragen – genau das, was Lumo zugesagt hat zu vermeiden.
 *
 * Darum werden die Regeln NACH der KI-Antwort angewendet. Nur für neu erzeugte Karten: gespeicherte
 * Karten laufen nie durch diese Funktion.
 *
 * Die Zahlen stehen nur hier, der Prompt setzt sie ein (Test CR-05). Vorher sagte der Prompt an zwei Stellen
 * Verschiedenes (5 und 4), das Modell lieferte 5, und die letzte Karte verschwand ohne ein Wort (gemessen am
 * 27.12.2026: in 2 von 7 Läufen, ihr Stoff stand auf keiner anderen Karte).
 *
 * extra: So viele Karten über der Höchstzahl werden trotzdem gezeigt, statt Stoff still zu verlieren. Bei 'bad' keine:
 * Wer müde oder überfordert ist, bekommt nie mehr als 3.
 *
 * Stimmungen (siehe src/utils/sessionMood.js): müde/überfordert → 'bad', gestresst → 'okay',
 * fokussiert/gut → 'good'. Ohne oder mit unbekannter Stimmung gilt der Prompt-Zweig „fit“ (= 'good').
 */

export const CARD_RULES = {
  bad: { maxCards: 3, extra: 0, allowWhy: false, allowPretest: false },
  okay: { maxCards: 4, extra: 1, allowWhy: true, allowPretest: true },
  good: { maxCards: 5, extra: 1, allowWhy: true, allowPretest: true },
};

/** Stimmung → Regelsatz; alles Unbekannte wie 'good' (so verhält sich auch der Prompt). */
export function cardRulesFor(mood) {
  return CARD_RULES[mood] ?? CARD_RULES.good;
}

/**
 * Wendet die Regeln auf die geparste KI-Antwort an. Verändert das Eingabeobjekt nicht.
 * - mehr Karten als maxCards + extra: von hinten abschneiden (die wichtigsten stehen im Prompt vorn)
 * - nicht erlaubte Felder: auf null setzen (nur wenn die Karte das Feld überhaupt hat)
 * Antworten ohne `cards`-Array werden unverändert zurückgegeben (die Route prüft die Form nicht,
 * der Client behandelt fehlende Karten bereits).
 *
 * @param {unknown} data
 * @param {string|undefined} mood
 * @returns {{ data: unknown, cut: number, cleared: number }} cut = abgeschnittene Karten, cleared = auf null gesetzte Felder
 */
export function enforceCardRules(data, mood) {
  if (!data || typeof data !== 'object' || !Array.isArray(data.cards)) return { data, cut: 0, cleared: 0 };
  const rules = cardRulesFor(mood);
  let cleared = 0;
  const kept = data.cards.slice(0, rules.maxCards + rules.extra).map((card) => {
    if (!card || typeof card !== 'object') return card;
    const next = { ...card };
    if (!rules.allowWhy && next.why_question != null) { next.why_question = null; cleared++; }
    if (!rules.allowPretest && next.pretest_question != null) { next.pretest_question = null; cleared++; }
    return next;
  });
  return { data: { ...data, cards: kept }, cut: data.cards.length - kept.length, cleared };
}
