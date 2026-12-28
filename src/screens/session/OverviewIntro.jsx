import { useState } from 'react';
import HighlightedText from '../../components/HighlightedText.jsx';
import { loadNote, saveNote } from '../../utils/notesStorage.js';

/**
 * Der Überblick als kurze Einleitung über der ersten Lernkarte (overviewIntro.js). `text` leer = schon gelesen,
 * dann bleibt nur der Weg zur Notiz. Eine Notiz zur Überblickskarte behält ihren eigenen Schlüssel und wird nie mit der
 * Notiz der ersten Lernkarte vermischt. Begriffe sind hier nur fett: Eine Erklärung dazu käme mit dem Text der falschen Karte.
 */
export default function OverviewIntro({ card, text, projectId, blockId }) {
  const place = { projectId, blockId, concept: card.concept };
  const [note, setNote] = useState(() => loadNote(place));
  const [hasNote] = useState(() => Boolean(note)); // auch nach dem Leeren bleibt das Feld offen
  const [open, setOpen] = useState(false);
  if (!text && !hasNote) return null;
  return (
    <div style={{ width: '100%', maxWidth: 'min(640px, 100%)', padding: '0 4px' }}>
      {text && (
        <p style={{ margin: 0, fontSize: '14px', lineHeight: 1.5, color: 'var(--text-secondary)' }}>
          <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>Überblick: </span>
          <HighlightedText text={text} color="var(--text-primary)" />
        </p>
      )}
      {hasNote && (
        <button type="button" className="text-link" aria-expanded={open} onClick={() => setOpen((v) => !v)} style={{ marginTop: text ? '6px' : 0 }}>
          {open ? 'Notiz zum Überblick schließen' : 'Deine Notiz zum Überblick'}
        </button>
      )}
      {hasNote && open && (
        <textarea
          aria-label="Notiz zum Überblick"
          value={note}
          onChange={(e) => { setNote(e.target.value); saveNote(place, e.target.value); }}
          rows={3}
          style={{ width: '100%', boxSizing: 'border-box', resize: 'none', marginTop: '6px' }}
        />
      )}
    </div>
  );
}
