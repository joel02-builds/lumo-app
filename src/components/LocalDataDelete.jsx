/**
 * „Daten auf diesem Gerät löschen“ (Einstellungen → Datenschutz)
 *
 * Zweistufig gegen Versehen: 1) Angebot „Erst Backup sichern“ oder „Weiter“, 2) „Ja, löschen“.
 * Ruhige Sprache, kein Rot (Amber/Gold-Token). Text auf Gold/Amber ist #1a1206.
 * Mit bestehender Server-Zustimmung kann die Löschung die Serverdaten gleich mitnehmen (vorhandene
 * Funktion deleteServerState); scheitert das, wird lokal NICHTS gelöscht. Der Haken ist vorausgewählt: Ohne ihn kam nach
 * erneuter Zustimmung alles vom Server zurück, obwohl gerade gelöscht wurde. Abwählen geht.
 */
import { useEffect, useRef, useState } from 'react';
import { saveBackup } from '../utils/projectExport.js';
import { deleteServerState } from '../utils/serverSync.js';
import { deleteLocalData, serverDeleteConfirmed } from '../utils/localDataDelete.js';
import Icon from './Icon.jsx';

const RELOAD_DELAY_MS = 1200;

const btn = { minHeight: '44px', borderRadius: '10px', fontSize: '14px', cursor: 'pointer' };
const primary = { ...btn, background: 'var(--amber)', color: '#1a1206', border: 'none', fontWeight: 700, padding: '0 16px' };
const quiet = { ...btn, background: 'var(--bg-card)', color: 'var(--text-secondary)', border: '1px solid var(--border)', padding: '0 16px' };

function hasServerConsent() {
  try { return localStorage.getItem('lumo_cookie_consent') === 'accepted'; } catch { return false; }
}

export default function LocalDataDelete() {
  const [step, setStep] = useState(0); // 0 zu · 1 Angebot Backup · 2 endgültig · 3 läuft · 4 fertig
  const [withServer, setWithServer] = useState(true);
  const [note, setNote] = useState('');
  const [problem, setProblem] = useState('');
  const [serverFailed, setServerFailed] = useState(false); // Server hat nicht bestätigt → Knopf heißt „Nochmal versuchen“
  const consent = hasServerConsent();
  const rootRef = useRef(null);
  const firstRender = useRef(true);

  // Tastatur: Beim Wechsel der Stufe verschwindet der gerade fokussierte Knopf aus dem DOM, der Fokus fiele auf
  // <body> und der Nutzer müsste von ganz oben neu durchtabben. Darum den ersten Knopf der neuen Stufe fokussieren.
  // Nicht beim ersten Rendern (sonst springt die Seite beim Öffnen der Einstellungen) und nicht während „löscht …“.
  // In der endgültigen Stufe 2 landet der Fokus auf „Abbrechen“, nicht auf „Ja, löschen“: Ein zweites Enter/Leertaste
  // direkt nach „Weiter“ darf nichts löschen.
  useEffect(() => {
    if (firstRender.current) { firstRender.current = false; return; }
    if (step === 3 || step === 4) return;
    const buttons = rootRef.current ? rootRef.current.querySelectorAll('button') : [];
    const target = step === 0 ? rootRef.current : step === 2 ? buttons[buttons.length - 1] : buttons[0];
    if (target && typeof target.focus === 'function') target.focus();
  }, [step]);

  function close() { setStep(0); setProblem(''); setNote(''); setWithServer(true); setServerFailed(false); }

  async function backup() {
    setNote('Einen Moment …'); // zu sehen nur, wenn der Gerätespeicher nicht gleich antwortet
    setNote(await saveBackup());
  }

  async function run() {
    setStep(3); setProblem(''); setServerFailed(false);
    if (withServer && consent) {
      // deleteServerState() wirft nie: null (Netz) oder { ok: false } heißt „nicht gelöscht“. Dann bleibt lokal alles.
      let confirmed = false;
      try { confirmed = serverDeleteConfirmed(await deleteServerState()); } catch { confirmed = false; }
      if (!confirmed) {
        setStep(2);
        setServerFailed(true);
        setProblem('Die Serverdaten ließen sich gerade nicht löschen. Auf diesem Gerät wurde nichts gelöscht. Ohne den Haken lösche ich nur hier.');
        return;
      }
    }
    const res = await deleteLocalData();
    if (res.ok) {
      setStep(4);
      setTimeout(() => window.location.reload(), RELOAD_DELAY_MS);
      return;
    }
    setStep(2);
    setProblem(res.reason === 'indexeddb-blocked'
      ? 'Lumo ist noch in einem anderen Tab oder Fenster offen. Schließ die anderen Lumo-Tabs und versuch es nochmal. Bisher wurde nichts gelöscht.'
      : res.reason === 'indexeddb-error'
        ? 'Der Speicher lässt sich gerade nicht löschen. Bisher wurde nichts gelöscht. Du kannst es nochmal versuchen oder die Websitedaten in den Browser-Einstellungen löschen.'
        : 'Ein Teil ließ sich nicht löschen. Versuch es nochmal oder lösch die Websitedaten in den Browser-Einstellungen.');
  }

  if (step === 0) {
    return (
      <button
        ref={rootRef}
        type="button"
        onClick={() => setStep(1)}
        style={{ width: '100%', background: 'var(--amber-soft)', border: '1px solid var(--border-gold)', borderRadius: '14px', padding: '14px 18px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '14px', textAlign: 'left', minHeight: '44px' }}
      >
        <span aria-hidden="true" style={{ color: 'var(--amber)', flexShrink: 0, display: 'flex' }}><Icon name="trash" size={22} /></span>
        <span>
          <span style={{ display: 'block', fontSize: '15px', fontWeight: 600, color: 'var(--amber)', margin: '0 0 2px' }}>Daten auf diesem Gerät löschen</span>
          <span style={{ display: 'block', fontSize: '13px', color: 'var(--text-secondary)' }}>Fächer, Fortschritt, Karteikarten und Notizen von diesem Gerät entfernen.</span>
        </span>
      </button>
    );
  }

  return (
    <div ref={rootRef} role="group" aria-label="Daten auf diesem Gerät löschen" style={{ background: 'var(--amber-soft)', border: '1px solid var(--border-gold)', borderRadius: '12px', padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
      {step === 1 && (
        <>
          <p style={{ fontSize: '15px', color: 'var(--text-primary)', margin: 0, lineHeight: 1.5 }}>
            Das entfernt alles, was Lumo auf diesem Gerät gespeichert hat: Fächer, Fortschritt, Karteikarten, Notizen und deinen Streak. Vorher ein Backup sichern?
          </p>
          <button type="button" onClick={backup} style={quiet}>Erst Backup sichern</button>
          {note && <p role="status" style={{ fontSize: '13px', color: 'var(--text-secondary)', margin: 0 }}>{note}</p>}
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <button type="button" onClick={() => setStep(2)} style={{ ...primary, flex: '1 1 140px' }}>Weiter</button>
            <button type="button" onClick={close} style={{ ...quiet, flex: '1 1 140px' }}>Abbrechen</button>
          </div>
        </>
      )}
      {step === 2 && (
        <>
          <p style={{ fontSize: '15px', color: 'var(--text-primary)', margin: 0, lineHeight: 1.5 }}>
            Wirklich alles auf diesem Gerät löschen? Das lässt sich nicht rückgängig machen. Danach startet Lumo neu.
          </p>
          {consent && (
            <label style={{ display: 'flex', gap: '10px', alignItems: 'center', fontSize: '14px', color: 'var(--text-primary)', minHeight: '44px' }}>
              <input type="checkbox" checked={withServer} onChange={(e) => { setWithServer(e.target.checked); setServerFailed(false); setProblem(''); }} style={{ width: '22px', height: '22px', flexShrink: 0 }} />
              <span style={{ textAlign: 'left' }}>
                Auch meine Serverdaten löschen
                <span style={{ display: 'block', fontSize: '13px', color: 'var(--text-secondary)' }}>Sonst kommt alles vom Server zurück, sobald du wieder zustimmst.</span>
              </span>
            </label>
          )}
          {problem && <p role="status" style={{ fontSize: '14px', color: 'var(--text-primary)', margin: 0, lineHeight: 1.5 }}>{problem}</p>}
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <button type="button" onClick={run} style={{ ...primary, flex: '1 1 140px' }}>{serverFailed ? 'Nochmal versuchen' : 'Ja, löschen'}</button>
            <button type="button" onClick={close} style={{ ...quiet, flex: '1 1 140px' }}>Abbrechen</button>
          </div>
        </>
      )}
      {step === 3 && <p role="status" style={{ fontSize: '15px', color: 'var(--text-primary)', margin: 0 }}>Lumo löscht …</p>}
      {step === 4 && <p role="status" style={{ fontSize: '15px', color: 'var(--text-primary)', margin: 0 }}>Gelöscht. Lumo startet neu …</p>}
    </div>
  );
}
