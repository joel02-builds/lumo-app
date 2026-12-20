/**
 * Nutzertext für /api/generate-flashcards, an einer Stelle: Route und Messskript (scripts/) schicken dasselbe.
 *
 * existingCards: Begriff und Art der offenen Karteikarten dieses Blocks. Ohne die Liste (ältere App-Version,
 * erster Abschluss) ist der Text genau wie früher. Plan: docs/PLAN-KARTEN-IDENTITAET.md, Schritt 2.
 */
const oneLine = (s) => s.replace(/\s+/g, ' ').trim();

export function flashcardUserContent({ blockTitle, uncertainConcepts, blockContent, existingCards }) {
  const gaps = (uncertainConcepts || []).map((c, i) => `${i + 1}. ${c}`).join('\n');
  const known = (existingCards || [])
    .filter((c) => typeof c?.concept === 'string' && oneLine(c.concept) !== '')
    .map((c) => `- ${oneLine(c.concept)} (${c.aspect === 'anwenden' ? 'anwenden' : 'verstehen'})`);
  const list = known.length ? `\nVorhandene Karteikarten dieses Blocks (Begriff und Art):\n${known.join('\n')}` : '';
  return `Block: ${blockTitle}\nNoch unsichere Konzepte:\n${gaps}${list}\nKontext: ${blockContent?.slice(0, 1000) || ''}`;
}
