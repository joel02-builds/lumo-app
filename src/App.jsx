import { lazy, Suspense, useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { appReducer, createInitialState, SCREENS } from './state/appReducer.js';
import { lumoApi } from './api/lumo.js';
import {
  loadProject,
  saveProject,
  loadProjectAsync,
  saveProjectAsync,
  noteRatings,
  requestPersistentStorage,
  getStorageStatus,
} from './utils/projectStorage.js';
import { loadServerState, sendServerState, mergeStates, syncStreak } from './utils/serverSync.js';
import { createSyncController } from './utils/syncController.js';
import { IMPORT_PENDING_KEY, areStorageWritesBlocked } from './utils/storage.js';
import { claimTab, continueHere, isActiveTab, markChanged, watchActiveTab } from './utils/activeTab.js';
import { listenForLocalDelete } from './utils/localDataDelete.js';
import { resolveTopic } from './utils/topic.js';
import { composeMaterial, hasReadableText, isLongMaterial } from './utils/material.js';
import { forgetAnalysis, newAnalysisNumber, pendingAnalysis, rememberAnalysis } from './utils/analysisMark.js';
import { endAnalysis, followAnalysis } from './utils/analysisJob.js';
import { ANALYSIS_GONE_TEXT } from './utils/calmNotice.js';
import { deleteNotesOf } from './utils/notesStorage.js';
import { startKeepAlive } from './utils/keepAlive.js';
import { createDoubleTapGuard } from './utils/doubleTap.js';
import StorageWarningBanner from './components/StorageWarningBanner.jsx';
import StorageBlockedNotice from './components/StorageBlockedNotice.jsx';
import InactiveTabNotice from './components/InactiveTabNotice.jsx';
import InterruptedNotice from './components/InterruptedNotice.jsx';
import UpdatePrompt from './components/UpdatePrompt.jsx';
// P-FE-11: Code Splitting — Screens in zwei Kategorien:
//
// EAGER (im Haupt-Bundle):
//   DashboardScreen, WelcomeBackScreen, SessionScreen
//   → Werden sofort nach App-Load gebraucht; kein Delay akzeptabel.
//
// LAZY (eigener Chunk, lädt on-demand):
//   Alle anderen Screens — sie erscheinen erst nach einer Nutzeraktion
//   (Material hochladen, Analyse starten, Einstellungen öffnen, …).
//   Beim ersten Besuch kurzer transparenter Fallback; danach aus SW-Cache.
//
// Laden: React.lazy() + Suspense mit minimalem Fallback (#0E0C09 = App-Hintergrund)
// → kein weißer Flash, kein Spinner-Noise.

// ── Eager ──────────────────────────────────────────────────────────────────
import DashboardScreen from './screens/dashboard/DashboardScreen.jsx';
import WelcomeBackScreen from './screens/WelcomeBackScreen.jsx';

// ── Lazy ───────────────────────────────────────────────────────────────────
// OnboardingScreen2 wurde in OnboardingScreen1 zusammengeführt (Welcome + Material in einem Schritt)
const OnboardingScreen1          = lazy(() => import('./screens/onboarding/OnboardingScreen1.jsx'));
const OnboardingScreen3          = lazy(() => import('./screens/onboarding/OnboardingScreen3.jsx'));
const AnalyzingScreen            = lazy(() => import('./screens/AnalyzingScreen.jsx'));
const MaterialConfirmationScreen = lazy(() => import('./screens/MaterialConfirmationScreen.jsx'));
const WeakSpotsScreen            = lazy(() => import('./screens/WeakSpotsScreen.jsx'));
const ProjectsScreen             = lazy(() => import('./screens/ProjectsScreen.jsx'));
const ExamResultScreen           = lazy(() => import('./screens/ExamResultScreen.jsx'));
const SettingsScreen             = lazy(() => import('./screens/SettingsScreen.jsx'));
const FlashcardScreen            = lazy(() => import('./screens/FlashcardScreen.jsx'));
const LegalScreen                = lazy(() => import('./screens/LegalScreen.jsx'));
// F021: Die Lern-Session (SessionScreen + alle Phasen, ~190 kB Quelltext) lag im Hauptbündel,
// obwohl Erstbesucher sie erst nach Onboarding und Analyse brauchen. Jetzt eigener Chunk.
// loadSessionScreen wird zusätzlich im Leerlauf vorgeladen (siehe Effekt unten), damit der
// Start eines Blocks nicht auf das Netz wartet.
const loadSessionScreen = () => import('./screens/session/SessionScreen.jsx');
const SessionScreen = lazy(loadSessionScreen);

import { SkeletonCard } from './components/SkeletonLoader.jsx';
import LumoWordmark from './components/LumoWordmark.jsx';
import OfflineBanner from './components/OfflineBanner.jsx';
import BetaFeedbackButton from './components/BetaFeedbackButton.jsx';
import CookieConsent, { useCookieConsent } from './components/CookieConsent.jsx';

// F021: Fallback für die Session, solange ihr Chunk lädt. Gleiche Hülle wie jeder Screen
// (.screen/.screen-content: gleiche Mindesthöhe, gleicher Hintergrund, gleiche Breite) und
// eine Skeleton-Karte statt leerer Fläche – kein Layout-Sprung beim Einblenden der Session.
function SessionFallback() {
  return (
    <div className="screen" aria-busy="true">
      <div className="screen-content">
        <SkeletonCard />
      </div>
    </div>
  );
}

// Minimaler Suspense-Fallback: transparenter dunkler Hintergrund —
// kein weißer Flash, kein Spinner der ablenkt (ADHS-safe).
function LazyFallback() {
  return <div style={{ position: 'fixed', inset: 0, background: '#0E0C09' }} />;
}
import { setReportScreen } from './utils/errorReport.js';
import { cardsOfSubject } from './utils/cardsOfSubject.js';
import { subjectsForDisplay } from './utils/subjectNames.js';
import { guardedBlocksFor, reportProjectGuard } from './utils/projectGuard.js';
import { useChronoBias } from './hooks/useChronoBias.js';
import { createTabSync } from './utils/tabSync.js';
import { isOwnRound } from './utils/ratingJournal.js';

const OFFLINE_CONFIRM_DELAY_MS = 2000;
const SAVE_RETRY_MS = 5000; // beide Gerätespeicher gescheitert: so lange bis zum nächsten Versuch
const PREFETCH_SESSION_TIMEOUT_MS = 2000; // spätestens nach 2 s vorladen, auch wenn der Browser nie „leer“ ist
// F017: <main> verhält sich im Layout wie vorher #root direkt über den Screens
// (Höhe 100 %, kein eigener Rahmen). outline: none, weil nur der Skip-Link darauf fokussiert.
const LANDMARK_MAIN_STYLE = { height: '100%', outline: 'none' };

// Gespeicherter Projektstand (Format unverändert, siehe SAVE-Effekt und tabSync.js).
function buildSnapshot(state) {
  return {
    projectName: state.topic,
    materialName: state.fileName,
    goalType: state.goalType,
    goalDate: state.goalDate,
    sprintMode: state.sprintMode,
    blocks: state.blocks,
    recommendedOrder: state.recommendedOrder,
    subjectColor: state.subjectColor,
    learningStyle: state.learningStyle,
    subjectHistory: state.subjectHistory,
    projects: state.projects,
    activeProjectId: state.activeProjectId,
    examResult: state.examResult,
    examResultAskedAt: state.examResultAskedAt,
    blocksAnalyzedTotal: state.blocksAnalyzedTotal,
    sessionsTotal: state.sessionsTotal,
    flashcards: state.flashcards,
    pendingRounds: state.pendingRounds?.length ? state.pendingRounds : undefined, // nur solange etwas offen ist
    deletions: state.deletions || undefined, // erst nach dem ersten Löschen
    renamedAt: state.renamedAt || undefined, // erst nach dem ersten Umbenennen
    restoredAt: state.restoredAt || undefined, // erst nach dem ersten Backup-Import
  };
}

/** Ansichten, in denen neue Daten niemanden stören. Alles andere (Lerneinheit, Karteikarten, Analyse,
 *  Bestätigung, Prüfungsergebnis, Formular mit eigenem Stand) wartet. */
const CALM_SCREENS = [SCREENS.DASHBOARD, SCREENS.WELCOME_BACK, SCREENS.PROJECTS, SCREENS.SETTINGS, SCREENS.WEAK_SPOTS];
function canApplyServerState(s) {
  if (CALM_SCREENS.includes(s.screen)) return true;
  // Nur ganz vorn: Ab der Zielwahl und im gefüllten Formular liegt Material im Arbeitsspeicher, das sonst weg wäre
  return s.screen === SCREENS.ONBOARDING && s.onboardingStep === 1 && !s.formFilled && !s.blocks?.length && !s.projects?.length && !s.flashcards?.length;
}

/**
 * Liegt genau diese Analyse schon in einem Fach? Dann ging die Seite zu, nachdem sie gespeichert war und bevor der Merker weg war. Der Name zählt
 * mit: Dasselbe Material kann absichtlich in zwei Fächern liegen. Ein umbenanntes Fach heißt anders als bestellt, da zählen nur die Blöcke.
 */
function isAlreadySaved(state, action) {
  const { blocks } = action.data; const { topic } = appReducer(state, action);
  const isSame = (name, saved, renamedAt) => (name === topic || renamedAt) && saved?.length === blocks.length && blocks.every((b, i) => saved[i]?.title === b.title && saved[i]?.content === b.content);
  return isSame(state.topic, state.blocks, state.renamedAt) || state.projects.some((p) => isSame(p?.topic, p?.blocks, p?.renamedAt));
}

export default function App() {
  // Zuerst übernehmen, dann lesen: Der bisherige Tab schreibt ab jetzt nichts mehr, der gelesene Stand ist der letzte.
  const [state, dispatch] = useReducer(appReducer, null, () => { claimTab(); return createInitialState(loadProject()); });
  const [tabActive, setTabActive] = useState(true);
  useEffect(() => watchActiveTab(setTabActive), []);

  // F009: Abgleich mit anderen Tabs/der PWA. Wird direkt nach dem Laden des Stands angelegt,
  // merkt sich damit die zu diesem Stand passende Revision.
  const tabSyncRef = useRef(null);
  if (tabSyncRef.current === null) tabSyncRef.current = createTabSync();
  const stateRef = useRef(state);
  stateRef.current = state;

  // Fach-Schutz (utils/projectGuard.js): Die Logzeile entsteht hier, der Reducer bleibt ohne Netzwerk.
  // Stabil (leere Abhängigkeiten) und liest den aktuellen Stand aus stateRef.
  const dispatchGuarded = useCallback((action) => {
    reportProjectGuard(guardedBlocksFor(stateRef.current, action));
    dispatch(action);
  }, []);

  // Chronobiology-basierter Dusk-Modus: ab 20:00 Uhr → Amber-Palette
  // Basis: Bijlenga et al. 2019 — DSPS bei 73% der ADHS-Erwachsenen
  useChronoBias();

  // F016: Screen-Name für Fehlermeldungen merken (nur der Name, nie Inhalte).
  useEffect(() => { setReportScreen(state.screen); }, [state.screen]);

  // Doppeltippen: Der zweite Tipp soll nicht den Knopf des nächsten Bildschirms auslösen. In der Fangphase, damit
  // kein Knopf ihn sieht; stopPropagation reicht (das Karten-Menü lauscht selbst am document).
  useEffect(() => {
    const isStrayTap = createDoubleTapGuard();
    const onClick = (e) => { if (isStrayTap(e)) { e.stopPropagation(); e.preventDefault(); } };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, []);

  // F021: Session-Chunk im Leerlauf vorladen, sobald der Nutzer auf Dashboard/Willkommen ist
  // (dort startet er den nächsten Block). Reines Laden einer statischen Datei, kein API-Aufruf.
  useEffect(() => {
    if (state.screen !== SCREENS.DASHBOARD && state.screen !== SCREENS.WELCOME_BACK) return undefined;
    const run = () => { loadSessionScreen().catch(() => {}); };
    if (typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback(run, { timeout: PREFETCH_SESSION_TIMEOUT_MS });
      return () => window.cancelIdleCallback?.(id);
    }
    const t = setTimeout(run, PREFETCH_SESSION_TIMEOUT_MS);
    return () => clearTimeout(t);
  }, [state.screen]);

  // Wird von SessionScreen gemeldet: true während einer Phase mit eigenem
  // Header (CardLearningPhase, ExplainChatPhase, CheckUnderstandingPhase), die
  // sonst mit der fixed positionierten LumoWordmark kollidieren würde.
  const [sessionHasOwnHeader, setSessionHasOwnHeader] = useState(false);

  // „Onboarding neu starten“: das Intro trotz gespeicherter Fächer noch einmal zeigen (wird nicht gespeichert).
  const [replayIntro, setReplayIntro] = useState(false);
  useEffect(() => { if (state.screen !== SCREENS.ONBOARDING) setReplayIntro(false); }, [state.screen]);

  // Neu geladen oder wieder geöffnet, während eine Analyse lief: Ergebnis abholen (utils/analysisJob.js). Gelingt das nicht oder
  // geht es zurück ins Formular, einmal sagen, was mit dem Material ist (InterruptedNotice): null | 'gone' | 'material'
  const [resumeNumber] = useState(pendingAnalysis);
  const [interrupted, setInterrupted] = useState(null);
  const [analysis, setAnalysis] = useState({}); // für die Warteseite: { state, long, offline }
  const landedRef = useRef(null); // Nummer der Analyse, deren Ergebnis im Stand ist, aber vielleicht noch nicht gespeichert

  // Impressum/Datenschutz — overlay über allem anderen, kein eigener Screen-State nötig
  const [showLegal, setShowLegal] = useState(false);

  // Cookie-Consent — ePrivacy-konform, muss vor Server-Sync angezeigt werden
  const { consent, accept, decline } = useCookieConsent();
  const showCookieBanner = consent === null;

  // Datenschutz aus Cookie-Banner heraus öffnen
  useEffect(() => {
    function handleLegalEvent() { setShowLegal(true); }
    window.addEventListener('lumo:show-legal', handleLegalEvent);
    return () => window.removeEventListener('lumo:show-legal', handleLegalEvent);
  }, []);

  // --dvh: Dynamic Viewport Height — korrigiert iOS-Bug wo 100vh die Tastatur
  // überlappt. visualViewport liefert die tatsächlich sichtbare Höhe.
  // Fallback: CSS dvh-Unit (iOS 15.4+) über --dvh: 100dvh in :root.
  useEffect(() => {
    function updateDvh() {
      const h = window.visualViewport?.height ?? window.innerHeight;
      document.documentElement.style.setProperty('--dvh', `${h}px`);
    }
    updateDvh();
    window.visualViewport?.addEventListener('resize', updateDvh);
    window.visualViewport?.addEventListener('scroll', updateDvh);
    window.addEventListener('resize', updateDvh);
    return () => {
      window.visualViewport?.removeEventListener('resize', updateDvh);
      window.visualViewport?.removeEventListener('scroll', updateDvh);
      window.removeEventListener('resize', updateDvh);
    };
  }, []);

  // Storage-Status für Warning Banner
  const [storageLayer, setStorageLayer] = useState(null); // null = noch nicht geprüft

  // Server-Sync-Fehler: wird true wenn syncToServer false zurückgibt (z. B. 413, Netzwerk)
  const [syncError, setSyncError] = useState(false);
  // Nr. 9: Speichern auf dem Gerät klappt gar nicht (localStorage UND IndexedDB werfen). Einmal je Sitzung.
  const [storageBlocked, setStorageBlocked] = useState(false);
  const storageBlockedShownRef = useRef(false);
  const lastLocalSaveOkRef = useRef(true);
  const lastSavedRef = useRef(null); // zuletzt gespeicherter Stand dieser Seite
  const idbHydrated = useRef(false);
  const [localLoaded, setLocalLoaded] = useState(false); // IndexedDB gelesen → erst dann mit dem Server abgleichen

  const syncRef = useRef(null);
  if (syncRef.current === null) {
    syncRef.current = createSyncController({
      load: loadServerState,
      send: sendServerState,
      merge: mergeStates,
      getSnapshot: () => buildSnapshot(stateRef.current),
      canApply: () => canApplyServerState(stateRef.current),
      apply: (merged) => dispatch({ type: 'APPLY_SERVER_STATE', payload: merged }),
      // Zähler-Anzeige = Server-Wert (zählt auch Neu-Analysen), unabhängig vom Abgleich
      onServerState: (s) => dispatch({ type: 'SERVER_BLOCKS_TOTAL', total: s.blocksAnalyzedTotal }),
      onError: () => setSyncError(true),
      // Nur mit Einwilligung (ePrivacy), nie, während lokale Daten gelöscht werden, und nur aus dem aktiven Tab
      allowed: () => {
        if (areStorageWritesBlocked() || !isActiveTab()) return false;
        try { return localStorage.getItem('lumo_cookie_consent') === 'accepted'; } catch { return false; }
      },
      storage: { getItem: (k) => localStorage.getItem(k), setItem: (k, v) => { if (isActiveTab()) localStorage.setItem(k, v); }, removeItem: (k) => { if (isActiveTab()) localStorage.removeItem(k); } },
    });
  }
  const idbDebounceRef = useRef(null); // P-FE-01: Debounce für IDB-Write

  // Beim ersten Render:
  // 1. requestPersistentStorage — einmalig, erhöht Schutz vor Browser-Eviction
  // 2. loadProjectAsync — IDB-Daten laden und State ggf. aktualisieren
  // 3. getStorageStatus — Layer für Warning Banner ermitteln
  useEffect(() => {
    let cancelled = false;

    async function initStorage() {
      // Persist-Anfrage (siehe storage.js). NICHT awaiten: Browser mit eigenem Dialog (z. B. Firefox)
      // lassen das Promise offen, bis der Nutzer antwortet – IDB-Hydration und Server-Abgleich
      // dürfen darauf nicht warten.
      requestPersistentStorage().catch(() => {});

      // IDB-Hydration: Wenn IDB Daten enthält die neuer/vollständiger sind,
      // State übernehmen. Da useReducer mit loadProject() (sync localStorage)
      // initialisiert wurde, ist dieser Step ein Upgrade, kein Ersteinstieg.
      if (!idbHydrated.current) {
        idbHydrated.current = true;
        // Nr. 10: Gerade importiertes Backup ist der neueste Stand. Ohne diese Markierung übernahm der Start
        // den alten IndexedDB- oder Server-Stand, sobald dieser mehr Blöcke hatte – der Import war still weg.
        // Die Markierung gilt genau einen Start; der normale Speicher-Effekt schreibt danach IDB und Server.
        const importPending = (() => { try { return localStorage.getItem(IMPORT_PENDING_KEY); } catch { return null; } })();
        if (importPending) { try { localStorage.removeItem(IMPORT_PENDING_KEY); } catch { /* gesperrt */ } }
        if (!importPending) {
          try {
            const idbData = await loadProjectAsync();
            if (!cancelled && idbData) {
              dispatch({ type: 'HYDRATE_FROM_STORAGE', payload: idbData });
            }
          } catch {
            // IDB nicht verfügbar — localStorage-Init reicht
          }
        }

        // Bewertungen aus einer Runde, die nicht zu Ende kam (neu geladen, abgestürzt), jetzt nachholen.
        dispatch({ type: 'APPLY_LEFT_ROUNDS', now: Date.now() });
        // Gerade importiertes Backup: Es ist der neue Stand, auch auf dem Server.
        if (importPending) syncRef.current.markReplace({ force: true });
        // Der Server-Abgleich folgt im Effekt unten (erst nach Einwilligung).
        setLocalLoaded(true);
      }

      // Storage-Status für Warning Banner
      try {
        const status = await getStorageStatus();
        if (!cancelled) setStorageLayer(status.layer);
      } catch {
        if (!cancelled) setStorageLayer('localStorage');
      }
    }

    initStorage();
    return () => { cancelled = true; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Server-Abgleich: erst laden und auswerten, dann darf geschrieben werden. Läuft beim Start und auch,
  // wenn die Einwilligung erst später kommt (z. B. nach verlorenem lokalem Speicher).
  useEffect(() => { if (localLoaded && consent === 'accepted') syncRef.current.connect(); }, [localLoaded, consent, tabActive]);
  useEffect(() => { syncRef.current.screenChanged(); }, [state.screen]);
  useEffect(() => {
    const onOnline = () => syncRef.current.online();
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, []);

  useEffect(() => {
    const interval = startKeepAlive();
    return () => clearInterval(interval);
  }, []);

  const [isOnline, setIsOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    function handleOnline() {
      clearTimeout(offlineTimer);
      setIsOnline(true);
    }
    // 'offline' feuert auf manchen Geräten kurz beim Netzwechsel oder wenn der
    // Tab aus dem Hintergrund kommt, obwohl die Verbindung steht. Das Banner
    // erscheint deshalb erst, wenn navigator.onLine nach 2 s immer noch false ist.
    let offlineTimer = null;
    function handleOffline() {
      clearTimeout(offlineTimer);
      offlineTimer = setTimeout(() => setIsOnline(navigator.onLine), OFFLINE_CONFIRM_DELAY_MS);
    }
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      clearTimeout(offlineTimer);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // F009: Wird ein anderer Tab aktiv bzw. ändert er den Stand, Stand sofort übernehmen –
  // außer mitten in einer Session (dort greift der Schutz beim nächsten Speichern, damit sich
  // unter dem Nutzer nichts verschiebt).
  useEffect(() => {
    function checkOtherTabs() {
      const s = stateRef.current;
      if (!isActiveTab()) return; // „Hier weitermachen“ holt den neuesten Stand
      if (s.screen === SCREENS.SESSION) return;
      const res = tabSyncRef.current.checkIncoming(buildSnapshot(s));
      if (res.adopt) dispatch({ type: 'ADOPT_SNAPSHOT', payload: res.snapshot });
    }
    function onStorage(e) {
      if (e.key === 'lumo_project_rev') checkOtherTabs();
    }
    function onVisible() {
      if (document.visibilityState === 'visible') checkOtherTabs();
    }
    window.addEventListener('storage', onStorage);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('storage', onStorage);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  // Löscht ein anderer Tab die lokalen Daten („Daten auf diesem Gerät löschen“), hört dieser Tab auf zu
  // schreiben (sonst käme der Stand zurück) und lädt neu, sobald das Löschen fertig ist.
  useEffect(() => listenForLocalDelete({ onDone: () => window.location.reload() }), []);

  useEffect(() => {
    // Beim Löschen der lokalen Daten nichts zurückschreiben (auch nicht rev-Schlüssel oder Server-Sync)
    if (areStorageWritesBlocked()) return;
    if (!isActiveTab()) return; // Nach „Hier weitermachen“ wird nachgeholt: `tabActive` steht in der Liste unten
    // Immer persistieren, auch wenn blocks/projects gerade leer sind (z. B.
    // nach dem Löschen des letzten Projekts) – loadProject() entscheidet beim
    // nächsten Start anhand des Inhalts, ob der gespeicherte Stand gültig ist (auch nur Karten oder Zähler).
    const snapshot = buildSnapshot(state);

    // F009: Hat ein anderer Tab seit unserem letzten Stand geschrieben, NICHT blind
    // überschreiben: neueren Stand übernehmen (oder den eigenen behalten, falls er mehr
    // Fortschritt hat). Bei 'skip' wird weder lokal noch zum Server geschrieben.
    const guard = tabSyncRef.current.beforeSave(snapshot);
    if (guard.adopt) dispatch({ type: 'ADOPT_SNAPSHOT', payload: guard.snapshot });
    if (guard.action !== 'write') return;

    noteRatings(state.ratingLog); // nur von Belang, solange IndexedDB nicht gelesen ist (storage.js)
    // Sync: sofortiger localStorage-Write (Sicherheitsnetz, kein IDB-Overhead)
    lastLocalSaveOkRef.current = saveProject(snapshot) !== false;
    // Schon ein nur geöffneter Tab ändert etwas: Er holt den Blöcke-Zähler vom Server und eine offene Kartenrunde nach.
    // Zählte das für andere Tabs als Änderung, lüde der erste bei „Hier weitermachen“ neu: Angefangener Text, laufende
    // Analyse oder der Platz in der Runde wären weg. So gilt dort sein eigener Stand weiter, samt der offenen Runde –
    // auch dann zählt jede Bewertung einmal.
    const before = lastSavedRef.current;
    const caughtUp = before?.pendingRounds && !snapshot.pendingRounds && !before.pendingRounds.some(isOwnRound);
    const quiet = caughtUp ? ['blocksAnalyzedTotal', 'pendingRounds', 'flashcards'] : ['blocksAnalyzedTotal'];
    const nothingNew = Boolean(before) && Object.keys(snapshot).every((k) => snapshot[k] === before[k] || quiet.includes(k));
    lastSavedRef.current = snapshot;
    // Erst wenn das Ergebnis der Analyse auf dem Gerät steht, vergessen App und Server den Auftrag. Bis dahin holt es ein Neuladen wieder ab.
    const landed = state.screen === SCREENS.ANALYZING ? null : landedRef.current;
    const settleAnalysis = () => {
      if (!landed || landedRef.current !== landed || !isActiveTab()) return; // Hat ein anderer Tab übernommen, räumt der auf
      landedRef.current = null;
      forgetAnalysis(landed);
      endAnalysis(landed, lumoApi);
    };
    if (lastLocalSaveOkRef.current) settleAnalysis();
    if (!nothingNew) {
      const changed = tabSyncRef.current.afterSave();
      if (changed || !lastLocalSaveOkRef.current) markChanged(); // voller Speicher: Der neue Stand steht nur in IndexedDB
    }

    // Async: IDB-Write debounced — P-FE-01: bei schnellen State-Updates (z. B.
    // Karteikarten-Flipping) wird nur der letzte Stand innerhalb von 300 ms
    // in IDB geschrieben. localStorage hält jeden Zwischenstand als Fallback. Ist es voll, gibt es diesen
    // Fallback nicht: Dann geht jeder Stand sofort nach IDB, sonst wäre er weg, wenn die Seite gleich zugeht.
    clearTimeout(idbDebounceRef.current);
    const saveAsync = () => {
      saveProjectAsync(snapshot)
        .then((idbOk) => {
          if (idbOk) settleAnalysis();
          // Beide Speicher gescheitert → ruhiger Hinweis, einmal je Ausfall (Nr. 9)
          if (!idbOk && !lastLocalSaveOkRef.current && !storageBlockedShownRef.current) {
            storageBlockedShownRef.current = true;
            setStorageBlocked(true);
          }
          if (lastSavedRef.current !== snapshot) return; // inzwischen gibt es einen neueren Stand, der sichert sich selbst
          if (idbOk || lastLocalSaveOkRef.current) {
            storageBlockedShownRef.current = false;
            setStorageBlocked(false);
            return;
          }
          // Oft ist es nur eine Störung. Ohne neuen Versuch ginge dieser Stand beim Schließen verloren, obwohl längst wieder Platz ist.
          idbDebounceRef.current = setTimeout(() => {
            lastLocalSaveOkRef.current = saveProject(snapshot) !== false;
            if (lastLocalSaveOkRef.current) settleAnalysis();
            saveAsync();
          }, SAVE_RETRY_MS);
        })
        .catch(() => {
          // IDB-Fehler allein sind nicht kritisch – localStorage ist der Fallback
        });
    };
    if (lastLocalSaveOkRef.current) idbDebounceRef.current = setTimeout(saveAsync, 300);
    else saveAsync();

    // Server-Sync — der Controller prüft die Einwilligung und ob schon abgeglichen ist.
    syncRef.current.save(snapshot);
  }, [state.topic, state.fileName, state.goalType, state.goalDate, state.sprintMode, state.blocks, state.recommendedOrder, state.subjectColor, state.learningStyle, state.subjectHistory, state.projects, state.activeProjectId, state.examResult, state.examResultAskedAt, state.blocksAnalyzedTotal, state.sessionsTotal, state.flashcards, state.pendingRounds, state.deletions, state.renamedAt, state.restoredAt, tabActive]);

  // ── Abgeleitete Werte — VOR allen useCallbacks, die sie referenzieren ────
  // WICHTIG: Diese Konstanten MÜSSEN vor den useCallback-Hooks stehen.
  // Vites Minifier/Bundler kann sonst eine Temporal Dead Zone (TDZ) erzeugen,
  // die in Production zu einem ReferenceError führt (auch wenn Dev-Mode funktioniert).
  const currentBlock = state.blocks.find((b) => b?.id === state.currentBlockId);
  const isWelcomeScreen = state.screen === SCREENS.ONBOARDING && state.onboardingStep === 1;
  // Nach einem Neuladen ist das Material weg: Dann gibt es nichts, was man noch einmal senden könnte.
  const hasMaterial = state.files.length > 0 || hasReadableText(state.materialText);

  // Kombinierter Handler für den neuen Screen 1+2:
  // Material-Payload kommt direkt aus OnboardingScreen1 und setzt
  // onboardingStep → 3 (überspringt den alten Screen 2).
  const handleMaterial = useCallback((payload) => {
    setReplayIntro(false);
    setInterrupted(null);
    dispatch({ type: 'SET_MATERIAL', ...payload });
  }, []);

  const handleStart = useCallback(({ subject, color, blocks } = {}) => {
    if (color) {
      dispatch({ type: 'SET_SUBJECT_COLOR', payload: color });
    }
    if (blocks) {
      dispatch({ type: 'UPDATE_BLOCKS_ORDER', payload: blocks });
    }
    dispatchGuarded({ type: 'CONFIRM_MATERIAL' });
  }, []);

  // Laufende Analyse: Abbruch-Funktion und die Werte von vorher (für „Zurück“ im Warte-Bildschirm).
  const analysisRef = useRef({ cancel: () => {}, prev: null });
  // Bestellen und abholen. Ohne `payload` läuft der Auftrag schon (Seite neu geladen): Dann ist das Material nicht mehr da.
  const followJob = useCallback((jobId, payload, prev, long) => {
    setAnalysis({ long });
    const resumed = !payload;
    const { cancel } = followAnalysis({
      jobId, payload, api: lumoApi, isActive: isActiveTab,
      onProgress: (p) => setAnalysis((a) => ({ ...a, ...p })),
      onDone: (data, order) => {
        const success = { type: 'ANALYSIS_SUCCESS', data, order };
        if (resumed && isAlreadySaved(stateRef.current, success)) {
          forgetAnalysis(jobId); endAnalysis(jobId, lumoApi);
          dispatch({ type: 'ANALYSIS_GONE' });
          return;
        }
        landedRef.current = jobId; // den Merker löscht der Speicher-Effekt
        dispatch(success);
      },
      onError: (err) => {
        forgetAnalysis(jobId);
        if (resumed) setInterrupted('material');
        dispatch({ type: 'ANALYSIS_ERROR', message: err.message });
      },
      onGone: () => {
        forgetAnalysis(jobId);
        if (resumed) setInterrupted('gone');
        dispatch(resumed ? { type: 'ANALYSIS_GONE' } : { type: 'ANALYSIS_ERROR', message: ANALYSIS_GONE_TEXT });
      },
    });
    analysisRef.current = { jobId, cancel, prev, resumed };
  }, []);
  // Erst wenn beide Gerätespeicher gelesen sind: Sonst landete das Ergebnis in einem Stand, der gleich noch wechselt. So lange steht die
  // Warteseite schon da (unten im Render).
  useEffect(() => {
    if (!localLoaded || !resumeNumber) return;
    const { goalType, goalDate, sprintMode } = stateRef.current;
    dispatch({ type: 'RESUME_ANALYSIS' });
    followJob(resumeNumber, null, { goalType, goalDate, sprintMode });
  }, [localLoaded]); // eslint-disable-line react-hooks/exhaustive-deps
  const runAnalysis = useCallback(
    (goalType, goalDate, sprintMode = false, learningStyle) => {
      analysisRef.current.cancel(); // eine ältere, noch laufende Analyse verwerfen
      const prev = { goalType: state.goalType, goalDate: state.goalDate, sprintMode: state.sprintMode };
      dispatch({ type: 'START_ANALYSIS', goalType, goalDate, sprintMode });
      // Erst jetzt entsteht der Text: aus dem Textfeld und allen TXT, die noch in der Liste stehen (utils/material.js)
      const { materialText, pdfs } = composeMaterial(state.materialText, state.files);
      const jobId = newAnalysisNumber();
      rememberAnalysis(jobId); // vor dem Senden: Ein Neuladen findet den Auftrag auch, wenn die erste Antwort nie ankam
      followJob(jobId, {
        // Nr. 26: Thema ist optional, der Server verlangt eins → Ersatz (utils/topic.js)
        topic: resolveTopic(state.topic, state.files, state.fileName),
        materialText,
        files: pdfs.length ? pdfs : undefined,
        goalType,
        goalDate,
        sprintMode,
        learningStyle: learningStyle ?? state.learningStyle ?? undefined,
        subject: state.activeProjectId || '', // das Fach, für das bestellt wird
      }, prev, isLongMaterial(materialText, state.files.reduce((n, f) => n + (f.pages || 0), 0)));
    },
    [state.topic, state.materialText, state.files, state.fileName, state.goalType, state.goalDate, state.sprintMode, state.learningStyle, state.activeProjectId, followJob]
  );

  // Ausweg im Analyse-Warte-Bildschirm: zuerst abbrechen (der Server beendet dann den KI-Aufruf und zählt
  // keine Blöcke), dann wechseln. Eine späte Antwort ändert danach nichts mehr (analysisJob.js).
  const handleLeaveAnalysis = useCallback((toOverview = false) => {
    const { jobId, cancel, prev, resumed } = analysisRef.current;
    cancel();
    forgetAnalysis(jobId);
    const left = { type: 'ANALYSIS_CANCELLED', prev, toOverview };
    if (resumed && appReducer(stateRef.current, left).screen === SCREENS.ONBOARDING) setInterrupted('material'); // das Formular ist leer
    dispatch(left);
  }, []);

  const handleGoalConfirm = useCallback(
    ({ goalType, goalDate, learningStyle, sprintMode = false }) => {
      if (learningStyle) dispatch({ type: 'SET_LEARNING_STYLE', learningStyle });
      runAnalysis(goalType, goalDate, sprintMode, learningStyle);
    },
    [runAnalysis]
  );

  // Startet ein frisches Fach im Onboarding. Gespeicherte Projekte (state.projects) und alle Notizen bleiben davon unberührt.
  // Den Speicher hier nicht leeren: Beim zweiten „+ Neues Fach“ hintereinander ändert sich am Stand nichts, der
  // Speicher-Effekt schreibt also nichts zurück, und nach dem nächsten Öffnen war alles weg.
  const handleStartFreshProject = useCallback(() => {
    dispatch({ type: 'START_NEW_PROJECT' });
  }, []);

  // „Neues Fach“ in der Übersicht und auf dem Startbildschirm: direkt zum Formular. Das laufende Fach kommt vorher in
  // „Meine Fächer“, und „Zurück“ führt wieder dahin, woher man kam (appReducer.js, formOrigin).
  const handleNewProject = useCallback(() => {
    if (state.blocks.length > 0) {
      dispatchGuarded({ type: 'SAVE_CURRENT_PROJECT' });
    }
    dispatch({ type: 'START_NEW_PROJECT', from: state.screen });
  }, [state.blocks.length, state.screen]);

  const handleViewProjects = useCallback(() => {
    if (state.blocks.length > 0) {
      dispatchGuarded({ type: 'SAVE_CURRENT_PROJECT' });
    }
    dispatch({ type: 'VIEW_PROJECTS' });
  }, [state.blocks.length]);

  // P2-STATE-03: state.projects enthält Snapshots. Wenn ein Block abgeschlossen
  // wird (BLOCK_FINISHED), aktualisiert der Reducer nur state.blocks, NICHT
  // state.projects — der Snapshot wird erst bei SAVE_CURRENT_PROJECT gesetzt.
  // Damit ProjectsScreen immer aktuelle Blockzahlen sieht, mergen wir state.blocks
  // live für das aktive Projekt ein, ohne den Reducer anzutasten.
  const projectsForDisplay = useMemo(() => {
    if (!state.activeProjectId || !state.blocks.length) return state.projects;
    return state.projects.map(p =>
      p.id === state.activeProjectId
        ? { ...p, blocks: state.blocks }
        : p
    );
  }, [state.projects, state.blocks, state.activeProjectId]);

  // Anzeigen zeigen nur die Karten des aktuellen Fachs (utils/cardsOfSubject.js). Gespeichert, abgeglichen
  // und bewertet wird weiter über state.flashcards.
  const subjectCards = useMemo(
    () => cardsOfSubject(state.flashcards, state.activeProjectId, state.projects),
    [state.flashcards, state.activeProjectId, state.projects]
  );

  // Ein Fach heißt überall, wie der Nutzer es nennt, nie nach der geratenen Kategorie (utils/subjectNames.js)
  const subjects = useMemo(
    () => subjectsForDisplay(state),
    [state.topic, state.fileName, state.blocks, state.projects, state.activeProjectId, state.subjectColor] // eslint-disable-line react-hooks/exhaustive-deps
  );
  const handleRename = useCallback((name) => dispatchGuarded({ type: 'RENAME_SUBJECT', name }), []);

  const otherProjects = useMemo(
    () => state.projects.filter(p => p.id !== state.activeProjectId),
    [state.projects, state.activeProjectId]
  );

  const handleViewSettings = useCallback(() => {
    dispatch({ type: 'VIEW_SETTINGS' });
  }, []);

  const handleViewFlashcards = useCallback(() => {
    dispatch({ type: 'VIEW_FLASHCARDS' });
  }, []);

  // Streak nach echtem Block-Abschluss schreiben.
  // Wird in SessionScreen via onRecordCompletion ausgelöst – also nur wenn
  // der Nutzer einen Block wirklich durchgelernt hat, nicht beim bloßen Öffnen
  // der App. Schreibt direkt in localStorage (außerhalb des Reducers, weil
  // der Reducer pure bleiben soll).
  const handleRecordCompletion = useCallback((result) => {
    try {
      const today = new Date().toDateString();
      const raw = localStorage.getItem('lumo_streak');
      const streak = raw ? JSON.parse(raw) : { days: 0, lastDate: null };

      if (streak.lastDate !== today) {
        // Erster Block heute: Streak um 1 erhöhen (oder auf 1 setzen wenn neu)
        const newDays = streak.lastDate === new Date(Date.now() - 86400000).toDateString()
          ? streak.days + 1   // gestern gelernt → Streak läuft weiter
          : 1;                 // länger nicht gelernt → Streak startet neu bei 1
        if (isActiveTab()) localStorage.setItem('lumo_streak', JSON.stringify({ days: newDays, lastDate: today }));
      }
      // Wenn lastDate === today: bereits heute einen Block abgeschlossen – kein Update nötig
    } catch {
      // localStorage nicht verfügbar – still ignorieren
    }

    // P3-UX-01: Server-Streak synchronisieren. Der Server trackt Streak
    // geräteübergreifend; sein Wert ist autoritativer als localStorage.
    // Fire-and-forget: UI blockiert nicht, bei Netzwerkfehler greift der
    // lokale Wert als Fallback.
    // Nur mit Einwilligung: /api/state/streak ist eine Sync-Route und würde
    // sonst auch bei "Nur lokal" eine Server-Session samt Cookie anlegen.
    const cookieConsent = (() => { try { return localStorage.getItem('lumo_cookie_consent'); } catch { return null; } })();
    if (cookieConsent === 'accepted' && isActiveTab()) {
      syncStreak().then(serverStreak => {
        if (typeof serverStreak === 'number' && serverStreak > 0 && isActiveTab()) {
          try {
            localStorage.setItem('lumo_streak', JSON.stringify({
              days: serverStreak,
              lastDate: new Date().toDateString(),
            }));
          } catch {}
        }
      }).catch(() => {}); // Netzwerkfehler still ignorieren
    }

    dispatch({ type: 'BLOCK_FINISHED', blockId: currentBlock?.id, ...result });
  }, [currentBlock?.id]);

  // Session→FSRS Bridge
  // ─────────────────────────────────────────────────────────────────────────
  // Jede Bewertung der Kartenphase steht sofort als offene Runde im gespeicherten Stand. Wenn die Phase endet, sucht der
  // Reducer die passenden Karteikarten und rechnet ihre FSRS-Werte in einem Schritt (ratingJournal.js, rateTarget.js):
  // egal ob fertig, „frei nachfragen“ oder Pause. Beim Start folgt, was noch offen ist (APPLY_LEFT_ROUNDS oben).
  const handleRateCard = useCallback((round, concept, quality) => {
    dispatch({ type: 'RATE_CARD', round, concept, quality, at: Date.now() });
  }, []);
  const handleLeaveCards = useCallback((round) => {
    dispatch({ type: 'APPLY_ROUND', round, now: Date.now() });
  }, []);
  const handleSaveCardResults = useCallback((answerResults, retryResults, round) => {
    handleLeaveCards(round);
  }, [handleLeaveCards]);

  // Kartenphase fertig: Nach einer Pause geht der Block bei CHECK weiter (appReducer.js, CARDS_DONE)
  const handleCardsDone = useCallback(() => {
    dispatch({ type: 'CARDS_DONE', blockId: currentBlock?.id });
  }, [currentBlock?.id]);

  const handleExamResultDone = useCallback((result) => {
    dispatch({ type: 'SET_EXAM_RESULT', payload: result });
    dispatch({ type: 'RETURN_TO_DASHBOARD' });
  }, []);

  const handleExamResultDismiss = useCallback(() => {
    dispatch({ type: 'SET_EXAM_RESULT_ASKED' });
    dispatch({ type: 'RETURN_TO_DASHBOARD' });
  }, []);

  // Gleich geht es auf der Warteseite weiter; nicht vorher kurz etwas anderes zeigen.
  if (resumeNumber && !localLoaded) return <Suspense fallback={<LazyFallback />}><AnalyzingScreen /></Suspense>;

  return (
    <>
      {!tabActive && <InactiveTabNotice onContinue={continueHere} />}
      {/* Nur ausgeblendet, nicht entfernt: Laufende Analyse, Lerneinheit und angefangener Text bleiben für den Fall, dass
          es hier ohne Neuladen weitergeht. display: contents ist wie kein Rahmen (Höhen gelten weiter ab #root). */}
      <div style={{ display: tabActive ? 'contents' : 'none' }}>
      {/* LegalScreen überlagert alles — via showLegal aus jedem Screen erreichbar */}
      {showLegal && (
        <Suspense fallback={<LazyFallback />}>
          <main id="main-content" tabIndex={-1} style={LANDMARK_MAIN_STYLE}>
            <LegalScreen onBack={() => setShowLegal(false)} />
          </main>
        </Suspense>
      )}

      {!showLegal && (
        <Suspense fallback={<LazyFallback />}>
        <>
      {/* F017: Skip-Link – nur bei Tastaturfokus sichtbar (siehe .skip-link in app.css) */}
      <a href="#main-content" className="skip-link">Zum Inhalt springen</a>
      <UpdatePrompt />
      {!isOnline && <OfflineBanner />}
      {storageLayer === 'localStorage' && !storageBlocked && <StorageWarningBanner />}
      {storageBlocked && (
        <StorageBlockedNotice getSnapshot={() => buildSnapshot(stateRef.current)} onClose={() => setStorageBlocked(false)} />
      )}
      {syncError && (
        <div role="alert" style={{
          position: 'fixed', top: 0, left: 0, right: 0, zIndex: 9999,
          // Amber statt Rot (Kein-Rot-Regel): der Fortschritt ist lokal sicher,
          // es ist ein Hinweis, kein Alarm.
          background: 'var(--amber)', color: '#1a1206', textAlign: 'center', fontWeight: 600,
          padding: '10px 16px', fontSize: '14px', cursor: 'pointer',
        }} onClick={() => setSyncError(false)}>
          Abgleich mit dem Server gerade nicht möglich – dein Fortschritt ist auf diesem Gerät gesichert. Tippen zum Schließen.
        </div>
      )}
      <BetaFeedbackButton />

      {/* Cookie-Consent — ePrivacy Directive 2002/58/EC
          lumo_uid ist kein technisch notwendiger Cookie (App läuft lokal auch ohne).
          Consent muss vor dem ersten Cookie-Setzen eingeholt werden. */}
      {showCookieBanner && (
        <CookieConsent
          onAccept={accept}
          onDecline={decline}
        />
      )}

      {/* Im Formular steht der Hinweis über den Feldern, auf den Startansichten unten; wer weitergeht, braucht ihn nicht mehr */}
      {interrupted === 'gone' && [SCREENS.PROJECTS, SCREENS.WELCOME_BACK].includes(state.screen) && (
        <div className="error-toast"><InterruptedNotice kind={interrupted} onClose={() => setInterrupted(null)} /></div>
      )}

      {/* F017: Navigations-Landmark. Die Wordmark ist position: fixed, die nav selbst
          nimmt keinen Platz ein; bei ausgeblendeter Wordmark ist auch die nav weg. */}
      {!isWelcomeScreen && (
        <nav aria-label="Lumo Startseite" hidden={state.screen === SCREENS.SESSION && sessionHasOwnHeader}>
          <LumoWordmark
            // Während der Analyse führt er zur Übersicht und bricht wie „Zurück“ die Anfrage ab: Ohne Abbruch legte die späte Antwort
            // ihre Blöcke unter das inzwischen geöffnete Fach (tests/leave-analysis.test.js).
            onClick={() => (state.screen === SCREENS.ANALYZING ? handleLeaveAnalysis(true) : dispatch({ type: 'RETURN_TO_DASHBOARD' }))}
            hidden={state.screen === SCREENS.SESSION && sessionHasOwnHeader}
          />
        </nav>
      )}

      {/* F017: Hauptbereich. height: 100% wie #root, damit Prozent-Höhen in den Screens
          unverändert bleiben (kein Layout-Unterschied zu vorher). */}
      <main id="main-content" tabIndex={-1} style={LANDMARK_MAIN_STYLE}>

      {state.screen === SCREENS.WELCOME_BACK && (
        <WelcomeBackScreen
          blocks={state.blocks}
          flashcards={subjectCards}
          activeProjectId={state.activeProjectId}
          recommendedOrder={state.recommendedOrder}
          subjectHistory={state.subjectHistory}
          goalType={state.goalType}
          goalDate={state.goalDate}
          sprintMode={state.sprintMode}
          examResult={state.examResult}
          examResultAskedAt={state.examResultAskedAt}
          onStartBlock={(blockId) => dispatchGuarded({ type: 'START_BLOCK', blockId })}
          onViewBlockCards={(blockId) => dispatch({ type: 'VIEW_FLASHCARDS', blockId })}
          onGoToDashboard={() => dispatch({ type: 'RETURN_TO_DASHBOARD' })}
          onNewProject={handleNewProject}
          onAskExamResult={() => dispatch({ type: 'VIEW_EXAM_RESULT' })}
        />
      )}

      {/* Kombinierter Welcome + Material Screen (früher Screen 1 + 2 getrennt)
           Bug-Fix: Rückkehrende Nutzer (projects.length > 0) überspringen die
           Intro-Phasen s0–s3 und starten direkt im Form. Zurück-Button auf dem
           Form dispatcht BACK_TO_STEP2 → Projekteliste statt Welcome-Screen. */}
      {isWelcomeScreen && (
        <OnboardingScreen1
          onNext={handleMaterial}
          onShowLegal={() => setShowLegal(true)}
          skipIntro={(state.projects.length > 0 && !replayIntro) || state.formFilled || Boolean(interrupted)}
          onBack={state.projects.length > 0 || state.blocks.length > 0 ? () => dispatch({ type: 'BACK_TO_STEP2' }) : null}
          initial={state.formFilled ? state : null}
          error={state.error}
          onRetry={hasMaterial ? () => runAnalysis(state.goalType, state.goalDate, state.sprintMode) : undefined}
          onClearError={() => dispatch({ type: 'CLEAR_ERROR' })}
          notice={interrupted ? <InterruptedNotice kind={interrupted} onClose={() => setInterrupted(null)} /> : null}
        />
      )}

      {state.screen === SCREENS.ONBOARDING && state.onboardingStep === 3 && (
        <OnboardingScreen3
          onConfirm={handleGoalConfirm}
          onBack={() => dispatch({ type: 'BACK_TO_STEP2' })}
        />
      )}

      {state.screen === SCREENS.ANALYZING && <AnalyzingScreen {...analysis} onLeave={() => handleLeaveAnalysis()} leaveLabel={state.projects.length > 0 && state.blocks.length > 0 ? 'Zurück zur Übersicht' : 'Zurück'} />}

      {state.screen === SCREENS.MATERIAL_CONFIRMATION && (
        <MaterialConfirmationScreen
          blocks={state.blocks}
          totalBlocks={state.blocks.length}
          recommendedOrder={state.recommendedOrder}
          name={subjects[0].name}
          onRename={handleRename}
          onSetSubjectColor={(color) => dispatch({ type: 'SET_SUBJECT_COLOR', payload: color })}
          subject={state.blocks[0]?.subject}
          onStart={handleStart}
          onReanalyze={hasMaterial ? () => runAnalysis(state.goalType, state.goalDate, state.sprintMode) : undefined}
          onStartBlock={(blockId, color) => {
            if (color) dispatch({ type: 'SET_SUBJECT_COLOR', payload: color });
            dispatchGuarded({ type: 'START_BLOCK', blockId });
          }}
        />
      )}

      {state.screen === SCREENS.DASHBOARD && (
        <DashboardScreen
          blocks={state.blocks}
          recommendedOrder={state.recommendedOrder}
          goalType={state.goalType}
          goalDate={state.goalDate}
          sprintMode={state.sprintMode}
          onStartBlock={(blockId) => dispatchGuarded({ type: 'START_BLOCK', blockId })}
          onNewProject={handleNewProject}
          onViewWeakSpots={() => dispatch({ type: 'VIEW_WEAK_SPOTS' })}
          onViewProjects={handleViewProjects}
          onSettings={handleViewSettings}
          blocksAnalyzedTotal={state.blocksAnalyzedTotal}
          flashcardsCount={subjectCards.length}
          flashcards={subjectCards}
          // Aktives Projekt ausnehmen: seine Blöcke kommen schon über `blocks`,
          // sonst zählt das Dashboard sie in den Gesamtwerten doppelt.
          projects={otherProjects}
          onViewFlashcards={handleViewFlashcards}
          topic={subjects[0].name}
          onRename={handleRename}
          subjectColor={state.subjectColor}
          onSetSubjectColor={(color) => dispatch({ type: 'SET_SUBJECT_COLOR', payload: color })}
        />
      )}

      {state.screen === SCREENS.FLASHCARDS && (
        <FlashcardScreen
          flashcards={subjectCards}
          subjects={subjects}
          block={state.blocks.find((b) => b && b.id === state.flashcardBlockId)}
          activeProjectId={state.activeProjectId}
          onUpdateFlashcard={(id, updates, quality) => dispatch({ type: 'UPDATE_FLASHCARD', payload: { id, updates, quality } })}
          onUpdateFlashcardsBatch={(updates) => dispatch({ type: 'UPDATE_FLASHCARDS_BATCH', payload: updates })}
          onRemoveFlashcard={(id) => { syncRef.current.markReplace(); dispatch({ type: 'REMOVE_FLASHCARD', payload: id }); }}
          onBack={() => dispatch({ type: 'RETURN_TO_DASHBOARD' })}
        />
      )}

      {state.screen === SCREENS.SETTINGS && (
        <SettingsScreen
          onBack={() => dispatch({ type: 'RETURN_TO_DASHBOARD' })}
          onResetOnboarding={() => { setReplayIntro(true); dispatchGuarded({ type: 'RESET_TO_ONBOARDING' }); }}
          blocksAnalyzedTotal={state.blocksAnalyzedTotal}
          subjectIds={[state.activeProjectId, ...state.projects.map((p) => p?.id)].filter(Boolean)}
          onShowLegal={() => setShowLegal(true)}
        />
      )}

      {state.screen === SCREENS.PROJECTS && (
        <ProjectsScreen
          projects={projectsForDisplay}
          allCards={state.flashcards}
          onLoad={(id) => dispatch({ type: 'LOAD_PROJECT', payload: id })}
          onNew={handleStartFreshProject}
          onDelete={(id) => { syncRef.current.markReplace(); deleteNotesOf(id); dispatch({ type: 'DELETE_PROJECT', payload: id }); }}
        />
      )}

      {state.screen === SCREENS.EXAM_RESULT && (
        <ExamResultScreen
          onDone={handleExamResultDone}
          onDismiss={handleExamResultDismiss}
        />
      )}

      {state.screen === SCREENS.WEAK_SPOTS && (
        <WeakSpotsScreen
          blocks={state.blocks}
          flashcards={subjectCards}
          onBack={() => dispatch({ type: 'RETURN_TO_DASHBOARD' })}
          onStartBlock={(blockId) => dispatchGuarded({ type: 'START_BLOCK', blockId })}
          onViewFlashcards={handleViewFlashcards}
        />
      )}

      {state.screen === SCREENS.SESSION && currentBlock && (
        <Suspense fallback={<SessionFallback />}>
        <SessionScreen
          key={currentBlock.id}
          block={currentBlock}
          subjectName={subjects[0].name}
          blocks={state.blocks}
          flashcards={subjectCards}
          activeProjectId={state.activeProjectId}
          goalType={state.goalType}
          sprintMode={state.sprintMode}
          learningStyle={state.learningStyle}
          onTrackSubject={(subject) => dispatch({ type: 'TRACK_SUBJECT', payload: subject })}
          onAddFlashcards={(cards, projectId) => dispatchGuarded({ type: 'ADD_FLASHCARDS', payload: cards, projectId })}
          onRecordCompletion={handleRecordCompletion}
          onRateCard={handleRateCard}
          onSaveCardResults={handleSaveCardResults}
          onLeaveCards={handleLeaveCards}
          onCardsDone={handleCardsDone}
          onSaveCards={(cards) => dispatch({ type: 'SAVE_BLOCK_CARDS', payload: { blockId: currentBlock.id, cards } })}
          onPause={() => dispatch({ type: 'RETURN_TO_DASHBOARD' })}
          onStartBlock={(blockId) => dispatchGuarded({ type: 'START_BLOCK', blockId })}
          onHeaderVisibilityChange={setSessionHasOwnHeader}
        />
        </Suspense>
      )}
      </main>
        </>
        </Suspense>
      )}
      </div>
    </>
  );
}
