import { useState, useEffect, useRef } from 'react';

// Freiwillige Atemübung auf der Warteseite: ein Atemzug (zweimal ein, lang aus) als Kreis. Danach geht es von selbst zurück.
// `onDone` muss stabil sein (useCallback): Sonst beginnt der laufende Schritt neu, sobald die Karten eintreffen.
export default function BreathPrimer({ onDone }) {
  // Phasen: idle → inhale1 → inhale2 → exhale → done
  const [breathPhase, setBreathPhase] = useState('idle');
  const [cycleCount, setCycleCount] = useState(0);
  const timerRef = useRef(null);

  const TOTAL_CYCLES = 1; // Ein Zug, dann geht es von selbst zurück

  // Automatischer Ablauf: start → inhale1 (1.5s) → inhale2 (1s) → exhale (4s) → done
  useEffect(() => {
    if (breathPhase === 'idle') {
      timerRef.current = setTimeout(() => setBreathPhase('inhale1'), 600);
    } else if (breathPhase === 'inhale1') {
      timerRef.current = setTimeout(() => setBreathPhase('inhale2'), 1500);
    } else if (breathPhase === 'inhale2') {
      timerRef.current = setTimeout(() => setBreathPhase('exhale'), 1000);
    } else if (breathPhase === 'exhale') {
      timerRef.current = setTimeout(() => {
        const next = cycleCount + 1;
        setCycleCount(next);
        if (next >= TOTAL_CYCLES) {
          setBreathPhase('done');
        } else {
          setBreathPhase('inhale1');
        }
      }, 4500);
    } else if (breathPhase === 'done') {
      timerRef.current = setTimeout(onDone, 800);
    }
    return () => clearTimeout(timerRef.current);
  }, [breathPhase, cycleCount, onDone]);

  const circleScale =
    breathPhase === 'inhale1' ? 1.12
    : breathPhase === 'inhale2' ? 1.22
    : breathPhase === 'exhale' ? 0.88
    : breathPhase === 'done' ? 1
    : 1;

  const label =
    breathPhase === 'idle' ? 'Gleich …'
    : breathPhase === 'inhale1' ? 'Einatmen …'
    : breathPhase === 'inhale2' ? '… und noch ein kleines bisschen'
    : breathPhase === 'exhale' ? 'Ausatmen … ganz langsam'
    : 'Gut.';

  return (
    <div style={{
      width: '100%',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      gap: '32px',
      padding: '8px 0',
    }}>
      {/* Titel */}
      <div style={{ textAlign: 'center' }}>
        <h1 style={{ fontSize: '20px', marginBottom: '6px', fontFamily: 'inherit', fontStyle: 'normal', fontWeight: '700' }}>
          Einen Moment ankommen.
        </h1>
        <p style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>
          Ein einziger Atemzug. Deine Karten entstehen nebenbei.
        </p>
      </div>

      {/* Animated breath circle */}
      <div style={{ position: 'relative', width: '120px', height: '120px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        {/* Outer glow ring */}
        <div style={{
          position: 'absolute',
          width: '120px',
          height: '120px',
          borderRadius: '50%',
          border: '2px solid color-mix(in srgb, var(--gold) 18%, transparent)',
          transition: 'transform 0.5s ease, opacity 0.5s ease',
          transform: `scale(${breathPhase === 'exhale' ? 0.82 : 1.15})`,
          opacity: breathPhase === 'exhale' ? 0.3 : 0.7,
        }} />
        {/* Main circle */}
        <div style={{
          width: '80px',
          height: '80px',
          borderRadius: '50%',
          background: breathPhase === 'done'
            ? 'var(--green-soft)'
            : 'color-mix(in srgb, var(--gold) 12%, transparent)',
          border: `2px solid ${breathPhase === 'done' ? 'var(--green)' : 'var(--gold)'}`,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          transition: 'transform 0.5s cubic-bezier(0.34,1.2,0.64,1), background 0.4s ease, border-color 0.4s ease',
          transform: `scale(${circleScale})`,
          boxShadow: breathPhase === 'exhale'
            ? 'none'
            : `0 0 24px color-mix(in srgb, var(--gold) ${breathPhase === 'inhale2' ? 35 : 18}%, transparent)`,
        }}>
          <span style={{ fontSize: '24px', userSelect: 'none' }}>
            {breathPhase === 'done' ? '✓' : breathPhase === 'exhale' ? '○' : '●'}
          </span>
        </div>
      </div>

      {/* Phase label */}
      <p style={{
        fontSize: '18px',
        fontWeight: '600',
        color: breathPhase === 'done' ? 'var(--green)' : 'var(--text-primary)',
        textAlign: 'center',
        transition: 'color 0.3s ease',
        minHeight: '28px',
      }}>
        {label}
      </p>

      {/* Jederzeit zurück, ohne die Übung zu Ende zu machen */}
      <button
        onClick={onDone}
        style={{
          background: 'none',
          border: 'none',
          color: 'var(--text-secondary)',
          fontSize: '13px',
          cursor: 'pointer',
          padding: '4px',
          textDecoration: 'underline',
          textUnderlineOffset: '3px',
          marginTop: '-16px',
        }}
      >
        Zurück zur Frage
      </button>
    </div>
  );
}
