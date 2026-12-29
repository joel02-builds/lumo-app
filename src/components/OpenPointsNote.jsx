import { OPEN_POINTS_TITLE } from '../utils/openPoints.js';

/** Unter dem Lernzettel: was nach der Bewertung offen blieb. Steht schon am Block, also nur Anzeige und kein KI-Aufruf. */
export default function OpenPointsNote({ points }) {
  if (points.length === 0) return null;
  return (
    <div style={{
      width: '100%',
      background: 'var(--bg-card)',
      border: '1px solid var(--border)',
      borderLeft: '3px solid var(--gold)',
      borderRadius: '12px',
      padding: '14px 18px',
      textAlign: 'left',
    }}>
      <p style={{ fontSize: '14px', fontWeight: '700', color: 'var(--text-primary)', margin: '0 0 8px' }}>
        {OPEN_POINTS_TITLE}
      </p>
      <ul style={{ margin: 0, paddingLeft: '18px', color: 'var(--text-secondary)', fontSize: '14px', lineHeight: '1.5' }}>
        {points.map((point, i) => <li key={i}>{point}</li>)}
      </ul>
    </div>
  );
}
