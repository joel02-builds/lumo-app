/**
 * Löschmarkierungen: Bewusst Gelöschtes kommt nicht zurück
 * ─────────────────────────────────────────────────────────────────────────────
 * Beim Abgleich zweier Stände (Gerät und Server, zwei Tabs, localStorage und IndexedDB) sah „hier gelöscht“ genauso
 * aus wie „hier noch nicht bekannt“. Der Abgleich ergänzte das Fehlende, und das Gelöschte war wieder da.
 *
 * Jetzt merkt sich der Stand, was gelöscht wurde:
 *   deletions:  { subjects: { <Fach-Nummer>: <Zeit> }, cards: { <Karten-Nummer>: <Zeit> } }   nur Nummern, keine Inhalte
 *   restoredAt: Zeit des letzten eingespielten Backups. Ältere Markierungen gelten danach nicht mehr, sonst löschten sie
 *               aus dem Backup gleich wieder etwas heraus.
 * Vor jedem Abgleich werden die Markierungen beider Seiten vereinigt und auf BEIDE Seiten angewendet. Ein markiertes Fach
 * nimmt seine Karten mit. Beide Felder fehlen, solange nichts gelöscht wurde: Alte Stände bleiben, wie sie sind.
 *
 * Ohne Importe, damit der Server die Datei mitbenutzen kann (wie cardLimits.js).
 */
/** Mehr merkt sich der Stand nicht; die ältesten Markierungen fallen weg. */
export const MAX_MARKS = { subjects: 200, cards: 1000 };
/** Echte Nummern haben höchstens etwa 50 Zeichen. Ohne Grenze ließe sich der Stand auf dem Server beliebig aufblähen. */
const MAX_ID_LENGTH = 100;
const KINDS = ['subjects', 'cards'];

const isObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const validTime = (t) => (Number.isFinite(t) && t > 0 ? t : 0);
const marked = (marks, kind, id) => marks.deletions?.[kind]?.[id] > 0;

/**
 * Nummer für ein Fach aus Daten vor Dezember 2026, das noch keine hat. Sie wird aus Name und Blöcken berechnet und ist deshalb in
 * jedem Speicher und auf dem Server dieselbe: Nur so trifft die Löschmarkierung das Fach auch dort, wo es noch ohne Nummer liegt.
 * @returns {string|null} null: Es gibt kein Fach
 */
export function legacyId(state) {
  const blocks = Array.isArray(state?.blocks) ? state.blocks.filter(Boolean) : [];
  if (blocks.length === 0) return null;
  let [a, b] = [0xdeadbeef, 0x41c6ce57]; // cyrb53: kein Schutz, nur eine kurze Kennung ohne lesbaren Inhalt
  for (const char of JSON.stringify([state.projectName ?? state.topic ?? '', blocks.map((x) => [x.id, x.title])])) {
    const code = char.codePointAt(0); a = Math.imul(a ^ code, 2654435761); b = Math.imul(b ^ code, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909); b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return `alt-${(4294967296 * (2097151 & b) + (a >>> 0)).toString(36)}`;
}

/**
 * Daten vor Dezember 2026: Die Nummer des offenen Fachs kann noch auf ein anderes zeigen, mit dem es keinen Block gemeinsam hat. Dann gilt
 * die berechnete (legacyId), in jedem Speicher dieselbe. Mit einer neuen Nummer je Gerät käme der alte Name vom Server zurück, und eine
 * Löschmarke träfe das Fach dort nicht.
 */
export function withOwnId(state) {
  const projects = Array.isArray(state?.projects) ? state.projects.filter(Boolean) : [];
  const stored = state?.activeProjectId ? projects.find((p) => p.id === state.activeProjectId) : null;
  const keys = (x) => (Array.isArray(x?.blocks) ? x.blocks.filter(Boolean) : []).map((b) => `${b.id}|${b.title}`);
  const [here, there] = [keys(state), keys(stored)];
  if (!here.length || !there.length || here.some((key) => there.includes(key))) return state;
  const id = legacyId(state);
  return projects.some((p) => p.id === id) ? state : { ...state, activeProjectId: id };
}

/** Ist das Fach im Arbeitsstand gelöscht? Ohne Nummer nur, wenn dort danach nichts mehr erledigt wurde (alte App-Version). */
function isWorkGone(marks, state) {
  const { activeProjectId } = withOwnId(state);
  if (activeProjectId) return marked(marks, 'subjects', activeProjectId);
  const id = legacyId(state);
  return Boolean(id) && marked(marks, 'subjects', id) && !state.blocks.some((b) => Date.parse(b?.completedAt) > marks.deletions.subjects[id]);
}

/**
 * Markierungen mehrerer Stände vereinigen (je Nummer die spätere Zeit). Kaputtes wird übergangen. Die Reihenfolge hängt nur
 * vom Inhalt ab, damit zwei gleiche Stände auch gleich aussehen.
 * @returns {{ deletions: object|null, restoredAt: number }}
 */
export function joinMarks(...states) {
  const restoredAt = Math.max(0, ...states.map((s) => validTime(s?.restoredAt)));
  const deletions = {};
  for (const kind of KINDS) {
    const times = new Map();
    for (const s of states) {
      const marks = s?.deletions?.[kind];
      for (const [id, t] of isObject(marks) ? Object.entries(marks) : []) {
        if (id.length <= MAX_ID_LENGTH && validTime(t) > Math.max(restoredAt, times.get(id) ?? 0)) times.set(id, t);
      }
    }
    const newest = [...times].sort(([a, x], [b, y]) => y - x || (a < b ? -1 : 1)).slice(0, MAX_MARKS[kind]);
    if (newest.length) deletions[kind] = Object.fromEntries(newest);
  }
  return { deletions: Object.keys(deletions).length ? deletions : null, restoredAt };
}

/** Der Arbeitsstand ohne Fach, wie nach dem Löschen des aktiven Fachs (DELETE_PROJECT). */
const EMPTY_WORK = {
  blocks: [], recommendedOrder: [], goalType: null, goalDate: '', sprintMode: false, subjectColor: null, activeProjectId: null, examResult: null, examResultAskedAt: null,
};
const NAMED = { renamedAt: undefined }; // nur, wo es das Feld gibt

/**
 * Stand ohne alles, was die Markierungen als gelöscht nennen. Dasselbe Objekt, wenn sich nichts ändert.
 * @param {object} emptyName  so heißt das leere Thema: im gespeicherten Stand `projectName`, im Reducer `topic`
 */
export function applyMarks(state, marks, emptyName = { projectName: '' }) {
  if (!state) return state;
  const changes = {};
  const drop = (key, isGone) => {
    if (Array.isArray(state[key]) && state[key].some(isGone)) changes[key] = state[key].filter((x) => !isGone(x));
  };
  drop('projects', (p) => marked(marks, 'subjects', p?.id));
  // Alte App-Versionen vergeben Kartennummern wie „1-0“ mehrfach: Eine Karte, die erst nach dem Löschen entstand, ist eine andere.
  const isNewer = (c) => Date.parse(c.createdAt) > marks.deletions.cards[c.id];
  drop('flashcards', (c) => marked(marks, 'subjects', c?.projectId) || (marked(marks, 'cards', c?.id) && !isNewer(c)));
  if (isWorkGone(marks, state)) Object.assign(changes, EMPTY_WORK, state.renamedAt && NAMED, emptyName);
  if (JSON.stringify(state.deletions || null) !== JSON.stringify(marks.deletions)) changes.deletions = marks.deletions || undefined;
  if ((state.restoredAt || 0) !== marks.restoredAt) changes.restoredAt = marks.restoredAt;
  return Object.keys(changes).length ? { ...state, ...changes } : state;
}

/**
 * Etwas als gelöscht merken. Schon markiert: unverändert, damit der Reducer zweimal laufen darf. Die Zeit liegt immer nach
 * dem letzten eingespielten Backup und nie vor der Karte selbst oder dem letzten erledigten Block des Fachs, auch wenn die Uhr
 * inzwischen zurückgestellt wurde. Sonst sähe das Gelöschte wie etwas Jüngeres aus (isNewer, isWorkGone) und käme zurück.
 * @returns {object|null} die neuen `deletions`
 */
export function addMark(state, kind, id) {
  const marks = joinMarks(state);
  if (id == null || id === '') return marks.deletions;
  const list = (v) => (Array.isArray(v) ? v.filter(Boolean) : []);
  const times = kind === 'cards' ? list(state.flashcards).filter((c) => c.id === id).map((c) => c.createdAt)
    : [...list(state.projects).filter((p) => p.id === id), ...(state.activeProjectId === id ? [state] : [])].flatMap((p) => list(p.blocks).map((b) => b.completedAt));
  const born = Math.max(0, ...times.map((time) => validTime(Date.parse(time))));
  if (marked(marks, kind, id) && marks.deletions[kind][id] >= born) return marks.deletions;
  const added = { [kind]: { [id]: Math.max(Date.now(), marks.restoredAt + 1, born) } };
  return joinMarks(marks, { deletions: added }).deletions;
}

/** Hat `state` ein Backup eingespielt, von dem `other` noch nichts weiß? Dann ersetzt es den anderen Stand ganz. */
export const isRestoredAfter = (state, other) => validTime(state?.restoredAt) > validTime(other?.restoredAt);

/** Die späteste Zeit, die in den Markierungen eines Stands vorkommt. */
function newestTime(state) {
  const { deletions, restoredAt } = joinMarks(state);
  return Math.max(restoredAt, ...KINDS.flatMap((kind) => Object.values(deletions?.[kind] ?? {})));
}

/**
 * Ein bewusst eingespieltes Backup. Es gilt als neuer als jede Markierung, die es bis jetzt gibt; Markierungen aus der Datei
 * selbst zählen nicht (was sie nennen, steht ohnehin nicht darin).
 */
export function asRestored(project, previous) {
  return { ...project, deletions: undefined, restoredAt: Math.max(Date.now(), newestTime(previous) + 1) };
}

/**
 * `state` (dieses Gerät) hat ein Backup eingespielt, von dem `other` (der Server) nichts weiß. Dann kam es nach allem, was dort
 * gelöscht wurde, auch wenn die Zeiten etwas anderes sagen: Eine Uhr ging vor oder nach, und beim Einspielen war der Stand
 * auf dem Server nicht bekannt. Alle Zeiten rücken deshalb gemeinsam hinter die von `other`; was erst nach dem Einspielen
 * gelöscht wurde, bleibt danach. Ohne das löschte eine Markierung aus der Zukunft das Backup gleich wieder.
 */
export function restoredLast(state, other) {
  const { deletions, restoredAt } = joinMarks(state);
  const shift = newestTime(other) + 1 - restoredAt;
  if (!restoredAt || restoredAt === validTime(other?.restoredAt) || shift <= 0) return state;
  const later = Object.fromEntries(Object.entries(deletions ?? {}).map(([kind, times]) => [kind, Object.fromEntries(Object.entries(times).map(([id, t]) => [id, t + shift]))]));
  return { ...state, deletions: deletions ? later : undefined, restoredAt: restoredAt + shift };
}

/**
 * Für den Server: Eine alte App-Version ersetzt den Stand bewusst (Backup, Löschen), kennt aber keine Markierungen.
 * Was sie mitschickt, soll es geben – diese Markierungen verfallen, die übrigen bleiben.
 */
export function withoutPresent(marks, state) {
  const idsOf = (list) => (Array.isArray(list) ? list.map((x) => String(x?.id)) : []);
  const present = {
    subjects: new Set([String(state?.activeProjectId || legacyId(state)), ...idsOf(state?.projects)]),
    cards: new Set(idsOf(state?.flashcards)),
  };
  const deletions = {};
  for (const kind of KINDS) {
    deletions[kind] = Object.fromEntries(Object.entries(marks?.deletions?.[kind] ?? {}).filter(([id]) => !present[kind].has(id)));
  }
  return { ...marks, deletions };
}
