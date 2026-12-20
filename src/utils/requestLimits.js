// Listen in KI-Anfragen begrenzen – gleiche Zahlen wie server/validation.js (MAX_LIST_ITEMS,
// MAX_ITEM_CHARS). Die App kürzt selbst, damit eine lange KI-Liste nie zu einem 400 führt.
export const MAX_LIST_ITEMS = 10;
export const MAX_ITEM_CHARS = 2000;
const MAX_CONCEPT_CHARS = 500;

/** Nur die Felder, die der Server liest: concept + explanation, zusammen höchstens MAX_ITEM_CHARS. */
export function limitCards(cards) {
  return (Array.isArray(cards) ? cards : [])
    .filter((c) => c && typeof c === 'object')
    .slice(0, MAX_LIST_ITEMS)
    .map((c) => {
      const concept = String(c.concept ?? '').slice(0, MAX_CONCEPT_CHARS);
      return { concept, explanation: String(c.explanation ?? '').slice(0, MAX_ITEM_CHARS - concept.length) };
    });
}

/** Vorhandene Karteikarten: nur Begriff und Art, jedes Paar einmal, die zuletzt angelegten zuerst gekürzt. */
export function limitExisting(cards) {
  const seen = new Map();
  for (const c of Array.isArray(cards) ? cards : []) {
    const concept = String(c?.concept ?? '').slice(0, MAX_CONCEPT_CHARS).trim();
    if (!concept) continue;
    const aspect = c.aspect === 'anwenden' ? 'anwenden' : 'verstehen';
    const key = `${concept.toLowerCase()}|${aspect}`;
    seen.delete(key); // spätere Karte zählt als neuer
    seen.set(key, { concept, aspect });
  }
  return [...seen.values()].slice(-MAX_LIST_ITEMS);
}

export function limitTexts(texts) {
  return (Array.isArray(texts) ? texts : [])
    .filter((t) => typeof t === 'string')
    .slice(0, MAX_LIST_ITEMS)
    .map((t) => t.slice(0, MAX_ITEM_CHARS));
}
