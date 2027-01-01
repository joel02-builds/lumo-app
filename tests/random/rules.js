/**
 * Was immer gelten muss: Vergleich zwischen Merkbuch (steps.js) und gespeichertem Stand. Jede Regel hat einen festen
 * Namen; cases.js nennt die Regeln, die beim jeweiligen Stand der App noch verletzt werden dürfen.
 */
import { CONSENT } from './browser.js';
import { MARK, NEW_NAME, numberOf, repsOf, TAKE_OVER } from './steps.js';
import { questionOf } from './server.js';

/** Felder, die absichtlich nur auf einer Seite stehen: Zähler, Serie und Nummer der Sicherung gehören dem Server, offene Bewertungen dem Gerät. */
const ONE_SIDED = ['blocksAnalyzedTotal', 'streak', 'pendingRounds', '_seq', '_migratedAt', '_sync', '_newerThanLs', '_counted', '_doneSeen'];
const sorted = (v) => (Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v);
const comparable = (p) => sorted(Object.fromEntries(Object.entries(p ?? {}).filter(([k, v]) => !ONE_SIDED.includes(k) && v != null && v !== ''))); // leer ist leer
/** Namen der Felder, in denen sich zwei Stände unterscheiden ('' = gleich). */
const differing = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k])).join(', ');
const list = (v) => (Array.isArray(v) ? v.filter(Boolean) : []);
/** Ohne Blöcke sind Name und Ziel nur Eingaben eines Formulars, noch kein Fach. Lädt man neu, bevor sie gesichert sind, zieht erst die nächste Sicherung nach. */
const FORM_FIELDS = ['projectName', 'materialName', 'goalType', 'goalDate', 'sprintMode'];
const withoutForm = (p) => Object.fromEntries(Object.entries(p).filter(([k]) => !FORM_FIELDS.includes(k)));

/** Alle Regeln. Zu jeder gehört ein eingebauter Fehler in cases.js (FAULTS), bei dem sie anschlagen muss. */
export const RULES = [
  'absturz', 'ausgesperrt', 'stumm', 'schleife', 'zwei-schreiber', 'ohne-einwilligung', 'geraet-uneins', 'server-ungleich', 'server-nach-loeschen',
  'fach-weg', 'fach-zurueck', 'name', 'termin', 'ergebnis', 'zaehler', 'reihenfolge',
  'block-fremd', 'block-offen', 'block-veraendert', 'fortschritt-fremd', 'naechster-block',
  'karte-weg', 'karte-zurueck', 'karte-des-fachs-zurueck', 'karte-doppelt', 'karte-falsches-fach', 'karte-veraendert',
  'bewertung-verloren', 'bewertung-doppelt', 'notiz-verloren', 'notiz-fremd', 'lernkarte', 'material', 'analyse',
];

/** Alles am Block, was nur der Nutzer ändern darf. */
const progressOf = ({ status, confidence, goodPoints, uncertainPoints, selfRating, completedAt, cardsDone }) => JSON.stringify([status, confidence, goodPoints, uncertainPoints, selfRating, completedAt, cardsDone]);
/** Nur das Ergebnis. „Karten durch, Abschlussfrage offen“ (cardsDone) gehört nicht dazu: Das setzt jede neue Kartenrunde wieder. */
const resultOf = ({ cardsDone, ...b }) => progressOf(b);
/** Dasselbe Ergebnis mit späterem Datum: So hebt die App beim Zusammenführen das jüngere hervor, wenn die Uhr nachging (stateMerge.js, dated). */
const isLaterDated = (before, now) => { if (!before) return false; const [a, b] = [before, now].map((x) => JSON.parse(x)); return Boolean(a[5]) && b[5] > a[5] && a.every((v, i) => i === 5 || JSON.stringify(v) === JSON.stringify(b[i])); };
const RANK = { 'not-started': 0, 'in-progress': 1, completed: 2 };
/** Ging es am Block nur voran? Was ein Tipp anstößt (Karten fertig, Block bewertet), kann etwas später ankommen. */
const forward = (before, now) => {
  const [[was, , , , , wasAt], [is, , , , , isAt, done]] = [JSON.parse(before), JSON.parse(now)];
  return isAt && (!wasAt || isAt > wasAt) ? is === 'completed' : isAt === wasAt && (RANK[is] > RANK[was] || (is === was && Boolean(done)));
};
const LATE_MS = 60_000;
export const SAVE_MS = 9_000; // spätestens dann ist gespeichert oder steht fest, dass es nicht geht: IndexedDB beim Lesen und beim Schreiben je 4 s
const NO_STORE = /Lumo kann gerade nichts auf diesem Gerät speichern/; // StorageBlockedNotice.jsx, einmal je Seitenaufruf
const MAX_WRITES_PER_STEP = 400; // mehr als das schafft kein Mensch: Dann schreibt die App im Kreis

/** Die Fächer eines Stands nach ihrer Nummer im Namen; das offene gilt vor seiner Kopie in der Liste. */
function subjectsIn(p) {
  const found = {};
  for (const x of list(p.projects)) { const k = numberOf(x.topic); if (k) found[k] = { ...x, blocks: list(x.blocks) }; }
  const front = numberOf(p.projectName);
  if (front && list(p.blocks).length) found[front] = { ...p, id: p.activeProjectId, blocks: list(p.blocks) };
  return found;
}

export function check(u, { final = false } = {}) {
  const { world, server, book } = u; const { seen } = book; const out = world.problems.splice(0);
  const add = (rule, detail) => out.push({ rule, detail });
  for (const tab of world.tabs) if (!tab.page.dead && /Etwas ist schiefgelaufen/.test(tab.page.document.body.textContent)) add('absturz', 'Die App zeigt „Etwas ist schiefgelaufen.“');
  // Nur ein aktiver Tab: Wer abgelöst wurde, sagt es und bietet den Rückweg an. Sonst lernt jemand, und nichts wird gesichert.
  const { page, app, screen } = u.front;
  if (world.owner && !page.dead && !app && screen.has(TAKE_OVER) === (world.owner === page)) add('stumm', world.owner === page ? 'Hinweis, obwohl dieser Tab aktiv ist' : 'Dieser Tab sichert nichts mehr und sagt es nicht');
  if (world.writes > (final ? 20 : MAX_WRITES_PER_STEP)) add('schleife', `${world.writes} Schreibvorgänge`);
  if (final && world.requests.filter((r) => r.path.startsWith('/api/state')).length > 6) add('schleife', 'Abgleich mit dem Server hört nicht auf');
  // Der neueste Stand steht nirgends, weil beide Speicher ausgefallen sind: Dann muss die App es sagen.
  if (NO_STORE.test(page.document.body.textContent)) page.told = true;
  if (page.unsaved && !page.dead && world.owner === page && world.now - page.unsaved.since > SAVE_MS && !page.told) add('stumm', 'Der neueste Stand steht nirgends, und die App sagt es nicht');
  // Dateien und Text liegen nur im Arbeitsspeicher. Was hinausgeht und was im Formular steht, prüft der Schritt „material“.
  for (const [where, map] of [['localStorage', world.store], ['IndexedDB', world.idb], ['sessionStorage', u.front.session]]) for (const [key, value] of map) if (String(value).includes(MARK)) add('material', `${where} ${key} enthält Material`);
  // Bei gesperrtem Speicher kann nichts bleiben: Dann zählt nur, dass die App bedienbar ist.
  // War localStorage voll, kommt der neueste Stand erst verzögert in IndexedDB an; geprüft wird dann am Ende.
  if (world.locked) return out;
  if ((world.localFailed || page.unsaved) && !final) {
    for (const key of Object.keys(u.touched)) delete seen.blocks[key];
    // Neue Ergebnisse merkt er sich trotzdem, so wie die Seite sie sichern wollte. Zeigt sie nur eine ältere Hälfte, ist keines davon neu.
    for (const [k, sub] of Object.entries(subjectsIn(JSON.parse(page.mine ?? '{}')))) for (const b of sub.blocks) {
      const key = `${k}|${b.title}`; const had = u.results[key] ??= [];
      if (b.status === 'completed' && !had.includes(resultOf(b))) { had.push(resultOf(b)); u.blind.add(key); }
    }
    return out;
  }

  const p = world.local() ?? {};
  const found = subjectsIn(p);

  for (const [k, sub] of Object.entries(book.subjects)) {
    const real = found[k];
    if (sub.deleted) { if (real) add('fach-zurueck', `Fach #${k}`); continue; }
    if (!real) { add('fach-weg', `Fach #${k}`); continue; }
    for (const b of real.blocks) {
      const key = `${k}|${b.title}`; const now = progressOf(b); const before = seen.blocks[key]; seen.blocks[key] = now;
      const had = u.results[key] ??= []; const result = resultOf(b); const isNew = had.at(-1) !== result;
      const isBack = isNew && b.status === 'completed' && had.includes(result); // ein früheres Ergebnis kommt nie „noch an“
      const isDated = isNew && !isBack && isLaterDated(had.at(-1), result); if (isNew) had.push(result); if (isDated && world.skewed) continue;
      if (!b.title?.startsWith(`M${sub.m} `)) add('block-fremd', `Fach #${k} enthält „${b.title}“`);
      else if (b.status === 'completed' && !sub.done.includes(b.title)) add('fortschritt-fremd', `Fach #${k}: „${b.title}“ gilt als erledigt`);
      else if (before ? before !== now && (isBack || !(world.now - u.touched[key] < (forward(before, now) ? LATE_MS : 1))) : isBack && u.blind.has(key)) add('block-veraendert', `Fach #${k}: „${b.title}“ ${before ?? had.at(-2)} → ${now}`);
    }
    for (const t of sub.done) if (real.blocks.find((b) => b.title === t)?.status !== 'completed') add('block-offen', `Fach #${k}: „${t}“ war erledigt`);
    const name = real.topic ?? real.projectName;
    if (sub.name ? name !== sub.name : NEW_NAME.test(name)) add('name', `Fach #${k}: „${name}“ statt „${sub.name ?? 'des ersten Namens'}“`);
    if (sub.result && real.examResult !== sub.result) add('ergebnis', `Fach #${k}: „${real.examResult}“ statt „${sub.result}“`);
    if (sub.unknown || real.goalDate === undefined) continue; // Fach aus einer alten App-Version: Dort steht kein Termin
    if ((real.goalDate || '') !== sub.date) add('termin', `Fach #${k}: „${real.goalDate}“ statt „${sub.date}“`);
    if (Boolean(real.sprintMode) !== sub.sprint) add('termin', `Fach #${k}: Sprint-Modus ${real.sprintMode} statt ${sub.sprint}`);
    if (real.goalType !== sub.goal) add('termin', `Fach #${k}: Ziel „${real.goalType}“ statt „${sub.goal}“`);
  }

  // Eben wurden beide Gerätespeicher zusammengeführt (joinStores.js): Steckt derselbe Tipp in beiden, gilt eine der beiden Uhrzeiten. Verschieden
  // sind sie nur, wenn die Uhr nach dem Tipp zurückgestellt wurde. Ob jede Bewertung genau einmal zählt, prüft der Vergleich am Ende.
  const wasUnread = seen.unread; seen.unread = world.store.has('lumo_idb_unread'); const isJoined = wasUnread && !seen.unread && world.skewed;
  const cards = new Map(list(p.flashcards).map((c) => [c.id, c]));
  if (cards.size !== list(p.flashcards).length) add('karte-doppelt', 'Zwei Karten mit derselben Nummer');
  for (const [id, c] of Object.entries(book.cards)) {
    const real = cards.get(id);
    if (c.deleted || book.subjects[c.k]?.deleted) { if (real) add(c.deleted ? 'karte-zurueck' : 'karte-des-fachs-zurueck', c.question); continue; }
    if (!real) { add('karte-weg', c.question); continue; }
    if (c.old ? real.projectId : found[c.k] && real.projectId !== found[c.k].id) add('karte-falsches-fach', `${c.question}: Fach ${real.projectId}, richtig wäre ${c.old ? 'keins' : found[c.k].id}`);
    const reps = repsOf(real); const before = seen.cards[id]; const now = JSON.stringify(real); seen.cards[id] = { reps, json: now };
    if (before && before.reps === reps && before.json !== now) {
      const was = JSON.parse(before.json); // Die Karteikarten-Ansicht stellt alte SM-2-Karten beim Öffnen einmal auf FSRS um: gewollt.
      const fields = differing(was, real); const only = (text, allowed) => text.split(', ').every((f) => !f || allowed.includes(f));
      const isTime = isJoined && only(fields, ['fsrs', 'nextReview', 'lastReview', 'lastReviewed']) && only(differing(was.fsrs ?? {}, real.fsrs ?? {}), ['last_review', 'due']);
      if (!isTime && (was.fsrs || !real._migratedFromSM2)) add('karte-veraendert', `${c.question}: ${fields}`);
    }
    if (final && reps < c.reps) add('bewertung-verloren', `${c.question}: ${reps} statt ${c.reps}`);
    if (final && reps > c.reps + c.maybe) add('bewertung-doppelt', `${c.question}: ${reps} statt ${c.reps}`);
  }

  // Reihenfolge: Was vorher und jetzt da ist, steht in derselben Folge.
  for (const [name, now] of [['Fächer', list(p.projects).map((x) => x.id)], ['Karten', [...cards.keys()]], ...Object.entries(found).map(([k, f]) => [`Blöcke in Fach #${k}`, f.blocks.map((b) => b.title)])]) {
    const before = (seen.order[name] ?? []).filter((x) => now.includes(x)); seen.order[name] = now;
    if (before.join('|') !== now.filter((x) => before.includes(x)).join('|')) add('reihenfolge', name);
  }
  if ((p.sessionsTotal || 0) < seen.sessions) add('zaehler', `Sitzungen: ${p.sessionsTotal} statt ${seen.sessions}`);
  seen.sessions = p.sessionsTotal || 0;
  if (!final) return out;
  if (world.store.has('lumo_analysis')) add('analyse', 'Der Merker einer Analyse bleibt für immer liegen');

  // Lernkarten: Belegstellen bleiben auf dem Server, und ohne gültige steht die Ersatzfrage da (server/cardSources.js).
  // Und sie gehören zu dem Block, für den sie bestellt wurden: Eine späte Antwort darf nie in einem anderen landen.
  for (const b of [p, ...list(p.projects)].flatMap((x) => list(x.blocks))) for (const c of list(b.cards)) {
    const [, m, n] = /^M(\d+)\.(\d+)[ab]$/.exec(c.concept) ?? [];
    if (m && b.title !== `M${m} Block ${n}`) add('lernkarte', `${c.concept} steht im Block „${b.title}“`);
  }
  for (const c of [p, ...list(p.projects)].flatMap((x) => list(x.blocks)).flatMap((b) => list(b.cards)).filter((x) => x.model_answer)) {
    if ('question_sources' in c || 'why_sources' in c) add('lernkarte', `${c.concept}: Belegstelle gespeichert`);
    if (c.question !== questionOf(c.concept)) add('lernkarte', `${c.concept}: „${c.question}“ statt „${questionOf(c.concept)}“`);
  }

  const stored = [...world.store].filter(([k]) => k.startsWith('lumo_note')).map(([, v]) => v);
  for (const text of [...book.oldNotes, ...Object.entries(book.notes).filter(([key]) => !book.subjects[key.split('|')[0]]?.deleted).map(([, t]) => t)]) {
    if (!stored.some((v) => v.includes(text))) add('notiz-verloren', `„${text}“ steht nirgends mehr`);
  }
  const mine = comparable(p); const idb = differing(comparable(JSON.parse(world.idb.get('lumo_v2') ?? 'null')), mine);
  if (idb) add('geraet-uneins', `IndexedDB und localStorage: ${idb}`);
  const states = server.states();
  if (p.pendingRounds) add('bewertung-verloren', 'Eine Kartenrunde ist noch offen, obwohl keine Seite mehr läuft');
  if (world.store.has('lumo_idb_unread')) add('geraet-uneins', 'Es wird noch Buch geführt, obwohl beide Speicher gelesen sind');
  if (states.some((x) => x && ['pendingRounds', '_newerThanLs', '_counted', '_doneSeen'].some((k) => k in x))) add('server-ungleich', 'Auf dem Server liegt etwas, das nur das Gerät angeht');
  if (world.store.get(CONSENT) === 'accepted') {
    const isForm = states.length === 1 && !list(states[0]?.blocks).length && !list(p.blocks).length; const part = isForm ? withoutForm : (x) => x;
    const other = states.length === 1 ? differing(part(comparable(states[0])), part(mine)) : `${states.length} Stände auf dem Server`;
    if (other) add('server-ungleich', other);
  } else if (u.serverDeleted && states.length > 0) add('server-nach-loeschen', 'Der Server hat nach „Serverdaten löschen“ wieder einen Stand');
  return out;
}
