import { useEffect, useState } from 'react';
import LumoMascot from '../components/LumoMascot.jsx';
import { SkeletonBlockList } from '../components/SkeletonLoader.jsx';

// Kurzes Material dauert meist 15 bis 40 s, 15 Seiten dauerten 84 s (docs/MESSUNG-2026-12-29.md). Es gibt keinen Zwischenstand: Die
// Antwort wird in einem Stück erzeugt. Darum nie sagen, sie sei fast fertig, sondern was man weiß: ob das Material lang ist, ob noch
// andere davor sind, ob gerade die Verbindung fehlt.
const SLOW_AFTER_MS = 15000;
const VERY_SLOW_AFTER_MS = 60000;

const MESSAGES = [
  'Ich schaue mir dein Material an …',
  'Ich erkenne die Struktur …',
  'Ich teile in Lernblöcke auf …',
  'Ich schätze die Schwierigkeit ein …',
  'Ich bin noch dabei …',
];

const HINTS = {
  uploading: 'Das kann im Mobilnetz ein paar Minuten dauern. Lass Lumo so lange offen und das Handy an.',
  offline: 'Gerade keine Verbindung. Ich versuche es von allein weiter.',
  waiting: 'Gerade sind noch andere vor dir. Deine Analyse startet von allein, das kann ein paar Minuten dauern. Du kannst das Handy weglegen.',
  // Lange liegt das Ergebnis nicht bereit (server/analyzeJobs.js, 15 Minuten ab dem Start)
  long: 'Langes Material kann ein bis drei Minuten dauern. Du kannst das Handy weglegen, ich arbeite weiter. Schau in ein paar Minuten wieder rein.',
  slow: 'Ich arbeite noch daran, meist dauert es unter einer Minute.',
  verySlow: 'Diesmal dauert es länger. Du kannst das Handy weglegen, ich arbeite weiter. Schau in ein paar Minuten wieder rein.',
};

/** „19,4 MB“, für „Ich lade 19,4 MB hoch …“ */
const megabytes = (bytes) => `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB`;

/**
 * AnalyzingScreen — Skeleton-Version
 *
 * Skeleton Screens statt Progress Bar:
 * – Content-shaped Platzhalter zeigen was kommt (Luke Wroblewski 2013)
 * – Wahrgenommene Ladezeit sinkt — ADHS-Nutzer bleiben orientiert
 * – Kein "weißer Bildschirm" — strukturiertes Feedback ab Sekunde 0
 *
 * Gap 1 – "X Blöcke bereit":
 * – Klares Signal wie viel heute ansteht
 * – Psychologisches Framing: Menge normalisieren ("auch 1 Block reicht")
 *
 * state, long, offline, size: Stand des Auftrags (utils/analysisJob.js)
 */
export default function AnalyzingScreen({ blockCount, state = 'running', long = false, offline = false, size = 0, onLeave, leaveLabel = 'Zurück zur Übersicht' }) {
  const [msgIndex, setMsgIndex] = useState(0);
  const [showResult, setShowResult] = useState(false);
  const [slow, setSlow] = useState(null); // null → 'slow' → 'verySlow'
  // Solange das Material noch unterwegs ist, liest und denkt niemand: Die Zeiten und Sätze unten beginnen erst danach.
  const isUploading = state === 'uploading';
  const hint = HINTS[offline ? 'offline' : isUploading ? 'uploading' : state === 'waiting' ? 'waiting' : long ? 'long' : slow];

  useEffect(() => {
    if (isUploading) return undefined;
    const timers = [setTimeout(() => setSlow('slow'), SLOW_AFTER_MS), setTimeout(() => setSlow('verySlow'), VERY_SLOW_AFTER_MS)];
    return () => timers.forEach(clearTimeout);
  }, [isUploading]);

  useEffect(() => {
    if (isUploading) return undefined;
    const msgInterval = setInterval(() => {
      setMsgIndex((i) => Math.min(i + 1, MESSAGES.length - 1));
    }, 3000);
    return () => clearInterval(msgInterval);
  }, [isUploading]);

  // Gap 1: Sobald blockCount vorliegt, kurze Verzögerung dann Ergebnis einblenden
  useEffect(() => {
    if (!blockCount || blockCount < 1) return;
    const t = setTimeout(() => setShowResult(true), 400);
    return () => clearTimeout(t);
  }, [blockCount]);

  // Simulierte Block-Anzahl für Skeleton während der Analyse
  // Zeigt 3–4 Platzhalter, unabhängig vom echten Ergebnis
  const skeletonCount = 3;

  return (
    <div className="screen">
      <div className="screen-content" style={{ gap: '28px', maxWidth: '400px' }}>

        <LumoMascot state={showResult ? 'cheer' : 'thinking'} />

        {/* Status-Text */}
        <div style={{ textAlign: 'center' }}>
          {showResult ? (
            <div style={{ animation: 'fadeIn 0.4s ease' }}>
              <h1 style={{
                fontSize: '32px',
                fontWeight: '800',
                color: 'var(--gold)',
                margin: '0 0 6px',
                lineHeight: '1.1',
              }}>
                {blockCount} {blockCount === 1 ? 'Block' : 'Blöcke'} bereit
              </h1>
              <p style={{
                fontSize: '16px',
                color: 'var(--text-secondary)',
                margin: '0',
                lineHeight: '1.5',
              }}>
                {blockCount === 1
                  ? 'Einer reicht. Fang einfach an.'
                  : blockCount <= 3
                  ? 'Das schaffst du heute locker.'
                  : 'Mach so viel, wie du magst – auch einer zählt.'}
              </p>
            </div>
          ) : (
            <p style={{
              fontSize: '16px',
              color: 'var(--text-secondary)',
              margin: '0',
              lineHeight: '1.4',
              minHeight: '24px',
            }}>
              {isUploading ? `Ich lade ${megabytes(size)} hoch …` : MESSAGES[msgIndex]}
            </p>
          )}
          {/* Platz ist von Anfang an reserviert (minHeight) → der Hinweis lässt nichts springen. */}
          {!showResult && (
            <p
              role="status"
              style={{
                fontSize: '13px',
                color: 'var(--text-secondary)',
                margin: '8px 0 0',
                lineHeight: '1.5',
                minHeight: '78px',
              }}
            >
              {hint && <span key={hint} style={{ animation: 'fadeIn 0.4s ease' }}>{hint}</span>}
            </p>
          )}
        </div>

        {/* Ausweg von Anfang an (nie einsperren): Eine Analyse kann länger als eine Minute dauern. */}
        {onLeave && (
          <button type="button" className="text-link" onClick={onLeave}>
            {leaveLabel}
          </button>
        )}

        {/* Skeleton-Block-Liste — zeigt Content-Struktur während des Ladens */}
        {!showResult && (
          <SkeletonBlockList count={skeletonCount} />
        )}

        {/* Nach Fertigstellung: echte Block-Vorschau würde hier erscheinen */}
        {showResult && (
          <div style={{
            width: '100%',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
            animation: 'fadeIn 0.5s ease',
          }}>
            {Array.from({ length: blockCount }).map((_, i) => (
              <div
                key={i}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                  padding: '10px 14px',
                  background: 'rgba(212,168,67,0.06)',
                  border: '1px solid rgba(212,168,67,0.18)',
                  borderRadius: '10px',
                }}
              >
                <div style={{
                  width: '8px',
                  height: '8px',
                  borderRadius: '50%',
                  background: 'var(--gold)',
                  flexShrink: 0,
                }} />
                <span style={{
                  fontSize: '13px',
                  color: 'var(--text-secondary)',
                }}>
                  Block {i + 1}
                </span>
              </div>
            ))}
          </div>
        )}

      </div>
    </div>
  );
}
