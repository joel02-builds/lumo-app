/**
 * Hinweis, wenn Lumo gerade nichts auf dem Gerät speichern kann (Prüfbericht 2026-12-03, Nr. 9).
 *
 * Auslöser (App.jsx): localStorage UND IndexedDB werfen beim Speichern, z. B. Speicher voll oder vom
 * Browser gesperrt. Vorher lief die App still weiter, und der Stand ging beim Schließen verloren.
 *
 * Ruhig statt Alarm: kein Rot, kein Warnsymbol, einmal pro Sitzung. Ausweg: den aktuellen Stand aus dem
 * Arbeitsspeicher als Backup-Datei sichern (nicht aus localStorage – dort steht ja der alte Stand).
 */
import { useState } from 'react';
import { downloadBackup, saveBackup } from '../utils/projectExport.js';
import { unsavedProject } from '../utils/storage.js';

export default function StorageBlockedNotice({ getSnapshot, onClose }) {
  const [note, setNote] = useState('');
  async function handleBackup() {
    // Kennt diese Seite nur die Hälfte dessen, was auf dem Gerät steht, gehört beides ins Backup (storage.js)
    setNote(await saveBackup(() => { try { return downloadBackup(unsavedProject() ?? getSnapshot()); } catch { return false; } }));
  }
  return (
    <div
      role="status"
      aria-live="polite"
      style={{
        position: 'fixed', top: 0, left: 0, right: 0, zIndex: 9999,
        background: 'var(--bg-card-bright)', color: 'var(--text-primary)',
        borderBottom: '1px solid var(--border-gold)',
        padding: '12px 16px', fontSize: '14px', lineHeight: 1.4,
        display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px 12px',
      }}
    >
      <span style={{ flex: '1 1 220px' }}>
        Lumo kann gerade nichts auf diesem Gerät speichern. Dein Stand geht beim Schließen verloren.
        {note && <> {note}</>}
      </span>
      <span style={{ display: 'flex', gap: '8px' }}>
        <button
          type="button"
          onClick={handleBackup}
          style={{ minHeight: '44px', padding: '0 14px', background: 'var(--gold)', color: '#1a1206', border: 'none', borderRadius: '10px', fontSize: '14px', fontWeight: 700, cursor: 'pointer' }}
        >
          Backup sichern
        </button>
        <button
          type="button"
          onClick={onClose}
          style={{ minHeight: '44px', padding: '0 14px', background: 'none', color: 'var(--text-secondary)', border: '1px solid var(--border)', borderRadius: '10px', fontSize: '14px', cursor: 'pointer' }}
        >
          Verstanden
        </button>
      </span>
    </div>
  );
}
