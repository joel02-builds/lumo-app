import { useEffect, useState } from 'react';
import Icon from '../../components/Icon.jsx';
import { SkeletonLernzettel } from '../../components/SkeletonLoader.jsx';
import { requestLernzettel } from '../../utils/lernzettelRequest.js';
import { BUDGET_PAUSE_MESSAGE, isBudgetPause } from '../../utils/budgetPause.js';
import { longWaitText } from '../../utils/calmNotice.js';
import { openPointsText, storedOpenPoints } from '../../utils/openPoints.js';
import OpenPointsNote from '../../components/OpenPointsNote.jsx';

export default function LernzettelScreen({ block, cards, goalType, onDone, subjectColor, onShowConceptMap }) {
  const [lernzettel, setLernzettel] = useState(null);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);
  const [paused, setPaused] = useState(false);
  const [waitText, setWaitText] = useState('');
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setFailed(false);
    setPaused(false);
    requestLernzettel({
      blockTitle: block.title,
      blockContent: block.content,
      cards,
      goalType,
    }).then(data => {
      if (cancelled) return;
      setLernzettel(data);
      // Leere Antwort zählt wie ein Fehler: lieber eine ruhige Meldung als ein leerer Zettel.
      setFailed(!(Array.isArray(data?.points) && data.points.length > 0));
      setLoading(false);
    }).catch((err) => {
      if (cancelled) return;
      setPaused(isBudgetPause(err));
      // Nr. 28: Rate-Limit mit Minuten ist kein Fehler – eigene ruhige Meldung ohne „Nochmal versuchen“
      setWaitText(longWaitText(err));
      setFailed(!isBudgetPause(err) && !longWaitText(err));
      setLoading(false);
    });
    return () => { cancelled = true; };
  }, [block.id, attempt]);

  const color = subjectColor || '#D4A843';
  const hasContent = Array.isArray(lernzettel?.points) && lernzettel.points.length > 0;
  // Beim Kopieren und Herunterladen mit dabei, beim Teilen mit anderen nicht: Eigene Lücken gehen nur einen selbst an.
  const openPoints = storedOpenPoints(block);

  function handleCopy() {
    if (!lernzettel) return;
    const text = `${lernzettel.title}\n\n${lernzettel.points.map(p => `${p.keyword}: ${p.explanation}`).join('\n')}\n\nMerksatz: ${lernzettel.merksatz}${openPointsText(openPoints)}`;
    navigator.clipboard.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }).catch(() => {});
  }

  async function handleShare() {
    if (!lernzettel) return;
    const text = `📚 ${lernzettel.title}\n\n${lernzettel.points.map(p => `• ${p.keyword}: ${p.explanation}`).join('\n')}\n\n💡 Merksatz: ${lernzettel.merksatz}\n\nErstellt mit Lumo`;

    if (navigator.share) {
      try {
        await navigator.share({ title: lernzettel.title, text });
      } catch {}
    } else {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  }

  function handleDownload() {
    if (!lernzettel) return;
    const text = [
      lernzettel.title,
      '',
      ...lernzettel.points.map(p => `${p.keyword}: ${p.explanation}`),
      '',
      `Merksatz: ${lernzettel.merksatz}${openPointsText(openPoints)}`,
    ].join('\n');

    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const safeTitle = (block.title || 'Block').replace(/[^a-zA-Z0-9äöüÄÖÜß\s-]/g, '').trim();
    a.download = `Lernzettel – ${safeTitle}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  if (loading) {
    return (
      <div className="screen" style={{ justifyContent: 'flex-start', paddingTop: '40px' }}>
        <div className="screen-content" style={{ maxWidth: '560px', alignItems: 'flex-start' }}>
          <SkeletonLernzettel />
        </div>
      </div>
    );
  }

  return (
    <div className="screen" style={{ justifyContent: 'flex-start', paddingTop: '40px' }}>
      <div className="screen-content" style={{ maxWidth: '560px', gap: '20px', alignItems: 'flex-start', textAlign: 'left' }}>

        <button
          onClick={onDone}
          style={{
            background: 'none',
            border: 'none',
            color: 'var(--text-secondary)',
            fontSize: '13px',
            cursor: 'pointer',
            alignSelf: 'flex-start',
            padding: '0 0 8px',
          }}
        >
          ← Überspringen
        </button>

        <div>
          <div style={{
            fontSize: '11px',
            fontWeight: '700',
            letterSpacing: '1.5px',
            textTransform: 'uppercase',
            color: color,
            marginBottom: '8px',
          }}>
            Lernzettel
          </div>
          <h2 aria-level={1} style={{ fontSize: '22px', fontWeight: '700', marginBottom: '4px' }}>
            {lernzettel?.title || block.title}
          </h2>
        </div>

        {paused && (
          <p style={{ color: 'var(--text-secondary)', textAlign: 'center', width: '100%', margin: 0 }}>
            {BUDGET_PAUSE_MESSAGE}
          </p>
        )}
        {waitText && (
          <div style={{ width: '100%', textAlign: 'center' }}>
            <p role="status" style={{ color: 'var(--text-secondary)', margin: '0 0 4px' }}>
              {waitText}
            </p>
            <button type="button" className="text-link" onClick={() => setWaitText('')} style={{ minHeight: '44px' }}>
              Schließen
            </button>
          </div>
        )}
        {failed && (
          <div style={{ width: '100%', textAlign: 'center' }}>
            <p style={{ color: 'var(--text-secondary)', margin: '0 0 4px' }}>
              Den Lernzettel konnte ich gerade nicht erstellen.
            </p>
            <button type="button" className="text-link" onClick={() => setAttempt((a) => a + 1)}>
              Nochmal versuchen
            </button>
          </div>
        )}

        {/* Punkte */}
        <div hidden={!hasContent} style={{
          width: '100%',
          background: 'var(--bg-card)',
          borderRadius: '16px',
          border: `1px solid ${color}33`,
          borderTop: `4px solid ${color}`,
          padding: '20px 24px',
          // Ein inline gesetztes display würde "hidden" überstimmen.
          display: hasContent ? 'flex' : 'none',
          flexDirection: 'column',
          // P2-UX-08: 18px → 12px — weniger visueller Abstand zwischen Punkten
          // macht den Zettel kompakter und leichter zu scannen (Gestalt: Nähe).
          gap: '12px',
        }}>
          {(lernzettel?.points || []).map((point, i) => (
            <div key={i} style={{
              display: 'flex',
              gap: '12px',
              alignItems: 'flex-start',
            }}>
              <div style={{
                width: '6px',
                height: '6px',
                borderRadius: '50%',
                background: color,
                flexShrink: 0,
                marginTop: '8px',
              }} />
              <div>
                <span style={{
                  fontWeight: '700',
                  color: 'var(--text-primary)',
                  fontSize: '15px',
                }}>
                  {point.keyword}:
                </span>
                <span style={{
                  color: 'var(--text-secondary)',
                  fontSize: '15px',
                  marginLeft: '6px',
                  lineHeight: '1.5',
                }}>
                  {point.explanation}
                </span>
              </div>
            </div>
          ))}
        </div>

        {/* Merksatz */}
        {hasContent && lernzettel.merksatz && (
          <div style={{
            width: '100%',
            background: `${color}11`,
            border: `2px solid ${color}`,
            borderRadius: '12px',
            padding: '18px 20px',
            textAlign: 'center',
          }}>
            <p style={{
              fontSize: '11px',
              fontWeight: '700',
              letterSpacing: '1.5px',
              textTransform: 'uppercase',
              color: color,
              margin: '0 0 8px',
            }}>
              Merksatz
            </p>
            <p style={{
              fontSize: '17px',
              fontWeight: '700',
              color: 'var(--text-primary)',
              margin: '0',
              lineHeight: '1.5',
              fontStyle: 'italic',
            }}>
              „{lernzettel.merksatz}“
            </p>
          </div>
        )}

        <OpenPointsNote points={openPoints} />

        {/* Buttons */}
        <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {hasContent && (
            <div style={{ width: '100%', display: 'flex', gap: '10px' }}>
              <button
                onClick={handleCopy}
                style={{
                  flex: 1,
                  // P2-UX-11: "Kopiert!" ist ein Lumo-Moment (Bestätigung/Celebration),
                  // kein semantischer Erfolg → gold statt green.
                  background: copied ? 'var(--gold)' : 'var(--bg-card)',
                  color: copied ? '#1a1206' : 'var(--text-secondary)',
                  border: `1px solid ${copied ? 'var(--gold)' : 'var(--border)'}`,
                  borderRadius: '12px',
                  padding: '13px',
                  fontSize: '14px',
                  fontWeight: '600',
                  cursor: 'pointer',
                  transition: 'all 0.2s ease',
                }}
              >
                {copied ? '✓ Kopiert!' : 'Kopieren'}
              </button>
              <button
                onClick={handleDownload}
                style={{
                  flex: 1,
                  background: 'var(--bg-card)',
                  color: 'var(--text-secondary)',
                  border: '1px solid var(--border)',
                  borderRadius: '12px',
                  padding: '13px',
                  fontSize: '14px',
                  fontWeight: '600',
                  cursor: 'pointer',
                }}
              >
                ↓ Download
              </button>
            </div>
          )}
          {navigator.share && hasContent && (
            <button
              onClick={handleShare}
              style={{
                width: '100%',
                background: 'var(--bg-card)',
                color: 'var(--text-secondary)',
                border: '1px solid var(--border)',
                borderRadius: '12px',
                padding: '13px',
                fontSize: '14px',
                fontWeight: '600',
                cursor: 'pointer',
              }}
            >
              <Icon name="share" size={16} style={{ marginRight: '8px', verticalAlign: '-3px' }} />Mit Kommilitonen teilen
            </button>
          )}
          <button
            onClick={onDone}
            style={{
              width: '100%',
              background: 'var(--gold)',
              color: '#1a1206',
              border: 'none',
              borderRadius: '12px',
              padding: '14px',
              fontSize: '16px',
              fontWeight: '700',
              cursor: 'pointer',
            }}
          >
            Weiter →
          </button>
          {onShowConceptMap && (
            <button
              onClick={onShowConceptMap}
              style={{
                width: '100%',
                background: 'var(--bg-card)',
                color: 'var(--text-secondary)',
                border: '1px solid var(--border)',
                borderRadius: '12px',
                padding: '12px',
                fontSize: '14px',
                fontWeight: '500',
                cursor: 'pointer',
              }}
            >
              <Icon name="map" size={16} style={{ marginRight: '8px', verticalAlign: '-3px' }} />Zusammenhänge visualisieren
            </button>
          )}
        </div>

      </div>
    </div>
  );
}
