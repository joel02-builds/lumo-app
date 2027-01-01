import { useEffect, useRef, useState } from 'react';
import Icon from './Icon.jsx';
import { cleanName, NAME_MAX_CHARS } from '../utils/subjectNames.js';

const ROW = { minHeight: '44px', maxWidth: '100%', boxSizing: 'border-box', fontFamily: 'inherit', fontSize: '17px', fontWeight: '700', lineHeight: '1.35', color: 'var(--text-primary)', borderRadius: '10px' };

/** Name des Fachs, mit einem Tipp änderbar. Gespeichert wird beim Verlassen des Felds und mit Enter, Escape lässt alles, wie es war. */
export default function SubjectName({ name, onRename }) {
  const [draft, setDraft] = useState(null); // null = nur anzeigen
  const [keptOld, setKeptOld] = useState(false); // leer gelassen: kurz sagen, dass der alte Name bleibt
  const inputRef = useRef(null);
  const buttonRef = useRef(null);
  const wasKey = useRef(false); // Enter oder Escape: Der Fokus geht zurück auf den Namen, sonst fiele er auf die Seite
  const isEditing = draft !== null;

  useEffect(() => {
    if (isEditing) { inputRef.current?.focus?.(); inputRef.current?.select?.(); return; }
    if (wasKey.current) { wasKey.current = false; buttonRef.current?.focus?.(); }
  }, [isEditing]);

  function finish(text) {
    if (!isEditing) return;
    const next = cleanName(text);
    setKeptOld(!next);
    setDraft(null);
    if (next && text !== name) onRename(next);
  }

  return (
    <div style={{ minWidth: 0, maxWidth: '100%' }}>
      {isEditing ? (
        <input
          ref={inputRef}
          value={draft}
          aria-label="Name des Fachs"
          maxLength={NAME_MAX_CHARS}
          enterKeyHint="done"
          autoComplete="off"
          onChange={(e) => setDraft(e.target.value)}
          onBlur={(e) => finish(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent?.isComposing) return; // Enter bestätigt hier nur einen Vorschlag der Tastatur
            if (e.key !== 'Enter' && e.key !== 'Escape') return;
            e.preventDefault(); // sonst drückt dasselbe Enter gleich noch den Knopf, auf den der Fokus zurückgeht, und das Feld ist wieder offen
            wasKey.current = true;
            if (e.key === 'Enter') finish(e.target.value); else setDraft(null);
          }}
          style={{ ...ROW, width: '260px', background: 'var(--bg-elevated)', border: '1px solid var(--gold)', padding: '8px 12px' }}
        />
      ) : (
        <button
          ref={buttonRef}
          type="button"
          aria-label={`Fach umbenennen: ${name}`}
          onClick={() => { setKeptOld(false); setDraft(name); }}
          style={{ ...ROW, display: 'flex', alignItems: 'center', gap: '8px', background: 'none', border: 'none', padding: '4px', cursor: 'pointer', textAlign: 'left' }}
        >
          {/* Höchstens zwei Zeilen: Ein Thema aus dem Formular darf bis zu 500 Zeichen lang sein. */}
          <span style={{ overflowWrap: 'anywhere', overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}>{name}</span>
          <Icon name="note" size={15} style={{ color: 'var(--text-secondary)' }} />
        </button>
      )}
      <p role="status" style={{ fontSize: '13px', color: 'var(--text-secondary)', margin: 0 }}>{keptOld ? 'Ganz ohne Namen geht es nicht. Der alte bleibt.' : ''}</p>
    </div>
  );
}
