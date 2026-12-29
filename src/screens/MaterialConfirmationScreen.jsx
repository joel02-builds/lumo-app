import { useState, useEffect } from 'react';
import LumoMascot from '../components/LumoMascot.jsx';
import Button from '../components/Button.jsx';
import { getSubjectColor, pickerColors, COLOR_NAMES } from '../utils/subjectColors.js';
import { subjectLabel } from '../utils/topic.js';

const SUBJECT_LABELS = {
  biologie: 'Biologie',
  chemie: 'Chemie',
  physik: 'Physik',
  mathematik: 'Mathematik',
  geschichte: 'Geschichte',
  psychologie: 'Psychologie',
  wirtschaft: 'Wirtschaft',
  informatik: 'Informatik',
  sprachen: 'Sprachen',
  medizin: 'Medizin',
  jura: 'Jura',
};

export default function AnalysisResultScreen({ blocks, totalBlocks, recommendedOrder, onStart, onReanalyze, subject, onStartBlock }) {
  const subjectColor = getSubjectColor(subject);
  const [selectedColor, setSelectedColor] = useState(null);
  const [editMode, setEditMode] = useState(false);
  const [editedBlocks, setEditedBlocks] = useState(blocks);
  const activeColor = selectedColor || subjectColor;

  useEffect(() => { setEditedBlocks(blocks); }, [blocks]);

  // Difficulty-Verteilung für Übersicht
  const difficultyCounts = { schwer: 0, mittel: 0, leicht: 0 };
  blocks.forEach(b => { if (b.difficulty) difficultyCounts[b.difficulty]++; });
  const difficultyLabel = difficultyCounts.schwer > 1
    ? 'anspruchsvoll'
    : difficultyCounts.schwer === 1 && blocks.length > 2
    ? 'gemischt'
    : difficultyCounts.leicht === blocks.length
    ? 'zugänglich'
    : 'machbar';

  return (
    <div className="screen">
      <div className="screen-content" style={{ gap: '24px', maxWidth: '480px' }}>

        <LumoMascot state="cheer" />

        <div style={{ textAlign: 'center' }}>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
            <div style={{
              display: 'inline-block',
              background: `${activeColor}22`,
              border: `1px solid ${activeColor}`,
              borderRadius: '20px',
              padding: '4px 14px',
              fontSize: '13px',
              fontWeight: '700',
              color: activeColor,
            }}>
              {subjectLabel(subject) || 'Allgemein'}
            </div>

            {/* Farb-Picker */}
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', justifyContent: 'center' }}>
              {pickerColors()
                .map(([key, color]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setSelectedColor(color)}
                    title={SUBJECT_LABELS[key] || key}
                    aria-label={`Fachfarbe ${COLOR_NAMES[color] || key}`}
                    aria-pressed={selectedColor === color || (!selectedColor && color === subjectColor)}
                    style={{
                      width: '24px',
                      height: '24px',
                      borderRadius: '50%',
                      background: color,
                      border: selectedColor === color || (!selectedColor && color === subjectColor)
                        ? '2px solid white'
                        : '2px solid transparent',
                      cursor: 'pointer',
                      padding: 0,
                      transition: 'transform 0.15s ease',
                      transform: selectedColor === color ? 'scale(1.2)' : 'scale(1)',
                      boxShadow: selectedColor === color ? `0 0 8px ${color}` : 'none',
                    }}
                  />
                ))}
            </div>
            <p style={{
              fontSize: '12px',
              color: 'var(--text-secondary)',
              margin: '0',
            }}>
              Farbe für dieses Fach
            </p>
          </div>
          <h1 style={{ fontSize: '22px', marginBottom: '4px', lineHeight: '1.2' }}>
            Lumo hat alles vorbereitet.
          </h1>
          <p style={{ fontSize: '13px', color: 'var(--text-secondary)', margin: '0', lineHeight: '1.5' }}>
            {totalBlocks} {totalBlocks === 1 ? 'Block' : 'Blöcke'} ·{' '}
            {totalBlocks === 1
              ? 'Fang einfach an.'
              : totalBlocks <= 3
              ? `${difficultyLabel} – das schaffst du locker.`
              : `mach so viel, wie du magst.`}
          </p>
        </div>

        <button
          onClick={() => setEditMode(!editMode)}
          style={{
            background: 'none',
            border: 'none',
            color: 'var(--text-secondary)',
            fontSize: '13px',
            cursor: 'pointer',
            textDecoration: 'underline',
            padding: '0',
            marginTop: '-8px',
          }}
        >
          {editMode ? 'Fertig' : 'Blöcke anpassen'}
        </button>

        {editMode ? (
          <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {editedBlocks.map((b, i) => (
              <div key={b.id} style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                background: 'var(--bg-card)',
                borderRadius: '12px',
                padding: '10px 12px',
                border: '1px solid var(--border)',
              }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                  <button
                    onClick={() => {
                      if (i === 0) return;
                      const newBlocks = [...editedBlocks];
                      [newBlocks[i-1], newBlocks[i]] = [newBlocks[i], newBlocks[i-1]];
                      setEditedBlocks(newBlocks);
                    }}
                    disabled={i === 0}
                    style={{
                      background: 'none', border: 'none',
                      color: i === 0 ? 'var(--border)' : 'var(--text-secondary)',
                      cursor: i === 0 ? 'default' : 'pointer',
                      fontSize: '12px', padding: '0',
                    }}
                  >▲</button>
                  <button
                    onClick={() => {
                      if (i === editedBlocks.length - 1) return;
                      const newBlocks = [...editedBlocks];
                      [newBlocks[i], newBlocks[i+1]] = [newBlocks[i+1], newBlocks[i]];
                      setEditedBlocks(newBlocks);
                    }}
                    disabled={i === editedBlocks.length - 1}
                    style={{
                      background: 'none', border: 'none',
                      color: i === editedBlocks.length - 1 ? 'var(--border)' : 'var(--text-secondary)',
                      cursor: i === editedBlocks.length - 1 ? 'default' : 'pointer',
                      fontSize: '12px', padding: '0',
                    }}
                  >▼</button>
                </div>
                <input
                  value={b.title}
                  onChange={(e) => {
                    const newBlocks = editedBlocks.map((block, bi) =>
                      bi === i ? { ...block, title: e.target.value } : block
                    );
                    setEditedBlocks(newBlocks);
                  }}
                  style={{
                    flex: 1,
                    background: 'var(--bg-elevated)',
                    border: '1px solid var(--border)',
                    borderRadius: '8px',
                    color: 'var(--text-primary)',
                    fontFamily: 'inherit',
                    fontSize: '14px',
                    padding: '6px 10px',
                    outline: 'none',
                  }}
                />
                <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', alignItems: 'flex-end', flexShrink: 0 }}>
                  <span style={{
                    fontSize: '11px',
                    fontWeight: '700',
                    color: b.difficulty === 'schwer' ? 'var(--amber)' : b.difficulty === 'mittel' ? 'var(--gold)' : 'var(--green)',
                    background: b.difficulty === 'schwer' ? 'var(--amber-soft)' : b.difficulty === 'mittel' ? 'rgba(212,168,67,0.12)' : 'rgba(61,158,110,0.12)',
                    borderRadius: '999px',
                    padding: '2px 8px',
                    whiteSpace: 'nowrap',
                    letterSpacing: '0.02em',
                  }}>
                    {b.difficulty}
                  </span>
                  {b.estimatedMinutes && (
                    <span style={{ fontSize: '11px', color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
                      ~{b.estimatedMinutes} Min
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div style={{
            width: '100%',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
          }}>
            {editedBlocks.map((b, i) => {
              const isFirst = i === 0;
              return (
                <div key={b.id} style={{
                  background: 'var(--bg-card)',
                  borderRadius: '14px',
                  border: `1px solid ${isFirst ? activeColor + '55' : 'var(--border)'}`,
                  borderLeft: isFirst ? `3px solid ${activeColor}` : `1px solid var(--border)`,
                  overflow: 'hidden',
                }}>
                  {/* Block-Inhalt */}
                  <div style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: '12px',
                    padding: '12px 14px 10px',
                  }}>
                    <div style={{
                      width: '24px',
                      height: '24px',
                      borderRadius: '50%',
                      background: isFirst ? activeColor : 'var(--bg-card-bright)',
                      color: isFirst ? '#1a1206' : 'var(--text-secondary)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: '12px',
                      fontWeight: '700',
                      flexShrink: 0,
                      marginTop: '1px',
                    }}>
                      {i + 1}
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{
                        fontSize: '15px',
                        fontWeight: isFirst ? '600' : '500',
                        color: 'var(--text-primary)',
                        lineHeight: '1.35',
                        marginBottom: b.subtopics?.length ? '7px' : '4px',
                      }}>
                        {b.title}
                      </div>
                      {/* Subtopics */}
                      {b.subtopics?.length > 0 && (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', marginBottom: '6px' }}>
                          {b.subtopics.map((s, si) => (
                            <span key={si} style={{
                              fontSize: '11px',
                              color: 'var(--text-secondary)',
                              background: 'var(--bg-elevated)',
                              border: '1px solid var(--border)',
                              borderRadius: '999px',
                              padding: '2px 7px',
                              whiteSpace: 'nowrap',
                            }}>
                              {s}
                            </span>
                          ))}
                        </div>
                      )}
                      {/* Difficulty + Zeit */}
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        {b.difficulty && (
                          <span style={{
                            fontSize: '10px',
                            fontWeight: '700',
                            color: b.difficulty === 'schwer' ? 'var(--amber)' : b.difficulty === 'mittel' ? 'var(--gold)' : 'var(--green)',
                            background: b.difficulty === 'schwer' ? 'var(--amber-soft)' : b.difficulty === 'mittel' ? 'rgba(212,168,67,0.12)' : 'rgba(61,158,110,0.12)',
                            borderRadius: '999px',
                            padding: '2px 7px',
                            letterSpacing: '0.02em',
                          }}>
                            {b.difficulty}
                          </span>
                        )}
                        {b.estimatedMinutes && (
                          <span style={{ fontSize: '11px', color: 'var(--text-secondary)', opacity: 0.7 }}>
                            ~{b.estimatedMinutes} Min
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Direkt-Starten Button */}
                  {onStartBlock && (
                    <button
                      onClick={() => onStartBlock(b.id)}
                      style={{
                        width: '100%',
                        padding: '10px 14px',
                        background: isFirst ? `${activeColor}18` : 'transparent',
                        border: 'none',
                        borderTop: `1px solid ${isFirst ? activeColor + '33' : 'var(--border)'}`,
                        color: isFirst ? activeColor : 'var(--text-secondary)',
                        fontSize: '13px',
                        fontWeight: isFirst ? '600' : '500',
                        cursor: 'pointer',
                        textAlign: 'left',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '8px',
                      }}
                    >
                      <span>{isFirst ? 'Jetzt starten' : 'Diesen Block starten'}</span>
                      <span style={{ fontSize: '16px', opacity: 0.7 }}>→</span>
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Sekundär: alle Blöcke im Dashboard ansehen */}
        <button
          onClick={() => onStart({ subject, color: selectedColor || subjectColor, blocks: editedBlocks })}
          style={{
            width: '100%',
            padding: '12px 20px',
            background: 'var(--bg-card)',
            border: '1px solid rgba(255,255,255,0.12)',
            borderRadius: '14px',
            color: 'var(--text-secondary)',
            fontSize: '14px',
            fontWeight: '500',
            cursor: 'pointer',
          }}
        >
          Alle Blöcke ansehen →
        </button>

        {/* Fehlt nach einem Neuladen: Das Material dafür ist dann nicht mehr da. */}
        {onReanalyze && <button
          onClick={onReanalyze}
          style={{
            background: 'none',
            border: 'none',
            color: 'var(--text-secondary)',
            fontSize: '13px',
            cursor: 'pointer',
            textDecoration: 'underline',
            opacity: 0.6,
          }}
        >
          Neu analysieren
        </button>}

      </div>
    </div>
  );
}
