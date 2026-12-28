// Fester Ausweg oben links, vor den Karten. Solange er da ist, blendet App.jsx den Schriftzug an dieser Stelle aus (F027).
export default function SessionBackButton({ onClick, label = 'Zurück zur Übersicht' }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      style={{
        position: 'fixed',
        top: 'calc(16px + env(safe-area-inset-top, 0px))',
        left: '16px',
        background: 'none',
        border: 'none',
        color: 'var(--text-secondary)',
        fontSize: '14px',
        cursor: 'pointer',
        padding: '8px',
        minHeight: '44px',
        zIndex: 10,
      }}
    >
      ← Zurück
    </button>
  );
}
