/**
 * Karten zweier Stände zusammenführen (F009, Variante A)
 * ─────────────────────────────────────────────────────────────────────────────
 * mergeStates (serverSync.js) wählt den Stand mit mehr Fortschritt und ersetzt bisher ALLES durch
 * ihn. Dabei gingen Karten verloren, die nur der andere Stand kannte, und Wiederholungen von Karten,
 * die dort weiter waren (F2-05: Karte y fiel von 4 auf 1 Wiederholung, ihr Fälligkeitsdatum mit).
 *
 * Regel (wie beim Tab-Abgleich, tabSync.resolveSnapshots): Der Gewinner bleibt, wie er ist. Dazu:
 *   • je Karte (gleiche id) gilt die „weitere“ (mehr Wiederholungen, bei Gleichstand späteres
 *     lastReviewed) – als GANZES Kartenobjekt, keine Feld-Mischung; Fälligkeit, FSRS-Werte und Anzeige-
 *     difficulty bleiben so zusammen. Alt-Karten (SM-2, Zahl in difficulty) bleiben unverändert.
 *   • Karten, die nur der Verlierer kennt, werden angehängt (Reihenfolge des Gewinners bleibt).
 * Verändert die Eingaben nicht; gibt dieselbe Liste zurück, wenn sich nichts ändert.
 *
 * Gelöschtes wird vorher auf beiden Seiten entfernt (Löschmarkierungen, deletions.js), sonst käme es hier zurück.
 */
import { cardReps } from './progress.js';
import { applyMarks, joinMarks, restoredLast, withOwnId } from './deletions.js';
import { withKnownId, withNewestNames } from './subjectNames.js';

/** Ist `b` für dieselbe Karte „weiter“ als `a`? */
export function isFurther(a, b) {
  const ra = cardReps(a), rb = cardReps(b);
  if (rb !== ra) return rb > ra;
  const ta = Date.parse(a?.lastReviewed) || 0, tb = Date.parse(b?.lastReviewed) || 0;
  return tb > ta;
}

/** @returns {Array} die zusammengeführte Kartenliste; `winner` selbst, wenn nichts zu ändern ist */
export function mergeCardLists(winner, loser) {
  if (!Array.isArray(loser) || loser.length === 0) return winner;
  const base = Array.isArray(winner) ? winner : [];

  const loserById = new Map();
  for (const c of loser) if (c && c.id != null && !loserById.has(c.id)) loserById.set(c.id, c);

  let changed = false;
  const winnerIds = new Set();
  const merged = base.map((c) => {
    if (c && c.id != null) winnerIds.add(c.id);
    const o = c && c.id != null ? loserById.get(c.id) : undefined;
    if (o && isFurther(c, o)) { changed = true; return o; }
    return c;
  });
  for (const [id, c] of loserById) {
    if (!winnerIds.has(id)) { merged.push(c); changed = true; }
  }
  return changed ? merged : winner;   // Karten ohne id lassen sich nicht zuordnen und werden nicht übernommen
}

/**
 * Bringt `payloadCards` etwas, das `stateCards` fehlt? Eine unbekannte Karte, oder eine bekannte, die weiter ist
 * (bei gleicher Wiederholungszahl zählt das spätere lastReviewed). Reducer: dann nicht verwerfen.
 */
export function hasNewerCards(payloadCards, stateCards) {
  if (!Array.isArray(payloadCards) || payloadCards.length === 0) return false;
  const byId = new Map();
  for (const c of Array.isArray(stateCards) ? stateCards : []) if (c && c.id != null && !byId.has(c.id)) byId.set(c.id, c);
  return payloadCards.some((c) => {
    if (!c || c.id == null) return false;
    const mine = byId.get(c.id);
    return mine === undefined || isFurther(mine, c);
  });
}

// ─── Nichts verlieren: erledigte Blöcke, Fächer und Sitzungszähler ────────────
// Der Gewinner bleibt die Grundlage. Alles, was nur der andere Stand an Fortschritt hat, wird ergänzt
// (nie entfernt). Damit hat das Ergebnis immer mindestens so viel Fortschritt wie beide Seiten, und der
// Server nimmt es an.

/** Ein Block ist derselbe, wenn Nummer UND Titel passen (Nummern allein beginnen je Analyse bei 1). */
export const blockKey = (b) => `${b?.id}|${b?.title}`;
const list = (v) => (Array.isArray(v) ? v.filter(Boolean) : []);
const time = (iso) => Date.parse(iso) || 0;
const isDone = (b) => b?.status === 'completed';

export function isEmptyState(s) {
  return !s || (list(s.blocks).length === 0 && list(s.projects).length === 0 && list(s.flashcards).length === 0);
}

/** Der Arbeitsstand in der Form eines gespeicherten Fachs. */
const workAsProject = (s) => ({
  id: s.activeProjectId || null, topic: s.projectName || '', goalType: s.goalType || null,
  goalDate: s.goalDate || '', sprintMode: Boolean(s.sprintMode), learningStyle: s.learningStyle ?? null,
  blocks: s.blocks, recommendedOrder: s.recommendedOrder || [], subject: list(s.blocks)[0]?.subject || null,
  subjectColor: s.subjectColor || null, examResult: s.examResult || null,
  examResultAskedAt: s.examResultAskedAt || null, savedAt: new Date().toISOString(),
  ...(s.renamedAt && { renamedAt: s.renamedAt }),
});

const workOf = (s) => ({ id: s?.activeProjectId || '', name: s?.projectName || '', blocks: list(s?.blocks), exam: s, toProject: () => workAsProject(s) });
const savedOf = (p) => ({ id: p.id || '', name: p.topic || '', blocks: list(p.blocks), exam: p, toProject: () => p });
/**
 * Alle Fächer eines Stands, zuerst der Arbeitsstand. Er und seine gespeicherte Kopie tragen dieselbe Nummer, und die Kopie ist nie die
 * neuere. Ist ein Block in beiden erledigt, gilt deshalb das Ergebnis aus dem Arbeitsstand: In Daten älterer App-Versionen kann es das
 * frühere Datum tragen (falsche Geräteuhr), dann käme beim Abgleich das alte Ergebnis zurück.
 */
function subjectsOf(s) {
  const work = workOf(s);
  const done = new Map(work.id ? work.blocks.filter(isDone).map((b) => [blockKey(b), b]) : []);
  const saved = list(s?.projects).map(savedOf).map((p) => (p.id === work.id && done.size > 0 ? { ...p, blocks: p.blocks.map((b) => (isDone(b) && done.get(blockKey(b))) || b) } : p));
  return [work, ...saved].filter((subject) => subject.blocks.length > 0);
}

/**
 * Welche Fächer der anderen Seite (`others`) sind dasselbe wie `subject` von dieser Seite (`own`)? Gleiche Nummer und
 * mindestens ein gleicher Block. Zwei Fächer aus gleichem Material haben gleiche Blöcke, aber verschiedene Nummern: Sie
 * bleiben getrennt, sonst wäre im zweiten erledigt, was nur im ersten gelernt wurde.
 * Alte Stände kennen die Nummer teils noch nicht. Dann genügen die Blöcke, außer das andere Fach hat sein Gegenstück schon
 * (gleiche Nummer) oder ein ähnlicheres.
 */
const same = (a, b) => String(a).replace(/(-sync)+$/, '') === String(b).replace(/(-sync)+$/, ''); // „-sync“ hängt keepProgress an
function twinsOf(subject, own, others) {
  const alike = others.filter((o) => likeness(subject, o) > 0);
  const knows = (side, id) => Boolean(id) && side.some((s) => same(s.id, id));
  if (knows(others, subject.id)) return alike.filter((o) => same(o.id, subject.id));
  const free = alike.filter((o) => (!o.id || !subject.id) && !knows(own, o.id));
  const rivals = own.filter((s) => !same(s.id, subject.id) && !knows(others, s.id));
  return free.filter((o) => !rivals.some((s) => likeness(s, o) > likeness(subject, o)) && !free.some((x) => likeness(subject, x) > likeness(subject, o)));
}
/** Wie ähnlich sind zwei Fächer? 0 ohne gemeinsamen Block, sonst zählt zuerst der Name, dann was in beiden erledigt ist. */
function likeness(a, b) {
  const done = new Map(b.blocks.map((x) => [blockKey(x), isDone(x)]));
  const common = a.blocks.filter((x) => done.has(blockKey(x)));
  if (!common.length) return 0;
  return (a.name === b.name ? 1e6 : 0) + common.filter((x) => isDone(x) && done.get(blockKey(x))).length * 1e3 + common.length + (!a.id && !b.id ? 0.5 : 0);
}

/** Liegt in `local` vorne ein Fach, das `other` nicht kennt? */
export function isUnknownSubject(local, other) {
  const work = workOf(local);
  return work.blocks.length > 0 && twinsOf(work, subjectsOf(local), subjectsOf(other)).length === 0;
}

/** Derselbe Block auf zwei Seiten: Welcher Eintrag gilt? `keep` entscheidet, wenn beide erledigt sind und das jüngere Ergebnis feststeht (mergeStates). */
function furtherBlock(mine, other, keep) {
  if (isDone(other)) {
    if (!isDone(mine)) return other;
    const sure = keep?.(mine, other);
    if (sure) return sure;
    // Beide erledigt: das jüngere Ergebnis. Ohne Zeitangabe (alte Stände) das bessere, wie bisher.
    const a = time(mine.completedAt), b = time(other.completedAt);
    return b > a || (b === a && other.confidence === 'sicher' && mine.confidence !== 'sicher') ? other : mine;
  }
  // Karten schon bewertet, nur CHECK fehlt: Der Merker kommt mit, sonst beginnt der Block wieder bei Karte 1 und die
  // Karten werden doppelt bewertet. Ein erledigter Block bekommt ihn nie.
  return !isDone(mine) && other.cardsDone && !mine.cardsDone ? { ...mine, cardsDone: true } : mine;
}

export function keepProgress(winner, loser, { keep = null } = {}) {
  if (!winner || !loser) return winner || loser;
  const ours = subjectsOf(winner);
  const theirs = subjectsOf(loser);
  let changed = false;

  // Ergänzt wird nur innerhalb desselben Fachs.
  const fill = (holder, subject, own = ours, others = theirs) => {
    const twins = twinsOf(subject, own, others);
    if (!twins.length) return holder;
    const known = twins.flatMap((s) => s.blocks);
    const blocks = holder.blocks.map((b) => b && known.filter((o) => blockKey(o) === blockKey(b)).reduce((mine, o) => furtherBlock(mine, o, keep), b));
    const next = blocks.some((b, i) => b !== holder.blocks[i]) ? { ...holder, blocks } : holder;
    // Prüfungsergebnis: das später eingetragene
    const exam = twins.map((s) => s.exam).reduce((a, b) => (time(b.examResultAskedAt) > time(a.examResultAskedAt) ? b : a), holder);
    const done = exam === holder ? next : { ...next, examResult: exam.examResult ?? null, examResultAskedAt: exam.examResultAskedAt };
    if (done !== holder) changed = true;
    return done;
  };

  let result = Array.isArray(winner.blocks) ? fill(winner, workOf(winner)) : winner;
  let projects = list(winner.projects).map((p) => (Array.isArray(p.blocks) ? fill(p, savedOf(p)) : p));

  // Was jetzt noch fehlt, kommt als eigenes Fach dazu: Fächer, die nur der andere Stand kennt, und erledigte Blöcke, die
  // im selben Fach keinen Platz haben (z. B. nach einer neuen Analyse).
  const have = subjectsOf({ ...result, projects });
  const ids = new Set(projects.map((p) => p.id));
  const isDeleted = (id) => winner.deletions?.subjects?.[id] > 0; // unter dieser Nummer verschwände es gleich wieder
  const extra = [];
  for (const subject of theirs) {
    const twins = twinsOf(subject, theirs, have);
    const isKept = (b) => twins.some((s) => s.blocks.some((x) => isDone(x) && blockKey(x) === blockKey(b)));
    if (twins.length && subject.blocks.every((b) => !isDone(b) || isKept(b))) continue;
    let id = subject.id || 'sync';
    while (ids.has(id) || isDeleted(id)) id = `${id}-sync`;
    ids.add(id);
    extra.push(fill({ ...subject.toProject(), id }, subject, theirs, have));
    have.push({ ...subject, id });
  }
  if (extra.length) {
    // Reihenfolge wie im anderen Stand (der Arbeitsstand steht dort an der Stelle seiner gespeicherten Kopie)
    const order = list(loser.projects).map((p) => p.id);
    const place = (p) => { const i = order.indexOf(p.id); return i < 0 ? order.length : i; };
    projects = [...projects, ...extra.sort((a, b) => place(a) - place(b))];
    changed = true;
  }

  const sessionsTotal = Math.max(winner.sessionsTotal || 0, loser.sessionsTotal || 0);
  if (sessionsTotal !== (winner.sessionsTotal || 0)) changed = true;

  return changed ? { ...result, projects, sessionsTotal } : winner;
}

// ─── Zwei Stände abgleichen ───────────────────────────────────────────────────

/**
 * Was wirklich gelernt ist: erledigte Blöcke (je Fach einmal), Sitzungen, Wiederholungen. Bewusst ohne „sicher“ und ohne
 * blocksAnalyzedTotal: Ein wiederholter Block darf schlechter ausfallen, und den Zähler führt der Server. Beides ließ
 * vorher einen älteren Server-Stand gewinnen, und mit ihm sprangen Prüfungsdatum und Ergebnisse zurück.
 */
function learned(state) {
  const done = new Map(); // Arbeitsstand und gespeicherte Kopie sind ein Fach: die weitere zählt
  for (const s of subjectsOf(state)) done.set(s.id || s, Math.max(done.get(s.id) ?? 0, s.blocks.filter(isDone).length));
  const blocks = [...done.values()].reduce((sum, n) => sum + n, 0);
  return blocks * 10 + (state.sessionsTotal || 0) * 2 + list(state.flashcards).reduce((sum, c) => sum + cardReps(c), 0);
}

/**
 * Führt den Stand des Geräts mit dem des Servers zusammen (oder localStorage mit IndexedDB, storage.js).
 * Grundlage ist der Stand des Geräts, außer der andere ist wirklich weiter. Warum kein Zeitstempel für den ganzen Stand?
 * Uhren gehen falsch, Gelerntes nicht. Liegt auf dem Server nur ein eigener älterer Stand, wird gar nicht erst
 * abgeglichen (syncController.js).
 *
 * Auch ein eingespieltes Backup wird hier zusammengeführt. Mit Einwilligung kommt es gar nicht her (markReplace). Ohne sie hat
 * der Nutzer den Stand auf dem Server nie gesehen: Ersetzte das Backup ihn, wäre neuerer Fortschritt weg, und der Server lehnt
 * das zu Recht ab (progressGuard.js), bei jeder Sicherung wieder.
 *
 * `isFirst`: Der Stand auf dem Server stammt noch von der App-Version ohne Nummern (syncController.js). Sie sicherte immer erst
 * hier und 2 s später dort, neuer ist er also nicht. Ist ein Block in beiden erledigt, bleibt dann das Ergebnis vom Gerät: Das Datum
 * kann von einer falschen Geräteuhr kommen, und das alte Ergebnis wäre wieder da. Ist dort mehr gelernt, fehlt hier etwas, oder eine Karte
 * wurde ohne Netz gelöscht: Dann entscheidet doch das Datum.
 * `isHereNewer(block)`: Dieses Ergebnis aus `localState` ist sicher das jüngere (localStorage gegen IndexedDB, storage.js; seit der Antwort
 * des Servers entstanden, syncController.js). Dann bleibt es, auch wenn die andere Seite die Grundlage ist, zum Beispiel weil hier inzwischen
 * eine Karte gelöscht wurde. Es bekommt das spätere Datum: Der nächste Abgleich weiß nicht mehr, dass die Uhr falsch ging.
 */
const dated = (block, old) => (time(block.completedAt) >= time(old.completedAt) ? block : { ...block, completedAt: new Date(Math.min(8.64e15, time(old.completedAt) + 1)).toISOString() });
export function mergeStates(localState, serverState, options) {
  if (!serverState) return localState;
  if (!localState) return serverState;
  const [mine, theirs] = [withOwnId(localState), withOwnId(serverState)];
  const [here, there] = [withKnownId(mine, theirs), withKnownId(theirs, mine)];
  const merged = mergeBoth(here, there, options);
  return withNewestNames(withNewestNames(merged, here), there); // umbenannt: Am Fortschritt ist das nicht zu sehen
}
function mergeBoth(localState, serverState, { isFirst = false, isHereNewer = () => false } = {}) {
  // Gelöschtes zuerst auf beiden Seiten entfernen, sonst brächte es die andere Seite zurück.
  const mine = restoredLast(localState, serverState);
  const marks = joinMarks(mine, serverState);
  const local = applyMarks(mine, marks);
  const server = applyMarks(serverState, marks);

  // Leerer oder frischer lokaler Stand: nie gegen einen vorhandenen Server-Stand gewinnen. Liegt hier ein Fach vorne, das
  // der Server noch gar nicht kennt (gerade angelegt), bleibt es vorne und das vom Server kommt dazu.
  const isLocalEmpty = isEmptyState(local) && !isEmptyState(server);
  if (isLocalEmpty || (learned(server) > learned(local) && !isUnknownSubject(local, server))) {
    console.log(isLocalEmpty ? '[Sync] Lokaler Stand ist leer — Server gewinnt' : '[Sync] Server-State hat mehr Fortschritt — Server gewinnt');
    const cards = mergeCardLists(server.flashcards, local.flashcards);
    return keepProgress(cards === server.flashcards ? server : { ...server, flashcards: cards }, local, { keep: (mine, other) => (isHereNewer(other) ? dated(other, mine) : null) });
  }

  if (learned(local) > learned(server)) console.log('[Sync] Lokaler State hat mehr Fortschritt — Lokal gewinnt');
  const cards = mergeCardLists(local.flashcards, server.flashcards);
  return keepProgress({
    ...local,
    ...(cards === local.flashcards ? {} : { flashcards: cards }),
    ...((server.blocksAnalyzedTotal || 0) > (local.blocksAnalyzedTotal || 0) ? { blocksAnalyzedTotal: server.blocksAnalyzedTotal } : {}),
    streak: mergeStreak(local.streak, server.streak),
  }, server, { keep: (mine, other) => (isHereNewer(mine) ? dated(mine, other) : isFirst ? mine : null) });
}

function mergeStreak(localStreak, serverStreak) {
  if (!localStreak && !serverStreak) return undefined;
  if (!localStreak) return serverStreak;
  if (!serverStreak) return localStreak;
  // Höherer Streak gewinnt
  return (localStreak.days || 0) >= (serverStreak.days || 0) ? localStreak : serverStreak;
}
