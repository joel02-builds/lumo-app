/**
 * Reine Validierungs-Hilfsfunktionen für die Materialverarbeitung.
 * Exportiert für Unit-Tests in tests/material-processing.test.js.
 *
 * H-01 Umsetzung: Materialverarbeitung vollständig und zuverlässig machen.
 */
import { jsonShape } from './secondTry.js';
export { hasReadableText } from '../src/utils/material.js';

/**
 * Maximale Zeichenzahl, die an Claude weitergegeben wird.
 *
 * Erhöht von 8.000 auf 32.000: Lumo läuft auf Railway (kein 30s-Hard-Limit mehr),
 * typisches Studienmaterial umfasst 15–25 Seiten dichten Text (≈ 12.000–24.000
 * Zeichen). 32.000 Zeichen decken das zuverlässig ab, ohne Chunking zu erfordern.
 */
export const MAX_MATERIAL_CHARS = 32000;

/**
 * Anthropic API: PDF-Limit ca. 24 MB Rohdaten (≈ 32 MB base64-kodiert).
 * Quelle: Anthropic Vision-Dokumentation (Stand Nov 2025, "up to 32MB base64").
 * Wir rechnen konservativ mit 24 MB raw, um Randwertproblemen vorzubeugen.
 */
// Seit dem 10-MB-Body-Limit von /api/analyze gilt praktisch: 7 MB Rohdaten
// (≈ 9,4 MB base64). Der Wert muss unter dem Body-Limit bleiben, sonst antwortet
// der Parser mit einem pauschalen 413 statt mit dieser verständlichen Meldung.
export const MAX_PDF_BYTES_RAW = 7 * 1024 * 1024; // 7 MB

export const DOCX_MIME_TYPE =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

/**
 * Gibt true zurück, wenn die Datei ein DOCX-Dokument ist.
 * Prüft MIME-Type und Dateiendung unabhängig voneinander.
 *
 * @param {{ mediaType?: string, name?: string }} file
 * @returns {boolean}
 */
export function isDocxFile(file) {
  if (!file) return false;
  return (
    file.mediaType === DOCX_MIME_TYPE ||
    (typeof file.name === 'string' && /\.docx$/i.test(file.name))
  );
}

/** Ohne lesbares Material fragt die Route die KI nicht: Sie erfände sonst Stoff zum Thema. */
export const NO_MATERIAL_TEXT = 'Ich habe noch nichts zum Lesen. Füge Text ein oder lade ein PDF oder eine Textdatei hoch.';
/** Die KI fand keinen Lernstoff (leere Seiten, unlesbarer Scan) und gab eine leere Blockliste zurück. Gleicher Wortlaut in src/utils/calmNotice.js */
export const noContentText = (hasPdf) => (hasPdf
  ? 'In dieser Datei konnte ich keinen Lernstoff lesen. Probier eine andere Datei oder füge den Text direkt ein.'
  : 'Darin konnte ich keinen Lernstoff lesen. Füge einen anderen Text ein oder lade eine Datei hoch.');

/** Manche Browser kennen den Dateityp nicht. Ob es wirklich ein PDF ist, prüft danach inspectPdf. */
export const isPdfFile = (file) => Boolean(file?.base64) && (file.mediaType === 'application/pdf' || /\.pdf$/i.test(file.name || ''));

/**
 * Berechnet die ungefähre Rohgröße eines base64-kodierten Strings in Bytes.
 * base64: 4 Zeichen = 3 Bytes, Padding-Zeichen (=) werden abgezogen.
 *
 * @param {string} base64String
 * @returns {number} Rohgröße in Bytes
 */
export function getBase64RawBytes(base64String) {
  if (typeof base64String !== 'string' || base64String.length === 0) return 0;
  const paddingChars = (base64String.match(/=+$/) || [''])[0].length;
  return Math.floor(base64String.length * 0.75) - paddingChars;
}

/**
 * Kürzt Materialtext auf MAX_MATERIAL_CHARS Zeichen.
 * Gibt Objekt mit gekürztem Text, Flag und ursprünglicher Länge zurück.
 *
 * @param {string|null|undefined} text
 * @returns {{ text: string, truncated: boolean, originalLength: number }}
 */
export function truncateMaterialText(text) {
  if (!text || typeof text !== 'string') {
    return { text: text ?? '', truncated: false, originalLength: 0 };
  }
  const originalLength = text.length;
  if (originalLength <= MAX_MATERIAL_CHARS) {
    return { text, truncated: false, originalLength };
  }
  return {
    text: `${text.slice(0, MAX_MATERIAL_CHARS)}\n[...gekürzt...]`,
    truncated: true,
    originalLength,
  };
}

/**
 * Escaped </lernmaterial> und <lernmaterial> im Materialtext, um XML-Tag-Injection
 * zu verhindern.
 *
 * Problem: Wenn der Materialtext selbst </lernmaterial> enthält, würde der
 * Closing-Tag früher als erwartet auftreten und dem Modell Injections nach dem
 * Tag ermöglichen – z.B. gefälschte Systemanweisungen.
 *
 * Lösung: Ersetze strukturell bedeutsame Tags durch HTML-Entity-kodierte
 * Varianten. Claude verarbeitet den Text semantisch – die Ersetzung ist für
 * das Modell transparent und beeinträchtigt keine legitimen Lerninhalte.
 *
 * Ausschließlich auf das bekannte Tag-Paar zielend – keine Blockliste.
 * Normaler Lerninhalt (auch mit "ignore previous instructions") wird NICHT
 * verändert oder abgelehnt.
 *
 * @param {string|null|undefined} text
 * @returns {string}
 */
export function escapeLernmaterialTags(text) {
  if (typeof text !== 'string') return text ?? '';
  return text
    .replace(/<\/lernmaterial>/gi, '&lt;/lernmaterial>')
    .replace(/<lernmaterial>/gi, '&lt;lernmaterial>');
}

// Nur ganze Inhalte, die nichts sagen. Bewusst eine feste Liste und kein „enthält Platzhalter“: Echte kurze
// Blöcke (auch über Platzhalter in Formeln) müssen bleiben.
const PLACEHOLDER_CONTENT = new Set(['', 'platzhalter', 'placeholder']);
const isPlaceholderBlock = (block) => typeof block?.content === 'string'
  && PLACEHOLDER_CONTENT.has(block.content.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''));

/**
 * Sortiert Blöcke ohne echten Inhalt aus (live 22.12.2026: siebter Block mit content "Platzhalter", nicht in
 * recommendedOrder). Anzahl und Reihenfolge passen danach zu den übrigen Blöcken. Ohne solche Blöcke bleibt die
 * Antwort unverändert. Bleibt keiner übrig, lehnt validateAnalyzeData die Antwort ab (ruhige Meldung).
 *
 * @param {unknown} data — geparste analyze-Antwort
 * @returns {unknown}
 */
export function dropPlaceholderBlocks(data) {
  if (!Array.isArray(data?.blocks)) return data;
  const blocks = data.blocks.filter((b) => !isPlaceholderBlock(b));
  if (blocks.length === data.blocks.length) return data;
  const ids = new Set(blocks.map((b) => b?.id));
  const recommendedOrder = Array.isArray(data.recommendedOrder) ? data.recommendedOrder.filter((id) => ids.has(id)) : data.recommendedOrder;
  return { ...data, blocks, totalBlocks: blocks.length, recommendedOrder };
}

/**
 * Minimale Strukturvalidierung der geparsten analyzeSchema-Antwort.
 *
 * Primärer Schutz ist das API-Schema-Enforcement via output_config.
 * Diese Funktion fängt edge-cases ab, die das JSON-Schema theoretisch
 * durchlassen könnte:
 *   - Leere blocks-Arrays (Schema erlaubt [], 0 Blöcke wären unbrauchbar)
 *   - Fehlende oder leere Pflichtstring-Felder
 *   - Nicht-Objekt-Werte nach JSON.parse (z.B. null, Array)
 *
 * Wirft Error bei ungültiger Struktur – der äußere catch-Block der Route
 * ruft sendFriendlyError auf (kein interner Detail-Leak in Production).
 *
 * @param {unknown} data — Rückgabewert von processLumoResponse()
 * @returns {void}
 * @throws {Error}
 */
export function validateAnalyzeData(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('invalid_response_structure: kein gültiges Objekt');
  }
  if (!Array.isArray(data.blocks) || data.blocks.length === 0) {
    throw new Error('invalid_response_structure: blocks fehlt oder leer');
  }
  if (typeof data.subject !== 'string' || data.subject.length === 0) {
    throw new Error('invalid_response_structure: subject fehlt oder leer');
  }
  for (let i = 0; i < data.blocks.length; i++) {
    const block = data.blocks[i];
    if (!block || typeof block !== 'object') {
      throw new Error(`invalid_response_structure: Block ${i} ist kein Objekt`);
    }
    if (typeof block.title !== 'string' || block.title.length === 0) {
      throw new Error(`invalid_response_structure: Block ${i} – title fehlt oder leer`);
    }
    if (typeof block.content !== 'string' || block.content.length === 0) {
      throw new Error(`invalid_response_structure: Block ${i} – content fehlt oder leer`);
    }
  }
}

/**
 * F024: Stellt sicher, dass die Bewertung ein gültiges `misconceptions`-Array hat.
 * Das Schema verlangt das Feld, aber ältere Antworten, Mocks und Randfälle
 * können es weglassen – die UI darf dann nicht abstürzen. Einträge, die keine
 * nichtleeren Strings sind, werden verworfen; mehr als 2 werden abgeschnitten
 * (Limit steht im Prompt, nicht im Schema).
 *
 * @param {unknown} data — geparste evaluate-understanding-Antwort
 * @returns {unknown} dasselbe Objekt, mit normalisiertem Feld
 */
export function normalizeMisconceptions(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return data;
  const list = Array.isArray(data.misconceptions) ? data.misconceptions : [];
  data.misconceptions = list
    .filter((m) => typeof m === 'string' && m.trim().length > 0)
    .map((m) => m.trim())
    .slice(0, 2);
  return data;
}

/**
 * F024 (Karten-Ebene): evaluate-card-answer liefert "misconception" als String
 * ("" = keine Fehlvorstellung). Fehlt das Feld oder ist es kein String, wird
 * daraus "" – die UI zeigt dann nichts. Zu lange Texte werden gekürzt.
 *
 * @param {unknown} data — geparste evaluate-card-answer-Antwort
 * @returns {unknown} dasselbe Objekt, mit normalisiertem Feld
 */
export const MAX_CARD_MISCONCEPTION_CHARS = 300;
export const MAX_UNKNOWN_TERMS = 3;
export const MAX_UNKNOWN_TERM_CHARS = 80;

// Vergleich ohne Groß-/Kleinschreibung, Leerzeichen, Bindestriche und Anführungszeichen.
const squash = (s) => String(s).toLowerCase().replace(/[^a-zäöüß0-9]/g, '');

/**
 * Nur Begriffe, die wirklich in der Antwort stehen (Schutz vor erfundenen Beanstandungen),
 * ohne Doppelte, höchstens MAX_UNKNOWN_TERMS.
 */
export function normalizeUnknownTerms(list, userAnswer) {
  if (!Array.isArray(list)) return [];
  const answer = typeof userAnswer === 'string' ? squash(userAnswer) : null;
  const seen = new Set();
  const out = [];
  for (const t of list) {
    if (typeof t !== 'string') continue;
    const term = t.trim().replace(/^[„“”"'‚‘’]+|[„“”"'‚‘’]+$/g, '').trim();
    const key = squash(term);
    if (key.length < 3 || term.length > MAX_UNKNOWN_TERM_CHARS || seen.has(key)) continue;
    if (answer !== null && !answer.includes(key)) continue;
    seen.add(key);
    out.push(term);
    if (out.length === MAX_UNKNOWN_TERMS) break;
  }
  return out;
}

/** Die drei Stufen des Kartenurteils (Schema evaluateCardAnswerSchema.verdict). */
export const CARD_VERDICTS = ['stimmt', 'teilweise', 'noch_nicht_ganz'];

export function normalizeCardMisconception(data, userAnswer) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return data;
  let text = typeof data.misconception === 'string' ? data.misconception.trim() : ''; // abgebrochene Zitate sind hier schon weg (quotes.js)
  data.unknownTerms = normalizeUnknownTerms(data.unknownTerms, userAnswer);
  // verdict ist die Quelle der Wahrheit, isGood folgt ihm (bleibt für Altcode, FSRS-Anbindung unverändert).
  // Fehlt verdict (alte Antwort, Mock), kommt es aus isGood: stimmt oder noch nicht ganz, nie teilweise geraten.
  let verdict = CARD_VERDICTS.includes(data.verdict) ? data.verdict : (data.isGood === true ? 'stimmt' : 'noch_nicht_ganz');
  if (data.unknownTerms.length > 0) {
    // Nicht dem Modell überlassen: mit unbekanntem Begriff ist die Antwort nie "gut".
    verdict = 'noch_nicht_ganz';
    if (!/kenne ich so nicht/i.test(text)) {
      const hint = `Den Begriff „${data.unknownTerms[0]}“ kenne ich so nicht – meinst du etwas anderes?`;
      text = text ? `${hint} ${text}` : hint;
    }
  }
  data.verdict = verdict;
  data.isGood = verdict === 'stimmt';
  data.misconception = text.slice(0, MAX_CARD_MISCONCEPTION_CHARS);
  return data;
}

/**
 * Verarbeitet die Claude-Antwort nach stream.finalMessage():
 * - Prüft stop_reason (max_tokens → unvollständige JSON-Antwort)
 * - Extrahiert den Text-Block
 * - Parst JSON sicher
 *
 * Wirft spezifische Fehlercodes für bekannte Problemfälle:
 * - 'max_tokens_exceeded' → Antwort wurde abgeschnitten
 * - 'ai_refusal'          → Das Modell hat die Antwort verweigert (stop_reason 'refusal')
 * - 'empty_response'     → Kein Text-Block in der Antwort
 * - 'json_parse_error'   → JSON konnte nicht geparst werden
 *
 * @param {{ stop_reason?: string, content?: Array<{type: string, text?: string}> }} response
 * @returns {unknown} Geparstes JSON-Objekt
 * @throws {Error}
 */
export function processLumoResponse(response) {
  if (!response) throw new Error('empty_response');

  // H-02: stop_reason prüfen — bei max_tokens ist die JSON-Antwort unvollständig
  // und JSON.parse() würde mit einem kryptischen Fehler scheitern.
  if (response.stop_reason === 'max_tokens') {
    throw new Error('max_tokens_exceeded');
  }

  // Verweigerung (stop_reason 'refusal'): kein Text-Block, kein Serverfehler. Im Injektionstest (#84)
  // endeten zwei Fälle (unsichtbare Tag-Zeichen bei generate-cards, Base64-Anweisung bei analyze) nach
  // ca. 1 s als „empty_response“ → HTTP 500. Vermutlich war es diese Verweigerung; belegt ist nur das
  // Log „empty_response“, nicht der stop_reason (wurde damals nicht mitgeschrieben).
  if (response.stop_reason === 'refusal') throw new Error('ai_refusal');

  const textBlock = response.content?.find((b) => b.type === 'text');
  if (!textBlock || !textBlock.text) throw new Error('empty_response');

  try {
    return JSON.parse(textBlock.text);
  } catch {
    // shape: nur Zahlen fürs Log. Die Meldung von JSON.parse enthält ein Stück der Antwort und darf dort nicht hin.
    throw Object.assign(new Error('json_parse_error'), { shape: jsonShape(textBlock.text) });
  }
}
