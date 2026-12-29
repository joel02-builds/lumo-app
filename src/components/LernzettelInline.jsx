import { useEffect, useState } from 'react';
import { requestLernzettel } from '../utils/lernzettelRequest.js';
import { BUDGET_PAUSE_MESSAGE, isBudgetPause } from '../utils/budgetPause.js';
import { longWaitText } from '../utils/calmNotice.js';
import { getBlockColor } from '../utils/subjectColors.js';
import { SkeletonLine } from './SkeletonLoader.jsx';
import OpenPointsNote from './OpenPointsNote.jsx';
import { storedOpenPoints } from '../utils/openPoints.js';

export default function LernzettelInline({ block, cards, goalType }) {
  const [lernzettel, setLernzettel] = useState(null);
  const [loading, setLoading] = useState(true);
  const [paused, setPaused] = useState(false);
  const [waitText, setWaitText] = useState('');
  const [waitClosed, setWaitClosed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const color = getBlockColor(block);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setPaused(false);
    requestLernzettel({
      blockTitle: block.title,
      blockContent: block.content,
      cards,
      goalType,
    }).then(data => {
      if (cancelled) return;
      setLernzettel(data);
      setLoading(false);
    }).catch((err) => {
      if (cancelled) return;
      setLernzettel(null);
      setPaused(isBudgetPause(err));
      setWaitText(longWaitText(err));
      setLoading(false);
    });
    return () => { cancelled = true; };
  }, [block.id, attempt]);

  const hasContent = Array.isArray(lernzettel?.points) && lernzettel.points.length > 0;

  if (loading) return (
    <div style={{
      width: '100%',
      background: 'rgba(255,255,255,0.02)',
      borderRadius: '12px',
      border: '1px solid rgba(255,255,255,0.06)',
      borderTop: `3px solid rgba(212,168,67,0.2)`,
      padding: '16px',
      display: 'flex',
      flexDirection: 'column',
      gap: '10px',
    }}>
      {[100, 88, 76, 92].map((w, i) => (
        <div key={i} style={{ display: 'flex', gap: '10px', alignItems: 'flex-start' }}>
          <div style={{ width: '6px', height: '6px', borderRadius: '50%', background: 'rgba(212,168,67,0.15)', flexShrink: 0, marginTop: '7px' }} />
          <SkeletonLine width={`${w}%`} height="14px" borderRadius="4px" style={{ flex: 1 }} />
        </div>
      ))}
    </div>
  );

  // Nach „Schließen“ bleibt die Stelle leer (kein Fehlertext mit „Nochmal versuchen“ nachgeschoben)
  if (waitClosed) return null;

  // Nr. 28: Rate-Limit mit Minuten – ruhiger Text und „Schließen“, kein „Nochmal versuchen“
  if (waitText) return (
    <div style={{ width: '100%', textAlign: 'center' }}>
      <p role="status" style={{ fontSize: '14px', color: 'var(--text-secondary)', margin: '0 0 4px' }}>
        {waitText}
      </p>
      <button type="button" className="text-link" onClick={() => setWaitClosed(true)} style={{ minHeight: '44px' }}>
        Schließen
      </button>
    </div>
  );

  if (paused) return (
    <p style={{ fontSize: '14px', color: 'var(--text-secondary)', textAlign: 'center', width: '100%', margin: 0 }}>
      {BUDGET_PAUSE_MESSAGE}
    </p>
  );

  if (!hasContent) return (
    <div style={{ width: '100%', textAlign: 'center' }}>
      <p style={{ fontSize: '14px', color: 'var(--text-secondary)', margin: '0 0 4px' }}>
        Den Lernzettel konnte ich gerade nicht erstellen.
      </p>
      <button type="button" className="text-link" onClick={() => setAttempt((a) => a + 1)}>
        Nochmal versuchen
      </button>
    </div>
  );

  return (
    <>
    <div style={{
      width: '100%',
      background: 'var(--bg-card)',
      borderRadius: '12px',
      border: `1px solid ${color}33`,
      borderTop: `3px solid ${color}`,
      padding: '16px',
      display: 'flex',
      flexDirection: 'column',
      gap: '10px',
    }}>
      {lernzettel.points?.map((p, i) => (
        <div key={i} style={{ display: 'flex', gap: '10px', alignItems: 'flex-start' }}>
          <div style={{
            width: '6px', height: '6px', borderRadius: '50%',
            background: color, flexShrink: 0, marginTop: '7px',
          }} />
          <p style={{ margin: 0, fontSize: '14px', color: 'var(--text-primary)', lineHeight: '1.5' }}>
            <strong style={{ color }}>{p.keyword}:</strong> {p.explanation}
          </p>
        </div>
      ))}
      {lernzettel.merksatz && (
        <p style={{
          fontSize: '13px', color: 'var(--text-secondary)',
          fontStyle: 'italic', margin: '4px 0 0',
          paddingTop: '10px', borderTop: `1px solid ${color}22`,
        }}>
          💡 {lernzettel.merksatz}
        </p>
      )}
    </div>
    <OpenPointsNote points={storedOpenPoints(block)} />
    </>
  );
}
