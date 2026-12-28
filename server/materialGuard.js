/**
 * Nichts über ADHS, was nicht im Material steht
 * ─────────────────────────────────────────────────────────────────────────────
 * Lumo ist für Menschen mit ADHS gemacht, und das steht auch in der Persona jedes Prompts. Das Modell schrieb es deshalb
 * in den Lernstoff: „Deshalb hilft es bei ADHS besonders …“ auf einer Karte zum Gedächtnis (gefunden am 23.12.2026). Wer
 * damit lernt, hält es für Prüfungsstoff. Der Prompt verbietet es (CONTENT_RULES in prompts.js), hier ist die zweite Sicherung:
 * Ein Satz mit ADHS oder Neurodivergenz ohne Gegenstück im Material entfällt, wenn danach noch ein Satz übrig bleibt.
 *
 * Absichtlich einfach: Geprüft wird nur dieses eine Thema, kein anderer erfundener Inhalt. Kennt der Server das Material nicht
 * (PDF, nur ein Thema), prüft er nichts, sonst fiele echter Stoff weg.
 */
const LETTER = '[\\p{L}\\p{N}]';
// „ADS“ nur in Großbuchstaben: „Google Ads“ ist etwas anderes.
const TOPIC = new RegExp(`(?<!${LETTER})(?:ADH?S|AD\\(H\\)S|ADHD|[Aa]dhs|[Aa]dhd)(?!${LETTER})|[Aa]ufmerksamkeitsdefizit|[Nn]euro(?:divers|divergen|typisch)`, 'u');

export const mentionsTopic = (text) => typeof text === 'string' && TOPIC.test(text);

// Punkte, die keinen Satz beenden: „z. B.“, „d. h.“, „ca.“, „19. Jahrhundert“
const NO_END = /(?:^|[\s(„“"»›‚‘])(?:\p{L}|\d+|bzw|ca|vgl|usw|etc|evtl|ggf|inkl|Nr|Dr|Prof|Abb|Kap|Jh|St)\.$/u;

/** Text in Sätze zerlegen, jeder mit dem Leerraum danach. Zusammengesetzt ergeben sie wieder genau den Text. */
export function splitSentences(text) {
  const parts = []; let from = 0;
  for (const m of text.matchAll(/[.!?…]+["“”»«‘’‹)*]*\s+|\n+\s*/gu)) {
    const end = m.index + m[0].length;
    if (!m[0].includes('\n')) {
      if (NO_END.test(text.slice(from, m.index + 1))) continue;
      if (/^\p{Ll}/u.test(text.slice(end))) continue; // klein weiter: „… und so weiter“, kein neuer Satz
    }
    parts.push(text.slice(from, end)); from = end;
  }
  if (from < text.length) parts.push(text.slice(from));
  return parts;
}

/** @returns {{ text: string, removed: number, kept: number }} kept: Sätze, die stehen blieben, weil sonst nichts übrig wäre */
export function withoutTopic(text) {
  if (!mentionsTopic(text)) return { text, removed: 0, kept: 0 };
  const sentences = splitSentences(text);
  const rest = sentences.filter((s) => !mentionsTopic(s));
  const found = sentences.length - rest.length;
  const joined = rest.join('').trim();
  // Eine Frage bleibt eine Frage: „Warum hilft das bei ADHS? Erkläre es kurz.“ hat ohne den ersten Satz keinen Sinn.
  if (!/\p{L}/u.test(joined) || (text.includes('?') && !joined.includes('?'))) return { text, removed: 0, kept: found };
  const isOdd = joined.split('**').length % 2 === 0; // eine Hervorhebung ging über den Satz hinaus
  return { text: isOdd ? joined.replaceAll('**', '') : joined, removed: found, kept: 0 };
}

/**
 * Alle Texte einer KI-Antwort prüfen. Verändert die Eingabe nicht; ohne Fund kommt dasselbe Objekt zurück.
 * @param {unknown} data
 * @param {Array<unknown>|null} material  womit verglichen wird: Titel, Inhalt, bei Bewertungen auch die Worte des Nutzers. null: nicht prüfen
 * @returns {{ data: unknown, log: object|null }} log: nur Zahlen, für die [AI]-Zeile
 */
export function keepToMaterial(data, material) {
  if (!material || material.some(mentionsTopic)) return { data, log: null };
  let removed = 0; let kept = 0;
  const walk = (v) => {
    if (typeof v === 'string') { const r = withoutTopic(v); removed += r.removed; kept += r.kept; return r.text; }
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    return v;
  };
  const checked = walk(data);
  return removed + kept === 0 ? { data, log: null } : { data: checked, log: { off_material_removed: removed, off_material_kept: kept } };
}
