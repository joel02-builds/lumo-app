import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import LumoMascot from '../components/LumoMascot.jsx';
import ConfirmDeleteCard from '../components/ConfirmDeleteCard.jsx';
import {
  calculateNextReview,
  getDueCards,
  buildInterleavedQueue,
  getRetentionPercent,
  needsMigration,
  migrateSM2ToFSRS,
} from '../utils/fsrs.js';
import { displayDifficulty, difficultyRank } from '../utils/cardDifficulty.js';
import { formatUntil } from '../utils/reviewPreview.js';
import { dueTodayText, dueTomorrowText } from '../utils/countTexts.js';
import { canSpeak, stopSpeaking } from '../utils/speechOutput.js';
import { cardGroups, cardsOfBlock } from '../utils/cardsOfSubject.js';

const DIFFICULTY_COLORS = {
  leicht: '#3D9E6E',
  mittel: '#D4A843',
  schwer: '#C47A2B', // var(--amber) — ADHS-safe: kein Rot für Schwierigkeitsstufen
};

// ADHS-Design: var(--red) NIEMALS für Bewertungs-Optionen.
// "Keine Ahnung" ist ein normaler Lernmoment — kein Versagen.
// Rot bei Lernschwierigkeiten triggert emotionale Dysregulation genau dann,
// wenn der Nutzer ohnehin Schwierigkeiten hat (Barkley 2015: ADHS + Frustration).
// → Amber statt Rot: semantische Warnung ohne Alarm-Wirkung.
const QUALITY_OPTIONS = [
  { value: 0, label: 'Keine Ahnung', color: 'var(--amber)', bg: 'var(--amber-soft)' },
  { value: 1, label: 'Schwer',       color: 'var(--amber)', bg: 'var(--amber-soft)' },
  { value: 2, label: 'Mittel',       color: 'var(--gold)',  bg: 'var(--gold-soft)' },
  { value: 3, label: 'Leicht',       color: 'var(--green)', bg: 'var(--green-soft)' },
];

/**
 * Vorschau am Bewertungsknopf: wann FSRS die Karte bei dieser Bewertung wieder vorlegt (Nr. 15).
 * Aus nextReview (Minuten, Stunden, Tage) statt aus interval || 1. Nur Anzeige, nichts wird gespeichert.
 */
function getIntervalPreview(card, quality) {
  try {
    const now = new Date();
    const result = calculateNextReview(card, quality);
    return formatUntil(result.nextReview, now) || 'Gleich';
  } catch {
    return null;
  }
}

// ─── TTS Hook: Web Speech API ─────────────────────────────────────────────────
// Evidenz: Dual Coding Theory (Paivio, 1971) – auditive + visuelle Verarbeitung
// aktiviert verschiedene Gedächtniskanäle, stärkt Enkodierung.
// ADHS-spezifisch: TTS hilft Nutzern, die visuell-motorisch abgelenkt werden.
// Implementierung: Web Speech API (kein Server, kein Key, funktioniert offline).

function useTTS() {
  const [speaking, setSpeaking] = useState(false);
  const utteranceRef = useRef(null);

  const speak = useCallback((text) => {
    if (!canSpeak()) return;

    // Laufende Ausgabe stoppen
    stopSpeaking();

    if (speaking) {
      setSpeaking(false);
      return;
    }

    const utterance = new window.SpeechSynthesisUtterance(text);
    utterance.lang = 'de-DE';
    utterance.rate = 0.95;
    utterance.pitch = 1.0;
    utterance.volume = 1.0;

    // Bevorzugt deutsche Stimme wenn verfügbar
    const voices = window.speechSynthesis.getVoices() || [];
    const germanVoice = voices.find(v => v?.lang?.startsWith('de'));
    if (germanVoice) utterance.voice = germanVoice;

    utterance.onstart = () => setSpeaking(true);
    utterance.onend = () => setSpeaking(false);
    utterance.onerror = () => setSpeaking(false);

    utteranceRef.current = utterance;
    window.speechSynthesis.speak(utterance);
  }, [speaking]);

  const stop = useCallback(() => {
    stopSpeaking();
    setSpeaking(false);
  }, []);

  // Cleanup bei Unmount
  useEffect(() => stopSpeaking, []);

  const isSupported = canSpeak();

  return { speak, stop, speaking, isSupported };
}

function FlashCard({ card, group, onRate, onRemove }) {
  const [flipped, setFlipped] = useState(false);
  const [showHint, setShowHint] = useState(false);
  const { speak, speaking, isSupported: ttsSupported } = useTTS();
  const color = group.color;

  // FSRS Retention Prozentsatz anzeigen
  const retentionPct = getRetentionPercent(card);

  // Nr. 14/15: „In 10 Min.“, „In 1 Tag“, „In 3 Tagen“ statt „In 1 Tagen“; null = jetzt fällig
  const untilReview = card.nextReview ? formatUntil(card.nextReview, new Date(), { dative: true }) : null;

  return (
    <div style={{ width: '100%', maxWidth: '480px' }}>
      {/* Karte */}
      <div
        onClick={() => !flipped && setFlipped(true)}
        style={{
          width: '100%',
          minHeight: '200px',
          background: flipped ? 'var(--bg-card-bright)' : 'var(--bg-card)',
          borderRadius: '20px',
          border: `1px solid ${color}44`,
          borderTop: `4px solid ${color}`,
          padding: '24px',
          cursor: flipped ? 'default' : 'pointer',
          display: 'flex',
          flexDirection: 'column',
          gap: '12px',
          transition: 'background 0.3s ease',
          boxShadow: `0 4px 24px ${color}11`,
          position: 'relative',
        }}
      >
        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
            <span style={{
              fontSize: '10px',
              fontWeight: '700',
              letterSpacing: '1.5px',
              textTransform: 'uppercase',
              color,
            }}>
              {flipped ? '✓ Antwort' : '? Frage'}
            </span>
            {group.name && (
              <span style={{
                maxWidth: '180px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                fontSize: '10px',
                background: `${color}22`,
                color,
                padding: '2px 8px',
                borderRadius: '20px',
                fontWeight: '600',
              }}>
                {group.name}
              </span>
            )}
            <span style={{
              fontSize: '10px',
              background: `${DIFFICULTY_COLORS[displayDifficulty(card)]}22`,
              color: DIFFICULTY_COLORS[displayDifficulty(card)],
              padding: '2px 8px',
              borderRadius: '20px',
              fontWeight: '600',
            }}>
              {displayDifficulty(card)}
            </span>
          </div>
          <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
            {/* TTS: Vorlesen-Button */}
            {ttsSupported && (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  const text = flipped
                    ? `Antwort: ${card.answer}`
                    : `Frage: ${card.question}`;
                  speak(text);
                }}
                title={speaking ? 'Stopp' : 'Vorlesen'}
                style={{
                  background: speaking ? 'rgba(212,168,67,0.15)' : 'none',
                  border: speaking ? '1px solid var(--gold)' : 'none',
                  borderRadius: '8px',
                  color: speaking ? 'var(--gold)' : 'var(--text-secondary)',
                  cursor: 'pointer',
                  fontSize: '14px',
                  padding: '3px 6px',
                  flexShrink: 0,
                  transition: 'all 0.2s ease',
                }}
              >
                {speaking ? '⏹' : '🔊'}
              </button>
            )}
            <button
              aria-label="Karte löschen"
              onClick={(e) => { e.stopPropagation(); onRemove(card.id); }}
              style={{
                background: 'none', border: 'none',
                color: 'var(--text-secondary)', cursor: 'pointer',
                fontSize: '14px', padding: '2px', flexShrink: 0,
              }}
            >
              ✕
            </button>
          </div>
        </div>

        {/* Konzept */}
        <p style={{
          fontSize: '12px',
          color: 'var(--text-secondary)',
          margin: '0',
          fontWeight: '500',
        }}>
          {card.concept} · {card.blockTitle}
        </p>

        {/* Inhalt */}
        <p style={{
          fontSize: flipped ? '17px' : '19px',
          fontWeight: flipped ? '400' : '600',
          color: 'var(--text-primary)',
          lineHeight: '1.5',
          margin: '0',
          flex: 1,
        }}>
          {flipped ? card.answer : card.question}
        </p>

        {/* Flip-Hinweis */}
        {!flipped && (
          <p style={{
            fontSize: '12px',
            color: 'var(--text-secondary)',
            margin: '0',
            textAlign: 'center',
            fontStyle: 'italic',
          }}>
            Tippe zum Aufdecken
          </p>
        )}

        {/* FSRS Review-Info */}
        {!flipped && (card.fsrs || card.repetitions > 0) && (
          <div style={{
            position: 'absolute',
            bottom: '12px',
            right: '16px',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
          }}>
            {/* Retention-Indikator */}
            {retentionPct < 100 && (
              <div style={{
                fontSize: '11px',
                // ADHS: var(--red) NIE für Lernstatus — Amber als Frühwarnung ist ausreichend.
                // Retention <50% = noch lernend, kein Fehler → Amber, nicht Rot.
                color: retentionPct < 50 ? 'var(--amber)' : retentionPct < 80 ? 'var(--amber)' : 'var(--green)',
                fontWeight: '600',
              }}>
                {retentionPct}%
              </div>
            )}
            <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>
              {untilReview ? `In ${untilReview}` : 'Heute fällig'}
            </div>
          </div>
        )}
      </div>

      {/* Hint */}
      {!flipped && (
        <div style={{ textAlign: 'center', marginTop: '8px' }}>
          {!showHint ? (
            <button
              onClick={() => setShowHint(true)}
              style={{
                background: 'none', border: 'none',
                color: 'var(--text-secondary)', fontSize: '13px',
                cursor: 'pointer', textDecoration: 'underline',
              }}
            >
              Hinweis anzeigen
            </button>
          ) : (
            <p style={{
              fontSize: '13px', color: color,
              fontStyle: 'italic', margin: '0',
              padding: '8px 16px',
              background: `${color}11`,
              borderRadius: '8px',
              display: 'inline-block',
            }}>
              💡 {card.hint}
            </p>
          )}
        </div>
      )}

      {/* FSRS-6 Bewertung nach Aufdecken */}
      {flipped && (
        <div style={{
          display: 'grid',
          gridTemplateColumns: '1fr 1fr',
          gap: '8px',
          marginTop: '12px',
        }}>
          {QUALITY_OPTIONS.map(opt => {
            const preview = getIntervalPreview(card, opt.value);
            return (
              <button
                key={opt.value}
                onClick={() => {
                  const updates = calculateNextReview(card, opt.value);
                  onRate(card.id, updates, opt.value);
                }}
                style={{
                  background: opt.bg,
                  color: opt.color,
                  border: `1px solid color-mix(in srgb, ${opt.color} 27%, transparent)`,
                  borderRadius: '12px',
                  padding: '10px 12px',
                  fontSize: '14px',
                  fontWeight: '600',
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: '3px',
                }}
              >
                <span>{opt.label}</span>
                {preview && (
                  <span style={{
                    fontSize: '11px',
                    fontWeight: '400',
                    opacity: 0.75,
                  }}>
                    {preview}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ─── Subject-Change-Transition-Card ─────────────────────────────────────────
// Erscheint zwischen Karten verschiedener Fächer (Interleaving-Cue).
// Evidenz: Kornell & Bjork (2008) – Interleaving verbessert Transfer, aber
// überraschende Themenwechsel können desorientieren → sanfte Übergangskarte.

function SubjectTransitionCard({ fromSubject, toSubject, subjectColor, onContinue }) {
  return (
    <div style={{
      width: '100%',
      maxWidth: '400px',
      margin: '0 auto',
      background: 'var(--bg-card)',
      border: `2px solid ${subjectColor || 'var(--gold)'}`,
      borderRadius: '20px',
      padding: '28px 24px',
      textAlign: 'center',
      animation: 'fadeIn 0.3s ease',
    }}>
      <div style={{
        width: '44px',
        height: '44px',
        borderRadius: '50%',
        background: subjectColor ? `${subjectColor}22` : 'var(--gold-soft)',
        border: `2px solid ${subjectColor || 'var(--gold)'}`,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        margin: '0 auto 16px',
        fontSize: '20px',
      }}>
        🔀
      </div>

      <p style={{
        fontSize: '11px',
        fontWeight: '700',
        letterSpacing: '1.4px',
        textTransform: 'uppercase',
        color: subjectColor || 'var(--gold)',
        margin: '0 0 8px',
      }}>
        Themenwechsel
      </p>

      <h2 aria-level={1} style={{ fontSize: '18px', margin: '0 0 6px', lineHeight: '1.3', overflowWrap: 'anywhere' }}>
        Weiter mit: {toSubject}
      </h2>

      {fromSubject && (
        <p style={{ fontSize: '13px', color: 'var(--text-secondary)', margin: '0 0 20px', overflowWrap: 'anywhere' }}>
          Vorher: {fromSubject}
        </p>
      )}

      <p style={{
        fontSize: '13px',
        color: 'var(--text-secondary)',
        lineHeight: '1.5',
        margin: '0 0 20px',
        fontStyle: 'italic',
      }}>
        Zwischen Themen zu wechseln kann beim Behalten helfen.
      </p>

      <button
        onClick={onContinue}
        style={{
          background: subjectColor || 'var(--gold)',
          color: subjectColor ? '#fff' : '#1a1206',
          border: 'none',
          borderRadius: '12px',
          padding: '12px 28px',
          fontSize: '15px',
          fontWeight: '700',
          cursor: 'pointer',
          width: '100%',
        }}
      >
        Weiter →
      </button>
    </div>
  );
}

/** `block`: nur die Karten dieses Blocks, nach derselben Regel gezählt wie die Kachel, die hierher führt. */
export default function FlashcardScreen({ flashcards, subjects, block, activeProjectId, onUpdateFlashcard, onRemoveFlashcard, onBack }) {
  const [filter, setFilter] = useState('due');
  const [subjectFilter, setSubjectFilter] = useState(null); // Fach-Chip, null = alle Fächer
  const [showAll, setShowAll] = useState(false); // „Alle Karten zeigen“ hebt die Auswahl eines Blocks auf
  const onlyBlock = block && !showAll ? block : null;
  const [sortBy, setSortBy] = useState('interleaved');
  const [currentIndex, setCurrentIndex] = useState(0);
  const [sessionDone, setSessionDone] = useState(false);
  const [ratedCount, setRatedCount] = useState(0);
  const [queueIds, setQueueIds] = useState([]);
  // Interleaving Transition: zeigt Übergangs-Karte bei Fach-Wechsel
  const [confirmRemoveId, setConfirmRemoveId] = useState(null); // Karte, für die „Karte löschen?“ offen ist
  const [subjectTransition, setSubjectTransition] = useState(null); // {from, to, color} | null

  // SM-2 → FSRS Migration beim ersten Laden
  // Karten die noch kein `fsrs`-Feld haben werden einmalig migriert
  useEffect(() => {
    const toMigrate = flashcards.filter(needsMigration);
    if (toMigrate.length === 0) return;
    toMigrate.forEach(card => {
      const migrated = migrateSM2ToFSRS(card);
      onUpdateFlashcard(card.id, {
        fsrs: migrated.fsrs,
        _algorithm: 'fsrs6',
        _migratedFromSM2: true,
      });
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Fächer aus allen Karten, nicht aus den gefilterten: sonst verschwänden die übrigen Chips nach dem ersten Tipp.
  // Gibt es das gewählte Fach nicht mehr (letzte Karte gelöscht), gilt der Filter als aus.
  const groupOf = useMemo(() => cardGroups(subjects), [subjects]);
  const subjectGroups = [...new Map(flashcards.map((c) => [groupOf(c).key, groupOf(c)])).values()];
  const activeSubject = subjectGroups.length > 1 && subjectGroups.some((g) => g.key === subjectFilter) ? subjectFilter : null;
  // Eine Grundmenge für Kacheln, Zähler und Reihenfolge – vorher zählte jede Stelle anders.
  const baseCards = useMemo(
    () => (onlyBlock ? cardsOfBlock(flashcards, onlyBlock, activeProjectId)
      : activeSubject ? flashcards.filter(c => groupOf(c).key === activeSubject) : flashcards),
    [flashcards, groupOf, activeSubject, onlyBlock, activeProjectId],
  );

  const dueCards = useMemo(() => getDueCards(baseCards), [baseCards]);

  const filteredCards = useMemo(() => {
    let cards = filter === 'due' ? dueCards
      : filter === 'all' ? baseCards
      : filter === 'mastered' ? baseCards.filter(c => c.status === 'mastered')
      : baseCards.filter(c => c.status === filter);

    if (sortBy === 'interleaved') {
      // Graduated Interleaving: Round-Robin über Subjects, schwer zuerst
      cards = buildInterleavedQueue(cards, (c) => groupOf(c).key);
    } else if (sortBy === 'subject') {
      cards = [...cards].sort((a, b) => groupOf(a).name.localeCompare(groupOf(b).name) || groupOf(a).key.localeCompare(groupOf(b).key));
    } else if (sortBy === 'difficulty') {
      cards = [...cards].sort((a, b) => difficultyRank(a) - difficultyRank(b));
    } else if (sortBy === 'due') {
      cards = [...cards].sort((a, b) => new Date(a.nextReview || 0) - new Date(b.nextReview || 0));
    }

    return cards;
  }, [baseCards, filter, sortBy, dueCards, groupOf]);

  // Die Session-Reihenfolge wird beim Wechsel von Filter/Sortierung einmalig
  // eingefroren (nur die IDs, nicht die Karteninhalte selbst): würde man die
  // Warteschlange stattdessen bei jedem Render aus filteredCards ableiten,
  // würde eine bewertete Karte (z. B. Filter "Fällig") direkt aus der Liste
  // fallen sobald ihr nextReview in der Zukunft liegt – wodurch currentIndex+1
  // auf die eigentlich nächste, noch unbewertete Karte zeigt und diese
  // übersprungen wird, statt sie anzuzeigen.
  useEffect(() => {
    setQueueIds(filteredCards.map(c => c.id));
    setCurrentIndex(0);
    setSessionDone(false);
    setRatedCount(0);
    setSubjectTransition(null); // sonst springt eine offene Übergangskarte an eine Stelle der alten Reihenfolge
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter, sortBy, activeSubject, onlyBlock?.id]);

  // P-FE-07: Memoized – verhindert unnötige Array-Neuberechnungen bei jedem Re-render
  const activeQueue = useMemo(
    () => queueIds.map(id => flashcards.find(c => c.id === id)).filter(Boolean),
    [queueIds, flashcards],
  );
  const currentCard = activeQueue[currentIndex];
  const total = activeQueue.length;

  function handleRate(id, updates, quality) {
    onUpdateFlashcard(id, updates, quality);
    setRatedCount(r => r + 1);
    if (currentIndex >= activeQueue.length - 1) {
      setSessionDone(true);
    } else {
      const nextCard = activeQueue[currentIndex + 1];
      const [from, to] = [groupOf(currentCard), groupOf(nextCard)];
      const hasSubjectChange = from.key !== to.key;

      if (hasSubjectChange) {
        // Interleaving Transition: kurze Orientierungskarte vor Themenwechsel
        // Evidenz: Kornell & Bjork (2008) – unerwartete Themenwechsel können
        // kognitive Überlastung erzeugen; sanfte Transition reduziert Friction
        setSubjectTransition({
          from: from.name,
          to: to.name,
          nextIndex: currentIndex + 1,
          color: to.color,
        });
      } else {
        setCurrentIndex(i => i + 1);
      }
    }
  }

  function dismissTransition() {
    if (subjectTransition !== null) {
      setCurrentIndex(subjectTransition.nextIndex);
      setSubjectTransition(null);
    }
  }

  function startNewSession() {
    setQueueIds(filteredCards.map(c => c.id));
    setCurrentIndex(0);
    setSessionDone(false);
    setRatedCount(0);
  }

  function exportFlashcards() {
    const text = flashcards.map((card, i) =>
      `Karte ${i + 1}: ${card.concept} (${groupOf(card).name})\n` +
      `${'─'.repeat(40)}\n` +
      `F: ${card.question}\n\n` +
      `A: ${card.answer}\n\n` +
      `Tipp: ${card.hint}\n`
    ).join('\n' + '═'.repeat(40) + '\n\n');

    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'Lumo-Karteikarten.txt';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  if (flashcards.length === 0) {
    return (
      <div className="screen">
        <div className="screen-content" style={{ gap: '20px' }}>
          <LumoMascot state="idle" />
          <h1 style={{ fontSize: '22px', textAlign: 'center' }}>Noch keine Karteikarten.</h1>
          <p style={{ color: 'var(--text-secondary)', textAlign: 'center', lineHeight: '1.5' }}>
            Lumo erstellt automatisch Karteikarten, wenn du bei einem Block Lücken hast.
          </p>
          <button onClick={onBack} style={{
            background: 'var(--gold)', color: '#1a1206',
            border: 'none', borderRadius: '12px',
            padding: '14px 28px', fontSize: '16px',
            fontWeight: '700', cursor: 'pointer',
          }}>
            Zurück
          </button>
        </div>
      </div>
    );
  }

  if (sessionDone) {
    // Nur Karten dieser Runde (activeQueue) – vorher standen hier Zahlen über alle Karten.
    const masteredCount = activeQueue.filter(c => c.status === 'mastered').length;
    // Kalendertage: Was heute noch dran ist (z. B. in 10 Minuten), ist nicht „morgen“ fällig.
    const midnight = (days) => { const d = new Date(); d.setDate(d.getDate() + days); d.setHours(0, 0, 0, 0); return d; };
    const dues = activeQueue.filter(c => c.status !== 'mastered').map(c => new Date(c.fsrs?.due || c.nextReview || 0));
    const dueTodayCount = dues.filter(d => d < midnight(1)).length;
    const dueTomorrowCount = dues.filter(d => d >= midnight(1) && d < midnight(2)).length;
    const goodRate = Math.round((ratedCount / Math.max(1, total)) * 100);

    // WeakSpots: Karten, die als "Keine Ahnung" oder "Schwer" bewertet wurden
    // Diese werden gezielt als eigenständige Übungsrunde angeboten
    // Evidenz: Testing Effect (Roediger & Karpicke, 2006) – sofortige Wiederholung
    // schwacher Items stärkt Konsolidierung besonders effektiv
    const weakCards = flashcards.filter(c => {
      const r = c.fsrs?.r ?? c.repetitions ?? 0;
      return r === 0 || c._lastQuality === 0 || c._lastQuality === 1;
    });
    // Zuverlässiger: Karten mit sehr niedrigem Retention-Wert
    const struggleCards = activeQueue.filter(c => {
      const ret = getRetentionPercent(c);
      return ret < 60;
    });
    const hasWeakCards = struggleCards.length > 0;

    return (
      <div className="screen">
        <div className="screen-content" style={{ gap: '24px', maxWidth: '400px' }}>
          <LumoMascot state={goodRate >= 70 ? 'first-complete' : 'learning'} />
          <div style={{ textAlign: 'center' }}>
            <h1 style={{ fontSize: '26px', marginBottom: '8px' }}>
              {goodRate >= 70 ? 'Starke Session.' : 'Session beendet.'}
            </h1>
            <p style={{ color: 'var(--text-secondary)', fontSize: '15px', lineHeight: '1.5' }}>
              {ratedCount} {ratedCount === 1 ? 'Karte' : 'Karten'} bewertet.
              {masteredCount > 0 && ` ${masteredCount} gemeistert.`}
            </p>
            <p style={{ color: 'var(--text-secondary)', fontSize: '13px', marginTop: '8px' }}>
              {[dueTodayCount > 0 && dueTodayText(dueTodayCount), dueTomorrowCount > 0 && dueTomorrowText(dueTomorrowCount)].filter(Boolean).join(' ')
                || 'Alle Karten dieser Runde sind auf dem neuesten Stand. 🎉'}
            </p>
          </div>

          {/* WeakSpots CTA — prominent, wenn wackelige Karten vorhanden */}
          {hasWeakCards && (
            <div style={{
              width: '100%',
              background: 'var(--bg-card)',
              borderRadius: '16px',
              border: '1px solid var(--amber)',
              padding: '16px',
              animation: 'fadeIn 0.4s ease 0.2s both',
            }}>
              <div style={{ display: 'flex', gap: '12px', alignItems: 'flex-start', marginBottom: '12px' }}>
                <span style={{ fontSize: '20px', flexShrink: 0 }}>⚡</span>
                <div>
                  <p style={{
                    fontSize: '14px',
                    fontWeight: '700',
                    color: 'var(--amber)',
                    margin: '0 0 4px',
                  }}>
                    {struggleCards.length} {struggleCards.length === 1 ? 'Karte sitzt' : 'Karten sitzen'} noch wackelig
                  </p>
                  <p style={{ fontSize: '13px', color: 'var(--text-secondary)', margin: '0', lineHeight: '1.4' }}>
                    Eine kurze zweite Runde kann jetzt helfen.
                  </p>
                </div>
              </div>
              <button
                onClick={() => {
                  // Nur schwache Karten als neue Session
                  setQueueIds(struggleCards.map(c => c.id));
                  setCurrentIndex(0);
                  setSessionDone(false);
                  setRatedCount(0);
                }}
                style={{
                  width: '100%',
                  background: 'var(--amber)',
                  color: '#1a1206',
                  border: 'none',
                  borderRadius: '10px',
                  padding: '12px',
                  fontSize: '14px',
                  fontWeight: '700',
                  cursor: 'pointer',
                }}
              >
                Jetzt wiederholen →
              </button>
            </div>
          )}

          <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {dueCards.length > 0 && (
              <button onClick={startNewSession} style={{
                width: '100%',
                background: hasWeakCards ? 'var(--bg-card)' : 'var(--gold)',
                color: hasWeakCards ? 'var(--gold)' : '#1a1206',
                border: hasWeakCards ? '1px solid var(--gold)' : 'none',
                borderRadius: '12px', padding: '14px',
                fontSize: '16px', fontWeight: '700', cursor: 'pointer',
              }}>
                {hasWeakCards ? 'Alle Karten nochmal' : 'Weiter üben'}
              </button>
            )}
            <button onClick={onBack} style={{
              background: 'none', border: 'none',
              color: 'var(--text-secondary)', fontSize: '14px',
              cursor: 'pointer', padding: '8px',
            }}>
              Zurück zur Übersicht
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Erst nach „Löschen“ im Dialog wird die Karte entfernt; der Weg dahin (App: markReplace, REMOVE_FLASHCARD) bleibt wie er war.
  function removeConfirmed() {
    const id = confirmRemoveId;
    setConfirmRemoveId(null);
    if (id === null) return;
    onRemoveFlashcard(id);
    if (currentIndex >= activeQueue.length - 1 && currentIndex > 0) {
      setCurrentIndex(i => i - 1);
    }
  }

  return (
    <div className="screen" style={{ justifyContent: 'flex-start', paddingTop: '64px' }}>
      <div className="screen-content" style={{ maxWidth: '520px', gap: '14px' }}>

        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', width: '100%' }}>
          <button onClick={onBack} style={{
            background: 'none', border: 'none',
            color: 'var(--text-secondary)', fontSize: '14px', cursor: 'pointer',
          }}>←</button>
          <h2 aria-level={1} style={{ fontSize: '18px', fontWeight: '700', margin: '0', flex: 1 }}>
            Karteikarten
          </h2>
          <button onClick={exportFlashcards} style={{
            background: 'none',
            border: '1px solid var(--border)',
            borderRadius: '8px',
            color: 'var(--text-secondary)',
            fontSize: '12px', cursor: 'pointer',
            padding: '5px 10px',
          }}>
            ↓ Export
          </button>
        </div>
        <p style={{ fontSize: '12px', color: 'var(--text-secondary)', margin: '-6px 0 0', width: '100%', textAlign: 'right' }}>
          Im Export: Karten dieses Fachs und ältere Karten ohne Fach.
        </p>

        {onlyBlock && (
          <p style={{ fontSize: '14px', color: 'var(--text-secondary)', margin: 0, width: '100%', lineHeight: '1.5' }}>
            Nur Karten aus „{onlyBlock.title}“.{' '}
            <button type="button" className="text-link" onClick={() => setShowAll(true)}>Alle Karten zeigen</button>
          </p>
        )}

        {/* Stats Row */}
        <div style={{
          display: 'flex',
          gap: '8px',
          width: '100%',
          overflowX: 'auto',
          paddingBottom: '2px',
        }}>
          {[
            { label: 'Fällig', value: dueCards.length, color: 'var(--gold)', id: 'due' },
            { label: 'Alle', value: baseCards.length, color: 'var(--text-secondary)', id: 'all' },
            { label: 'Gemeistert', value: baseCards.filter(c => c.status === 'mastered').length, color: 'var(--green)', id: 'mastered' },
          ].map(stat => (
            <button
              key={stat.id}
              onClick={() => setFilter(stat.id)}
              style={{
                flex: 1,
                background: filter === stat.id ? 'var(--bg-card)' : 'var(--bg-elevated)',
                border: filter === stat.id ? `1px solid ${stat.color}` : '1px solid var(--border)',
                borderRadius: '10px',
                padding: '8px 6px',
                cursor: 'pointer',
                textAlign: 'center',
              }}
            >
              <p style={{ fontSize: '18px', fontWeight: '800', color: stat.color, margin: '0 0 2px' }}>
                {stat.value}
              </p>
              <p style={{ fontSize: '11px', color: 'var(--text-secondary)', margin: '0', fontWeight: '500' }}>
                {stat.label}
              </p>
            </button>
          ))}
        </div>

        {/* Subject Filter Chips */}
        {!onlyBlock && subjectGroups.length > 1 && (
          <div style={{ display: 'flex', gap: '6px', width: '100%', overflowX: 'auto', paddingBottom: '2px' }}>
            {subjectGroups.map(({ key, name, color }) => {
              const count = flashcards.filter(c => groupOf(c).key === key).length;
              const active = activeSubject === key;
              return (
                <button
                  key={key}
                  aria-pressed={active}
                  onClick={() => {
                    setSubjectFilter(active ? null : key); // nochmal tippen hebt auf
                    setFilter('all');
                  }}
                  style={{
                    background: `${color}${active ? '44' : '22'}`,
                    border: `1px solid ${active ? color : `${color}44`}`,
                    borderRadius: '20px',
                    padding: '5px 12px',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    whiteSpace: 'nowrap',
                    flexShrink: 0,
                  }}
                >
                  <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: color, display: 'inline-block' }} />
                  <span style={{ fontSize: '12px', color, fontWeight: '600', maxWidth: '200px', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {name}
                  </span>
                  {count > 0 && (
                    <span style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>({count})</span>
                  )}
                </button>
              );
            })}
          </div>
        )}

        {/* Sort */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', width: '100%' }}>
          {/* Umbrechen: in einer Zeile waren die Knöpfe bei 375 px 141 px breiter als der Platz. */}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center' }}>
            <span style={{ fontSize: '12px', color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>Reihenfolge:</span>
            {[
              { id: 'interleaved', label: 'Gemischt ✦' },
              { id: 'due', label: 'Fällig zuerst' },
              { id: 'subject', label: 'Nach Fach' },
              { id: 'difficulty', label: 'Schwierigkeit' },
            ].map(s => (
              <button
                key={s.id}
                onClick={() => setSortBy(s.id)}
                style={{
                  background: sortBy === s.id ? 'var(--gold)' : 'var(--bg-card)',
                  color: sortBy === s.id ? '#1a1206' : 'var(--text-secondary)',
                  border: sortBy === s.id ? 'none' : '1px solid var(--border)',
                  borderRadius: '8px',
                  padding: '5px 10px',
                  fontSize: '12px',
                  fontWeight: sortBy === s.id ? '700' : '400',
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                }}
              >
                {s.label}
              </button>
            ))}
          </div>
          {sortBy === 'interleaved' && (
            <p style={{
              fontSize: '11px',
              color: 'var(--text-secondary)',
              margin: '0',
              paddingLeft: '2px',
              opacity: 0.75,
            }}>
              Themen werden gemischt – das kann beim Behalten helfen.
            </p>
          )}
        </div>

        {/* Progress – nur mit Karten, sonst stand hier „1 / 0“ */}
        {total > 0 && (
        <div style={{ width: '100%', display: 'flex', alignItems: 'center', gap: '10px' }}>
          <div style={{ flex: 1, height: '4px', background: 'var(--bg-card)', borderRadius: '4px' }}>
            <div style={{
              height: '100%',
              width: `${total > 0 ? (currentIndex / total) * 100 : 0}%`,
              background: 'var(--gold)',
              borderRadius: '4px',
              transition: 'width 0.3s ease',
            }} />
          </div>
          <span style={{ fontSize: '13px', color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
            {currentIndex + 1} / {total}
          </span>
        </div>
        )}

        {/* Interleaving Transition Card — zeigt Themenwechsel an */}
        {subjectTransition && (
          <SubjectTransitionCard
            fromSubject={subjectTransition.from}
            toSubject={subjectTransition.to}
            subjectColor={subjectTransition.color}
            onContinue={dismissTransition}
          />
        )}

        {/* Karte */}
        {!subjectTransition && currentCard ? (
          <FlashCard
            key={currentCard.id}
            card={currentCard}
            group={groupOf(currentCard)}
            onRate={handleRate}
            onRemove={setConfirmRemoveId}
          />
        ) : !subjectTransition ? (
          <div style={{ textAlign: 'center', padding: '40px 0' }}>
            <LumoMascot state="cheer" />
            {/* P2-UX-11: Celebration ist ein Lumo-Moment → gold.
                Green bleibt semantisch (Leicht/Gemeistert/Retention-Anzeige). */}
            <p style={{ color: 'var(--gold)', fontWeight: '600', fontSize: '16px', marginTop: '16px' }}>
              Alle Karten in dieser Kategorie erledigt!
            </p>
            <button onClick={startNewSession} style={{
              marginTop: '16px',
              background: 'var(--gold)', color: '#1a1206',
              border: 'none', borderRadius: '12px',
              padding: '12px 24px', fontSize: '14px',
              fontWeight: '700', cursor: 'pointer',
            }}>
              Nochmal durchgehen
            </button>
          </div>
        ) : null}

      </div>
      {confirmRemoveId !== null && (
        <ConfirmDeleteCard onCancel={() => setConfirmRemoveId(null)} onConfirm={removeConfirmed} />
      )}
    </div>
  );
}
