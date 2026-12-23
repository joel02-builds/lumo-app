import { lazy, Suspense, useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { appReducer, createInitialState, SCREENS } from './state/appReducer.js';
import { lumoApi } from './api/lumo.js';
import {
  loadProject,
  saveProject,
  clearProject,
  loadProjectAsync,
  saveProjectAsync,
  requestPersistentStorage,
  getStorageStatus,
} from './utils/projectStorage.js';
import { loadServerState, sendServerState, mergeStates, syncStreak } from './utils/serverSync.js';
import { createSyncController } from './utils/syncController.js';
import { IMPORT_PENDING_KEY, areStorageWritesBlocked } from './utils/storage.js';
import { listenForLocalDelete } from './utils/localDataDelete.js';
import { resolveTopic } from './utils/topic.js';
import { clearAllNotes } from './utils/notesStorage.js';
import { findRateTarget } from './utils/rateTarget.js';
import { startKeepAlive } from './utils/keepAlive.js';
import { startCardRequest } from './utils/cardRequest.js';
import { createDoubleTapGuard } from './utils/doubleTap.js';
import StorageWarningBanner from './components/StorageWarningBanner.jsx';
import StorageBlockedNotice from './components/StorageBlockedNotice.jsx';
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

import ErrorBanner from './components/ErrorBanner.jsx';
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
import { guardedBlocksFor, reportProjectGuard } from './utils/projectGuard.js';
import { calculateNextReview } from './utils/fsrs.js';
import { useChronoBias } from './hooks/useChronoBias.js';
import { createTabSync } from './utils/tabSync.js';

const OFFLINE_CONFIRM_DELAY_MS = 2000;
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
  };
}

/** Ansichten, in denen neue Daten niemanden stören. Alles andere (Lerneinheit, Karteikarten, Analyse,
 *  Bestätigung, Prüfungsergebnis, Formular mit eigenem Stand) wartet. */
const CALM_SCREENS = [SCREENS.DASHBOARD, SCREENS.WELCOME_BACK, SCREENS.PROJECTS, SCREENS.SETTINGS, SCREENS.WEAK_SPOTS];
function canApplyServerState(s) {
  if (CALM_SCREENS.includes(s.screen)) return true;
  return s.screen === SCREENS.ONBOARDING && !s.blocks?.length && !s.projects?.length && !s.flashcards?.length;
}

export default function App() {
  const [state, dispatch] = useReducer(appReducer, null, () => createInitialState(loadProject()));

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
      // Nur mit Einwilligung (ePrivacy) und nie, während lokale Daten gelöscht werden
      allowed: () => {
        if (areStorageWritesBlocked()) return false;
        try { return localStorage.getItem('lumo_cookie_consent') === 'accepted'; } catch { return false; }
      },
      storage: { getItem: (k) => localStorage.getItem(k), setItem: (k, v) => localStorage.setItem(k, v), removeItem: (k) => localStorage.removeItem(k) },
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
  useEffect(() => { if (localLoaded && consent === 'accepted') syncRef.current.connect(); }, [localLoaded, consent]);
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

    // Sync: sofortiger localStorage-Write (Sicherheitsnetz, kein IDB-Overhead)
    lastLocalSaveOkRef.current = saveProject(snapshot) !== false;
    tabSyncRef.current.afterSave();

    // Async: IDB-Write debounced — P-FE-01: bei schnellen State-Updates (z. B.
    // Karteikarten-Flipping) wird nur der letzte Stand innerhalb von 300 ms
    // in IDB geschrieben. localStorage hält jeden Zwischenstand als Fallback.
    clearTimeout(idbDebounceRef.current);
    idbDebounceRef.current = setTimeout(() => {
      saveProjectAsync(snapshot)
        .then((idbOk) => {
          // Beide Speicher gescheitert → ruhiger Hinweis, einmal je Sitzung (Nr. 9)
          if (!idbOk && !lastLocalSaveOkRef.current && !storageBlockedShownRef.current) {
            storageBlockedShownRef.current = true;
            setStorageBlocked(true);
          }
        })
        .catch(() => {
          // IDB-Fehler allein sind nicht kritisch – localStorage ist der Fallback
        });
    }, 300);

    // Server-Sync — der Controller prüft die Einwilligung und ob schon abgeglichen ist.
    syncRef.current.save(snapshot);
  }, [state.topic, state.fileName, state.goalType, state.goalDate, state.sprintMode, state.blocks, state.recommendedOrder, state.subjectColor, state.learningStyle, state.subjectHistory, state.projects, state.activeProjectId, state.examResult, state.examResultAskedAt, state.blocksAnalyzedTotal, state.sessionsTotal, state.flashcards]);

  // ── Abgeleitete Werte — VOR allen useCallbacks, die sie referenzieren ────
  // WICHTIG: Diese Konstanten MÜSSEN vor den useCallback-Hooks stehen.
  // Vites Minifier/Bundler kann sonst eine Temporal Dead Zone (TDZ) erzeugen,
  // die in Production zu einem ReferenceError führt (auch wenn Dev-Mode funktioniert).
  const currentBlock = state.blocks.find((b) => b?.id === state.currentBlockId);
  const isWelcomeScreen = state.screen === SCREENS.ONBOARDING && state.onboardingStep === 1;

  // Kombinierter Handler für den neuen Screen 1+2:
  // Material-Payload kommt direkt aus OnboardingScreen1 und setzt
  // onboardingStep → 3 (überspringt den alten Screen 2).
  const handleMaterial = useCallback((payload) => {
    setReplayIntro(false);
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
  const runAnalysis = useCallback(
    (goalType, goalDate, sprintMode = false) => {
      analysisRef.current.cancel(); // eine ältere, noch laufende Analyse verwerfen
      const prev = { goalType: state.goalType, goalDate: state.goalDate, sprintMode: state.sprintMode };
      dispatch({ type: 'START_ANALYSIS', goalType, goalDate, sprintMode });
      const cancel = startCardRequest({
        payload: {
          // Nr. 26: Thema ist optional, der Server verlangt eins → Ersatz (utils/topic.js)
          topic: resolveTopic(state.topic, state.files, state.fileName),
          materialText: state.materialText,
          // Multi-file: send files array; server handles multiple PDFs.
          // Legacy single-file kept as fallback for older state shape.
          files: state.files?.length ? state.files : undefined,
          fileBase64: !state.files?.length ? state.fileBase64 : undefined,
          fileMediaType: !state.files?.length ? state.fileMediaType : undefined,
          goalType,
          goalDate,
          sprintMode,
        },
        request: lumoApi.analyzeMaterial,
        onCards: (data) => dispatch({ type: 'ANALYSIS_SUCCESS', data }),
        onError: (err) => dispatch({ type: 'ANALYSIS_ERROR', message: err.message }),
      });
      analysisRef.current = { cancel, prev };
    },
    [state.topic, state.materialText, state.files, state.fileBase64, state.fileMediaType, state.goalType, state.goalDate, state.sprintMode]
  );

  // Ausweg im Analyse-Warte-Bildschirm: zuerst abbrechen (der Server beendet dann den KI-Aufruf und zählt
  // keine Blöcke), dann wechseln. Eine späte Antwort ändert danach nichts mehr (startCardRequest).
  const handleLeaveAnalysis = useCallback(() => {
    const { cancel, prev } = analysisRef.current;
    cancel();
    dispatch({ type: 'ANALYSIS_CANCELLED', prev });
  }, []);

  const handleGoalConfirm = useCallback(
    ({ goalType, goalDate, learningStyle, sprintMode = false }) => {
      if (learningStyle) dispatch({ type: 'SET_LEARNING_STYLE', learningStyle });
      runAnalysis(goalType, goalDate, sprintMode);
    },
    [runAnalysis]
  );

  // Verwirft den aktiven Arbeitsstand endgültig (localStorage + Notizen) und
  // startet frisch im Onboarding. Gespeicherte Projekte (state.projects)
  // bleiben davon unberührt.
  const handleStartFreshProject = useCallback(() => {
    clearProject();
    clearAllNotes();
    dispatch({ type: 'START_NEW_PROJECT' });
  }, []);

  // "Neues Projekt": das aktuelle Projekt wird zuerst gesichert, damit es
  // nicht verloren geht. Gibt es dann (mit dem gerade gesicherten) bereits
  // Projekte, zeigt das die Projektübersicht statt sofort zu löschen.
  const handleNewProject = useCallback(() => {
    if (state.blocks.length > 0) {
      dispatchGuarded({ type: 'SAVE_CURRENT_PROJECT' });
    }
    if (state.projects.length > 0 || state.blocks.length > 0) {
      dispatch({ type: 'VIEW_PROJECTS' });
    } else {
      handleStartFreshProject();
    }
  }, [state.blocks.length, state.projects.length, handleStartFreshProject]);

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
        localStorage.setItem('lumo_streak', JSON.stringify({ days: newDays, lastDate: today }));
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
    if (cookieConsent === 'accepted') {
      syncStreak().then(serverStreak => {
        if (typeof serverStreak === 'number' && serverStreak > 0) {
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
  // Nach einer Lernsession gibt CardLearningPhase die Ergebnisse jeder Karte
  // weiter: { [concept]: quality }. Hier suchen wir die passenden Flashcards
  // im State und aktualisieren ihre FSRS-Werte.
  //
  // K-01: Rating-Mapping (FSRS-6, 4 Stufen):
  //   0 = Again → kurzes Intervall, Karte wird bald wiederholt
  //   1 = Hard  → etwas längeres Intervall
  //   2 = Good  → normales Intervall
  //   3 = Easy  → deutlich verlängertes Intervall
  //
  // Legacy-Fallback: boolean-Werte aus älteren Sessions werden toleriert.
  //
  // Matching: concept-String case-insensitive (rateTarget.js), dazu gleiches Fach, gleicher Block,
  // Art „verstehen“, nicht gemeistert, und nur bei genau einem Treffer.
  // retryResults: { [concept]: 'right' | 'wrong' | 'skipped' }
  // Wird empfangen und als Log-Kontext verwendet, aber nicht persistiert.
  const handleSaveCardResults = useCallback((answerResults, retryResults = {}) => {
    if (!answerResults || !state.flashcards?.length) return;
    const updates = [];
    for (const [concept, qualityOrLegacy] of Object.entries(answerResults)) {
      // Nur eine eindeutig passende Karte (Fach, Block, Art, Status), sonst wird nichts bewertet (rateTarget.js).
      const card = findRateTarget(state.flashcards, concept, {
        blockId: currentBlock?.id, blockTitle: currentBlock?.title, projectId: state.activeProjectId,
      });
      if (!card) continue;
      try {
        // K-01: 4-stufige Qualität; Legacy-boolean-Fallback für Abwärtskompatibilität
        const quality = typeof qualityOrLegacy === 'number'
          ? Math.max(0, Math.min(3, Math.round(qualityOrLegacy)))
          : (qualityOrLegacy ? 2 : 0);
        const updated = calculateNextReview(card, quality);
        if (updated._algorithm === 'fallback') {
          // Kein Lerninhalt, keine Nutzerantworten – nur technische IDs
          console.warn('[Lumo/FSRS] Fallback verwendet.', 'cardId:', card.id, '| reason:', updated._fallbackReason ?? 'unknown');
        }
        updates.push({ id: card.id, updates: updated });
      } catch (err) {
        // calculateNextReview sollte nach dem Fix keinen Fehler mehr werfen.
        // Defensiver outer catch für unerwartete Fälle – kein Lerninhalt geloggt.
        console.error('[Lumo/FSRS] Unerwarteter Fehler.', 'cardId:', card.id, '| err.name:', err?.name ?? 'unknown');
      }
    }
    // P-FE-02: Batch-Dispatch statt N einzelner UPDATE_FLASHCARD-Dispatches.
    // Spart N−1 Reducer-Läufe, N−1 Re-Renders und N−1 State-Serialisierungen.
    if (updates.length > 0) {
      dispatch({ type: 'UPDATE_FLASHCARDS_BATCH', payload: updates });
    }
  }, [state.flashcards, state.activeProjectId, currentBlock?.id, currentBlock?.title]);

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

  return (
    <>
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

      {/* F017: Navigations-Landmark. Die Wordmark ist position: fixed, die nav selbst
          nimmt keinen Platz ein; bei ausgeblendeter Wordmark ist auch die nav weg. */}
      {!isWelcomeScreen && (
        <nav aria-label="Lumo Startseite" hidden={state.screen === SCREENS.SESSION && sessionHasOwnHeader}>
          <LumoWordmark
            // Während der Analyse derselbe Ausweg wie „Zurück zur Übersicht“: Ohne Abbruch legte die späte Antwort
            // ihre Blöcke unter das inzwischen geöffnete Fach (tests/leave-analysis.test.js).
            onClick={() => (state.screen === SCREENS.ANALYZING ? handleLeaveAnalysis() : dispatch({ type: 'RETURN_TO_DASHBOARD' }))}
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
          skipIntro={state.projects.length > 0 && !replayIntro}
          onBack={state.projects.length > 0 ? () => dispatch({ type: 'BACK_TO_STEP2' }) : null}
        />
      )}

      {state.screen === SCREENS.ONBOARDING && state.onboardingStep === 3 && (
        <>
          <OnboardingScreen3
            onConfirm={handleGoalConfirm}
            onBack={() => dispatch({ type: 'BACK_TO_STEP2' })}
          />
          {state.error && (
            <div className="error-toast">
              <ErrorBanner
                message={state.error}
                onRetry={() => runAnalysis(state.goalType, state.goalDate, state.sprintMode)}
                onClose={() => dispatch({ type: 'CLEAR_ERROR' })}
              />
            </div>
          )}
        </>
      )}

      {state.screen === SCREENS.ANALYZING && <AnalyzingScreen onLeave={handleLeaveAnalysis} leaveLabel={state.projects.length > 0 ? 'Zurück zur Übersicht' : 'Zurück'} />}

      {state.screen === SCREENS.MATERIAL_CONFIRMATION && (
        <MaterialConfirmationScreen
          blocks={state.blocks}
          totalBlocks={state.blocks.length}
          recommendedOrder={state.recommendedOrder}
          subject={state.blocks[0]?.subject}
          onStart={handleStart}
          onReanalyze={() => runAnalysis(state.goalType, state.goalDate, state.sprintMode)}
          onStartBlock={(blockId) => dispatchGuarded({ type: 'START_BLOCK', blockId })}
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
          topic={state.topic}
          subjectColor={state.subjectColor}
          onSetSubjectColor={(color) => dispatch({ type: 'SET_SUBJECT_COLOR', payload: color })}
        />
      )}

      {state.screen === SCREENS.FLASHCARDS && (
        <FlashcardScreen
          flashcards={subjectCards}
          onUpdateFlashcard={(id, updates) => dispatch({ type: 'UPDATE_FLASHCARD', payload: { id, updates } })}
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
          onShowLegal={() => setShowLegal(true)}
        />
      )}

      {state.screen === SCREENS.PROJECTS && (
        <ProjectsScreen
          projects={projectsForDisplay}
          allCards={state.flashcards}
          onLoad={(id) => dispatch({ type: 'LOAD_PROJECT', payload: id })}
          onNew={handleStartFreshProject}
          onDelete={(id) => { syncRef.current.markReplace(); dispatch({ type: 'DELETE_PROJECT', payload: id }); }}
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
          blocks={state.blocks}
          flashcards={subjectCards}
          activeProjectId={state.activeProjectId}
          goalType={state.goalType}
          sprintMode={state.sprintMode}
          learningStyle={state.learningStyle}
          onTrackSubject={(subject) => dispatch({ type: 'TRACK_SUBJECT', payload: subject })}
          onAddFlashcards={(cards, projectId) => dispatchGuarded({ type: 'ADD_FLASHCARDS', payload: cards, projectId })}
          onRecordCompletion={handleRecordCompletion}
          onSaveCardResults={handleSaveCardResults}
          onCardsDone={handleCardsDone}
          onSaveCards={(cards) => dispatch({ type: 'SAVE_BLOCK_CARDS', payload: { blockId: currentBlock.id, cards } })}
          onPause={() => dispatch({ type: 'RETURN_TO_DASHBOARD' })}
          onHeaderVisibilityChange={setSessionHasOwnHeader}
        />
        </Suspense>
      )}
      </main>
        </>
        </Suspense>
      )}
    </>
  );
}
