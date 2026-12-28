/**
 * Thema einer Analyse (Prüfbericht 2026-12-04, Nr. 26)
 *
 * Das Feld heißt in der App „THEMA (optional)“, der Server verlangt aber ein nicht leeres `topic`
 * (server/validation.js, ANALYZE_REQ: required, nonEmpty, maxLength 500). Wer es leer ließ, bekam bei
 * der Analyse nur „Das hat gerade nicht geklappt“.
 *
 * Entscheidung: Der Client setzt einen Ersatz, der Server bleibt streng (keine aufgeweichte
 * Validierung, gleicher Vertrag für alle Aufrufer). Ersatz: Name der ersten Datei ohne Endung,
 * sonst „Mein Material“. Länge wie am Server begrenzt.
 */
export const TOPIC_MAX_CHARS = 500; // = ANALYZE_REQ.topic.maxLength (tests/topic-optional.test.js)
export const FALLBACK_TOPIC = 'Mein Material';

/** Vom Nutzer eingegebenes Thema, getrimmt; '' wenn keins. */
export function userTopic(topic) {
  return typeof topic === 'string' ? topic.trim() : '';
}

/** Fach der KI zum Anzeigen („biologie“ → „Biologie“): ein einziges Wort, kleingeschrieben (ANALYZE_SYSTEM). '' wenn keins. */
export function subjectLabel(subject) {
  const s = typeof subject === 'string' ? subject.trim() : '';
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Dateiname ohne Endung aus `files` (oder dem alten Einzeldatei-Feld). */
function fileTopic(files, fileName) {
  const name = (Array.isArray(files) ? files.find((f) => f?.name)?.name : null) || fileName || '';
  return String(name).replace(/\.[^.\s]{1,5}$/, '').trim();
}

/** Thema für die Anfrage an /api/analyze: nie leer, nie länger als der Server erlaubt. */
export function resolveTopic(topic, files, fileName) {
  return (userTopic(topic) || fileTopic(files, fileName) || FALLBACK_TOPIC).slice(0, TOPIC_MAX_CHARS);
}

/**
 * Name des Fachs nach der Analyse, wenn der Nutzer kein Thema eingegeben hat: Dateiname, sonst das von
 * der KI erkannte Fach („biologie“ → „Biologie“), sonst „Mein Material“. So heißen zwei Fächer ohne
 * Thema nicht automatisch gleich.
 */
export function topicAfterAnalysis(topic, files, fileName, subject) {
  const own = userTopic(topic) || fileTopic(files, fileName);
  if (own) return own.slice(0, TOPIC_MAX_CHARS);
  return subjectLabel(subject).slice(0, TOPIC_MAX_CHARS) || FALLBACK_TOPIC;
}
