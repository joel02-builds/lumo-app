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
import WarmupPhase from './WarmupPhase.jsx';
import SessionTimer from '../../components/SessionTimer.jsx';
import BreakSuggestionToast from '../../components/BreakSuggestionToast.jsx';
import { getBlockColor } from '../../utils/subjectColors.js';
import { toSessionMood } from '../../utils/sessionMood.js';
import { openCardsOfBlock } from '../../utils/cardLimits.js';
import { getReusableCards } from '../../utils/savedCards.js';
import { newRoundId } from '../../utils/ratingJournal.js';
import { useBlockCards } from '../../hooks/useBlockCards.js';

const PHASES = {
  FOCUS_RITUAL: 'focus-ritual',
  WARMUP: 'warmup', // Warteseite, solange die Karten entstehen
  CARDS: 'cards',
  DEPTH_CHOICE: 'depth-choice',
  EXPLAIN: 'explain',
  CHECK: 'check',
  COMPLETE: 'complete',
  LERNZETTEL: 'lernzettel',
  CONCEPT_MAP: 'concept-map',
  SESSION_SUMMARY: 'session-summary',
};

// Nach so vielen Minuten schlägt Lumo eine Pause vor (Erfahrungswerte, nicht gemessen)
const DEFAULT_BREAK_INTERVAL_SECONDS = 20 * 60;
const MIN_BREAK_INTERVAL_SECONDS = 15 * 60; // bei sehr langen Blöcken kürzer
const MAX_BREAK_INTERVAL_SECONDS = 25 * 60; // bei kurzen Blöcken länger

/**
 * Pausenvorschlag nach Länge des Blocks: lange Blöcke (über 30 Min.) schon nach 15 Minuten, kurze (unter 10 Min.) erst nach
 * 25, dazwischen gleitend. Ein Vorschlag, der zum Block passt, wirkt weniger willkürlich als ein fester Takt.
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
export default function SessionScreen({ block, subjectName, blocks, flashcards, activeProjectId, goalType, sprintMode, learningStyle, onRecordCompletion, onSaveCards, onTrackSubject, onAddFlashcards, onRateCard, onSaveCardResults, onLeaveCards, onCardsDone, onPause, onStartBlock, onHeaderVisibilityChange }) {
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
  const [ritualMood, setRitualMood] = useState(null); // so, wie getippt (Satz auf der Warteseite)
  const sessionMood = ritualMood && toSessionMood(ritualMood);
  // Sofort sichern, nicht erst bei „Los geht's“: Wer die Warteseite danach verlässt oder neu lädt, braucht keinen zweiten Aufruf.
  const cardLoad = useBlockCards((cards) => { setSessionCards(cards); onSaveCards?.(cards); });
  const begunRef = useRef(false);

  // Der Tipp auf die Stimmung (oder „Überspringen“) startet den Block. Genau hier und nur hier werden Karten angefragt.
  function beginBlock(mood) {
    if (begunRef.current) return; // Doppeltipp auf dieselbe Kachel
    begunRef.current = true;
    setRitualMood(mood);
    // Einmal hier entscheiden: Kommt die Antwort an, stehen die neuen Karten sofort am Block, und die Warteseite spränge sonst weg.
    const saved = getReusableCards(block);
    if (saved) {
      setSessionCards(saved);
      setPhase(PHASES.CARDS);
      return;
    }
    cardLoad.start({
      blockTitle: block.title,
      blockContent: block.content,
      difficulty: block.difficulty,
      goalType,
      mood: toSessionMood(mood),
      learningStyle,
    });
    setPhase(PHASES.WARMUP);
  }

  function leaveBeforeCards() {
    // Zuerst abbrechen: Bis React den Bildschirm abbaut, könnte eine eintreffende Antwort sonst noch Karten speichern.
    cardLoad.cancel();
    onPause?.();
  }

  const [cardProgress, setCardProgress] = useState({ current: 0, total: 0 });

  // Einmal pro Blocksession (dieser Screen wird mit key={block.id} neu
  // gemountet) melden, welches Fach gerade gelernt wird.
  useEffect(() => {
    if (block?.subject) onTrackSubject?.(block.subject);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [block?.id]);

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
  // F027: Stimmung und Warteseite haben einen eigenen fixierten "Zurück"-Knopf
  // oben links – genau dort, wo die Wordmark sitzt. Beide überlappten (gemessen bei 971 px Breite:
  // 66x31 px). Während dieser Phasen übernimmt der Zurück-Knopf
  // die Rolle der Wordmark, sie wird ausgeblendet.
  const hasOwnHeader =
    phase === PHASES.FOCUS_RITUAL ||
    phase === PHASES.WARMUP ||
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
      <FocusRitualPhase onMood={beginBlock} onBack={leaveBeforeCards} />
    );
  }

  if (phase === PHASES.WARMUP) {
    return (
      <WarmupPhase
        block={block}
        allBlocks={blocks}
        mood={ritualMood}
        status={cardLoad.status}
        error={cardLoad.error}
        retryWait={cardLoad.retryWait}
        onRetry={cardLoad.retry}
        onStart={() => setPhase(PHASES.CARDS)}
        onBack={leaveBeforeCards}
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
        subjectName={subjectName}
        evaluation={result}
        allBlocks={blocks}
        flashcards={flashcards}
        activeProjectId={activeProjectId}
        sessionMinutes={Math.round((Date.now() - sessionStartTime) / 60000)}
        onStartBlock={onStartBlock}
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
          cards={sessionCards}
          projectId={activeProjectId}
          mood={sessionMood}
          elapsedSeconds={elapsedSeconds}
          timeRow={timeRow}
          onDone={handleCardsDone}
          onRate={resumed ? undefined : (concept, quality) => onRateCard?.(roundId, concept, quality)}
          onExit={onPause}
          onAskFreely={() => setPhase(PHASES.DEPTH_CHOICE)}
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
          // Ohne brauchbare gespeicherte Karten zurück an den Anfang: Neue gibt es nur nach dem Tipp auf die Stimmung.
          onReviewCards={resumed ? () => setPhase(sessionCards.length > 0 ? PHASES.CARDS : PHASES.FOCUS_RITUAL) : undefined}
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
