import { useEffect, useMemo, useRef, useState } from 'react';
import Icon from '../../components/Icon.jsx';
import confetti from 'canvas-confetti';
import Button from '../../components/Button.jsx';
import LernzettelInline from '../../components/LernzettelInline.jsx';
import { lumoApi } from '../../api/lumo.js';
import { pauseOr } from '../../utils/budgetPause.js';

// P2-CODE-01: Benannte Konstanten statt Magic Numbers.
const CONFETTI_SECOND_BURST_DELAY_MS = 400;

// P2-BUG-04: Vollständige Pflichtfelder einer Karteikarte.
// Karten ohne diese Felder werden gefiltert, bevor sie in den State gehen –
// ein leeres concept/question/answer würde die FlashcardScreen-Darstellung brechen.
const REQUIRED_FLASHCARD_FIELDS = ['concept', 'question', 'answer', 'hint'];

// Effort-Praise statt Ability-Praise (Dweck 1998):
// Loben WAS der Nutzer GETAN hat – nicht was er IST.
// "Du hast durchgehalten" > "Du bist gut"
// "Du hast das erarbeitet" > "Das war richtig"
// Besonders wichtig: Bei Lücken Mut zur Aufmerksamkeit loben, nicht Ergebnis abwerten.
const MESSAGES = {
  sicher: [
    'Du hast dir das erarbeitet.',
    'Durchgehalten und verstanden – das ist der Weg.',
    'Du hast nachgedacht, nicht geraten.',
    'Das war echte Arbeit. Und es sitzt.',
    'Ich hab gesehen wie du das durchgedacht hast.',
  ],
  unsicher: [
    'Du hast dich durchgekämpft – das merkt man.',
    'Angepackt und drangeblieben. Das zählt.',
    'Du hast es versucht. Ich merk mir was noch fehlt.',
    'Der erste Durchgang ist immer der schwerste.',
  ],
  grosse_luecken: [
    'Du hast angefangen – das ist das Schwierigste.',
    'Drangeblieben, auch wenn es sich schwer anfühlte.',
    'Ich merk mir was noch fehlt. Wir holen das nach.',
  ],
};

function randomMessage(status) {
  const list = MESSAGES[status] || MESSAGES.unsicher;
  return list[Math.floor(Math.random() * list.length)];
}

export default function BlockCompletePhase({ block, result, cards, goalType, onContinue, onPause, onAddFlashcards, sprintMode, allBlocks }) {
  const status = result?.status || 'unsicher';
  // Nr. 12: einmal auswählen, nicht bei jedem Neuzeichnen (vorher wechselte der Satz z. B. beim Aufklappen)
  const headline = useMemo(() => randomMessage(status), [status]);
  const isGood = status === 'sicher';
  const hasGaps = !isGood && result?.uncertainPoints?.length > 0;

  // Sprint-Modus: Prüfe ob alle Blöcke abgeschlossen sind
  const remainingBlocks = allBlocks
    ? allBlocks.filter(b => b.id !== block?.id && b.status !== 'completed').length
    : 1;
  const isLastSprintBlock = sprintMode && remainingBlocks === 0;

  // Sprint-Modus Kern-Punkte aus Good Points ableiten
  const sprintKeyPoints = isLastSprintBlock && result?.goodPoints?.length
    ? result.goodPoints.slice(0, 3)
    : [];
  const firedRef = useRef(false);
  const [showLernzettel, setShowLernzettel] = useState(false);
  // P2-BUG-01: Fehler beim Generieren sichtbar machen statt still schlucken.
  const [flashcardError, setFlashcardError] = useState('');

  useEffect(() => {
    if (status === 'sicher' || !result?.uncertainPoints?.length) return;
    lumoApi.generateFlashcards({
      blockTitle: block.title,
      uncertainConcepts: result.uncertainPoints,
      blockContent: block.content,
    }).then(data => {
      if (data?.flashcards?.length) {
        // P2-BUG-04: Nur Karten mit vollständigen Pflichtfeldern übernehmen.
        // Modell-Antworten können trotz Schema gelegentlich leere Felder enthalten;
        // eine Karte ohne concept/question/answer würde die Darstellung brechen.
        const validCards = data.flashcards.filter(card =>
          REQUIRED_FLASHCARD_FIELDS.every(field => card[field])
        );
        if (validCards.length) {
          onAddFlashcards?.(validCards.map((card, i) => ({
            ...card,
            // Die vom Modell vergebene id ist nur innerhalb dieses einen Aufrufs
            // eindeutig (z. B. "1", "2", …) – mit blockId namespacen, sonst würde
            // ADD_FLASHCARDS eine gleich benannte Karte aus einem anderen Block
            // fälschlich als Duplikat verwerfen.
            id: `${block.id}-${card.id || i}`,
            blockId: block.id,
            blockTitle: block.title,
            subject: block.subject,
            subjectColor: block.subject_color,
            createdAt: new Date().toISOString(),
            status: 'new', // new | learning | mastered
            reviewCount: 0,
          })));
        }
      }
    }).catch(err => {
      // P2-BUG-01: Fehler loggen und dem Nutzer dezent anzeigen.
      // Kein harter Fehler – die Session läuft weiter; Lücken bleiben im Ergebnis sichtbar.
      console.warn('[Lumo] Flashcard generation failed:', err);
      setFlashcardError(pauseOr(err, 'Karteikarten konnten nicht erstellt werden – Lücken sind oben gespeichert.'));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (firedRef.current) return;
    firedRef.current = true;

    if (isGood) {
      // Erster Konfetti-Burst
      confetti({
        particleCount: 120,
        spread: 80,
        origin: { y: 0.6 },
        colors: ['#FFE8A0', '#D4A843', '#FFFFFF', '#4CAF82'],
        scalar: 1.1,
      });

      // Zweiter Burst nach kurzer Verzögerung — P2-CODE-01: benannte Konstante
      setTimeout(() => {
        confetti({
          particleCount: 60,
          spread: 120,
          origin: { y: 0.5 },
          startVelocity: 20,
          colors: ['#FFE8A0', '#D4A843'],
          scalar: 0.9,
        });
      }, CONFETTI_SECOND_BURST_DELAY_MS);
    } else if (status === 'unsicher') {
      confetti({
        particleCount: 30,
        spread: 60,
        origin: { y: 0.6 },
        colors: ['#D4A843', '#FFE8A0'],
        scalar: 0.8,
      });
    }
  }, [isGood, status]);

  return (
    <div className="screen" style={{
      background: isGood
        ? 'radial-gradient(ellipse 80% 60% at 50% 0%, rgba(212,168,67,0.09) 0%, transparent 70%), radial-gradient(ellipse at center, rgba(212,168,67,0.05) 0%, var(--bg) 70%)'
        : undefined,
      transition: 'background 0.6s ease',
    }}>
    <div className="screen-content" style={{ gap: '20px', maxWidth: '400px' }}>

      {/* Lumo – größer als normal */}
      <div style={{
        animation: isGood ? 'lumo-bounce 0.8s ease-in-out infinite alternate' : 'none',
        filter: isGood ? 'drop-shadow(0 0 24px rgba(212,168,67,0.5))' : 'none',
      }}>
        <img
          src={isGood ? '/mascot/lumo-complete.webp' : '/mascot/lumo-learning.webp'}
          srcSet={isGood
            ? '/mascot/lumo-complete.webp 1x, /mascot/lumo-complete@2x.webp 2x'
            : '/mascot/lumo-learning.webp 1x, /mascot/lumo-learning@2x.webp 2x'}
          alt="Lumo"
          width={isGood ? 160 : 120}
          height={isGood ? 160 : 120}
          style={{ objectFit: 'contain', transition: 'all 0.4s ease' }}
        />
      </div>

      {/* Hauptnachricht */}
      <div style={{ textAlign: 'center', width: '100%' }}>
        {isGood && (
          <div style={{
            fontSize: '48px',
            marginBottom: '8px',
            animation: 'lumo-pulse-once 0.6s ease-out',
          }}>
            ✨
          </div>
        )}
        <h1 style={{
          fontSize: isGood ? '32px' : '26px',
          fontWeight: '800',
          color: isGood ? 'var(--gold-light)' : 'var(--text-primary)',
          marginBottom: '12px',
          lineHeight: '1.2',
          letterSpacing: isGood ? '-0.5px' : '0',
        }}>
          {headline}
        </h1>
        <p style={{
          fontSize: '15px',
          color: 'var(--text-secondary)',
          lineHeight: '1.5',
        }}>
          {block?.title}
        </p>
      </div>

      {/* Status Badge – niemals rot, Abschluss ist kein Fehler */}
      <div style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '8px',
        background: isGood
          ? 'rgba(212,168,67,0.12)'
          : status === 'grosse_luecken'
            ? 'rgba(138,155,174,0.10)'
            : 'rgba(212,168,67,0.08)',
        border: `1px solid ${isGood ? 'var(--gold)' : 'rgba(138,155,174,0.3)'}`,
        borderRadius: '20px',
        padding: '8px 18px',
        fontSize: '13px',
        fontWeight: '700',
        color: isGood ? 'var(--gold)' : 'var(--text-secondary)',
        letterSpacing: '0.5px',
      }}>
        {isGood ? '✓ Verstanden' : status === 'grosse_luecken' ? '○ Noch am Anfang' : '◐ Fast da'}
      </div>

      {/* Lücken-Info wenn nicht sicher */}
      {!isGood && result?.uncertainPoints?.length > 0 && (
        <div style={{
          width: '100%',
          background: 'var(--bg-card)',
          border: '1px solid var(--border)',
          borderLeft: `3px solid var(--gold)`,
          borderRadius: '14px',
          padding: '16px 18px',
        }}>
          <p style={{
            fontSize: '11px',
            fontWeight: '700',
            letterSpacing: '1.5px',
            textTransform: 'uppercase',
            color: 'var(--gold)',
            margin: '0 0 10px',
          }}>
            Das fehlte noch
          </p>
          {result.uncertainPoints.map((gap, i) => (
            <p key={i} style={{
              fontSize: '14px',
              color: 'var(--text-secondary)',
              margin: '0 0 6px',
              paddingLeft: '12px',
              borderLeft: '2px solid var(--border)',
              lineHeight: '1.4',
            }}>
              {gap}
            </p>
          ))}
        </div>
      )}

      {hasGaps && (
        <p style={{
          fontSize: '13px',
          color: 'var(--text-secondary)',
          fontStyle: 'italic',
          textAlign: 'center',
          margin: '-4px 0 0',
          opacity: flashcardError ? 0.7 : 1,
        }}>
          {/* P2-BUG-01: Dezenter Hinweis wenn Karteikarten nicht erstellt werden konnten.
              Kein Fehlerblock – Session-Abschluss bleibt das Wichtigste auf dieser Seite. */}
          {flashcardError || 'Lumo erstellt Karteikarten für deine Lücken.'}
        </p>
      )}

      {/* Lernzettel – aufklappbar */}
      <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: '10px' }}>
        <button
          onClick={() => setShowLernzettel(v => !v)}
          style={{
            width: '100%',
            background: 'var(--bg-card)',
            color: 'var(--text-secondary)',
            border: '1.5px solid rgba(255,255,255,0.2)',
            borderRadius: '12px',
            padding: '12px',
            fontSize: '14px',
            cursor: 'pointer',
            textAlign: 'left',
          }}
        >
          {showLernzettel ? '▾ Lernzettel ausblenden' : '▸ Lernzettel anzeigen'}
        </button>

        {showLernzettel && (
          <LernzettelInline block={block} cards={cards} goalType={goalType} />
        )}
      </div>

      {!isGood && (
        <div style={{
          width: '100%',
          background: 'rgba(212, 168, 67, 0.06)',
          border: '1px solid rgba(212, 168, 67, 0.2)',
          borderRadius: '12px',
          padding: '14px 18px',
          textAlign: 'center',
        }}>
          <p style={{ fontSize: '14px', color: 'var(--text-secondary)', margin: '0', lineHeight: '1.5' }}>
            Lumo empfiehlt: Mach jetzt eine kurze Pause, dann komm zum nächsten Block zurück.
          </p>
        </div>
      )}

      {/* Sprint-Modus: Letzter Block – Kernpunkte zum Nochmal-Lesen */}
      {isLastSprintBlock && (
        <div style={{
          width: '100%',
          background: 'rgba(212, 168, 67, 0.07)',
          border: '1px solid rgba(212, 168, 67, 0.3)',
          borderRadius: '16px',
          padding: '20px',
        }}>
          <p style={{
            fontSize: '11px',
            fontWeight: '700',
            letterSpacing: '1.5px',
            textTransform: 'uppercase',
            color: 'var(--gold)',
            margin: '0 0 14px',
          }}>
            <Icon name="bolt" size={13} style={{ marginRight: '6px', verticalAlign: '-2px' }} />Sprint abgeschlossen
          </p>
          <p style={{
            fontSize: '15px',
            fontWeight: '600',
            color: 'var(--text-primary)',
            margin: '0 0 12px',
            lineHeight: '1.4',
          }}>
            Das sind deine wichtigsten Punkte.
            <br />
            <span style={{ fontWeight: '400', color: 'var(--text-secondary)', fontSize: '13px' }}>
              Lies sie einmal vor dem Schlafen nochmal.
            </span>
          </p>
          {sprintKeyPoints.length > 0 ? (
            sprintKeyPoints.map((point, i) => (
              <div key={i} style={{
                display: 'flex',
                gap: '10px',
                marginBottom: '10px',
                alignItems: 'flex-start',
              }}>
                <span style={{
                  flexShrink: 0,
                  width: '22px',
                  height: '22px',
                  borderRadius: '50%',
                  background: 'var(--gold)',
                  color: '#1a1206',
                  fontSize: '12px',
                  fontWeight: '800',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  marginTop: '1px',
                }}>
                  {i + 1}
                </span>
                <p style={{
                  fontSize: '14px',
                  color: 'var(--text-primary)',
                  margin: '0',
                  lineHeight: '1.5',
                }}>
                  {point}
                </p>
              </div>
            ))
          ) : (
            <p style={{ fontSize: '14px', color: 'var(--text-secondary)', margin: '0', lineHeight: '1.5' }}>
              Schau dir kurz noch einmal den Lernzettel von jedem Block an.
            </p>
          )}
        </div>
      )}

      {/* Buttons */}
      <div style={{
        width: '100%',
        display: 'flex',
        flexDirection: 'column',
        gap: '10px',
      }}>
        <Button onClick={onContinue} style={{ width: '100%' }}>
          {isLastSprintBlock ? 'Sprint beendet – Zurück zum Überblick' : isGood ? 'Weiter lernen →' : 'Notiert, weiter →'}
        </Button>
        <button
          onClick={onPause}
          style={{
            background: 'transparent',
            border: '1.5px solid rgba(255,255,255,0.2)',
            borderRadius: '12px',
            color: 'var(--text-secondary)',
            fontSize: '14px',
            cursor: 'pointer',
            padding: '13px',
            width: '100%',
          }}
        >
          Pause machen
        </button>
      </div>

    </div>
    </div>
  );
}
