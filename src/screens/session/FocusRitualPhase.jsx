import LumoMascot from '../../components/LumoMascot.jsx';
import SessionBackButton from '../../components/SessionBackButton.jsx';

// Erster Bildschirm eines Blocks: eine Frage, ein Tipp. Mit diesem Tipp beginnt die Anfrage nach den Karten (SessionScreen).
// Vier konkrete Zustände statt abstrakter Gesichter; jeder passt die Karten an (sessionMood.js).
export default function FocusRitualPhase({ onMood, onBack }) {
  return (
    <div className="screen">
      {onBack && <SessionBackButton onClick={onBack} />}
      <div className="screen-content" style={{ gap: '20px', maxWidth: '400px', width: '100%' }}>
          <div style={{ width: '100%', textAlign: 'center', display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <LumoMascot state="idle" />
            <div>
              <h1 style={{ fontSize: '22px', marginBottom: '4px' }}>
                Wie startest du gerade?
              </h1>
              <p style={{ fontSize: '13px', color: 'var(--text-secondary)', margin: '0' }}>
                Ich passe die Session an – 1 Tipp.
              </p>
            </div>
            {/* 2×2 Grid: besser lesbar als 3 enge Kacheln */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', width: '100%' }}>
              {[
                {
                  emoji: '⚡',
                  label: 'Fokussiert',
                  sub: 'Ich bin dabei',
                  value: 'focused',
                  color: 'var(--green)',
                  bg: 'rgba(61,158,110,0.08)',
                  border: 'rgba(61,158,110,0.25)',
                },
                {
                  emoji: '😴',
                  label: 'Müde',
                  sub: 'Wenig Energie',
                  value: 'tired',
                  color: 'rgb(120,170,230)',
                  bg: 'rgba(100,149,237,0.07)',
                  border: 'rgba(100,149,237,0.3)',
                },
                {
                  emoji: '😰',
                  label: 'Gestresst',
                  sub: 'Viel im Kopf',
                  value: 'stressed',
                  color: 'var(--amber, #C47A2B)',
                  bg: 'rgba(196,122,43,0.08)',
                  border: 'rgba(196,122,43,0.25)',
                },
                {
                  emoji: '🤯',
                  label: 'Überfordert',
                  sub: 'Zu viel auf einmal',
                  value: 'overwhelmed',
                  color: 'var(--amber, #C47A2B)',
                  bg: 'rgba(196,122,43,0.08)',
                  border: 'rgba(196,122,43,0.25)',
                },
              ].map(({ emoji, label, sub, value, color, bg, border }) => (
                <button
                  key={value}
                  className="lumo-mood-tile"
                  onClick={() => onMood(value)}
                  style={{
                    background: bg,
                    border: `1px solid ${border}`,
                    borderRadius: '14px',
                    padding: '14px 12px',
                    cursor: 'pointer',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'flex-start',
                    gap: '4px',
                    textAlign: 'left',
                  }}
                >
                  <span style={{ fontSize: '22px' }}>{emoji}</span>
                  <span style={{ fontSize: '14px', fontWeight: '700', color: 'var(--text-primary)' }}>{label}</span>
                  <span style={{ fontSize: '12px', color: 'var(--text-secondary)', lineHeight: '1.3' }}>{sub}</span>
                </button>
              ))}
            </div>
            {/* Gut sichtbar, nicht versteckt. Stimmung wie bisher „good“. */}
            <button
              onClick={() => onMood('good')}
              style={{
                background: 'none',
                border: 'none',
                color: 'var(--text-secondary)',
                fontSize: '13px',
                cursor: 'pointer',
                padding: '4px',
                textDecoration: 'underline',
                textUnderlineOffset: '3px',
              }}
            >
              Überspringen – einfach starten
            </button>
          </div>
      </div>
    </div>
  );
}
