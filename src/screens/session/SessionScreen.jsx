import { useCallback, useEffect, useRef, useState } from 'react';
import FocusRitualPhase from './FocusRitualPhase.jsx';
import CardLearningPhase from './CardLearningPhase.jsx';
import DepthChoicePhase from './DepthChoicePhase.jsx';
import ExplainChatPhase from './ExplainChatPhase.jsx';
import CheckUnderstandingPhase from './CheckUnderstandingPhase.jsx';
import BlockCompletePhase from './BlockCompletePhase.jsx';
import LernzettelScreen from './LernzettelScreen.jsx';
import ConceptMapScreen from './ConceptMapScreen.jsx';
import SessionSummaryScreen from './SessionSummaryScreen.jsx';
import MidSessionBreakScreen from './MidSessionBreakScreen.jsx';
import ElaborationPhase from './ElaborationPhase.jsx';
import SessionTimer from '../../components/SessionTimer.jsx';
import BreakSuggestionToast from '../../components/BreakSuggestionToast.jsx';
import { getBlockColor } from '../../utils/subjectColors.js';
import { toSessionMood } from '../../utils/sessionMood.js';
import { openCardsOfBlock } from '../../utils/cardLimits.js';
import { getReusableCards } from '../../utils/savedCards.js';
import { newRoundId } from '../../utils/ratingJournal.js';

const PHASES = {
  FOCUS_RITUAL: 'focus-ritual',
  ELABORATION: 'elaboration',  // Vorwissen-Aktivierung vor dem Lernen
  CARDS: 'cards',
  DEPTH_CHOICE: 'depth-choice',
  EXPLAIN: 'explain',
  CHECK: 'check',
  COMPLETE: 'complete',
  LERNZETTEL: 'lernzettel',
  CONCEPT_MAP: 'concept-map',
  SESSION_SUMMARY: 'session-summary',
};

// Standard-Pausenintervall (Evidenz: Dinges et al. 1987, Sweller 1988)
const DEFAULT_BREAK_INTERVAL_SECONDS = 20 * 60;
const MIN_BREAK_INTERVAL_SECONDS = 15 * 60; // bei sehr langen Blöcken kürzer
const MAX_BREAK_INTERVAL_SECONDS = 25 * 60; // bei kurzen Blöcken länger

/**
 * Adaptiver Break-Intervall basierend auf Block-Länge.
 *
 * Evidenz:
 * ─────────────────────────────────────────────────────────────────────────
 * Cognitive Load Theory (Sweller, 1988): Kognitive Überlastung entsteht
 *   schneller bei dichtem, komplexem Material. Break-Frequenz sollte
 *   an Materialdichte angepasst werden.
 *
 * Optimal rest timing (Dinges et al., 1987): Pausen nach 15–25 Minuten
 *   konsolidieren Gedächtnis effektiver als feste 20-Min-Intervalle.
 *
 * Adaptive Logik:
 * – Langer Block (>30 min): 15 Min Intervall (höhere kognitive Last)
 * – Kurzer Block (<10 min): 25 Min Intervall (weniger Dichte, User noch nicht müde)
 * – Mittel: 20 Min Standard
 *
 * ADHS-spezifisch:
 * – Fixe Timer wirken willkürlich und werden ignoriert
 * – Kontextbasierte Empfehlungen werden als relevanter wahrgenommen
 */
function getBreakIntervalSeconds(block) {
  const est = block?.estimatedMinutes;
  if (!est || est <= 0) return DEFAULT_BREAK_INTERVAL_SECONDS;
  if (est > 30) return MIN_BREAK_INTERVAL_SECONDS;   // 15 min
  if (est < 10) return MAX_BREAK_INTERVAL_SECONDS;   // 25 min
  // Lineare Interpolation zwischen 25 min (bei 10 min Block) und 15 min (bei 30 min Block):
  // breakMin = 25 - (est - 10) / (30 - 10) * (25 - 15) = 25 - (est-10)/2
  const breakMin = Math.round(25 - ((est - 10) / 2));
  return Math.max(MIN_BREAK_INTERVAL_SECONDS, Math.min(MAX_BREAK_INTERVAL_SECONDS, breakMin * 60));
}

// Owns the full flow for exactly one block. Mount with key={block.id} from
// the parent so a new block always starts with a clean phase state.
export default function SessionScreen({ block, blocks, flashcards, activeProjectId, goalType, sprintMode, learningStyle, onRecordCompletion, onSaveCards, onTrackSubject, onAddFlashcards, onRateCard, onSaveCardResults, onLeaveCards, onCardsDone, onPause, onHeaderVisibilityChange }) {
  // Pause nach den Karten: Der Merker am Block (CARDS_DONE) führt direkt zu CHECK. Beim Einhängen gemerkt,
  // weil er während der Sitzung gesetzt und beim Abschluss entfernt wird.
  const [resumed] = useState(() => Boolean(block?.cardsDone));
  const [phase, setPhase] = useState(resumed ? PHASES.CHECK : PHASES.FOCUS_RITUAL);
  const [depth, setDepth] = useState('simple');
  const [result, setResult] = useState(null);
  // Beim Wiedereinstieg gibt es keine Kartenphase, die die Karten meldet: Lernzettel und Abschluss brauchen sie trotzdem.
  const [sessionCards, setSessionCards] = useState(() => (resumed && getReusableCards(block)) || []);
  const [sessionStartTime] = useState(() => Date.now());
  // Wiederholung? Jetzt merken: Beim Betreten von COMPLETE wird der Block erledigt gesetzt (F003), danach
  // sähe auch der erste Abschluss wie eine Wiederholung aus.
  const [isRepeat] = useState(() => block?.status === 'completed');
  const [sessionMood, setSessionMood] = useState(null);
  const [cardProgress, setCardProgress] = useState({ current: 0, total: 0 });

  // Einmal pro Blocksession (dieser Screen wird mit key={block.id} neu
  // gemountet) melden, welches Fach gerade gelernt wird.
  useEffect(() => {
    if (block?.subject) onTrackSubject?.(block.subject);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [block?.id]);

  // Adaptiver Break-Intervall — basiert auf Block-Länge statt fixem 20-Min-Timer
  // (Evidenz: Sweller 1988 Cognitive Load Theory, Dinges et al. 1987)
  const breakIntervalSeconds = getBreakIntervalSeconds(block);

  // Pause-Empfehlung nach adaptiven Minuten, als Overlay statt Phasenwechsel
  // (siehe MidSessionBreakScreen), damit Chatverlauf/Antwort erhalten bleiben.
  const [lastPromptThreshold, setLastPromptThreshold] = useState(0);
  const [showMidBreak, setShowMidBreak] = useState(false);

  // Gemeinsamer Timer für Chat- und Abrufphase – zählt nur hoch, solange eine
  // dieser beiden Phasen aktiv ist, der Tab sichtbar ist UND keine Pause läuft.
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const timerActive =
    (phase === PHASES.CARDS || phase === PHASES.EXPLAIN || phase === PHASES.CHECK) && !showMidBreak;

  useEffect(() => {
    if (!timerActive) return undefined;
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') {
        setElapsedSeconds((s) => s + 1);
      }
    }, 1000);
    return () => clearInterval(interval);
  }, [timerActive]);

  // Phasen mit eigenem, kompaktem Header (CardLearningPhase, ExplainChatPhase)
  // sowie CheckUnderstandingPhase kollidieren mit der global fixed positionierten
  // LumoWordmark aus App.jsx – da SessionScreen sie selbst nicht rendert, muss
  // die Sichtbarkeits-Entscheidung an den Elternteil zurückgemeldet werden.
  // F027: FocusRitual und Elaboration haben einen eigenen fixierten "Zurück"-Knopf
  // oben links – genau dort, wo die Wordmark sitzt. Beide überlappten (gemessen bei 971 px Breite:
  // 66x31 px). Während dieser Phasen übernimmt der Zurück-Knopf
  // die Rolle der Wordmark, sie wird ausgeblendet.
  const hasOwnHeader =
    phase === PHASES.FOCUS_RITUAL ||
    phase === PHASES.ELABORATION ||
    phase === PHASES.CARDS ||
    phase === PHASES.EXPLAIN ||
    phase === PHASES.CHECK;
  useEffect(() => {
    onHeaderVisibilityChange?.(hasOwnHeader);
  }, [hasOwnHeader, onHeaderVisibilityChange]);

  const currentThreshold = Math.floor(elapsedSeconds / breakIntervalSeconds);
  const showBreakSuggestion = timerActive && currentThreshold > lastPromptThreshold && phase !== PHASES.CARDS;

  // SessionScreen re-rendert jede Sekunde (Timer). Ohne useCallback bekämen
  // ExplainChatPhase/CheckUnderstandingPhase bei jedem Tick eine NEUE onDone-
  // Referenz – deren eigene useEffect-Timer (z. B. der "Gut. Jetzt du."-Übergang)
  // würden dadurch jede Sekunde abgebrochen und neu gestartet, bevor sie je
  // ablaufen können. Stabile Referenzen sind hier kein Stil, sondern nötig.
  const handleExplainDone = useCallback(() => setPhase(PHASES.CHECK), []);
  const [roundId] = useState(newRoundId); // Runde der Kartenphase im gespeicherten Stand (ratingJournal.js)
  const cardsRatedRef = useRef(resumed); // schon bewertet („Karten nochmal ansehen“): nicht noch einmal speichern
  const handleCardsDone = useCallback((answerResults, retryResults = {}) => {
    // Session→FSRS Bridge: Lernergebnisse an App weitergeben, damit FSRS-Karten
    // aktualisiert werden (isGood=true → Rating.Good, false → Rating.Again).
    // retryResults ({ [concept]: 'right'|'wrong'|'skipped' }) wird nicht persistiert.
    if (!cardsRatedRef.current && answerResults && Object.keys(answerResults).length > 0) {
      onSaveCardResults?.(answerResults, retryResults, roundId);
    }
    cardsRatedRef.current = true;
    onCardsDone?.();
    setPhase(PHASES.CHECK);
  }, [onSaveCardResults, onCardsDone, roundId]);
  // Kartenphase verlassen, ohne fertig zu sein („frei nachfragen“, Pause): Was schon bewertet ist, zählt trotzdem.
  // Nach dem normalen Ende ist die Runde schon angewendet, dann ändert das nichts.
  const leaveCardsRef = useRef(null);
  leaveCardsRef.current = () => onLeaveCards?.(roundId);
  useEffect(() => (phase === PHASES.CARDS ? () => leaveCardsRef.current() : undefined), [phase]);
  const handleCheckDone = useCallback((r) => {
    setResult(r);
    setPhase(PHASES.COMPLETE);
  }, []);

  // F003: Abschluss sofort beim Betreten des COMPLETE-Screens auslösen,
  // nicht erst nach Button-Klick. Damit bleibt der Block auch dann completed,
  // wenn der Nutzer den Tab schließt oder neu lädt.
  //
  // completionFiredRef verhindert Doppel-Dispatch (React StrictMode führt
  // useEffect zweimal aus; auch idempotenter Reducer als zweite Sicherung).
  const completionFiredRef = useRef(false);
  useEffect(() => {
    if (phase !== PHASES.COMPLETE) return;
    if (completionFiredRef.current) return;
    completionFiredRef.current = true;
    onRecordCompletion(result);
  // onRecordCompletion ist stabil (useCallback in App.jsx), result ändert sich
  // nach dem Setzen durch handleCheckDone nicht mehr.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  if (phase === PHASES.FOCUS_RITUAL) {
    return (
      // P1-UX-01: onBack={onPause} ermöglicht Nutzer, die Session jederzeit
      // zu verlassen – auch während des Fokus-Rituals. onPause = RETURN_TO_DASHBOARD.
      <FocusRitualPhase
        onDone={() => setPhase(PHASES.ELABORATION)}
        block={block}
        allBlocks={blocks}
        onMoodSet={(ritualMood) => setSessionMood(toSessionMood(ritualMood))}
        sprintMode={sprintMode}
        onBack={onPause}
      />
    );
  }

  if (phase === PHASES.ELABORATION) {
    return (
      // P1-UX-01: onBack={onPause} für Elaboration – onSkip geht weiter zur
      // Lernphase, onBack verlässt die Session komplett. Beides nötig.
      <ElaborationPhase
        block={block}
        onDone={() => setPhase(PHASES.CARDS)}
        onSkip={() => setPhase(PHASES.CARDS)}
        onBack={onPause}
      />
    );
  }

  if (phase === PHASES.DEPTH_CHOICE) {
    return (
      <DepthChoicePhase
        onChoose={(chosenDepth) => {
          setDepth(chosenDepth);
          setPhase(PHASES.EXPLAIN);
        }}
      />
    );
  }

  if (phase === PHASES.COMPLETE) {
    return (
      <BlockCompletePhase
        block={block}
        goalType={goalType}
        result={result}
        cards={sessionCards}
        existingCards={openCardsOfBlock(flashcards, block, activeProjectId)}
        allCards={flashcards}
        isRepeat={isRepeat}
        projectId={activeProjectId}
        onAddFlashcards={onAddFlashcards}
        sprintMode={sprintMode}
        allBlocks={blocks}
        onContinue={() => setPhase(PHASES.LERNZETTEL)}
        onPause={() => onPause()}
      />
    );
  }

  if (phase === PHASES.LERNZETTEL) {
    return (
      <LernzettelScreen
        block={block}
        cards={sessionCards}
        goalType={goalType}
        subjectColor={getBlockColor(block)}
        onDone={() => setPhase(PHASES.SESSION_SUMMARY)}
        onShowConceptMap={() => setPhase(PHASES.CONCEPT_MAP)}
      />
    );
  }

  if (phase === PHASES.CONCEPT_MAP) {
    return (
      <ConceptMapScreen
        block={block}
        cards={sessionCards}
        onDone={() => setPhase(PHASES.SESSION_SUMMARY)}
      />
    );
  }

  if (phase === PHASES.SESSION_SUMMARY) {
    return (
      <SessionSummaryScreen
        block={block}
        evaluation={result}
        allBlocks={blocks}
        flashcards={flashcards}
        activeProjectId={activeProjectId}
        sessionMinutes={Math.round((Date.now() - sessionStartTime) / 60000)}
        onContinue={onPause}
        onPause={onPause}
      />
    );
  }

  // Zeit und Kartennummer als eigene Zeile: Jede Phase setzt sie unter ihren Kopf. Die Kartennummer gehört nur zum
  // Kartenteil: Wer „frei nachfragen“ wählt, verlässt ihn mitten in einer Karte, und der letzte Stand blieb stehen
  // („Karte 1 von 4“ im Chat, am Blockende und beim Ergebnis).
  const timeRow = timerActive ? (
    <SessionTimer seconds={elapsedSeconds} totalCards={cardProgress.total} completedCards={phase === PHASES.CARDS ? cardProgress.current : 0} />
  ) : null;

  return (
    <>
      {phase === PHASES.CARDS && (
        <CardLearningPhase
          block={block}
          projectId={activeProjectId}
          goalType={goalType}
          mood={sessionMood}
          learningStyle={learningStyle}
          elapsedSeconds={elapsedSeconds}
          timeRow={timeRow}
          onDone={handleCardsDone}
          onRate={resumed ? undefined : (concept, quality) => onRateCard?.(roundId, concept, quality)}
          onExit={onPause}
          onAskFreely={() => setPhase(PHASES.DEPTH_CHOICE)}
          onCardsReady={(cards, { reused = false } = {}) => {
            setSessionCards(cards);
            // Wiederverwendete Karten sind schon gespeichert – nicht erneut schreiben.
            if (!reused) onSaveCards?.(cards);
            setCardProgress({ current: 0, total: cards.length });
          }}
          onCardProgress={(current, total) => setCardProgress({ current, total })}
        />
      )}

      {phase === PHASES.EXPLAIN && (
        <ExplainChatPhase block={block} projectId={activeProjectId} depth={depth} onDone={handleExplainDone} onExit={onPause} timeRow={timeRow} />
      )}

      {phase === PHASES.CHECK && (
        <CheckUnderstandingPhase
          block={block}
          onDone={handleCheckDone}
          onExit={onPause}
          onReviewCards={resumed ? () => setPhase(PHASES.CARDS) : undefined}
          timeRow={timeRow}
        />
      )}

      {showBreakSuggestion && (
        <BreakSuggestionToast
          onBreak={() => {
            setLastPromptThreshold(currentThreshold);
            setShowMidBreak(true);
          }}
          onContinue={() => setLastPromptThreshold(currentThreshold)}
        />
      )}

      {showMidBreak && <MidSessionBreakScreen onContinue={() => setShowMidBreak(false)} />}
    </>
  );
}
