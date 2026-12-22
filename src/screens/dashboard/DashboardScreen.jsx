import { useState, useMemo } from 'react';
import LumoMascot from '../../components/LumoMascot.jsx';
import Button from '../../components/Button.jsx';
import Icon from '../../components/Icon.jsx';
import { getRecommendedBlock } from '../../utils/blockProgress.js';
import { getBlockColor, pickerColors, COLOR_NAMES } from '../../utils/subjectColors.js';
import { FREE_BLOCK_LIMIT, getRemainingFreeBlocks, isFreeLimitReached, isApproachingLimit } from '../../utils/planLimits.js';
import { getDueCards } from '../../utils/fsrs.js';
import { learnedConcepts } from '../../utils/learnedConcepts.js';
import { daysUntilDate } from '../../utils/examDays.js';
import { plural, blocksOf } from '../../utils/countTexts.js';
import InstallBanner from '../../components/InstallBanner.jsx';

function getDaysUntilExam(goalDate) {
  // Lokale Kalendertage (utils/examDays.js): new Date('JJJJ-MM-TT') wäre UTC und zählte in Berlin einen Tag zu viel.
  return daysUntilDate(goalDate);
}

function getStreakDays() {
  try {
    const raw = localStorage.getItem('lumo_streak');
    if (!raw) return 0;
    const streak = JSON.parse(raw);
    const today = new Date().toDateString();
    const yesterday = new Date(Date.now() - 86400000).toDateString();
    if (streak.lastDate === today || streak.lastDate === yesterday) {
      return streak.days || 0;
    }
    return 0;
  } catch { return 0; }
}

function statusLabel(block) {
  if (block.status === 'not-started') return 'Nicht gestartet';
  if (block.status === 'in-progress') return 'In Bearbeitung';
  if (block.confidence === 'sicher') return 'Verstanden';
  if (block.confidence === 'unsicher') return 'Nochmal anschauen';
  return 'Wiederholen';
}

function BlockDot({ block, subjectColor }) {
  const activeColor = subjectColor || 'var(--gold)';
  if (block.status === 'completed' && block.confidence === 'sicher') {
    return (
      <div style={{
        width: '10px', height: '10px', borderRadius: '50%',
        background: 'var(--green)', flexShrink: 0,
        boxShadow: '0 0 6px var(--green)',
      }} />
    );
  }
  if (block.status === 'completed' && block.confidence === 'unsicher') {
    return (
      <div style={{
        width: '10px', height: '10px', borderRadius: '50%',
        background: 'var(--yellow)', flexShrink: 0,
      }} />
    );
  }
  if (block.status === 'completed') {
    // grosse_luecken: neutral grau — kein Fehler, nur frühe Phase
    return (
      <div style={{
        width: '10px', height: '10px', borderRadius: '50%',
        background: 'var(--text-secondary)', flexShrink: 0,
        opacity: 0.5,
      }} />
    );
  }
  if (block.status === 'in-progress') {
    return (
      <div style={{
        width: '10px', height: '10px', borderRadius: '50%',
        background: activeColor, flexShrink: 0,
        boxShadow: `0 0 8px ${activeColor}`,
        animation: 'lumo-pulse 2s ease-in-out infinite',
      }} />
    );
  }
  return (
    <div style={{
      width: '10px', height: '10px', borderRadius: '50%',
      background: 'var(--border)', flexShrink: 0,
      border: '1px solid var(--text-secondary)',
    }} />
  );
}

export default function DashboardScreen({ blocks, recommendedOrder, goalType, goalDate, sprintMode, onStartBlock, onNewProject, onViewWeakSpots, onViewProjects, onSettings, blocksAnalyzedTotal, flashcardsCount, onViewFlashcards, flashcards, projects, topic, subjectColor, onSetSubjectColor }) {
  const safeBlocks = (blocks || []).filter(Boolean);
  const [expandedBlock, setExpandedBlock] = useState(null);
  const [showColorPicker, setShowColorPicker] = useState(false);
  const next = getRecommendedBlock(safeBlocks, recommendedOrder || []);

  // Fällige SR-Karten berechnen (FSRS-6)
  // P-FE-08: Memoized – getDueCards ist teuer; nur neu berechnen wenn flashcards sich ändert
  const allFlashcards = flashcards || [];
  const dueCards = useMemo(() => getDueCards(allFlashcards), [allFlashcards]);
  const dueCount = dueCards.length;

  // Kumulativer Fortschritt über alle Projekte
  // P-FE-08: Memoized – deps auf stabile Prop-Referenzen (blocks, projects)
  const allProjects = projects || [];
  const allCompletedBlocks = useMemo(() => {
    const sb = (blocks || []).filter(Boolean);
    const ap = projects || [];
    return [
      ...sb.filter(b => b.status === 'completed' && b.confidence === 'sicher'),
      ...ap.flatMap(p => (p.blocks || []).filter(b => b.status === 'completed' && b.confidence === 'sicher')),
    ];
  }, [blocks, projects]);
  const totalMasteredConcepts = allCompletedBlocks.reduce((sum, b) => sum + learnedConcepts(b.cards).length, 0);
  const totalSessions = blocksAnalyzedTotal || 0;

  // Bewusst KEIN KI-Aufruf im Dashboard: früher wurde hier generateCards zum
  // "Vorwärmen" gefeuert. Es gibt aber keinen Cache – das Ergebnis wurde
  // verworfen und jeder Dashboard-Besuch kostete einen bezahlten API-Call.
  // Abgesichert durch tests/dashboard-no-ai.test.js.

  if (safeBlocks.length === 0) {
    return (
      <div className="screen">
        <div className="screen-content">
          <h1 className="visually-hidden">Dein Lernplan</h1>
          <LumoMascot state="idle" />
          <p style={{ color: 'var(--text-secondary)' }}>Kein Projekt aktiv.</p>
          <button onClick={onNewProject} style={{ background: 'var(--gold)', color: '#1a1206', border: 'none', borderRadius: '12px', padding: '14px 28px', fontSize: '16px', fontWeight: '700', cursor: 'pointer' }}>
            Projekt starten
          </button>
        </div>
      </div>
    );
  }

  const total = safeBlocks.length;
  const completed = safeBlocks.filter((b) => b.status === 'completed').length;
  const percent = total ? Math.round((completed / total) * 100) : 0;
  const allDone = total > 0 && completed === total;
  const weakCount = safeBlocks.filter(b =>
    b.status === 'completed' && (b.confidence === 'unsicher' || b.confidence === 'grosse_luecken')
  ).length;
  const projectColor = safeBlocks[0]?.subject_color || 'var(--gold)';

  return (
    <div className="screen" style={{ justifyContent: 'flex-start', paddingTop: 'clamp(20px, 8vw, 80px)' }}>
      {/* Fachfarbe-Picker — kleiner Farbkreis oben rechts neben den Einstellungen.
          Oben links lag er genau auf dem Lumo-Logo und verdeckte es. */}
      {onSetSubjectColor && (
        <div style={{
          position: 'fixed',
          top: 'calc(20px + env(safe-area-inset-top, 0px))',
          right: '64px',
          zIndex: 40,
        }}>
          <button
            onClick={() => setShowColorPicker(p => !p)}
            aria-label="Fachfarbe ändern"
            title="Fachfarbe ändern"
            style={{
              width: '28px',
              height: '28px',
              borderRadius: '50%',
              background: projectColor,
              border: '2px solid rgba(255,255,255,0.22)',
              cursor: 'pointer',
              padding: 0,
              outline: 'none',
              boxShadow: `0 0 14px color-mix(in srgb, ${projectColor} 33%, transparent)`,
              transition: 'transform 0.15s ease, box-shadow 0.15s ease',
            }}
            onMouseEnter={e => { e.currentTarget.style.transform = 'scale(1.08)'; }}
            onMouseLeave={e => { e.currentTarget.style.transform = 'scale(1)'; }}
            onFocus={e => { e.currentTarget.style.outline = '2px solid var(--gold)'; e.currentTarget.style.outlineOffset = '2px'; }}
            onBlur={e => { e.currentTarget.style.outline = 'none'; }}
          />
          {showColorPicker && (
            <>
              {/* Backdrop — schließt Picker bei Klick außerhalb */}
              <div
                onClick={() => setShowColorPicker(false)}
                style={{ position: 'fixed', inset: 0, zIndex: -1 }}
              />
              <div style={{
                position: 'absolute',
                top: '40px',
                right: '0',
                background: 'var(--bg-elevated)',
                border: '1px solid var(--border)',
                borderRadius: '14px',
                padding: '14px',
                display: 'flex',
                flexWrap: 'wrap',
                gap: '8px',
                width: '188px',
                boxShadow: 'var(--shadow-elevated)',
                zIndex: 50,
              }}>
                <p style={{
                  width: '100%', margin: '0 0 6px',
                  fontSize: '11px', color: 'var(--text-secondary)',
                  fontWeight: '600', letterSpacing: '0.6px',
                  textTransform: 'uppercase',
                }}>
                  Fachfarbe
                </p>
                {pickerColors()
                  .map(([key, c]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => { onSetSubjectColor(c); setShowColorPicker(false); }}
                      title={key}
                      aria-label={`Fachfarbe ${COLOR_NAMES[c] || key}`}
                      aria-pressed={c === projectColor}
                      style={{
                        width: '28px',
                        height: '28px',
                        borderRadius: '50%',
                        background: c,
                        border: c === projectColor ? '2.5px solid white' : '2px solid transparent',
                        cursor: 'pointer',
                        padding: 0,
                        outline: 'none',
                        transform: c === projectColor ? 'scale(1.2)' : 'scale(1)',
                        transition: 'transform 0.12s ease',
                        boxShadow: c === projectColor ? `0 0 8px ${c}` : 'none',
                      }}
                      onMouseEnter={e => { if (c !== projectColor) e.currentTarget.style.transform = 'scale(1.12)'; }}
                      onMouseLeave={e => { if (c !== projectColor) e.currentTarget.style.transform = 'scale(1)'; }}
                    />
                  ))
                }
              </div>
            </>
          )}
        </div>
      )}

      {/* P2-UX-10: fixed statt absolute → bleibt beim Scrollen sichtbar */}
      {onSettings && (
        <button
          onClick={onSettings}
          aria-label="Einstellungen öffnen"
          title="Einstellungen"
          style={{
            position: 'fixed',
            top: 'calc(16px + env(safe-area-inset-top, 0px))',
            right: '16px',
            background: 'var(--bg-elevated)',
            border: '1px solid var(--border)',
            borderRadius: '10px',
            color: 'var(--text-secondary)',
            cursor: 'pointer',
            padding: '8px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 40,
            transition: 'color 0.15s, background 0.15s',
          }}
          onMouseEnter={e => { e.currentTarget.style.color = 'var(--text-primary)'; e.currentTarget.style.background = 'var(--bg-card)'; }}
          onMouseLeave={e => { e.currentTarget.style.color = 'var(--text-secondary)'; e.currentTarget.style.background = 'var(--bg-elevated)'; }}
          onFocus={e => { e.currentTarget.style.outline = '2px solid var(--gold)'; e.currentTarget.style.outlineOffset = '2px'; }}
          onBlur={e => { e.currentTarget.style.outline = 'none'; }}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="3" />
            <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
          </svg>
        </button>
      )}
      <div className="screen-content" style={{ maxWidth: '560px', gap: '20px' }}>

        {/* Semantische Hauptüberschrift (WCAG 2.4.6 / axe page-has-heading-one); optisch bewusst ohne Titel. */}
        <h1 className="visually-hidden">Dein Lernplan</h1>
        <LumoMascot state={allDone ? 'complete' : 'idle'} />

        {/* Welches Fach gerade offen ist – ohne Namen war das nach einem Fachwechsel nicht zu erkennen.
            Höchstens zwei Zeilen: Ein Thema darf bis zu 500 Zeichen lang sein. */}
        {topic && (
          <p style={{
            fontSize: '17px', fontWeight: '700', color: 'var(--text-primary)', margin: '0', lineHeight: '1.35',
            maxWidth: '100%', textAlign: 'center', overflowWrap: 'anywhere', overflow: 'hidden',
            display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical',
          }}>
            {topic}
          </p>
        )}

        {/* Gap 5 – "Heute X Blöcke — das ist genug"
            Konkurrenz-Lücke: Kein Wettbewerber kommuniziert eine explizite tägliche Norm.
            Problem: User sehen 8 offene Blöcke und fühlen sich verpflichtet, alle zu machen.
            Evidenz: Goal-setting theory (Locke & Latham) zeigt: proximale, spezifische Ziele
            wirksamer als distale Ziele. "1 Block heute" besser als "8 Blöcke irgendwann".
            ADHS: Ohne Grenze entsteht Either/All-or-Nothing-Denken → Aufschub. */}
        {!allDone && total > 0 && (
          <p className="lumo-card-reveal" style={{
            '--delay': '0.08s',
            fontSize: '13px',
            color: 'var(--text-secondary)',
            margin: '0',
            lineHeight: '1.5',
            textAlign: 'center',
          }}>
            {completed === 0
              ? `${total} ${total === 1 ? 'Block' : 'Blöcke'} bereit · mach so viel, wie du magst.`
              : completed >= 1 && completed < total
              ? `${completed} von ${total} erledigt · jeder weitere Block ist ein Bonus.`
              : 'Stark – du bist durch für heute.'}
          </p>
        )}

        {(() => {
          const streak = getStreakDays();
          if (streak < 1) return null;
          return (
            <div style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              background: 'rgba(212,168,67,0.10)',
              border: '1px solid rgba(212,168,67,0.25)',
              borderRadius: '20px',
              padding: '8px 16px',
              fontSize: '14px',
              color: 'var(--gold)',
              fontWeight: '700',
            }}>
              <Icon name="flame" size={16} />
              {streak} {streak === 1 ? 'Tag' : 'Tage'} am Stück
            </div>
          );
        })()}

        {/* Kumulative Stats — SDT Kompetenzerleben (Deci & Ryan)
            Zeigt akkumulierten Fortschritt über ALLE Projekte, nicht nur den aktuellen.
            Warum: 10 grüne Dots zeigen keinen Beweis für Wachstum. "47 Konzepte
            gemeistert" schon. */}
        {totalMasteredConcepts > 0 && (
          <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {/* Die Kacheln zählen über alle Fächer, der Balken darunter nur dieses. Ohne Überschrift wirkte
              „0 % erledigt“ neben „1 Block verstanden“ widersprüchlich. */}
          <p style={{ fontSize: '11px', fontWeight: '700', letterSpacing: '1.5px', textTransform: 'uppercase', color: 'var(--text-secondary)', textAlign: 'center', margin: 0 }}>
            Über alle Fächer
          </p>
          <div style={{
            display: 'flex',
            gap: '12px',
            width: '100%',
            justifyContent: 'center',
          }}>
            <div style={{
              flex: 1,
              background: 'var(--bg-card)',
              border: '1px solid var(--border)',
              borderRadius: '14px',
              padding: '14px 16px',
              textAlign: 'center',
            }}>
              <div style={{ fontSize: '28px', fontWeight: '800', color: 'var(--green)', lineHeight: '1' }}>
                {totalMasteredConcepts}
              </div>
              <div style={{ fontSize: '11px', color: 'var(--text-secondary)', marginTop: '4px', fontWeight: '500' }}>
                {plural(totalMasteredConcepts, 'Konzept', 'Konzepte')} gemeistert
              </div>
            </div>
            <div style={{
              flex: 1,
              background: 'var(--bg-card)',
              border: '1px solid var(--border)',
              borderRadius: '14px',
              padding: '14px 16px',
              textAlign: 'center',
            }}>
              <div style={{ fontSize: '28px', fontWeight: '800', color: 'var(--gold)', lineHeight: '1' }}>
                {allCompletedBlocks.length}
              </div>
              <div style={{ fontSize: '11px', color: 'var(--text-secondary)', marginTop: '4px', fontWeight: '500' }}>
                {plural(allCompletedBlocks.length, 'Block', 'Blöcke')} verstanden
              </div>
            </div>
            {dueCount > 0 && (
              /* P1-A11Y-01: div→button für Tastatur- und Screenreader-Zugänglichkeit */
              <button
                onClick={onViewFlashcards}
                aria-label={`${dueCount} ${plural(dueCount, 'Karteikarte', 'Karteikarten')} fällig – jetzt wiederholen`}
                title="Fällige Karten mit Spaced Repetition wiederholen"
                style={{
                  flex: 1,
                  background: 'rgba(212,168,67,0.1)',
                  border: '1px solid rgba(212,168,67,0.4)',
                  borderRadius: '14px',
                  padding: '14px 16px',
                  textAlign: 'center',
                  cursor: 'pointer',
                  position: 'relative',
                  /* Reset button defaults */
                  fontFamily: 'inherit',
                  outline: 'none',
                }}
                onFocus={e => { e.currentTarget.style.outline = '2px solid var(--gold)'; e.currentTarget.style.outlineOffset = '2px'; }}
                onBlur={e => { e.currentTarget.style.outline = 'none'; }}
              >
                <div style={{ fontSize: '28px', fontWeight: '800', color: 'var(--gold)', lineHeight: '1' }}>
                  {dueCount}
                </div>
                <div style={{ fontSize: '11px', color: 'var(--gold)', marginTop: '4px', fontWeight: '700' }}>
                  {plural(dueCount, 'Karte', 'Karten')} fällig
                </div>
                {/* Pulsierender Dot als Aufmerksamkeits-Signal */}
                <div aria-hidden="true" style={{
                  position: 'absolute',
                  top: '8px',
                  right: '8px',
                  width: '8px',
                  height: '8px',
                  borderRadius: '50%',
                  background: 'var(--gold)',
                  animation: 'lumo-pulse 2s ease-in-out infinite',
                }} />
              </button>
            )}
          </div>
          </div>
        )}

        {/* Fortschritt
            ADHS-Design:
            ─────────────────────────────────────────────────────────────────────
            – Balken immer sichtbar (auch bei 0%): leeres Interface = kein Start
            – Milestone-Labels bei 25/50/75/100%: Effort-Praise (Dweck 1998)
            – Segment-Markierungen: visueller Anker für nächsten Schritt
            – Kein "du hast noch X übrig" → "du hast X geschafft" framing
        */}
        <div style={{ width: '100%', textAlign: 'center' }}>
          {/* Prozentanzeige */}
          <div style={{
            fontSize: '48px',
            fontWeight: '800',
            color: percent === 100 ? 'var(--green)' : 'var(--gold)',
            lineHeight: '1',
            marginBottom: '12px',
          }}>
            {percent}%
          </div>

          {/* Progress Bar — immer sichtbar */}
          <div
            role="progressbar"
            aria-valuenow={percent}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label={`${blocksOf(completed, total)} abgeschlossen`}
            style={{
              height: '12px',
              background: 'var(--bg-card)',
              borderRadius: '8px',
              overflow: 'hidden',
              margin: '0 0 6px',
              position: 'relative',
              border: '1px solid var(--border)',
            }}
          >
            {/* Füllbalken */}
            {percent > 0 && (
              <div style={{
                height: '100%',
                width: `${percent}%`,
                // Volle Farbe ohne angehängte Deckkraft: Ohne gewählte Fachfarbe ist projectColor „var(--gold)“,
                // und „var(--gold)cc“ ist ungültig – der Balken blieb unsichtbar.
                background: percent === 100 ? 'var(--green)' : projectColor,
                borderRadius: '8px',
                transition: 'width 0.8s cubic-bezier(0.34, 1.56, 0.64, 1)',
              }} />
            )}
            {/* Milestone-Markierungen bei 25 / 50 / 75% */}
            {[25, 50, 75].map((milestone) => (
              <div
                key={milestone}
                aria-hidden="true"
                style={{
                  position: 'absolute',
                  top: '2px',
                  bottom: '2px',
                  left: `${milestone}%`,
                  width: '1px',
                  background: 'var(--bg)',
                  opacity: percent >= milestone ? 0.3 : 0.15,
                  pointerEvents: 'none',
                }}
              />
            ))}
          </div>

          {/* Status-Label — Effort-Praise statt nur Zahlen */}
          <p style={{
            fontSize: '14px',
            color: percent === 100 ? 'var(--green)' : 'var(--text-secondary)',
            margin: '8px 0 0',
            fontWeight: percent >= 50 ? '600' : '400',
          }}>
            {percent === 100
              ? (total === 1 ? 'Dein Block ist durchgearbeitet. Stark.' : `Alle ${total} Blöcke durchgearbeitet. Stark.`)
              : percent >= 75
              ? `${completed} von ${total} – du bist fast durch.`
              : percent >= 50
              ? `${completed} von ${total} – über die Hälfte geschafft.`
              : percent >= 25
              ? `${completed} von ${total} – guter Start.`
              : percent > 0
              ? `${completed} von ${total} Blöcken geschafft.`
              : total > 0
              ? `Bereit – ${total} ${total === 1 ? 'Block wartet' : 'Blöcke warten'}.`
              : 'Bereit loszulegen.'}
          </p>
        </div>

        {(() => {
          const days = getDaysUntilExam(goalDate);
          // Termin vorbei: kein „Prüfungstag“ für immer, einfach nichts zeigen
          if (days === null || days < 0) return null;
          // ADHS-Designprinzip: var(--red) NIEMALS für Normalzustände.
          // Countdown ist Kontext, kein Alarm – intensiveres Gold statt Rot.
          // 3 Tage: sattes Gold + stärker; 7 Tage: normales Gold; danach: dezent.
          const urgentColor = days <= 3 ? '#F5A623' : days <= 7 ? 'var(--gold)' : 'var(--text-secondary)';
          const urgentBg = days <= 3 ? 'rgba(245,166,35,0.15)' : days <= 7 ? 'rgba(212,168,67,0.10)' : 'var(--bg-card)';
          const label = goalType === 'exam' ? 'Prüfung' : goalType === 'homework' ? 'Abgabe' : 'Termin';
          return (
            <div style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '12px',
              padding: '12px 20px',
              background: urgentBg,
              borderRadius: '14px',
              border: `1px solid color-mix(in srgb, ${urgentColor} 33%, transparent)`,
              width: '100%',
            }}>
              <span style={{ fontSize: '28px', fontWeight: '800', color: urgentColor, lineHeight: '1' }}>
                {days <= 0 ? '🎯' : days}
              </span>
              <span style={{ fontSize: '15px', color: days <= 7 ? urgentColor : 'var(--text-secondary)', fontWeight: days <= 7 ? '600' : '400' }}>
                {days <= 0 ? `${label}stag – du schaffst das` : days === 1 ? `Tag bis zur ${label}` : `Tage bis zur ${label}`}
              </span>
            </div>
          );
        })()}

        {/* Sprint-Modus Banner */}
        {sprintMode && (
          <div style={{
            width: '100%',
            background: 'rgba(212, 168, 67, 0.08)',
            border: '1px solid rgba(212, 168, 67, 0.35)',
            borderRadius: '14px',
            padding: '14px 18px',
            display: 'flex',
            alignItems: 'center',
            gap: '12px',
          }}>
            <Icon name="bolt" size={20} style={{ color: 'var(--gold)' }} />
            <div>
              <p style={{ fontSize: '13px', fontWeight: '700', color: 'var(--gold)', margin: '0 0 2px', textTransform: 'uppercase', letterSpacing: '0.8px' }}>
                Sprint-Modus aktiv
              </p>
              <p style={{ fontSize: '13px', color: 'var(--text-secondary)', margin: '0', lineHeight: '1.45' }}>
                Nur das Wichtigste. Jeder Block max. 20 Minuten.
              </p>
            </div>
          </div>
        )}

        {/* Block Liste */}
        <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {safeBlocks.map((b, idx) => {
            const isNext = next && b.id === next.id;
            const isDone = b.status === 'completed';
            const isExpanded = expandedBlock === b.id;
            const color = getBlockColor(b);

            return (
              <div key={b.id} className="lumo-card-reveal" style={{ width: '100%', '--delay': `${0.12 + idx * 0.05}s` }}>
                {/* P1-A11Y-01: aria-expanded + aria-controls für Screenreader-Kontext */}
                <button
                  onClick={() => setExpandedBlock(isExpanded ? null : b.id)}
                  aria-expanded={isExpanded}
                  aria-controls={`block-detail-${b.id}`}
                  title={isNext ? 'Empfohlener nächster Block – klicken für Details' : 'Details anzeigen'}
                  style={{
                    width: '100%',
                    background: isNext ? 'var(--bg-card)' : 'var(--bg-elevated)',
                    border: isNext
                      ? `1px solid ${color}`
                      : isExpanded
                      ? '1px solid var(--border)'
                      : '1px solid var(--border)',
                    borderRadius: isExpanded ? '12px 12px 0 0' : '14px',
                    padding: '16px 18px',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '14px',
                    textAlign: 'left',
                    transition: 'all 0.15s ease',
                    opacity: isDone && b.confidence === 'sicher' ? 0.7 : 1,
                  }}
                >
                  <BlockDot block={b} subjectColor={color} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{
                      fontSize: '15px',
                      fontWeight: isNext ? '600' : '500',
                      color: 'var(--text-primary)',
                      marginBottom: '4px',
                      lineHeight: '1.35',
                    }}>
                      {b.title}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                      {/* „Jetzt" steht in der Meta-Zeile statt neben dem Titel:
                          rechts neben dem Titel nahm das Badge ihm auf dem Handy
                          so viel Breite, dass fast jeder Titel umbrach. */}
                      {isNext ? (
                        <span style={{
                          fontSize: '10px',
                          fontWeight: '700',
                          color: color,
                          background: `${color}22`,
                          padding: '2px 8px',
                          borderRadius: '999px',
                          letterSpacing: '0.04em',
                          textTransform: 'uppercase',
                          whiteSpace: 'nowrap',
                        }}>
                          Jetzt
                        </span>
                      ) : (
                        <span style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                          {statusLabel(b)}
                        </span>
                      )}
                      {b.difficulty && (
                        <span style={{
                          fontSize: '10px',
                          fontWeight: '700',
                          color: b.difficulty === 'schwer' ? 'var(--amber)' : b.difficulty === 'mittel' ? 'var(--gold)' : 'var(--green)',
                          background: b.difficulty === 'schwer' ? 'var(--amber-soft)' : b.difficulty === 'mittel' ? 'rgba(212,168,67,0.12)' : 'rgba(61,158,110,0.12)',
                          borderRadius: '999px',
                          padding: '2px 8px',
                          letterSpacing: '0.02em',
                        }}>
                          {b.difficulty}
                        </span>
                      )}
                      {b.estimatedMinutes && (
                        <span style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>
                          ~{b.estimatedMinutes} Min
                        </span>
                      )}
                    </div>
                  </div>
                  <Icon
                    name="chevronDown"
                    size={16}
                    style={{
                      color: 'var(--text-secondary)',
                      transform: isExpanded ? 'rotate(180deg)' : 'rotate(0deg)',
                      transition: 'transform 0.2s ease',
                    }}
                  />
                </button>

                {/* Ausgeklappter Inhalt — id für aria-controls */}
                {isExpanded && (
                  <div id={`block-detail-${b.id}`} role="region" aria-label={`Details: ${b.title}`} style={{
                    background: 'var(--bg-card)',
                    border: '1px solid var(--border)',
                    borderTop: 'none',
                    borderRadius: '0 0 12px 12px',
                    padding: '16px 18px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '14px',
                  }}>
                    {/* Lerninhalt-Vorschau — was steckt wirklich in diesem Block */}
                    {b.content && (
                      <div>
                        <p style={{
                          fontSize: '11px',
                          fontWeight: '600',
                          letterSpacing: '0.8px',
                          textTransform: 'uppercase',
                          color: 'var(--text-secondary)',
                          margin: '0 0 8px',
                        }}>
                          Lerninhalt
                        </p>
                        <p style={{
                          fontSize: '13px',
                          color: 'rgba(242,239,233,0.72)',
                          lineHeight: '1.65',
                          margin: '0',
                          wordBreak: 'break-word',
                        }}>
                          {b.content.trim().length > 320
                            ? b.content.trim().slice(0, 300).trimEnd() + '…'
                            : b.content.trim()}
                        </p>
                      </div>
                    )}

                    {/* Subtopics — thematische Übersicht des Blocks */}
                    {b.subtopics?.length > 0 && (
                      <div>
                        <p style={{
                          fontSize: '11px',
                          fontWeight: '600',
                          letterSpacing: '0.8px',
                          textTransform: 'uppercase',
                          color: 'var(--text-secondary)',
                          margin: '0 0 10px',
                        }}>
                          Themen
                        </p>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                          {b.subtopics.map((topic, i) => (
                            <span key={i} style={{
                              fontSize: '13px',
                              color: 'var(--text-primary)',
                              background: 'var(--bg-card-bright)',
                              border: '1px solid var(--border)',
                              borderRadius: '8px',
                              padding: '5px 11px',
                              lineHeight: '1.3',
                              fontWeight: '450',
                            }}>
                              {topic}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Lernkarten-Konzepte falls Block bereits bearbeitet */}
                    {learnedConcepts(b.cards).length > 0 && (
                      <div>
                        <p style={{
                          fontSize: '11px',
                          fontWeight: '600',
                          letterSpacing: '0.8px',
                          textTransform: 'uppercase',
                          color: 'var(--text-secondary)',
                          margin: '0 0 8px',
                        }}>
                          Gelernte Konzepte
                        </p>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                          {learnedConcepts(b.cards).map((card, i) => (
                            <div key={i} style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '8px',
                              fontSize: '13px',
                              color: 'var(--text-secondary)',
                            }}>
                              <div style={{
                                width: '5px',
                                height: '5px',
                                borderRadius: '50%',
                                background: color,
                                flexShrink: 0,
                                opacity: 0.7,
                              }} />
                              {card.concept || card}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Fallback wenn weder Content noch Subtopics noch Cards */}
                    {!b.content && !b.subtopics?.length && !learnedConcepts(b.cards).length && (
                      <p style={{
                        fontSize: '13px',
                        color: 'var(--text-secondary)',
                        margin: '0',
                        fontStyle: 'italic',
                      }}>
                        Die Themen siehst du, während du lernst.
                      </p>
                    )}

                    {/* Unsichere Punkte falls vorhanden */}
                    {b.uncertainPoints?.length > 0 && (
                      <div>
                        <p style={{
                          fontSize: '11px',
                          fontWeight: '700',
                          letterSpacing: '1px',
                          textTransform: 'uppercase',
                          color: 'var(--gold)',
                          margin: '0 0 8px',
                        }}>
                          Noch wiederholen
                        </p>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                          {b.uncertainPoints.map((point, i) => (
                            <div key={i} style={{
                              fontSize: '13px',
                              color: 'var(--text-secondary)',
                              paddingLeft: '12px',
                              borderLeft: '2px solid var(--gold)',
                              lineHeight: '1.4',
                            }}>
                              {point}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Start Button */}
                    <button
                      onClick={() => onStartBlock(b.id)}
                      style={{
                        width: '100%',
                        background: isDone && (b.confidence === 'unsicher' || b.confidence === 'grosse_luecken')
                          ? 'var(--gold)'
                          : isNext ? color : 'var(--bg-card-bright)',
                        color: isDone && (b.confidence === 'unsicher' || b.confidence === 'grosse_luecken')
                          ? '#1a1206'
                          : isNext ? '#1a1206' : 'var(--text-primary)',
                        border: isDone && (b.confidence === 'unsicher' || b.confidence === 'grosse_luecken')
                          ? 'none'
                          : isNext ? 'none' : '1px solid var(--border)',
                        borderRadius: '10px',
                        padding: '12px',
                        fontSize: '14px',
                        fontWeight: '600',
                        cursor: 'pointer',
                        marginTop: '4px',
                      }}
                    >
                      {isDone ? 'Nochmal lernen' : isNext ? 'Jetzt starten →' : 'Block starten'}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {allDone && (
          <p style={{
            color: 'var(--green)',
            fontWeight: '600',
            fontSize: '17px',
            textAlign: 'center',
          }}>
            Alle Blöcke geschafft. Starkes Lernen.
          </p>
        )}

        {flashcardsCount > 0 && (
          <button
            onClick={onViewFlashcards}
            title={dueCount > 0 ? 'Fällige Karten mit Spaced Repetition wiederholen' : 'Alle Karteikarten verwalten'}
            style={{
              width: '100%',
              background: dueCount > 0 ? 'rgba(212,168,67,0.07)' : 'var(--bg-card)',
              border: dueCount > 0
                ? '1px solid rgba(212,168,67,0.4)'
                : flashcardsCount > 5
                ? '1px solid var(--gold)'
                : '1px solid var(--border)',
              borderRadius: '14px',
              padding: '14px 18px',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '14px',
              textAlign: 'left',
              position: 'relative',
            }}
          >
            <Icon name="cards" size={22} style={{ color: 'var(--gold)' }} />
            <div style={{ flex: 1 }}>
              <p style={{ fontSize: '15px', fontWeight: '600', color: dueCount > 0 ? 'var(--gold)' : 'var(--text-primary)', margin: '0 0 2px' }}>
                {dueCount > 0 ? `${dueCount} ${dueCount === 1 ? 'Karte' : 'Karten'} heute fällig` : 'Karteikarten ansehen'}
              </p>
              <p style={{ fontSize: '13px', color: 'var(--text-secondary)', margin: '0' }}>
                {dueCount > 0
                  ? `Jetzt wiederholen – bevor du vergisst`
                  : 'Gerade ist keine fällig.'}
              </p>
            </div>
            {dueCount > 0 && (
              <div style={{
                background: 'var(--gold)',
                color: '#1a1206',
                borderRadius: '20px',
                padding: '4px 10px',
                fontSize: '13px',
                fontWeight: '800',
                flexShrink: 0,
              }}>
                {dueCount}
              </div>
            )}
            {!dueCount && <span style={{ color: 'var(--text-secondary)', fontSize: '16px' }}>→</span>}
          </button>
        )}

        {onViewWeakSpots && (
          <button
            onClick={onViewWeakSpots}
            title={weakCount > 0 ? 'Unsichere Themen gezielt wiederholen' : 'Vollständigen Lernstand anzeigen'}
            style={{
              width: '100%',
              background: weakCount > 0 ? 'rgba(212,168,67,0.07)' : 'var(--bg-elevated)',
              border: weakCount > 0 ? '1px solid rgba(212,168,67,0.3)' : '1px solid var(--border)',
              borderRadius: '14px',
              padding: '14px 18px',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '14px',
              textAlign: 'left',
            }}
          >
            <span style={{ fontSize: '22px', flexShrink: 0 }}>
              {weakCount > 0 ? '○' : '✓'}
            </span>
            <div style={{ flex: 1 }}>
              <p style={{
                fontSize: '14px',
                fontWeight: '600',
                color: weakCount > 0 ? 'var(--gold)' : 'var(--text-primary)',
                margin: '0 0 2px',
              }}>
                {weakCount > 0 ? `${weakCount} ${weakCount === 1 ? 'Block' : 'Blöcke'} zum Wiederholen` : 'Mein Lernstand'}
              </p>
              <p style={{ fontSize: '12px', color: 'var(--text-secondary)', margin: '0' }}>
                {weakCount > 0 ? 'Lücken jetzt schließen' : 'Alles auf einen Blick'}
              </p>
            </div>
            <span style={{ color: weakCount > 0 ? 'var(--gold)' : 'var(--text-secondary)', fontSize: '16px' }}>→</span>
          </button>
        )}

        {onViewProjects && (
          <button
            onClick={onViewProjects}
            style={{
              background: 'none',
              border: 'none',
              color: 'var(--text-secondary)',
              fontSize: '13px',
              cursor: 'pointer',
              padding: '8px',
              textDecoration: 'underline',
            }}
          >
            Andere Fächer
          </button>
        )}

        {onNewProject && (
          <button
            onClick={onNewProject}
            style={{
              background: 'none',
              border: 'none',
              color: 'var(--text-secondary)',
              fontSize: '13px',
              cursor: 'pointer',
              padding: '8px',
              marginTop: '8px',
              textDecoration: 'underline',
            }}
          >
            Neues Fach starten
          </button>
        )}

        {/* Free-Tier-Warnung:
            – isApproachingLimit: ≤ 3 Blöcke übrig → Amber-Banner (Frühwarnung)
            – isFreeLimitReached:  0 Blöcke übrig  → Amber-Banner, stärkerer Text
            ADHS-Design:
            – Kein Rot (emotionale Dysregulation vermeiden)
            – Amber = semantische Warnung, nicht Alarm
            – Frühwarnung bei 3 Blöcken, damit User sich vorbereiten kann
            – Klarer CTA ohne Druck */}
        {(isApproachingLimit(blocksAnalyzedTotal) || isFreeLimitReached(blocksAnalyzedTotal)) && (
          <div
            role="status"
            aria-live="polite"
            style={{
              border: '1.5px solid var(--amber)',
              borderRadius: '14px',
              padding: '14px 16px',
              background: 'rgba(196, 122, 43, 0.08)',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
              margin: '4px 0',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{ fontSize: '18px' }}>⚠️</span>
              <span style={{
                fontSize: '14px',
                fontWeight: '700',
                color: 'var(--amber)',
              }}>
                {isFreeLimitReached(blocksAnalyzedTotal)
                  ? 'Beta-Blöcke genutzt'
                  : `Noch ${getRemainingFreeBlocks(blocksAnalyzedTotal)} ${getRemainingFreeBlocks(blocksAnalyzedTotal) === 1 ? 'Block' : 'Blöcke'} in dieser Beta`}
              </span>
            </div>
            <p style={{
              fontSize: '13px',
              color: 'var(--text-secondary)',
              margin: '0',
              lineHeight: '1.5',
            }}>
              {isFreeLimitReached(blocksAnalyzedTotal)
                ? 'Du hast die Blöcke dieser Beta genutzt. Schreib mir an lumo.perceive@gmail.com, wenn du mehr brauchst.'
                : `Du hast ${blocksAnalyzedTotal} von ${FREE_BLOCK_LIMIT} Blöcken dieser Beta genutzt.`}
            </p>
          </div>
        )}

        {/* Installieren: ruhige Karte im Inhalt, nach dem Onboarding, nie über einem Knopf (Nr. 2) */}
        <InstallBanner />

        {/* Platzhalter damit Inhalt nicht vom Sticky-CTA verdeckt wird.
            Steht bewusst ganz am Ende: mitten in der Liste riss er ein
            80px-Loch zwischen Blöcken und Karteikarten. */}
        {next && !allDone && <div style={{ height: '64px', flexShrink: 0 }} />}

      </div>

      {/* ── Sticky CTA (Fitts' Law) ──────────────────────────────────────────
          Primärer Button immer am unteren Bildschirmrand — kein Scrollen nötig.
          Fitts' Law: große, nah am Daumen liegende Ziele werden öfter genutzt.
          ADHS: kein "Wo war nochmal der Button?" — er ist immer da. */}
      {next && !allDone && (
        <div style={{
          position: 'fixed',
          bottom: 0,
          left: 0,
          right: 0,
          padding: '12px 16px calc(12px + env(safe-area-inset-bottom))',
          background: 'linear-gradient(to top, var(--bg) 75%, transparent)',
          zIndex: 50,
          display: 'flex',
          justifyContent: 'center',
        }}>
          <Button
            onClick={() => onStartBlock(next.id)}
            aria-label={`Weiter lernen: ${next.title}`}
            style={{ width: '100%', maxWidth: '560px', boxShadow: '0 4px 24px rgba(0,0,0,0.35)' }}
          >
            {/* Der Blocktitel passte auf dem Handy nie in den Button und wurde
                abgeschnitten. Welcher Block gemeint ist, zeigt das „Jetzt"-Badge
                in der Liste; Screenreader bekommen den Titel per aria-label. */}
            Weiter lernen →
          </Button>
        </div>
      )}
    </div>
  );
}
