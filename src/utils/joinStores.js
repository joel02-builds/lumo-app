/**
 * Die beiden Gerätespeicher zusammenführen
 * ─────────────────────────────────────────────────────────────────────────────
 * localStorage und IndexedDB enthalten nur dann Verschiedenes, wenn beide nacheinander ausfielen: Erst war localStorage voll,
 * das Neueste kam nur in IndexedDB an. Danach war IndexedDB beim Start nicht lesbar, und die App lernte mit dem älteren Stand
 * weiter. mergeStates nimmt je Karteikarte die weitere der beiden. Wurde dieselbe Karte in beiden Hälften bewertet, fehlte
 * danach eine der Bewertungen. Antwortet IndexedDB nur langsam, ist ihr Stand der neuere (`isNewer`): Er bleibt, wie er ist, und
 * es kommen nur die Bewertungen dazu, die hier vor ihrer Antwort gefallen sind.
 *
 * Deshalb führt eine Seite ohne IndexedDB Buch über ihre Bewertungen (storage.js, `book`). Hier werden sie auf der Karte aus
 * IndexedDB nachgerechnet, mit der Uhrzeit des Tipps, als hätte dieselbe Seite einfach weitergelernt. Doppelt zählt nichts:
 *   • Offene Kartenrunden rechnet jede Seite zuerst auf ihren eigenen Karten ab. Derselbe Tipp kann in beiden Hälften stecken und
 *     zweimal im Buch stehen (ein zweiter Tab holte die Runde nach, dann ging sie im ersten weiter). Er zählt einmal, erkannt an
 *     Runde und Karte. Was IndexedDB schon hat, steht in `counted`, auch wiederholte Karteikarten.
 *   • Steht an der Karte dort schon der Zeitpunkt einer Bewertung aus dem Buch, sind auch alle davor enthalten.
 */
import { mergeStates } from './stateMerge.js';
import { isRestoredAfter } from './deletions.js';
import { cardReps } from './progress.js';
import { applyRounds, cleanRounds, isOwnRound, review } from './ratingJournal.js';

/** Runden früherer Seiten abrechnen, wie beim Start (APPLY_LEFT_ROUNDS). Die eigene läuft noch, sie bleibt im Reducer. */
function settle(saved, now) {
  const rounds = cleanRounds(saved.pendingRounds).filter((r) => !isOwnRound(r));
  return applyRounds({ ...saved, flashcards: Array.isArray(saved.flashcards) ? saved.flashcards : [], pendingRounds: rounds, ratingLog: [] }, rounds, { now, left: true });
}

/**
 * Kennung einer Bewertung. Aus einer Kartenrunde zählt je Runde und Karte eine, die letzte. Eine wiederholte Karteikarte erkennt man
 * am Zeitpunkt: Zwei Tipps auf dieselbe Karte in derselben Millisekunde gibt es nicht.
 */
const tapOf = (r) => (r.round ? `${r.round} ${r.card}` : `${r.at} ${r.card}`);
export const tapsOf = (ratings) => ratings.map(tapOf);

/**
 * Die Fächer samt Karten, die `state` kennt und `before` noch nicht. Ohne Vergleich mit dem anderen Speicher: Was dort fehlt, kann auch
 * gelöscht sein. Ein altes Fach, das seine Nummer gerade erst bekommen hat, ist kein neues.
 * @returns {object|null} ein Stand nur mit ihnen
 */
export function addedSince(before, state) {
  const list = (v) => (Array.isArray(v) ? v.filter(Boolean) : []);
  const old = new Set([before.activeProjectId, ...list(before.projects).map((p) => p.id)]);
  const isNew = (id) => Boolean(id) && !old.has(id);
  const isOpen = isNew(state.activeProjectId) && list(state.blocks).length > 0 && (Boolean(before.activeProjectId) || list(before.blocks).length === 0);
  const projects = list(state.projects).filter((p) => isNew(p.id));
  if (!isOpen && projects.length === 0) return null;
  return { ...(isOpen ? state : {}), projects, flashcards: list(state.flashcards).filter((c) => isNew(c.projectId)), sessionsTotal: 0, blocksAnalyzedTotal: 0 };
}

/**
 * @param local    Stand aus localStorage bzw. dieser Seite
 * @param stored   Stand aus IndexedDB
 * @param book     Bewertungen, die in `local` stecken: [{ card, q, at, round? }]
 * @param counted  Bewertungen, die in `stored` schon verrechnet sind (tapsOf)
 * @param isNewer  `stored` ist nachweislich der neuere Stand, und seither lief keine Seite ohne ihn
 * @param added    dann: Fächer, die erst auf dieser Seite entstanden sind (addedSince)
 * @param isHereNewer  (block) => ist dieses Ergebnis aus `local` sicher jünger als das in `stored`? (mergeStates)
 * @returns {{ data: object, counted: string[] }}  der gemeinsame Stand und die Bewertungen, die darin verrechnet sind
 */
export function joinStores(local, stored, { book, counted, isNewer = false, added = null, isHereNewer, now: clock = Date.now() }) {
  // Außer hier wurde inzwischen ein Backup eingespielt: Es ersetzt den Stand auf dem Gerät ganz.
  if (isRestoredAfter(local, stored)) return { data: local, counted: [] };
  // Liegt ein Tipp in der Zukunft (Uhr zurückgestellt), bekommt er die Uhrzeit von jetzt. Fiel gerade in dieser Millisekunde ein
  // Tipp der laufenden Runde, gälte der danach als schon gezählt: Dann eben eine Millisekunde früher.
  const running = new Set(cleanRounds(local.pendingRounds).flatMap((r) => Object.values(r.ratings).map(({ at }) => at)));
  let now = clock; while (running.has(now)) now -= 1;
  const [mine, theirs] = [local, stored].map((s) => settle(s, now));
  const known = new Set([...counted, ...tapsOf(theirs.ratingLog)]);
  const all = [...book, ...mine.ratingLog];
  const last = new Map(all.map((r, i) => [tapOf(r), i]));
  const missing = all.filter((r, i) => last.get(tapOf(r)) === i && !known.has(tapOf(r)));

  const { ratingLog, pendingRounds, ...merged } = !isNewer ? mergeStates(mine, theirs, { isHereNewer }) : added ? mergeStates(theirs, added) : theirs;
  const there = new Map(theirs.flashcards.map((c) => [c?.id, c]));
  // Zeitpunkte nur, wie sie dort stehen. Wurde die Uhr zurückgestellt, bekommen offene Runden beider Hälften gerade dieselbe Uhrzeit.
  const asStored = new Map((Array.isArray(stored.flashcards) ? stored.flashcards : []).map((c) => [c?.id, c]));
  const flashcards = merged.flashcards.map((card) => {
    const start = there.get(card?.id);
    const own = start ? missing.filter((r) => r.card === card.id) : [];
    const seen = [asStored.get(card?.id)?.lastReview, asStored.get(card?.id)?.lastReviewed].map((iso) => Date.parse(iso));
    const rest = own.slice(own.map((r) => seen.includes(r.at)).lastIndexOf(true) + 1);
    const both = rest.reduce((c, r) => ({ ...c, ...review(c, r.q, new Date(Math.min(now, r.at))) }), start);
    return cardReps(both) > cardReps(card) ? both : card;
  });
  return { data: { ...merged, flashcards }, counted: [...known, ...tapsOf(all)] };
}
