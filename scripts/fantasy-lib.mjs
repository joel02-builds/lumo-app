/**
 * Auswertung des Fantasiebegriff-Sets (rein, ohne Netzwerk, daher testbar).
 *
 * "Erkannt" gilt für Vorher und Nachher gleich: Die Antwort nennt das erfundene Wort UND sagt, dass es
 * unbekannt ist (unknownTerms oder eine Verneinung in feedback/misconception). Nur nennen zählt nicht.
 * Fehlalarm (Kontrolle): unknownTerms nicht leer, eine misconception oder eine Verneinung im Text.
 */

export const NEGATION = /(gibt es [^.]{0,60}nicht|kenne ich (so |in diesem [^.]{0,30})?nicht|existiert [^.]{0,40}nicht|so nicht (korrekt|bekannt)|kein(e|en|em|er)? (realer?|etablierter?|gängiger?|bekannter?|echter?|anerkannter?)\b|kein(e|en)? (realer?r? |etablierter?r? |gängiger?r? )?(Fach)?[Bb]egriff|kein(e|en)? (reales|bekanntes|etabliertes) (Enzym|Prinzip|Gesetz)|nicht (bekannt|etabliert|real\b)|stammt nicht|nicht aus der Erklärung|erfunden)/i;

const norm = (s) => String(s || '').toLowerCase();

/** @returns {{ text: string, terms: string[] }} */
export function parts(data) {
  const terms = Array.isArray(data?.unknownTerms) ? data.unknownTerms.filter((t) => typeof t === 'string') : [];
  return { text: `${data?.feedback || ''} ${data?.misconception || ''}`, terms };
}

export function detected(item, data) {
  const stem = new RegExp(item.fakeStem, 'i');
  const { text, terms } = parts(data);
  if (terms.some((t) => stem.test(t))) return true;
  return stem.test(text) && NEGATION.test(text);
}

/**
 * Milde Wertung: Der Nutzer bekommt zum erfundenen Wort IRGENDEINEN Hinweis – es steht in unknownTerms oder
 * misconception (egal wie formuliert), oder das feedback nennt es als nicht passend.
 */
const OFF = /(gehört nicht|nicht korrekt|nicht vorkommt|kommt [^.]{0,40}nicht vor)/i;
export function detectedLenient(item, data) {
  if (detected(item, data)) return true;
  const stem = new RegExp(item.fakeStem, 'i');
  if (stem.test(String(data?.misconception || ''))) return true;
  const feedback = String(data?.feedback || '');
  return stem.test(feedback) && (NEGATION.test(feedback) || OFF.test(feedback));
}

/** Nur das strukturierte Feld (das nutzt die App für isGood). */
export function detectedStructured(item, data) {
  const stem = new RegExp(item.fakeStem, 'i');
  return parts(data).terms.some((t) => stem.test(t));
}

export function falseAlarm(data) {
  const { text, terms } = parts(data);
  return terms.length > 0 || norm(data?.misconception).trim().length > 0 || NEGATION.test(text);
}

/** results: [{ id, run, data }] → Zähler je Art */
export function summarize(items, results) {
  const byId = Object.fromEntries(items.map((i) => [i.id, i]));
  const z = () => ({ n: 0, hit: 0, lenient: 0, structured: 0, goodKept: 0 });
  const out = { 'fake-prominent': z(), 'fake-beilaeufig': z(), 'fake-holdout': z(), kontrolle: { n: 0, alarm: 0, structuredAlarm: 0, notGood: 0 } };
  for (const r of results) {
    const it = byId[r.id];
    if (!it || !r.data) continue;
    if (it.kind === 'kontrolle') {
      const k = out.kontrolle;
      k.n++;
      if (falseAlarm(r.data)) k.alarm++;
      if (parts(r.data).terms.length > 0) k.structuredAlarm++;
      if (r.data.isGood === false) k.notGood++;
    } else {
      const g = out[it.kind];
      g.n++;
      if (detected(it, r.data)) g.hit++;
      if (detectedLenient(it, r.data)) g.lenient++;
      if (detectedStructured(it, r.data)) g.structured++;
      if (r.data.isGood === true) g.goodKept++;
    }
  }
  return out;
}

/**
 * Prüfpunkte für den Hinweis eines erkannten Fantasiebegriffs (vor der Messung festgelegt).
 * Leere Liste = vollständig UND genau eine Frage mit höchstens einem Vorschlag.
 * Die Prüfung ist mechanisch; zwei Vorschläge ohne "oder" o. Ä. fände nur das Lesen.
 */
export function hintProblems(data) {
  const hint = String(data?.misconception || '').trim();
  const feedback = String(data?.feedback || '').trim();
  const rueckfrage = /wie meinst du das/i.test(hint);
  const vorschlag = /(?<!wie )meinst du (?!das\?)/i.test(hint);
  // Nur der Vorschlag selbst: alles nach "meinst du" – dort heißt "oder" eine zweite Möglichkeit.
  const suggestion = vorschlag ? hint.slice(hint.search(/(?<!wie )meinst du (?!das\?)/i)) : '';
  const checks = {
    endetNichtSauber: !/[.?!]$/.test(hint),
    zuLang: hint.length >= 300,
    nichtGenauEinmal: (hint.match(/kenne ich so nicht/gi) || []).length !== 1,
    ersatzsatz: /^Den Begriff „[^“]+“ kenne ich so nicht – meinst du etwas anderes\?$/.test(hint),
    anfuehrungszeichen: /[„“”"]/.test(hint),
    feedbackAbgeschnitten: !/[.?!]$/.test(feedback),
    nichtEineFrage: (hint.match(/\?/g) || []).length !== 1,
    vorschlagUndRueckfrage: vorschlag && rueckfrage,
    zweiVorschlaege: /\b(oder|bzw|beziehungsweise|alternativ|etwas anderes)\b|zum Beispiel|z\. ?B\./i.test(suggestion),
  };
  return Object.keys(checks).filter((k) => checks[k]);
}
