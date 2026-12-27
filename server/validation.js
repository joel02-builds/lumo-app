/**
 * Leichtgewichtiger Schema-Validator für API-Request-Bodies.
 * ─────────────────────────────────────────────────────────────────────────────
 * Bewusst ohne externe Abhängigkeit (kein zod) — identische Semantik,
 * aber nur ~60 Zeilen Eigencode, keine zusätzliche npm-Abhängigkeit.
 *
 * Jedes Feld wird durch einen Descriptor beschrieben:
 *   required:  boolean  — Feld muss vorhanden und nicht null/undefined sein
 *   type:      'string' | 'array'
 *   nonEmpty:  boolean  — String darf nach trim() nicht leer sein
 *   maxLength: number   — Maximale String-Länge (Zeichen, nicht Bytes)
 *   maxItems:  number   — Maximale Anzahl Listeneinträge
 *   item:      { type: 'string' | 'object', maxLength, fields? } — Regel je Listeneintrag;
 *              bei 'object' müssen die genannten fields Texte sein (oder fehlen),
 *              maxLength gilt für ihre Summe
 *
 * Rückgabe: { ok: true } oder { ok: false, error: string }
 *
 * Verwendung:
 *   const v = validate(GENERATE_CARDS_REQ, req.body);
 *   if (!v.ok) return res.status(400).json({ error: v.error });
 */

/**
 * @typedef {{ type: 'string'|'object', maxLength: number, fields?: string[] }} ItemRule
 * @typedef {{ required?: boolean, type: 'string'|'array', nonEmpty?: boolean, maxLength?: number, maxItems?: number, item?: ItemRule }} FieldRule
 * @typedef {Record<string, FieldRule>} Schema
 * @typedef {{ ok: true } | { ok: false, error: string }} ValidationResult
 */

/**
 * Validiert `body` anhand von `schema`.
 * @param {Schema} schema
 * @param {unknown} body
 * @returns {ValidationResult}
 */
// Für Nutzer immer dieselbe ruhige Meldung. Die Details (nur Feldname und Regel, nie der Wert)
// stehen im Server-Log, damit Fehler trotzdem auffindbar sind.
export const INPUT_ERROR = 'Das hat gerade nicht geklappt. Prüfe deine Eingabe und versuch es nochmal.';
function fail(detail) {
  console.warn('[Validation]', detail);
  return { ok: false, error: INPUT_ERROR };
}

export function validate(schema, body) {
  for (const [field, rules] of Object.entries(schema)) {
    const val = body?.[field];
    const isAbsent = val === undefined || val === null;

    if (rules.required && isAbsent) {
      return fail(`Pflichtfeld fehlt: "${field}".`);
    }
    if (isAbsent) continue;

    if (rules.type === 'string') {
      if (typeof val !== 'string') {
        return fail(`"${field}" muss ein Text sein.`);
      }
      if (rules.nonEmpty && val.trim() === '') {
        return fail(`"${field}" darf nicht leer sein.`);
      }
      if (rules.maxLength !== undefined && val.length > rules.maxLength) {
        return fail(`"${field}" ist zu lang (max. ${rules.maxLength} Zeichen).`);
      }
    }

    if (rules.type === 'array') {
      if (!Array.isArray(val)) return fail(`"${field}" muss ein Array sein.`);
      if (rules.maxItems !== undefined && val.length > rules.maxItems) {
        return fail(`"${field}" hat zu viele Einträge (max. ${rules.maxItems}).`);
      }
      if (rules.item) {
        const error = checkItems(field, val, rules.item);
        if (error) return fail(error);
      }
    }
  }
  return { ok: true };
}

/** Länge eines Eintrags oder null, wenn der Typ nicht passt. */
function itemLength(entry, rule) {
  if (rule.type === 'string') return typeof entry === 'string' ? entry.length : null;
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return null;
  let length = 0;
  for (const key of rule.fields) {
    if (entry[key] === undefined || entry[key] === null) continue;
    if (typeof entry[key] !== 'string') return null;
    length += entry[key].length;
  }
  return length;
}

function checkItems(field, list, rule) {
  for (const entry of list) {
    const length = itemLength(entry, rule);
    if (length === null) return `"${field}" hat einen ungültigen Eintrag.`;
    if (length > rule.maxLength) return `"${field}" hat einen zu langen Eintrag (max. ${rule.maxLength} Zeichen).`;
  }
  return null;
}

// Listen, die in den KI-Prompt wandern. Dieselben Zahlen: src/utils/requestLimits.js
const MAX_LIST_ITEMS = 10;
const MAX_ITEM_CHARS = 2000;
// Nur concept und explanation landen im Prompt; weitere Kartenfelder liest der Server nicht.
const CARD_LIST = {
  type: 'array',
  maxItems: MAX_LIST_ITEMS,
  item: { type: 'object', fields: ['concept', 'explanation'], maxLength: MAX_ITEM_CHARS },
};

// ─── Route-Schemas ──────────────────────────────────────────────────────────
// Naming: <ROUTE_NAME>_REQ — beschreibt die erlaubte Request-Struktur.
// Diese Schemas werden in index.js importiert und vor jedem Claude-Aufruf
// geprüft. Beim Verstoß → 400 mit deutschsprachiger Fehlermeldung, kein
// weiterer Code läuft, Claude wird nie aufgerufen.

/** POST /api/analyze */
export const ANALYZE_REQ = {
  topic: { type: 'string', required: true, nonEmpty: true, maxLength: 500 },
  // materialText, files, fileBase64 etc. werden in der Route selbst geprüft.
};

/** POST /api/explain-chat */
export const EXPLAIN_CHAT_REQ = {
  blockTitle:   { type: 'string', required: true, nonEmpty: true, maxLength: 500 },
  blockContent: { type: 'string', required: true, nonEmpty: true, maxLength: 20000 },
  difficulty:   { type: 'string', maxLength: 100 },
  depth:        { type: 'string', maxLength: 100 },
  // history wird durch bestehende S-04-Logik validiert (max 20 Nachrichten, max 2000 Zeichen je Nachricht)
};

/** POST /api/understanding-hint */
export const UNDERSTANDING_HINT_REQ = {
  blockTitle:   { type: 'string', required: true, nonEmpty: true, maxLength: 500 },
  blockContent: { type: 'string', required: true, nonEmpty: true, maxLength: 20000 },
};

/** POST /api/evaluate-understanding */
export const EVALUATE_UNDERSTANDING_REQ = {
  blockTitle:      { type: 'string', required: true, nonEmpty: true, maxLength: 500 },
  blockContent:    { type: 'string', required: true, nonEmpty: true, maxLength: 20000 },
  userExplanation: { type: 'string', required: true, nonEmpty: true, maxLength: 2000 },
};

/** POST /api/generate-cards */
export const GENERATE_CARDS_REQ = {
  blockTitle:    { type: 'string', required: true, nonEmpty: true, maxLength: 500 },
  blockContent:  { type: 'string', required: true, nonEmpty: true, maxLength: 20000 },
  difficulty:    { type: 'string', maxLength: 100 },
  goalType:      { type: 'string', maxLength: 100 },
  mood:          { type: 'string', maxLength: 100 },
  learningStyle: { type: 'string', maxLength: 100 },
};

/** POST /api/client-error (F016) – nur Typ, Screen-Name und gekürzte Meldung; Rest ignoriert der Server. */
export const CLIENT_ERROR_REQ = {
  type:    { type: 'string', required: true, nonEmpty: true, maxLength: 40 },
  screen:  { type: 'string', maxLength: 40 },
  message: { type: 'string', required: true, nonEmpty: true, maxLength: 2000 },
};

/** POST /api/evaluate-card-answer */
export const EVALUATE_CARD_ANSWER_REQ = {
  concept:     { type: 'string', required: true, nonEmpty: true, maxLength: 500 },
  explanation: { type: 'string', required: true, nonEmpty: true, maxLength: 2000 },
  question:    { type: 'string', required: true, nonEmpty: true, maxLength: 1000 },
  modelAnswer: { type: 'string', maxLength: 1000 }, // fehlt bei Karten von früher; der Client kürzt auf dieselbe Länge
  userAnswer:  { type: 'string', required: true, nonEmpty: true, maxLength: 2000 },
};

/** POST /api/generate-lernzettel */
export const GENERATE_LERNZETTEL_REQ = {
  blockTitle:   { type: 'string', required: true, nonEmpty: true, maxLength: 500 },
  blockContent: { type: 'string', required: true, nonEmpty: true, maxLength: 20000 },
  goalType:     { type: 'string', maxLength: 100 },
  cards:        CARD_LIST,
};

/** POST /api/reexplain */
export const REEXPLAIN_REQ = {
  concept:             { type: 'string', required: true, nonEmpty: true, maxLength: 500 },
  originalExplanation: { type: 'string', required: true, nonEmpty: true, maxLength: 2000 },
  blockTitle:          { type: 'string', maxLength: 500 },
};

/** POST /api/explain-term */
export const EXPLAIN_TERM_REQ = {
  term:         { type: 'string', required: true, nonEmpty: true, maxLength: 500 },
  blockTitle:   { type: 'string', maxLength: 500 },
  blockContext: { type: 'string', maxLength: 5000 },
};

/** POST /api/generate-concept-map */
export const GENERATE_CONCEPT_MAP_REQ = {
  blockTitle:   { type: 'string', required: true, nonEmpty: true, maxLength: 500 },
  blockContent: { type: 'string', required: true, nonEmpty: true, maxLength: 20000 },
  cards:        CARD_LIST,
};

/** POST /api/generate-flashcards */
export const GENERATE_FLASHCARDS_REQ = {
  blockTitle:        { type: 'string', required: true, nonEmpty: true, maxLength: 500 },
  blockContent:      { type: 'string', maxLength: 20000 },
  uncertainConcepts: { type: 'array', maxItems: MAX_LIST_ITEMS, item: { type: 'string', maxLength: MAX_ITEM_CHARS } },
  // Offene Karteikarten des Blocks. Fehlt bei älteren App-Versionen.
  existingCards:     { type: 'array', maxItems: MAX_LIST_ITEMS, item: { type: 'object', fields: ['concept', 'aspect'], maxLength: MAX_ITEM_CHARS } },
};

/** POST /api/youtube-videos */
export const YOUTUBE_VIDEOS_REQ = {
  concept:    { type: 'string', required: true, nonEmpty: true, maxLength: 500 },
  blockTitle: { type: 'string', maxLength: 500 },
};
