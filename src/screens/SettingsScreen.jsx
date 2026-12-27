import { saveBackup, importProject, exportProgressReport } from '../utils/projectExport.js';
import { deleteServerState, loadServerState } from '../utils/serverSync.js';
import { looseNotes } from '../utils/notesStorage.js';
import { useEffect, useRef, useState } from 'react';
import Icon from '../components/Icon.jsx';
import LocalDataDelete from '../components/LocalDataDelete.jsx';

export default function SettingsScreen({ onBack, blocksAnalyzedTotal, subjectIds = [], onShowLegal, onResetOnboarding }) {
  const importRef = useRef(null);
  const [importing, setImporting] = useState(false);
  const [message, setMessage] = useState('');
  const [deletingServer, setDeletingServer] = useState(false);
  const [confirmDeleteServer, setConfirmDeleteServer] = useState(false);
  // Löschen beim Server ist gescheitert: Bestätigung bleibt offen, Knopf heißt „Nochmal versuchen“.
  const [deleteServerFailed, setDeleteServerFailed] = useState(false);
  // P1-UX-02: Zweistufige Bestätigung für Onboarding-Reset (wie bei Serverdaten-Löschen).
  // Ohne Bestätigung würde ein Tipp auf "Onboarding neu starten" sofort Daten löschen —
  // besonders kritisch weil der Button neben anderen Einstellungen liegt.
  const [confirmResetOnboarding, setConfirmResetOnboarding] = useState(false);
  // Backup-Import ersetzt den Stand auf diesem Gerät: erst nachfragen (wie beim Fach-Löschen).
  const [confirmImport, setConfirmImport] = useState(false);
  // Blöcke-Zähler: Durchgesetzt wird die Grenze vom Server, der auch Neu-Analysen zählt. Mit Zustimmung
  // zeigt die Anzeige deshalb den Server-Wert (GET /api/state, nur nach Zustimmung – Cookie-Regel).
  const [serverBlocksTotal, setServerBlocksTotal] = useState(null);
  useEffect(() => {
    let cancelled = false;
    let consent = null;
    try { consent = localStorage.getItem('lumo_cookie_consent'); } catch { /* Speicher gesperrt */ }
    if (consent !== 'accepted') return undefined;
    loadServerState()
      .then((res) => {
        const total = res?.state?.blocksAnalyzedTotal;
        if (!cancelled && Number.isInteger(total) && total >= 0) setServerBlocksTotal(total);
      })
      .catch(() => { /* offline: lokaler Wert bleibt */ });
    return () => { cancelled = true; };
  }, []);
  const shownBlocksTotal = serverBlocksTotal ?? blocksAnalyzedTotal;
  // Notizen aus älteren Versionen kennen ihr Fach nicht. Statt zu raten, sind sie hier zu lesen.
  const [notes] = useState(() => looseNotes(subjectIds));
  const [showNotes, setShowNotes] = useState(false);

  function handleResetOnboarding() {
    if (!confirmResetOnboarding) {
      setConfirmResetOnboarding(true);
      return;
    }
    setConfirmResetOnboarding(false);
    onResetOnboarding?.();
  }

  async function handleBackup() {
    setMessage('Einen Moment …'); // zu sehen nur, wenn der Gerätespeicher nicht gleich antwortet
    setMessage(await saveBackup());
  }

  async function handleImport(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setImporting(true);
    try {
      await importProject(file);
      setMessage('Import erfolgreich. Seite wird neu geladen …');
      setTimeout(() => window.location.reload(), 1500);
    } catch (err) {
      setMessage(err.message);
      setImporting(false);
    }
  }

  async function handleDeleteServerData() {
    if (!confirmDeleteServer) {
      setConfirmDeleteServer(true);
      return;
    }
    setDeletingServer(true);
    // „Gelöscht“ nur, wenn der Server es bestätigt hat ({ ok: true }). deleteServerState() wirft nie:
    // bei Netzfehler oder Serverfehler kommt null, bei einem Fehler in der Datenbank { ok: false }.
    let deleted = false;
    try {
      const result = await deleteServerState();
      deleted = result?.ok === true;
    } catch {
      deleted = false;
    }
    if (deleted) {
      // Cookie-Consent zurücksetzen
      try { localStorage.removeItem('lumo_cookie_consent'); } catch {}
      setMessage('Serverdaten gelöscht. Deine lokalen Daten sind unberührt.');
      setDeleteServerFailed(false);
      setConfirmDeleteServer(false);
    } else {
      // Nichts wurde gelöscht, die Einwilligung bleibt, wie sie war. Ruhig, mit einem Weg weiter.
      setMessage('Die Serverdaten konnten gerade nicht gelöscht werden. Es wurde nichts verändert. Versuch es gleich nochmal.');
      setDeleteServerFailed(true);
    }
    setDeletingServer(false);
  }

  const SETTINGS_ITEMS = [
    {
      label: 'Fortschritt teilen',
      sub: 'Exportiere eine lesbare Zusammenfassung deines Lernstands.',
      action: () => {
        const result = exportProgressReport();
        if (result.success) {
          setMessage(result.shared ? 'Fortschritt geteilt.' : 'Fortschritt gespeichert.');
        } else {
          setMessage(result.reason || 'Export fehlgeschlagen.');
        }
      },
      icon: 'share',
    },
    {
      label: 'Backup exportieren',
      sub: 'Speichere alle Daten als Sicherungsdatei (JSON).',
      action: handleBackup,
      icon: 'download',
    },
    {
      label: 'Backup importieren',
      sub: 'Lade einen gespeicherten Lernstand.',
      action: () => setConfirmImport(true),
      icon: 'upload',
    },
    {
      label: 'Feedback geben',
      sub: 'Sag mir, was du dir wünschst oder was nicht funktioniert.',
      action: () => window.open('mailto:lumo.perceive@gmail.com?subject=Lumo Feedback', '_blank'),
      icon: 'mail',
    },
    // Als letzter Eintrag, damit die Liste direkt darunter aufgeht.
    ...(notes.length > 0 ? [{
      label: 'Notizen ohne Fach',
      sub: 'Ältere Notizen, bei denen Lumo das Fach nicht kennt.',
      action: () => setShowNotes((shown) => !shown),
      open: showNotes,
      icon: 'note',
    }] : []),
  ];

  return (
    <div className="screen" style={{ justifyContent: 'flex-start', paddingTop: '60px' }}>
      <div className="screen-content" style={{ maxWidth: '480px', gap: '16px', paddingBottom: '16px' }}>

        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', width: '100%' }}>
          <button onClick={onBack} style={{ background: 'none', border: 'none', color: 'var(--text-secondary)', fontSize: '14px', cursor: 'pointer' }}>
            ← Zurück
          </button>
          <h2 aria-level={1} style={{ fontSize: '20px', fontWeight: '700', margin: '0' }}>Einstellungen</h2>
        </div>

        <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {SETTINGS_ITEMS.map((item, i) => (
            <button
              key={i}
              onClick={item.action}
              aria-expanded={item.open}
              style={{
                width: '100%',
                background: 'var(--bg-card)',
                border: '1px solid var(--border)',
                borderRadius: '14px',
                padding: '16px 18px',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '14px',
                textAlign: 'left',
              }}
            >
              <Icon name={item.icon} size={20} style={{ color: 'var(--gold)' }} />
              <div>
                <p style={{ fontSize: '15px', fontWeight: '600', color: 'var(--text-primary)', margin: '0 0 2px' }}>{item.label}</p>
                <p style={{ fontSize: '13px', color: 'var(--text-secondary)', margin: '0' }}>{item.sub}</p>
              </div>
            </button>
          ))}
        </div>

        {confirmImport && (
          <div role="group" aria-label="Backup importieren" style={{ width: '100%', background: 'var(--bg-card)', border: '1px solid var(--border-gold)', borderRadius: '14px', padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <p style={{ fontSize: '15px', color: 'var(--text-primary)', margin: 0 }}>
              Das ersetzt deinen aktuellen Stand auf diesem Gerät. Vorher ein Backup sichern?
            </p>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={handleBackup}
                style={{ flex: '1 1 140px', minHeight: '44px', background: 'var(--bg-card-bright)', color: 'var(--text-primary)', border: '1px solid var(--border)', borderRadius: '10px', fontSize: '14px', cursor: 'pointer' }}
              >
                Erst Backup sichern
              </button>
              <button
                type="button"
                onClick={() => { setConfirmImport(false); importRef.current?.click(); }}
                style={{ flex: '1 1 140px', minHeight: '44px', background: 'var(--gold)', color: '#1a1206', border: 'none', borderRadius: '10px', fontSize: '14px', fontWeight: '700', cursor: 'pointer' }}
              >
                Ja, Datei wählen
              </button>
            </div>
            <button type="button" className="text-link" onClick={() => setConfirmImport(false)} style={{ alignSelf: 'center', minHeight: '44px' }}>
              Abbrechen
            </button>
          </div>
        )}

        {showNotes && (
          <ul aria-label="Notizen ohne Fach" style={{ width: '100%', boxSizing: 'border-box', listStyle: 'none', margin: 0, textAlign: 'left', background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: '14px', padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
            {notes.map((note) => (
              <li key={note.key}>
                <p style={{ fontSize: '13px', color: 'var(--text-secondary)', margin: '0 0 2px' }}>
                  Block {note.block}{note.concept && ` · ${note.concept}`}
                </p>
                <p style={{ fontSize: '15px', color: 'var(--text-primary)', margin: 0, lineHeight: 1.5, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{note.text}</p>
              </li>
            ))}
          </ul>
        )}

        {message && (
          /* P2-UX-11: Erfolgsbestätigung nach Import/Export ist ein
             Lumo-Brand-Aktionsmoment, kein semantischer Maschinenstatus → gold. */
          <p style={{ fontSize: '13px', color: 'var(--gold)', textAlign: 'center', margin: '0' }}>
            {message}
          </p>
        )}

        <input ref={importRef} type="file" accept=".json" style={{ display: 'none' }} onChange={handleImport} />

        {/* ── Beta-only: Onboarding zurücksetzen ────────────────────────────
            Nur für die Testphase. Vor Public-Launch entfernen. */}
        <div style={{
          width: '100%',
          borderTop: '1px solid var(--border)',
          paddingTop: '16px',
          marginTop: '4px',
          display: 'flex',
          flexDirection: 'column',
          gap: '8px',
        }}>
          <p style={{ fontSize: '11px', fontWeight: '700', letterSpacing: '1.5px', textTransform: 'uppercase', color: 'var(--gold)', margin: '0', opacity: 0.7 }}>
            🧪 Beta
          </p>
          {confirmResetOnboarding ? (
            <div style={{
              background: 'rgba(212,168,67,0.08)',
              border: '1px solid rgba(212,168,67,0.3)',
              borderRadius: '12px',
              padding: '14px 16px',
              display: 'flex',
              flexDirection: 'column',
              gap: '10px',
            }}>
              <p style={{ fontSize: '14px', color: 'var(--text-primary)', margin: 0, fontWeight: '600' }}>
                Onboarding wirklich neu starten?
              </p>
              <p style={{ fontSize: '13px', color: 'var(--text-secondary)', margin: 0, lineHeight: '1.5' }}>
                Dein aktuelles Fach bleibt mit Fortschritt unter „Meine Fächer“ gespeichert.
                Karteikarten und Streak bleiben auch.
              </p>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button
                  onClick={handleResetOnboarding}
                  style={{
                    flex: 1,
                    background: 'var(--gold)',
                    color: '#1a1206',
                    border: 'none',
                    borderRadius: '10px',
                    padding: '10px',
                    fontSize: '13px',
                    fontWeight: '700',
                    cursor: 'pointer',
                  }}
                >
                  Ja, zurücksetzen
                </button>
                <button
                  onClick={() => setConfirmResetOnboarding(false)}
                  style={{
                    flex: 1,
                    background: 'var(--bg-card)',
                    color: 'var(--text-secondary)',
                    border: '1px solid var(--border)',
                    borderRadius: '10px',
                    padding: '10px',
                    fontSize: '13px',
                    cursor: 'pointer',
                  }}
                >
                  Abbrechen
                </button>
              </div>
            </div>
          ) : (
            <button
              onClick={handleResetOnboarding}
              style={{
                width: '100%',
                background: 'rgba(212,168,67,0.06)',
                border: '1px solid rgba(212,168,67,0.25)',
                borderRadius: '14px',
                padding: '16px 18px',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '14px',
                textAlign: 'left',
              }}
            >
              <span style={{ fontSize: '20px', color: 'var(--gold)', flexShrink: 0 }}>↩</span>
              <div>
                <p style={{ fontSize: '15px', fontWeight: '600', color: 'var(--text-primary)', margin: '0 0 2px' }}>Onboarding neu starten</p>
                <p style={{ fontSize: '13px', color: 'var(--text-secondary)', margin: '0' }}>Zeigt den Einstieg noch einmal – dein Fach bleibt gespeichert.</p>
              </div>
            </button>
          )}
        </div>

        {/* ── DSGVO Art. 17: Recht auf Löschung ─────────────────────────────
            Server-Daten löschen — lumo_uid Cookie + gespeicherter Fortschritt.
            Zweistufige Bestätigung verhindert versehentliches Löschen. */}
        <div style={{
          width: '100%',
          borderTop: '1px solid var(--border)',
          paddingTop: '16px',
          marginTop: '4px',
          display: 'flex',
          flexDirection: 'column',
          gap: '8px',
        }}>
          <p style={{ fontSize: '11px', fontWeight: '700', letterSpacing: '1.5px', textTransform: 'uppercase', color: 'var(--text-secondary)', margin: '0', opacity: 0.6 }}>
            Datenschutz
          </p>
          {confirmDeleteServer ? (
            <div style={{
              background: 'rgba(196,122,43,0.08)',
              border: '1px solid rgba(196,122,43,0.3)',
              borderRadius: '12px',
              padding: '14px 16px',
              display: 'flex',
              flexDirection: 'column',
              gap: '10px',
            }}>
              <p style={{ fontSize: '14px', color: 'var(--text-primary)', margin: 0, fontWeight: '600' }}>
                Serverdaten wirklich löschen?
              </p>
              <p style={{ fontSize: '13px', color: 'var(--text-secondary)', margin: 0, lineHeight: '1.5' }}>
                Dein Fortschritt auf unserem Server wird entfernt.
                Deine lokalen Daten bleiben unberührt.
              </p>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button
                  onClick={handleDeleteServerData}
                  disabled={deletingServer}
                  style={{
                    flex: 1,
                    background: 'var(--amber, #C47A2B)',
                    color: '#fff',
                    border: 'none',
                    borderRadius: '10px',
                    padding: '10px',
                    fontSize: '13px',
                    fontWeight: '700',
                    cursor: 'pointer',
                    opacity: deletingServer ? 0.5 : 1,
                  }}
                >
                  {deletingServer ? 'Wird gelöscht …' : deleteServerFailed ? 'Nochmal versuchen' : 'Ja, löschen'}
                </button>
                <button
                  onClick={() => { setConfirmDeleteServer(false); setDeleteServerFailed(false); }}
                  style={{
                    flex: 1,
                    background: 'var(--bg-card)',
                    color: 'var(--text-secondary)',
                    border: '1px solid var(--border)',
                    borderRadius: '10px',
                    padding: '10px',
                    fontSize: '13px',
                    cursor: 'pointer',
                  }}
                >
                  Abbrechen
                </button>
              </div>
            </div>
          ) : (
            <button
              onClick={handleDeleteServerData}
              style={{
                width: '100%',
                background: 'rgba(196, 122, 43, 0.05)',
                border: '1px solid rgba(196, 122, 43, 0.25)',
                borderRadius: '14px',
                padding: '14px 18px',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '14px',
                textAlign: 'left',
              }}
            >
              <span style={{ color: 'var(--amber)', flexShrink: 0, display: 'flex' }}><Icon name="trash" size={20} /></span>
              <div>
                <p style={{ fontSize: '15px', fontWeight: '600', color: 'var(--amber)', margin: '0 0 2px' }}>
                  Serverdaten löschen
                </p>
                <p style={{ fontSize: '13px', color: 'var(--text-secondary)', margin: '0' }}>
                  Entfernt deinen anonymen Lernstand vom Server (DSGVO Art. 17).
                </p>
              </div>
            </button>
          )}
          {/* Lokale Daten: zweistufig, mit Backup-Angebot (utils/localDataDelete.js) */}
          <LocalDataDelete />
        </div>

        {shownBlocksTotal > 0 && (
          <p style={{ fontSize: '12px', color: 'var(--text-secondary)', textAlign: 'center', margin: '8px 0 0', opacity: 0.6 }}>
            {shownBlocksTotal} {shownBlocksTotal === 1 ? 'Block' : 'Blöcke'} analysiert
            {serverBlocksTotal !== null && ' – auch Neu-Analysen zählen mit.'}
          </p>
        )}

        {/* Legal link — DSGVO-konform, immer erreichbar */}
        {onShowLegal && (
          <button
            onClick={onShowLegal}
            style={{
              background: 'none',
              border: 'none',
              color: 'var(--text-secondary)',
              fontSize: '12px',
              cursor: 'pointer',
              padding: '4px 0',
              opacity: 0.5,
              textDecoration: 'underline',
              textUnderlineOffset: '2px',
              alignSelf: 'center',
            }}
          >
            Impressum & Datenschutz
          </button>
        )}

      </div>
    </div>
  );
}
