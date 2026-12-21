import { useEffect, useRef } from 'react';

// Zweite Bestätigung vor dem Löschen einer Karteikarte (CLAUDE.md §6: destruktive Aktionen).
// Gleiche Optik wie „Fach löschen?“ in ProjectsScreen, kein Rot. Der Fokus liegt auf „Abbrechen“,
// Escape und Tippen außerhalb schließen ohne zu löschen.
export default function ConfirmDeleteCard({ onCancel, onConfirm }) {
  // Sofort gesetzt: ein zweiter Tipp auf „Löschen“ vor dem Neuzeichnen löst nichts mehr aus.
  const doneRef = useRef(false);

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onCancel(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function confirm() {
    if (doneRef.current) return;
    doneRef.current = true;
    onConfirm();
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-delete-card-title"
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0,0,0,0.65)',
        zIndex: 2000,
        display: 'flex',
        alignItems: 'flex-end',
        padding: '24px',
      }}
      onClick={onCancel}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '480px',
          margin: '0 auto',
          background: 'var(--bg-card)',
          borderRadius: '20px',
          padding: '26px 24px',
          display: 'flex',
          flexDirection: 'column',
          gap: '16px',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div>
          <h2 id="confirm-delete-card-title" style={{ fontSize: '17px', fontWeight: '800', margin: '0 0 6px', letterSpacing: '-0.02em' }}>
            Karte löschen?
          </h2>
          <p style={{ fontSize: '14px', color: 'var(--text-secondary)', margin: 0, lineHeight: '1.5' }}>
            Diese Karte und ihr Lernverlauf werden dauerhaft gelöscht. Das lässt sich nicht rückgängig machen.
          </p>
        </div>
        <div style={{ display: 'flex', gap: '10px' }}>
          <button
            type="button"
            autoFocus
            onClick={onCancel}
            style={{
              flex: 1,
              background: 'var(--bg-elevated)',
              border: '1px solid var(--border)',
              borderRadius: '12px',
              padding: '12px',
              fontSize: '15px',
              fontWeight: '700',
              color: 'var(--text-primary)',
              cursor: 'pointer',
            }}
          >
            Abbrechen
          </button>
          <button
            type="button"
            onClick={confirm}
            style={{
              flex: 1,
              background: 'var(--bg-elevated)',
              border: '1px solid var(--border)',
              borderRadius: '12px',
              padding: '12px',
              fontSize: '15px',
              fontWeight: '600',
              color: 'var(--text-secondary)',
              cursor: 'pointer',
            }}
          >
            Löschen
          </button>
        </div>
      </div>
    </div>
  );
}
