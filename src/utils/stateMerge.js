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
 * Grenze (bewusst): Es gibt keine Löschmarkierungen. Eine Karte, die auf einer Seite gelöscht wurde,
 * kommt zurück, wenn die andere Seite sie noch hat (Entwurf F009 Stufe 2, Szenario 12).
 */
import { cardReps } from './progress.js';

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
// Server nimmt es an. Gelöschtes kann dabei zurückkommen – absichtliches Löschen läuft deshalb nicht
// über den Abgleich (syncController.js, markReplace).

/** Ein Block ist derselbe, wenn Nummer UND Titel passen (Nummern allein beginnen je Analyse bei 1). */
export const blockKey = (b) => `${b?.id}|${b?.title}`;
const list = (v) => (Array.isArray(v) ? v.filter(Boolean) : []);
const containers = (s) => [list(s?.blocks), ...list(s?.projects).map((p) => list(p.blocks))];

export function isEmptyState(s) {
  return !s || (list(s.blocks).length === 0 && list(s.projects).length === 0 && list(s.flashcards).length === 0);
}

/** Liegt in `local` vorne ein Fach, von dem `other` keinen einzigen Block kennt? */
export function isUnknownSubject(local, other) {
  const active = list(local?.blocks);
  if (active.length === 0) return false;
  const known = new Set(containers(other).flat().map(blockKey));
  return active.every((b) => !known.has(blockKey(b)));
}

// Wie oft ist ein Block erledigt, je Fach gezählt (das aktive Fach und sein gespeicherter Stand sind eines)?
function completedCounts(s) {
  const bySubject = new Map();
  const add = (id, blocks) => {
    const keys = bySubject.get(id) || new Set();
    for (const b of list(blocks)) if (b.status === 'completed') keys.add(blockKey(b));
    bySubject.set(id, keys);
  };
  add(s?.activeProjectId || '', s?.blocks);
  for (const p of list(s?.projects)) add(p.id, p.blocks);
  const counts = new Map();
  for (const keys of bySubject.values()) for (const k of keys) counts.set(k, (counts.get(k) || 0) + 1);
  return counts;
}

// Blöcke, bei denen die Karten schon bewertet sind und nur CHECK fehlt (cardsDone), je Fach.
function pausedKeys(s) {
  const keys = new Set();
  const add = (id, blocks) => list(blocks).forEach((b) => { if (b.cardsDone && b.status !== 'completed') keys.add(`${id}|${blockKey(b)}`); });
  add(s?.activeProjectId || '', s?.blocks);
  for (const p of list(s?.projects)) add(p.id, p.blocks);
  return keys;
}

export function keepProgress(winner, loser) {
  if (!winner || !loser) return winner || loser;
  // Ergänzt wird nur, was dem Gewinner wirklich fehlt. Sonst würde ein zweites Fach mit gleichen Blocktiteln
  // (gleiches Material neu angelegt) beim Abgleich „erledigt“, selbst bei zwei gleichen Ständen.
  const mine = completedCounts(winner);
  const theirs = completedCounts(loser);
  const done = new Map();
  for (const blocks of containers(loser)) {
    for (const b of blocks) {
      const k = blockKey(b);
      if (b.status === 'completed' && theirs.get(k) > (mine.get(k) || 0)) done.set(k, b);
    }
  }

  const paused = pausedKeys(loser);
  let changed = false;
  const fill = (blocks, subjectId) => {
    if (!Array.isArray(blocks)) return blocks;
    let touched = false;
    const next = blocks.map((b) => {
      const other = b && b.status !== 'completed' ? done.get(blockKey(b)) : undefined;
      if (!other) {
        // Der Merker kommt mit, sonst beginnt der Block wieder bei Karte 1 und die Karten werden doppelt bewertet.
        if (!b || b.status === 'completed' || b.cardsDone || !paused.has(`${subjectId}|${blockKey(b)}`)) return b;
        touched = true;
        return { ...b, cardsDone: true };
      }
      touched = true;
      return other;
    });
    if (touched) changed = true;
    return touched ? next : blocks;
  };

  const blocks = fill(winner.blocks, winner.activeProjectId || '');
  let projects = list(winner.projects).map((p) => {
    const next = fill(p.blocks, p.id);
    return next === p.blocks ? p : { ...p, blocks: next };
  });

  // Was jetzt noch fehlt, kommt als eigenes Fach dazu (Fächer, die nur der andere Stand kennt).
  const known = new Set(containers({ blocks, projects }).flat().map(blockKey));
  const ids = new Set(projects.map((p) => p.id));
  const extra = [];
  const addSubject = (project) => {
    if (!list(project.blocks).some((b) => !known.has(blockKey(b)))) return;
    let id = project.id || 'sync';
    while (ids.has(id)) id = `${id}-sync`;
    ids.add(id);
    list(project.blocks).forEach((b) => known.add(blockKey(b)));
    extra.push({ ...project, id });
  };
  list(loser.projects).forEach(addSubject);
  addSubject({
    id: loser.activeProjectId || null, topic: loser.projectName || '', goalType: loser.goalType || null,
    blocks: loser.blocks, recommendedOrder: loser.recommendedOrder || [], subject: list(loser.blocks)[0]?.subject || null,
    subjectColor: loser.subjectColor || null, examResult: loser.examResult || null,
    examResultAskedAt: loser.examResultAskedAt || null, savedAt: new Date().toISOString(),
  });
  if (extra.length) { projects = [...projects, ...extra]; changed = true; }

  const sessionsTotal = Math.max(winner.sessionsTotal || 0, loser.sessionsTotal || 0);
  if (sessionsTotal !== (winner.sessionsTotal || 0)) changed = true;

  return changed ? { ...winner, blocks, projects, sessionsTotal } : winner;
}
