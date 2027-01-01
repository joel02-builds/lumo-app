import { FALLBACK_TOPIC, topicAfterAnalysis } from '../utils/topic.js';
import { pickNewCards } from '../utils/cardLimits.js';
import { activeIdForWork, firstProjectId, freshProjectId, lateSubject, wouldReplaceOther } from '../utils/projectGuard.js';
import { cardReps, countProgress, hasSavedValue } from '../utils/progress.js';
import { hasNewerCards, mergeCardLists } from '../utils/stateMerge.js';
import { applyRounds, cleanRounds, isOwnRound, keepOpen, noteRating } from '../utils/ratingJournal.js';
import { addMark, applyMarks, joinMarks } from '../utils/deletions.js';
import { openPoints } from '../utils/openPoints.js';
import { cleanName, renameTime } from '../utils/subjectNames.js';

export const SCREENS = {
  ONBOARDING: 'onboarding',
  ANALYZING: 'analyzing',
  MATERIAL_CONFIRMATION: 'material-confirmation',
  DASHBOARD: 'dashboard',
  SESSION: 'session',
  WELCOME_BACK: 'welcome-back',
  WEAK_SPOTS: 'weak-spots',
  PROJECTS: 'projects',
  EXAM_RESULT: 'exam-result',
  SETTINGS: 'settings',
  FLASHCARDS: 'flashcards',
};

export const initialState = {
  screen: SCREENS.ONBOARDING,
  onboardingStep: 1,
  topic: '',
  materialText: '',
  files: [],       // Dateien des Formulars (utils/material.js), nur im Arbeitsspeicher
  formFilled: false, // Das Formular öffnet mit topic, materialText und files (nach „Zurück“ oder einem Fehler); wird nicht gespeichert
  fileName: '',    // legacy – keep for backwards compat display
  goalType: null,
  goalDate: '',
  sprintMode: false,   // true wenn Prüfung ≤3 Tage entfernt – aktiviert komprimierten Lernmodus
  blocks: [],
  recommendedOrder: [],
  currentBlockId: null,
  flashcardBlockId: null, // Karteikarten nur aus diesem Block (Kachel „Auch fällig“), null = alle; wird nicht gespeichert
  error: null,
  subjectColor: null,
  learningStyle: null,
  subjectHistory: [],
  projects: [],
  activeProjectId: null,
  examResult: null,
  examResultAskedAt: null,
  blocksAnalyzedTotal: 0,
  sessionsTotal: 0,
  flashcards: [], // Alle generierten Karteikarten über alle Blöcke
  pendingRounds: [], // Bewertungen laufender Kartenrunden, noch nicht auf die Karten angewendet (ratingJournal.js)
  ratingLog: [], // Bewertungen dieser Seite, die an den Karten schon zählen; wird nicht gespeichert (ratingJournal.js)
  deletions: null, // Löschmarkierungen für Fächer und Karten (deletions.js)
  formOrigin: null, // Fach und Ansicht, aus denen „Neues Fach“ das Formular geöffnet hat (für „Zurück“); wird nicht gespeichert
  renamedAt: undefined, // wann das offene Fach zuletzt umbenannt wurde; fehlt bis zum ersten Mal (subjectNames.js)
  restoredAt: 0,   // letztes eingespieltes Backup: ältere Markierungen gelten nicht mehr
};

/**
 * Jetzt, aber nie vor dem Ergebnis, das ersetzt wird. Beim Zusammenführen zweier Stände gilt das spätere (stateMerge.js). Ging die
 * Uhr dazwischen einmal falsch, käme sonst das alte Ergebnis zurück.
 */
const nowAfter = (previous) => new Date(Math.min(8.64e15, Math.max(Date.now(), (Date.parse(previous) || 0) + 1))).toISOString();

const isEntry = (x) => Boolean(x) && typeof x === 'object';
const cleanEntries = (v, none) => (v === undefined || (Array.isArray(v) && v.every(isEntry)) ? v : Array.isArray(v) ? v.filter(isEntry) : none);
const cleanOrder = (v, none) => (v === undefined || Array.isArray(v) ? v : none);
/**
 * Gespeicherter Stand mit heilen Listen. Ein einziges `null` darin ließ die App sonst bei jedem Start abstürzen, und niemand
 * kam mehr an seine Daten. Heiles bleibt dasselbe Objekt; was keine Liste ist, gilt als nicht vorhanden (im Fach: leer, auch
 * wenn die Blöcke dort ganz fehlen).
 */
function withCleanLists(saved) {
  const changed = (from, to) => (Object.keys(to).every((key) => to[key] === from[key]) ? from : { ...from, ...to });
  const lists = (x, none) => ({ blocks: cleanEntries(x.blocks, none), recommendedOrder: cleanOrder(x.recommendedOrder, none) });
  const projects = cleanEntries(saved.projects);
  const cleaned = projects?.map((p) => changed(p, lists({ ...p, blocks: p.blocks ?? null }, [])));
  return changed(saved, {
    ...lists(saved), flashcards: cleanEntries(saved.flashcards), subjectHistory: cleanEntries(saved.subjectHistory),
    projects: cleaned?.some((p, i) => p !== projects[i]) ? cleaned : projects,
  });
}

// Lazy-Init für useReducer: baut den Startzustand aus einem evtl. in
// localStorage gefundenen Projekt auf (siehe utils/projectStorage.js).
export function createInitialState(saved) {
  if (!saved) return initialState;
  const savedProject = withCleanLists(saved);
  const hasActiveBlocks = Array.isArray(savedProject.blocks) && savedProject.blocks.length > 0;
  const projects = savedProject.projects || [];
  return {
    ...initialState,
    // Ohne aktive Blöcke (z. B. nach "Neues Projekt" vor Abschluss des
    // Onboardings) landet man bei vorhandenen gespeicherten Projekten direkt
    // in der Übersicht statt in einem leeren "Willkommen zurück" ohne Inhalt.
    screen: hasActiveBlocks ? SCREENS.WELCOME_BACK : projects.length > 0 ? SCREENS.PROJECTS : SCREENS.ONBOARDING,
    topic: savedProject.projectName || '',
    fileName: savedProject.materialName || '',
    goalType: savedProject.goalType || null,
    goalDate: savedProject.goalDate || '',
    sprintMode: savedProject.sprintMode || false,
    blocks: savedProject.blocks || [],
    recommendedOrder: savedProject.recommendedOrder || [],
    subjectColor: savedProject.subjectColor || null,
    learningStyle: savedProject.learningStyle || null,
    subjectHistory: savedProject.subjectHistory || [],
    projects,
    activeProjectId: savedProject.activeProjectId || null,
    examResult: savedProject.examResult || null,
    examResultAskedAt: savedProject.examResultAskedAt || null,
    renamedAt: savedProject.renamedAt || undefined,
    blocksAnalyzedTotal: savedProject.blocksAnalyzedTotal || 0,
    sessionsTotal: savedProject.sessionsTotal || 0,
    flashcards: savedProject.flashcards || [],
    pendingRounds: cleanRounds(savedProject.pendingRounds),
    ...joinMarks(savedProject),
  };
}

/** Gespeicherter Stand → Felder des Reducers. Was der Stand nicht kennt (ältere App-Version) oder kaputt ist, bleibt, wie es ist. */
function dataOf(p, state) {
  const pick = (v, fallback) => (v !== undefined && Array.isArray(v) === Array.isArray(fallback) ? v : fallback);
  return {
    topic: pick(p.projectName, state.topic),
    fileName: pick(p.materialName, state.fileName) || '', // ältere Stände: null. Sonst gälte schon ein nur geöffneter Tab als Änderung (activeTab.js)
    goalType: pick(p.goalType, state.goalType),
    goalDate: pick(p.goalDate, state.goalDate),
    sprintMode: pick(p.sprintMode, state.sprintMode),
    blocks: pick(p.blocks, state.blocks),
    recommendedOrder: pick(p.recommendedOrder, state.recommendedOrder),
    subjectColor: pick(p.subjectColor, state.subjectColor),
    learningStyle: pick(p.learningStyle, state.learningStyle),
    subjectHistory: pick(p.subjectHistory, state.subjectHistory),
    projects: pick(p.projects, state.projects),
    activeProjectId: pick(p.activeProjectId, state.activeProjectId),
    examResult: pick(p.examResult, state.examResult),
    examResultAskedAt: pick(p.examResultAskedAt, state.examResultAskedAt),
    renamedAt: p.renamedAt, // gehört zum Namen daneben: ohne Angabe wurde das Fach dort nie umbenannt
    blocksAnalyzedTotal: pick(p.blocksAnalyzedTotal, state.blocksAnalyzedTotal),
    sessionsTotal: pick(p.sessionsTotal, state.sessionsTotal),
    flashcards: pick(p.flashcards, state.flashcards),
  };
}

/** Markierungen beider Stände vereinigen und auf beide anwenden, damit bei der Übernahme nichts Gelöschtes zurückkommt. */
function withoutDeleted(state, payload) {
  const marks = joinMarks(state, payload);
  return [applyMarks(state, marks, { topic: '', currentBlockId: null }), applyMarks(payload, marks)];
}

/** Fehlt nach der Übernahme, was die Ansicht zeigt (Fach woanders gelöscht), geht es eine Ebene zurück statt auf eine leere Seite. */
const NEEDS_BLOCKS = [SCREENS.DASHBOARD, SCREENS.WELCOME_BACK, SCREENS.SESSION, SCREENS.WEAK_SPOTS, SCREENS.EXAM_RESULT];
function settleScreen(next, before) {
  const showsBlock = (s) => (s.blocks || []).some((b) => b && b.id === s.currentBlockId);
  if (before.blocks?.length && !next.blocks?.length && NEEDS_BLOCKS.includes(next.screen)) {
    return { ...next, currentBlockId: null, onboardingStep: 1, screen: next.projects?.length ? SCREENS.PROJECTS : SCREENS.ONBOARDING };
  }
  if (next.screen === SCREENS.SESSION && showsBlock({ ...before, currentBlockId: next.currentBlockId }) && !showsBlock(next)) {
    return { ...next, currentBlockId: null, screen: SCREENS.DASHBOARD };
  }
  return next;
}

/**
 * IndexedDB hat erst geantwortet, als hier schon eine Sitzung lief, und dort ist ein anderes Fach offen. Die Sitzung bleibt in ihrem
 * Fach. Sonst landeten Bewertungen, neue Karten und der erledigte Block im anderen. Gibt es ihr Fach nicht mehr, endet sie.
 */
function stayInSubject(next, before) {
  const id = before.activeProjectId;
  if (next.screen !== SCREENS.SESSION || !id || !next.activeProjectId || next.activeProjectId === id) return next;
  if (!next.projects.some((p) => p?.id === id)) return { ...next, currentBlockId: null, screen: SCREENS.DASHBOARD };
  const own = appReducer(saveUnsavedWork(next), { type: 'LOAD_PROJECT', payload: id });
  return settleScreen({ ...own, currentBlockId: before.currentBlockId, screen: next.screen }, before);
}

/**
 * Der Speicher hat erst geantwortet, als hier schon ein neues Fach entstand. Formular und Analyse laufen weiter, wie sie sind, und was
 * dort offen war, kommt in die Übersicht. Sonst setzte die Antwort der KI ihre Blöcke auf das Fach aus dem Speicher.
 */
const makesSubject = (state) => state.screen === SCREENS.ANALYZING
  || (state.screen === SCREENS.ONBOARDING && (state.onboardingStep !== 1 || state.formFilled || state.projects.length > 0));
function stayInForm(next, before) {
  const { projects, flashcards, pendingRounds, ratingLog, blocksAnalyzedTotal, sessionsTotal, subjectHistory, deletions, restoredAt } = saveUnsavedWork(next);
  return { ...before, projects, flashcards, pendingRounds, ratingLog, blocksAnalyzedTotal, sessionsTotal, subjectHistory, deletions, restoredAt };
}

/**
 * Steht im Arbeitsstand ein Fach, kommt es mit in die Übersicht. Steht es dort schon genau so, bleibt der Stand derselbe:
 * Sonst schrieben zwei Tabs, die einander übernehmen, endlos neue Zeitstempel.
 */
function saveUnsavedWork(state) {
  if (!(state.blocks || []).some(Boolean)) return state;
  const saved = appReducer(state, { type: 'SAVE_CURRENT_PROJECT' });
  const entry = (s) => JSON.stringify({ ...s.projects.find((p) => p?.id === saved.activeProjectId), savedAt: '' });
  return entry(saved) === entry(state) ? state : saved;
}

/** Das Formular ist verlassen: Was darin stand, gehört zu nichts mehr. */
const withoutMaterial = (state) => ({ ...state, materialText: '', files: [], formFilled: false });
/** Zurück ins Formular, so wie es abgeschickt wurde. Woher man kam (formOrigin), bleibt für das nächste „Zurück“. */
const filledForm = (state, error = null) => ({ ...state, screen: SCREENS.ONBOARDING, onboardingStep: 1, formFilled: true, error });

/**
 * Aus dem Formular zurück, woher man kam: dasselbe Fach, dieselbe Ansicht. null, wenn „+ Neues Fach“ in „Meine Fächer“ getippt wurde,
 * wenn hier schon neue Blöcke entstanden sind oder wenn es das Fach nicht mehr gibt (in einem anderen Tab gelöscht).
 */
function backToOrigin(state) {
  const { screen, projectId, subjectHistory, fileName } = state.formOrigin || {};
  if (!projectId || (state.blocks || []).some(Boolean) || !state.projects.some((p) => p?.id === projectId)) return null;
  // Was im Formular stand, gehört nicht zu diesem Fach
  return { ...appReducer({ ...withoutMaterial(state), topic: '' }, { type: 'LOAD_PROJECT', payload: projectId }), subjectHistory, fileName, error: null, screen };
}

/**
 * Das Ergebnis gehört in das Fach, für das es bestellt wurde. Ist hier noch derselbe Arbeitsstand offen (kein Fach oder dasselbe, noch
 * ohne begonnenen Block), landet es dort wie immer. Steht inzwischen etwas anderes da (zweiter Tab, Speicher kam später), wird das
 * gesichert, und die Blöcke werden ein neues Fach. Thema und Ziel kommen vom Auftrag: Nach einem Neuladen kennt die App sie oft nicht mehr.
 */
function workForOrder(state, order) {
  const blocks = (state.blocks || []).filter(Boolean);
  const same = (state.activeProjectId || '') === (order.subject || '') && (order.subject ? blocks.every((b) => b.status === 'not-started') : blocks.length === 0);
  const work = same ? state : appReducer(saveUnsavedWork(state), { type: 'START_NEW_PROJECT' });
  return {
    ...work,
    topic: work.topic || (order.topic && order.topic !== FALLBACK_TOPIC ? order.topic : ''),
    goalType: order.goalType || work.goalType,
    goalDate: order.goalDate || '',
    sprintMode: Boolean(order.sprintMode),
    learningStyle: order.learningStyle || work.learningStyle,
  };
}

export function appReducer(state, action) {
  switch (action.type) {
    // IDB-Hydration: Nach dem ersten async IDB-Load wird der State aktualisiert.
    // Nur wenn die IDB-Daten tatsächlich Lernstände enthalten, wird der State
    // überschrieben – sonst kein Effekt (Onboarding-Nutzer nicht gestört).
    // Blöcke-Zähler vom Server (S-07 zählt dort, auch Neu-Analysen). Nur Anzeige: Die Grenze setzt der
    // Server durch. Zweimal ausgeführt: gleiches Ergebnis.
    case 'SERVER_BLOCKS_TOTAL': {
      const total = action.total;
      if (!Number.isInteger(total) || total < 0 || total === state.blocksAnalyzedTotal) return state;
      return { ...state, blocksAnalyzedTotal: total };
    }

    case 'HYDRATE_FROM_STORAGE': {
      // Auch ein Stand, der nicht übernommen wird, kann wissen, was gelöscht ist.
      const [mine, p] = withoutDeleted(state, withCleanLists(action.payload));
      const hasBlocks = Array.isArray(p.blocks) && p.blocks.length > 0;
      const hasProjects = Array.isArray(p.projects) && p.projects.length > 0;
      if (!hasSavedValue(p)) return settleScreen(mine, state);

      // Nur hydratisieren wenn der State noch im Initialzustand ist oder der Payload der neuere Stand ist.
      // F009 Variante A: derselbe Maßstab wie mergeStates (serverSync.js), nämlich countProgress.
      // Vorher zählte hier nur die Blockanzahl: Wählte mergeStates den Server-Stand mit mehr
      // Fortschritt, aber gleich vielen Blöcken, lehnte der Reducer ihn ab, und das nächste Speichern
      // überschrieb den Server mit dem älteren Stand (F2-03). Jetzt: mehr Fortschritt → übernehmen;
      // Mehr Blöcke (z. B. größere Neu-Analyse) wurde schon immer übernommen und bleibt so. Bei gleichem
      // Fortschritt zählen Karten, die der Stand noch nicht kennt oder die weiter sind.
      // Weiß der Speicher, dass dieser Stand der neuere ist (localStorage war voll, storage.js), gilt er ohne Vergleich.
      const idbBlockCount = p.blocks?.length || 0;
      const currentBlockCount = mine.blocks?.length || 0;
      const isOnboarding = state.screen === 'onboarding' && state.onboardingStep === 1;
      if (!isOnboarding && !p._newerThanLs) {
        const payloadProgress = countProgress(p);
        const currentProgress = countProgress(mine);
        const newer = payloadProgress > currentProgress
          || idbBlockCount > currentBlockCount
          || (payloadProgress === currentProgress && (hasNewerCards(p.flashcards, mine.flashcards) || (p.renamedAt || 0) > (mine.renamedAt || 0)));
        if (!newer) return settleScreen(mine, state);
      }

      // Antwortet der Server spät (Render Free schläft), kann der Nutzer schon lernen. Dann (Variante A):
      // Karten des laufenden Stands gehen nicht verloren (je Karte die weitere), und eine laufende Sitzung
      // wird nicht auf „Willkommen zurück“ umgeschaltet. Verglichen wird ohnehin gegen den LAUFENDEN Stand,
      // nicht gegen den Stand beim Start (siehe Fortschrittsvergleich oben).
      const running = !isOnboarding;
      const nextScreen = hasBlocks ? 'welcome-back' : hasProjects ? 'projects' : state.screen;
      const data = dataOf(p, mine);
      const flashcards = running && p.flashcards ? mergeCardLists(p.flashcards, mine.flashcards) : (data.flashcards || mine.flashcards);
      const next = {
        ...mine,
        ...data,
        screen: running && state.screen === 'session' ? state.screen : nextScreen,
        // Zähler fallen nie auf 0 zurück, nur weil der gespeicherte Stand sie nicht kennt
        blocksAnalyzedTotal: p.blocksAnalyzedTotal || mine.blocksAnalyzedTotal,
        sessionsTotal: p.sessionsTotal || mine.sessionsTotal,
        flashcards,
        // Offen ist, was der übernommene Stand sagt; dazu die Runde, die auf dieser Seite schon läuft.
        pendingRounds: [...cleanRounds(p.pendingRounds), ...keepOpen(state.pendingRounds.filter(isOwnRound), mine.flashcards, flashcards)],
      };
      return makesSubject(state) ? stayInForm(next, state) : stayInSubject(settleScreen(next, state), state);
    }

    // Abgeglichener Server-Stand (syncController.js): nur Daten übernehmen, wie beim Tab-Abgleich.
    // Die Ansicht wechselt allein dann, wenn hier noch gar nichts lag (wiederhergestellter Stand) –
    // niemand wird aus Lerneinheit, Karteikarten oder Formular geholt. Idempotent.
    case 'APPLY_SERVER_STATE': {
      // Abgeglichen wurde mit dem zuletzt gezeichneten Stand. Wer gerade die Lernkarten verlässt, dessen Runde ist hier schon
      // verrechnet (APPLY_ROUND), dort noch nicht. Je Karte gilt die weitere, sonst ginge die Bewertung verloren.
      const p = action.payload;
      const next = appReducer(state, { type: 'ADOPT_SNAPSHOT', payload: p && { ...p, flashcards: mergeCardLists(p.flashcards, state.flashcards) } });
      const wasEmpty = !state.blocks?.length && !state.projects?.length && !state.flashcards?.length;
      if (!wasEmpty || state.screen !== SCREENS.ONBOARDING || next === state) return next;
      if (next.blocks?.length) return { ...next, screen: SCREENS.WELCOME_BACK };
      return next.projects?.length ? { ...next, screen: SCREENS.PROJECTS } : next;
    }

    // F009: Ein anderer Tab (oder die PWA) hat einen neueren Stand gespeichert → Daten
    // übernehmen. Anders als HYDRATE_FROM_STORAGE ohne Blockanzahl-Bedingung (ein
    // abgeschlossener Block ändert die Anzahl nicht) und ohne Screen-Wechsel – der Nutzer
    // bleibt, wo er ist. Nur Datenfelder, nie screen/currentBlockId/onboardingStep.
    // Ausnahme: Das gezeigte Fach gibt es nicht mehr (settleScreen).
    // Idempotent: zweimal ausgeführt ergibt dasselbe.
    case 'ADOPT_SNAPSHOT': {
      if (!action.payload || typeof action.payload !== 'object') return state;
      const [mine, p] = withoutDeleted(state, withCleanLists(action.payload));
      const next = settleScreen({ ...mine, ...dataOf(p, mine) }, state);
      // „Meine Fächer“ zeigt und lädt nur, was in der Liste steht. Ohne den Arbeitsstand darin hieß es „Noch keine Fächer“,
      // „Erstes Fach starten“ verwarf das übernommene Fach, und „Weiter lernen“ lud eine ältere Kopie davon.
      return next.screen === SCREENS.PROJECTS ? saveUnsavedWork(next) : next;
    }

    case 'SET_MATERIAL': {
      // Neues Material ist ein neues Fach. Steht im Arbeitsstand noch eines (allererstes Fach, „Neu analysieren“ verlassen und
      // zurück ins Formular), kommt es vorher in die Übersicht. Sonst ersetzte die Analyse es unter derselben Nummer.
      const base = (state.blocks || []).some(Boolean) ? appReducer(saveUnsavedWork(state), { type: 'START_NEW_PROJECT' }) : state;
      return {
        ...base,
        topic: action.topic,
        renamedAt: undefined,
        materialText: action.materialText,
        files: action.files || [],
        // Legacy: first file's name for display in downstream components
        fileName: action.files?.[0]?.name || '',
        formFilled: false,
        error: null,
        onboardingStep: 3,
      };
    }

    // „Zurück“ aus der Zielwahl (Schritt 3) und aus dem Formular (Schritt 1). Der Name ist historisch.
    // Aus der Zielwahl geht es ins gefüllte Formular: Vorher war dort alles leer, oder es ging gleich in die Übersicht.
    // Aus dem Formular geht es mit Fächern in die Übersicht, nicht zur Einführung, die man schon kennt.
    //
    // Ist „Neu analysieren“ gescheitert, steht die erste Analyse hier noch ungespeichert im Arbeitsstand (wie bei
    // ANALYSIS_CANCELLED): erst sichern, sonst verwirft sie der nächste Tipp in der Übersicht.
    //
    // Wer „Neues Fach“ in der Übersicht oder auf dem Startbildschirm getippt hat, kommt dorthin zurück (backToOrigin).
    case 'BACK_TO_STEP2':
      if (state.onboardingStep === 3) return filledForm(state);
      return backToOrigin(state) || (state.projects.length > 0 || (state.blocks || []).some(Boolean)
        ? { ...withoutMaterial(saveUnsavedWork(state)), screen: SCREENS.PROJECTS, formOrigin: null, error: null }
        : { ...state, onboardingStep: 1 });

    case 'START_ANALYSIS':
      return {
        ...state,
        goalType: action.goalType,
        goalDate: action.goalDate,
        sprintMode: action.sprintMode || false,
        formFilled: false,
        screen: SCREENS.ANALYZING,
        error: null,
      };

    // Analyse verlassen (Ausweg im Warte-Bildschirm): Die Anfrage ist schon abgebrochen. Ziel, Datum und
    // Sprint-Modus gelten erst mit einer fertigen Analyse – daher die Werte von vorher zurück. Blöcke und
    // Zähler bleiben unberührt. „Zurück“ führt ins gefüllte Formular. Zur Fächer-Übersicht geht es nur mit Fächern: über den
    // Schriftzug (toOverview) und nach „Neu analysieren“, wenn die erste Analyse schon da ist.
    case 'ANALYSIS_CANCELLED': {
      const back = {
        ...state,
        goalType: action.prev?.goalType ?? state.goalType,
        goalDate: action.prev?.goalDate ?? null,
        sprintMode: Boolean(action.prev?.sprintMode),
        error: null,
      };
      if (state.projects.length === 0 || (!action.toOverview && !(state.blocks || []).some(Boolean))) return filledForm(back);
      // Nach „Neu analysieren“ steht die erste Analyse noch ungespeichert im Arbeitsstand. Sie gehört mit in die
      // Übersicht, sonst verwirft „+ Neues Fach“ sie ohne ein Wort.
      return { ...withoutMaterial(saveUnsavedWork(back)), screen: SCREENS.PROJECTS, formOrigin: null };
    }

    // Neu geladen, während eine Analyse lief: wieder auf die Warteseite, mit denselben zwei Auswegen. Das Material ist nicht mehr da.
    case 'RESUME_ANALYSIS':
      return { ...withoutMaterial(state), screen: SCREENS.ANALYZING, currentBlockId: null, error: null };

    // … und es gibt nichts mehr abzuholen (oder es ist schon gespeichert): dahin, wo ein normaler Start hinführt.
    case 'ANALYSIS_GONE':
      return { ...state, screen: (state.blocks || []).some(Boolean) ? SCREENS.WELCOME_BACK : state.projects.length > 0 ? SCREENS.PROJECTS : SCREENS.ONBOARDING, onboardingStep: 1 };

    case 'ANALYSIS_SUCCESS': {
      if (action.order) return appReducer(workForOrder(state, action.order), { type: 'ANALYSIS_SUCCESS', data: action.data });
      // P2-BUG-03: Subject normalisieren – Modell soll lt. Prompt kleingeschrieben
      // zurückgeben, tut es aber nicht immer. Trim + Lowercase hier sichert, dass
      // subjectHistory-Vergleiche (strict equality) und subjectColors-Lookups
      // konsistent funktionieren. Leerer String → null (kein Fach erkannt).
      const rawSubject = action.data.subject;
      const normalizedSubject = (rawSubject || '').toLowerCase().trim() || null;
      const blocks = action.data.blocks.map((b) => ({
        ...b,
        subject: normalizedSubject,
        status: 'not-started',
        confidence: null,
        goodPoints: [],
        uncertainPoints: [],
      }));
      const ids = new Set(blocks.map((b) => b.id));
      const recommendedOrder =
        Array.isArray(action.data.recommendedOrder) && action.data.recommendedOrder.every((id) => ids.has(id))
          ? action.data.recommendedOrder
          : blocks.map((b) => b.id);
      // P1-STATE-02: blocksAnalyzedTotal erst bei CONFIRM_MATERIAL erhöhen,
      // nicht hier – der User könnte noch abbrechen oder neu hochladen.
      return {
        ...state,
        // Ein Fach hat seine Nummer, sobald es Blöcke hat. Sonst liegt es ohne Nummer auf dem Server: Wird es danach
        // gelöscht, trifft die Löschmarkierung es dort nicht, und zwei Fächer aus gleichem Material sind nicht zu unterscheiden.
        activeProjectId: state.activeProjectId || freshProjectId(state.projects),
        // Nr. 26: ohne eigenes Thema heißt das Fach nach Datei oder erkanntem Fach (nie leer)
        topic: topicAfterAnalysis(state.topic, state.files, state.fileName, rawSubject),
        blocks,
        recommendedOrder,
        formOrigin: null, // das neue Fach steht: „Zurück“ führt nicht mehr ins alte
        screen: SCREENS.MATERIAL_CONFIRMATION,
      };
    }

    case 'CONFIRM_MATERIAL': {
      // Onboarding abgeschlossen → InstallBanner kann auf iOS jetzt erscheinen
      try { localStorage.setItem('lumo_onboarding_done', '1'); } catch {}
      // P1-STATE-02: Zähler erst jetzt erhöhen – User hat Material bestätigt
      // P2-PERF-01: File-Daten (Base64 etc.) nach Analyse aus dem State entfernen
      //             – Blöcke sind analysiert, die Rohdaten werden nicht mehr gebraucht
      // Fach-Nummer früh vergeben (docs/PLAN-KARTE-FACH.md, Schritt 1), damit neue Karten sich ihr Fach merken
      // können. Bestehende Nummern bleiben. Zeigt activeProjectId noch auf ein anderes Fach mit erledigten
      // Blöcken (altes Onboarding-Problem, siehe projectGuard.js), gilt das neue Material als neues Fach.
      const work = activeIdForWork(state);
      return {
        ...state,
        activeProjectId: work.id,
        screen: SCREENS.DASHBOARD,
        blocksAnalyzedTotal: (state.blocksAnalyzedTotal || 0) + state.blocks.length,
        files: [],
        materialText: '',
      };
    }

    case 'UPDATE_BLOCKS_ORDER':
      return {
        ...state,
        blocks: action.payload,
        recommendedOrder: action.payload.map((b) => b.id),
      };

    case 'SET_LEARNING_STYLE':
      return { ...state, learningStyle: action.learningStyle };

    case 'TRACK_SUBJECT': {
      const existing = state.subjectHistory.find(s => s.subject === action.payload);
      return {
        ...state,
        subjectHistory: existing
          ? state.subjectHistory.map(s =>
              s.subject === action.payload ? { ...s, count: s.count + 1 } : s
            )
          : [...state.subjectHistory, { subject: action.payload, count: 1 }],
      };
    }

    // Umbenennen: nur der Name des offenen Fachs, auch in seiner gespeicherten Kopie. Die Nummer bleibt. Ein Fach aus alten Daten bekommt
    // sie jetzt, mit dem alten Namen berechnet (legacyId): So heißt dasselbe Fach auf dem Server weiter gleich. Die Blöcke bleiben dasselbe
    // Objekt, sonst verwürfe die Ergebnisseite, was dort gerade angepasst wird.
    case 'RENAME_SUBJECT': {
      const name = cleanName(action.name);
      if (!name || name === state.topic || !(state.blocks || []).some(Boolean)) return state;
      const { id } = activeIdForWork(state);
      const stored = state.projects.find((p) => p?.id === id);
      const renamedAt = renameTime(state, stored);
      return { ...state, topic: name, renamedAt, activeProjectId: id, projects: stored ? state.projects.map((p) => (p === stored ? { ...p, topic: name, renamedAt } : p)) : state.projects };
    }

    case 'SET_SUBJECT_COLOR':
      return {
        ...state,
        subjectColor: action.payload,
        blocks: state.blocks.map((b) => ({ ...b, subject_color: action.payload })),
      };

    case 'ANALYSIS_ERROR':
      return filledForm(state, action.message);

    case 'CLEAR_ERROR':
      return { ...state, error: null };

    case 'START_BLOCK':
      // Spätestens hier hat das Fach seine Nummer: Aus der Analyse-Ansicht („Jetzt starten“) führt der Weg an
      // CONFIRM_MATERIAL vorbei. Ohne Nummer bekamen späte Karten eine eigene, die zu keinem Fach gehört
      // (live 22.12.2026). SAVE_CURRENT_PROJECT übernimmt dieselbe.
      return {
        ...state,
        activeProjectId: activeIdForWork(state).id,
        currentBlockId: action.blockId,
        screen: SCREENS.SESSION,
        // „Jetzt starten“ nimmt das Material an wie CONFIRM_MATERIAL: Der Zähler steigt auch hier, einmal je Analyse
        // (danach ist die Analyse-Ansicht verlassen).
        ...(state.screen === SCREENS.MATERIAL_CONFIRMATION
          ? { blocksAnalyzedTotal: (state.blocksAnalyzedTotal || 0) + state.blocks.length }
          : {}),
        blocks: state.blocks.map((b) =>
          b.id === action.blockId && b.status === 'not-started' ? { ...b, status: 'in-progress' } : b
        ),
      };

    // Bewertung einer Lernkarte: sofort festhalten, die Karteikarten ändern sich erst am Ende der Runde (ratingJournal.js).
    case 'RATE_CARD': {
      const block = state.blocks.find((b) => b?.id === state.currentBlockId);
      const where = { projectId: state.activeProjectId, blockId: block?.id, blockTitle: block?.title };
      return { ...state, pendingRounds: noteRating(state.pendingRounds, state.flashcards, action.round, where, action) };
    }

    // Die Kartenphase ist verlassen: fertig, „frei nachfragen“ oder Pause. Ohne diese Runde ändert sich nichts.
    case 'APPLY_ROUND':
      return applyRounds(state, state.pendingRounds.filter((r) => r.id === action.round), { now: action.now });

    // Beim Start: Runden, die mit einer früheren Seite endeten (neu geladen, abgestürzt).
    case 'APPLY_LEFT_ROUNDS':
      return applyRounds(state, state.pendingRounds.filter((r) => !isOwnRound(r)), { now: action.now, left: true });

    // Kartenphase fertig und bewertet: Nach einer Pause geht es bei CHECK weiter statt bei Karte 1 – sonst würden
    // dieselben Karteikarten ein zweites Mal bewertet. Steht am Block (reist mit Fach, Speicher und Abgleich mit);
    // fehlt das Feld (alte Stände), beginnt der Block wie bisher vorn. BLOCK_FINISHED entfernt es.
    case 'CARDS_DONE':
      return {
        ...state,
        blocks: state.blocks.map((b) => (b?.id === action.blockId && !b.cardsDone ? { ...b, cardsDone: true } : b)),
      };

    case 'BLOCK_FINISHED': {
      // F003-Idempotenz: Wenn der Block bereits abgeschlossen ist (z. B. durch
      // den useEffect-Trigger beim Betreten des COMPLETE-Screens + späterer
      // Button-Klick oder Reload), sessionsTotal NICHT nochmals erhöhen.
      // block.status wird trotzdem aktualisiert (kein Schaden; completedAt bleibt frisch).
      const alreadyCompleted = state.blocks.some(
        (b) => b.id === action.blockId && b.status === 'completed'
      );
      const withoutMarker = ({ cardsDone, ...rest }) => rest; // „Nochmal lernen“ beginnt wieder vorn
      return {
        ...state,
        blocks: state.blocks.map((b) =>
          b.id === action.blockId
            ? {
                ...withoutMarker(b),
                status: 'completed',
                confidence: action.status,
                goodPoints: action.goodPoints || [],
                uncertainPoints: openPoints(action),
                // F013: Selbsteinschätzung des Nutzers ('sicher' | 'unsicher' | 'noch_nicht'),
                // rein additiv und optional. Sie ändert `confidence` NICHT – ob sie
                // den Status beeinflussen soll, ist eine offene Produktentscheidung.
                selfRating: action.selfRating || null,
                completedAt: nowAfter(b.completedAt),
              }
            : b
        ),
        sessionsTotal: alreadyCompleted
          ? state.sessionsTotal
          : (state.sessionsTotal || 0) + 1,
      };
    }

    case 'SAVE_BLOCK_CARDS':
      return {
        ...state,
        blocks: state.blocks.map(b =>
          b.id === action.payload.blockId
            ? { ...b, cards: action.payload.cards }
            : b
        ),
      };

    case 'RETURN_TO_DASHBOARD':
      // Der Schriftzug führt auch aus der Zielwahl hierher. Dort ist der Arbeitsstand leer: lieber das Fach von vorher als „Kein Projekt aktiv“.
      return { ...(backToOrigin(state) || state), screen: SCREENS.DASHBOARD, currentBlockId: null };

    case 'VIEW_WEAK_SPOTS':
      return { ...state, screen: SCREENS.WEAK_SPOTS };

    case 'VIEW_PROJECTS':
      return { ...state, screen: SCREENS.PROJECTS };

    case 'VIEW_SETTINGS':
      return { ...state, screen: SCREENS.SETTINGS };

    // [BETA] Onboarding neu starten ohne Datenverlust — vor Public-Launch entfernen
    case 'RESET_TO_ONBOARDING': {
      // Das aktuelle Fach wird zuerst unverändert gespeichert und der Arbeitsstand geleert. Vorher blieb
      // beides stehen: Die nächste Analyse ersetzte die Blöcke, und „Alle Fächer“ überschrieb danach unter
      // der alten activeProjectId auch den gespeicherten Stand.
      // Die Einwilligung bleibt: Sie hier still zu löschen, stoppte die Server-Sicherung ohne Hinweis.
      try { localStorage.removeItem('lumo_onboarding_done'); } catch {}
      const hasBlocks = (state.blocks || []).some(Boolean);
      const saved = hasBlocks
        ? appReducer({ ...state, projects: (state.projects || []).filter(Boolean) }, { type: 'SAVE_CURRENT_PROJECT' })
        : state;
      // Fach-übergreifendes (Lernstil, Fächer-Verlauf) bleibt, anders als bei „Neues Fach“.
      return {
        ...appReducer(saved, { type: 'START_NEW_PROJECT' }),
        learningStyle: state.learningStyle,
        subjectHistory: state.subjectHistory,
      };
    }

    case 'ADD_FLASHCARDS': {
      // P-FE-04: Duplikate (gleiche id, auch innerhalb des Schubs) und die Regeln gegen Karteninflation
      // (gleiche Frage oder gleicher Begriff im selben Block, höchstens N neue Karten je Abschluss) in cardLimits.js.
      // Bestehende Karten bleiben unberührt; die Aktion darf zweimal laufen.
      // Die Fach-Nummer steht vor der Auswahl fest: Die Begriffs-Sperre gilt nur innerhalb dieses Fachs.
      // Verspätete Antwort (projectGuard.js): Karten ins ursprüngliche Fach, der Arbeitsstand bleibt, wie er ist.
      // Gibt es das Fach nicht mehr, entstehen keine Karten: Sie gehen mit ihm, wie beim Löschen des Fachs.
      const late = lateSubject(state, action);
      if (late && !late.exists) return state;
      const work = late || activeIdForWork(state);
      const { cards: newCards } = pickNewCards(state.flashcards, action.payload, work.id);
      if (newCards.length === 0) return { ...state, flashcards: [...state.flashcards] };
      // Neue Karten merken sich ihr Fach (projectId); ist noch keins vergeben (Altbestand), jetzt. Alte Karten
      // und alle Nummern bleiben unverändert, ältere App-Versionen ignorieren das zusätzliche Feld.
      // Zeigt activeProjectId noch auf ein anderes Fach (altes Onboarding-Problem, schon bestätigtes Material),
      // gilt auch hier eine neue Nummer (projectGuard.js).
      const projectId = work.id;
      const stamped = newCards.map((c) => (c.projectId ? c : { ...c, projectId }));
      return { ...state, activeProjectId: late ? state.activeProjectId : projectId, flashcards: [...state.flashcards, ...stamped] };
    }

    // P-FE-05: findIndex statt .map() – erzeugt nur 1 neues Objekt (die geänderte Karte)
    // statt N neuer Objekte. Besonders relevant bei vielen Karten (500+).
    case 'UPDATE_FLASHCARD': {
      const { id, updates, quality } = action.payload;
      const idx = state.flashcards.findIndex(c => c.id === id);
      if (idx === -1) return state;
      const flashcards = [...state.flashcards];
      flashcards[idx] = { ...flashcards[idx], ...updates, lastReviewed: new Date().toISOString() };
      const next = { ...state, flashcards, pendingRounds: keepOpen(state.pendingRounds, state.flashcards, flashcards) };
      if (quality === undefined) return next; // nur umgestellt (SM-2 → FSRS), nicht bewertet
      const at = Date.parse(updates.lastReview ?? flashcards[idx].lastReviewed);
      return { ...next, ratingLog: [...state.ratingLog, { card: id, q: quality, at, reps: cardReps(state.flashcards[idx]) }] };
    }

    // P-FE-02: Batch-Update für mehrere Karten nach einer Session.
    // Statt N einzelner UPDATE_FLASHCARD-Dispatches (N Reducer-Läufe +
    // N Re-Renders + N Serialisierungen) → 1 Dispatch, 1 Reducer-Lauf,
    // 1 Re-Render, 1 Serialisierung. Map-Lookup für O(n+m) statt O(n×m).
    case 'UPDATE_FLASHCARDS_BATCH': {
      if (!action.payload?.length) return state;
      const updateMap = new Map(action.payload.map(u => [u.id, u.updates]));
      const now = new Date().toISOString();
      return {
        ...state,
        flashcards: state.flashcards.map(card => {
          const upd = updateMap.get(card.id);
          return upd ? { ...card, ...upd, lastReviewed: now } : card;
        }),
      };
    }

    case 'REMOVE_FLASHCARD': {
      return {
        ...state,
        flashcards: state.flashcards.filter(card => card.id !== action.payload),
        deletions: addMark(state, 'cards', action.payload),
      };
    }

    case 'VIEW_FLASHCARDS':
      return { ...state, screen: SCREENS.FLASHCARDS, flashcardBlockId: action.blockId ?? null };

    case 'VIEW_EXAM_RESULT':
      return { ...state, screen: SCREENS.EXAM_RESULT };

    case 'SET_EXAM_RESULT':
      return { ...state, examResult: action.payload, examResultAskedAt: new Date().toISOString() };

    case 'SET_EXAM_RESULT_ASKED':
      return { ...state, examResultAskedAt: new Date().toISOString() };

    case 'SAVE_CURRENT_PROJECT': {
      // Schutz vor Überschreiben (docs/PLAN-KARTE-FACH.md, Schritt 0): Liegt unter dieser Nummer ein anderes
      // Fach (z. B. weil nach neuem Material activeProjectId noch auf das alte zeigt), wird der aktuelle Stand
      // als NEUES Fach abgelegt. Nichts wird entfernt, darum braucht das kein markReplace und keinen /replace-Aufruf.
      const wantedId = state.activeProjectId || firstProjectId(state);
      const stored = state.projects.find((p) => p?.id === wantedId)?.blocks;
      if (stored?.some(Boolean) && !(state.blocks || []).some(Boolean)) return state; // nichts zu speichern, das Fach bleibt wie es ist
      const current = {
        id: wouldReplaceOther(stored, state.blocks) ? freshProjectId(state.projects) : wantedId,
        topic: state.topic,
        goalType: state.goalType,
        goalDate: state.goalDate || '',
        sprintMode: Boolean(state.sprintMode),
        learningStyle: state.learningStyle,
        blocks: state.blocks,
        recommendedOrder: state.recommendedOrder,
        subject: state.blocks[0]?.subject || null,
        subjectColor: state.subjectColor,
        // examResult ist projektbezogen (das Ergebnis der Prüfung DIESES
        // Projekts) – ohne diese Felder würde ein zweites Exam-Projekt beim
        // Laden fälschlich als "bereits beantwortet" gelten.
        examResult: state.examResult,
        examResultAskedAt: state.examResultAskedAt,
        savedAt: new Date().toISOString(),
        ...(state.renamedAt && { renamedAt: state.renamedAt }),
      };
      const existing = state.projects.findIndex(p => p.id === current.id);
      const projects = existing >= 0
        ? state.projects.map((p, i) => i === existing ? current : p)
        : [...state.projects, current];
      return { ...state, projects, activeProjectId: current.id };
    }

    case 'LOAD_PROJECT': {
      const project = state.projects.find(p => p.id === action.payload);
      if (!project) return state;
      return {
        ...state,
        topic: project.topic,
        goalType: project.goalType,
        // Ältere Fächer kennen ihren Termin nicht: dann lieber keiner als der des vorigen Fachs. Der Lernstil galt bisher
        // für alle Fächer und bleibt.
        goalDate: project.goalDate || '',
        sprintMode: Boolean(project.sprintMode),
        learningStyle: project.learningStyle === undefined ? state.learningStyle : project.learningStyle,
        blocks: project.blocks,
        recommendedOrder: project.recommendedOrder,
        subjectColor: project.subjectColor,
        activeProjectId: project.id,
        currentBlockId: null,
        formOrigin: null,
        examResult: project.examResult || null,
        examResultAskedAt: project.examResultAskedAt || null,
        renamedAt: project.renamedAt,
        screen: SCREENS.WELCOME_BACK,
      };
    }

    case 'DELETE_PROJECT': {
      const projects = state.projects.filter(p => p.id !== action.payload);
      // Die Karteikarten des Fachs gehen mit (docs/PLAN-KARTEN-IDENTITAET.md, Schritt 4) – vorher blieben sie
      // unsichtbar gespeichert, auch in der Sicherung. Nur exakt diese projectId: Karten ohne projectId
      // und Karten anderer Fächer bleiben unberührt.
      const flashcards = action.payload
        ? state.flashcards.filter(c => c?.projectId !== action.payload)
        : state.flashcards;
      const deletions = addMark(state, 'subjects', action.payload); // sonst bringt der nächste Abgleich es zurück
      // Wird gerade das aktive Projekt gelöscht, muss auch der Arbeitsstand
      // geleert werden – sonst "lebt" es beim nächsten Aufruf von
      // 'Alle Projekte' (SAVE_CURRENT_PROJECT) sofort wieder auf.
      if (state.activeProjectId === action.payload) {
        return {
          ...state,
          projects,
          flashcards,
          deletions,
          blocks: [],
          recommendedOrder: [],
          topic: '',
          goalType: null,
          goalDate: '',
          sprintMode: false,
          subjectColor: null,
          activeProjectId: null,
          currentBlockId: null,
          examResult: null,
          examResultAskedAt: null,
          renamedAt: undefined,
        };
      }
      return { ...state, projects, flashcards, deletions };
    }

    case 'START_NEW_PROJECT': {
      // Gespeicherte Projekte (projects), die Lifetime-Nutzungszähler für das
      // künftige Freemium-Limit und die Karteikarten (fach-/projektübergreifend
      // zum Wiederholen gedacht) bleiben über einen Neustart hinweg erhalten.
      // Nur der aktuell aktive Arbeitsstand wird zurückgesetzt.
      //
      // Bug-Fix: Rückkehrende Nutzer (projects.length > 0) überspringen die
      // Onboarding-Intro-Phasen (s0-s3) und landen direkt auf dem Form.
      // Das wird in App.jsx via skipIntro-Prop an OnboardingScreen1 übergeben.
      // onboardingStep bleibt immer 1 (OnboardingScreen1 rendert das Formular).
      return {
        ...initialState,
        projects: state.projects,
        blocksAnalyzedTotal: state.blocksAnalyzedTotal,
        sessionsTotal: state.sessionsTotal,
        flashcards: state.flashcards,
        pendingRounds: state.pendingRounds,
        ratingLog: state.ratingLog,
        deletions: state.deletions,
        restoredAt: state.restoredAt,
        onboardingStep: 1,
        // Nur von „Neues Fach“ aus einem offenen Fach heraus, das schon gesichert ist (App.jsx, handleNewProject)
        formOrigin: action.from && (state.blocks || []).some(Boolean) && state.activeProjectId
          ? { screen: action.from, projectId: state.activeProjectId, subjectHistory: state.subjectHistory, fileName: state.fileName }
          : null,
      };
    }

    default:
      return state;
  }
}
