import { useState } from 'react';
import { hasOldNotes } from '../utils/notesStorage.js';

/**
 * Notizen aus älteren App-Versionen kennen ihr Fach nicht und stehen deshalb nicht mehr im Notizfeld. Wer sie hier sucht,
 * soll nicht denken, sie seien weg. Ohne alte Notizen erscheint nichts.
 */
export default function OldNotesHint() {
  const [show] = useState(hasOldNotes);
  if (!show) return null;
  return (
    <p style={{ fontSize: '13px', color: 'var(--text-secondary)', margin: '8px 0 0' }}>
      Ältere Notizen findest du in den Einstellungen.
    </p>
  );
}
