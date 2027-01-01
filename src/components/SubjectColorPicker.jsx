import { useEffect, useRef, useState } from 'react';
import { pickerColors, COLOR_NAMES } from '../utils/subjectColors.js';

const TAP_SIZE = '44px';

/**
 * Farbe des Fachs: ein kleiner Punkt. Die Auswahl öffnet sich erst beim Antippen und schließt sich nach der Wahl, mit Escape und bei einem
 * Tipp daneben. Zehn offene Farben auf der Ergebnisseite lenkten vom ersten Block ab.
 * `align`: an welcher Kante des Punkts die Auswahl hängt ('left' | 'right'), damit sie im Bild bleibt.
 */
export default function SubjectColorPicker({ color, onChange, align = 'left' }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  const dotRef = useRef(null);

  const close = () => { setOpen(false); dotRef.current?.focus?.(); };

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (e) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open]);

  return (
    <div
      ref={rootRef}
      // Mit der Tabulatortaste hinaus: Die offene Auswahl verdeckte sonst, was darunter den Fokus hat
      onBlur={(e) => { if (open && e.relatedTarget && !rootRef.current?.contains(e.relatedTarget)) setOpen(false); }}
      style={{ position: 'relative', flexShrink: 0, zIndex: open ? 50 : 'auto' }}
    >
      <button
        ref={dotRef}
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label="Fachfarbe ändern"
        aria-expanded={open}
        title="Fachfarbe ändern"
        style={{ width: TAP_SIZE, height: TAP_SIZE, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'none', border: 'none', borderRadius: '50%', padding: 0, cursor: 'pointer' }}
      >
        <span style={{ width: '22px', height: '22px', borderRadius: '50%', background: color, border: '2px solid rgba(255,255,255,0.22)', boxSizing: 'border-box' }} />
      </button>
      {open && (
        <>
          {/* Fängt den Tipp daneben ab: Er schließt nur die Auswahl und löst nichts darunter aus */}
          <div data-testid="farbwahl-daneben" onClick={close} style={{ position: 'fixed', inset: 0 }} />
          <div role="group" aria-label="Fachfarbe" style={{
            position: 'absolute', top: '46px', [align]: 0, width: '236px', boxSizing: 'border-box', padding: '8px',
            display: 'flex', flexWrap: 'wrap', background: 'var(--bg-elevated)', border: '1px solid var(--border)', borderRadius: '14px', boxShadow: 'var(--shadow-elevated)',
          }}>
            {pickerColors().map(([key, c]) => (
              <button
                key={key}
                type="button"
                onClick={() => { onChange(c); close(); }}
                aria-label={`Fachfarbe ${COLOR_NAMES[c] || key}`}
                aria-pressed={c === color}
                style={{ width: TAP_SIZE, height: TAP_SIZE, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'none', border: 'none', borderRadius: '50%', padding: 0, cursor: 'pointer' }}
              >
                <span style={{ width: '26px', height: '26px', borderRadius: '50%', background: c, border: `2px solid ${c === color ? 'var(--text-primary)' : 'transparent'}`, boxSizing: 'border-box' }} />
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
