/**
 * Wie ein Fach heißt, und was beim Umbenennen mit anderen Ständen passiert
 * ─────────────────────────────────────────────────────────────────────────────
 * Ein Fach heißt, wie der Nutzer es nennt. Die Kategorie der KI („medizin“) ist nur geraten und steht höchstens als letzter Ersatz da:
 * Auf der Ergebnisseite stand „Medizin“ über Neuroanatomie (erster Test auf einem Handy, Dezember 2026). Gespeicherte Karten und
 * Kategorien bleiben, wie sie sind. Der Name entsteht erst beim Anzeigen.
 *
 * Umbenennen ändert nur den Namen, nie die Nummer. Dazu merkt sich das Fach die Zeit (`renamedAt`, fehlt bis zum ersten Mal): Beim
 * Zusammenführen zweier Stände gilt der zuletzt vergebene Name. Am Fortschritt ist das nicht zu erkennen, und ein älterer Stand vom
 * Server oder aus einem anderen Tab brächte sonst den alten Namen zurück.
 */
import { legacyId } from './deletions.js';
import { getSubjectColor } from './subjectColors.js';
import { topicAfterAnalysis } from './topic.js';

/** So lang darf ein neuer Name sein. Längere Themen aus dem Formular bleiben, bis man sie ändert. */
export const NAME_MAX_CHARS = 80;
const MAX_TIME = 8.64e15;

/** Eingabe → Name: ein Zeilenumbruch wird ein Leerzeichen, zu Langes fällt weg. '' heißt: Da steht nichts. */
export const cleanName = (text) => [...String(text ?? '').replace(/\s+/g, ' ').trim()].slice(0, NAME_MAX_CHARS).join('').trim();

const timeOf = (x) => (Number.isFinite(x?.renamedAt) && x.renamedAt > 0 ? x.renamedAt : 0);
/** Jetzt, aber immer nach dem letzten Umbenennen: Die Uhr des Geräts kann falsch gehen. */
export const renameTime = (...before) => Math.min(MAX_TIME, Math.max(Date.now(), ...before.map((x) => timeOf(x) + 1)));

const blocksOf = (x) => (Array.isArray(x?.blocks) ? x.blocks.filter(Boolean) : []);
const shareBlock = (a, b) => { const keys = new Set(blocksOf(a).map((x) => `${x.id}|${x.title}`)); return blocksOf(b).some((x) => keys.has(`${x.id}|${x.title}`)); };
const workId = (state) => state?.activeProjectId || legacyId(state);
/** Alle Fächer eines gespeicherten Stands: { id, name, renamedAt, blocks } */
const subjectsIn = (state) => [
  { id: workId(state), name: state?.projectName, renamedAt: state?.renamedAt, blocks: state?.blocks },
  ...(Array.isArray(state?.projects) ? state.projects : []).filter(Boolean).map((p) => ({ id: p.id, name: p.topic, renamedAt: p.renamedAt, blocks: p.blocks })),
].filter((s) => s.id && blocksOf(s).length > 0);

/**
 * Ein Arbeitsstand ohne Nummer (Daten vor Dezember 2026) bekommt sie, wenn der andere Stand das Fach umbenannt hat: Der alte Name führt
 * dann nicht mehr hin, und das Fach stünde doppelt da.
 */
export function withKnownId(state, other) {
  if (!state || state.activeProjectId || blocksOf(state).length === 0) return state;
  const id = legacyId(state);
  return subjectsIn(other).some((s) => s.id === id && timeOf(s) > 0) && !subjectsIn({ projects: state.projects }).some((s) => s.id === id) ? { ...state, activeProjectId: id } : state;
}

/** `state` mit dem jeweils zuletzt vergebenen Namen aus beiden Ständen. Dasselbe Objekt, wenn sich nichts ändert. */
export function withNewestNames(state, other) {
  if (!state || !other) return state;
  const all = [...subjectsIn(state), ...subjectsIn(other)].filter((s) => timeOf(s) > 0);
  if (all.length === 0) return state;
  const newest = (subject) => all.filter((s) => s.id === subject.id && shareBlock(s, subject)).reduce((a, b) => (timeOf(b) > timeOf(a) ? b : a), subject);
  const rename = (holder, id, key) => {
    const best = newest({ id, renamedAt: holder.renamedAt, blocks: holder.blocks });
    return timeOf(best) > timeOf(holder) ? { ...holder, [key]: best.name, renamedAt: best.renamedAt } : holder;
  };
  const id = workId(state);
  let next = id && blocksOf(state).length > 0 ? rename(state, id, 'projectName') : state;
  if (next !== state) next = { ...next, activeProjectId: id }; // ohne Nummer wäre sie ab jetzt eine andere (legacyId)
  const projects = Array.isArray(state.projects) ? state.projects.map((p) => (p?.id ? rename(p, p.id, 'topic') : p)) : state.projects;
  return projects?.some((p, i) => p !== state.projects[i]) ? { ...next, projects } : next;
}

/** Name eines gespeicherten Fachs zum Anzeigen. */
export const nameOfProject = (p) => topicAfterAnalysis(p?.topic, null, '', p?.subject ?? blocksOf(p)[0]?.subject);

/**
 * Alle Fächer zum Anzeigen, das offene zuerst: { id, name, color, blocks }. Den Dateinamen kennt nur der Arbeitsstand, und er gehört zum
 * zuletzt hochgeladenen Material: Er zählt nur, solange es kein zweites Fach gibt.
 */
export function subjectsForDisplay(state) {
  const others = (state.projects || []).filter((p) => p && p.id !== state.activeProjectId);
  const first = blocksOf(state)[0];
  return [
    { id: state.activeProjectId, name: topicAfterAnalysis(state.topic, null, others.length ? '' : state.fileName, first?.subject), color: first?.subject_color || state.subjectColor || getSubjectColor(first?.subject), blocks: blocksOf(state) },
    ...others.map((p) => ({ id: p.id, name: nameOfProject(p), color: p.subjectColor || getSubjectColor(p.subject), blocks: blocksOf(p) })),
  ];
}
