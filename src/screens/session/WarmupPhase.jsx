import { useCallback, useEffect, useRef, useState } from 'react';
import BreathPrimer from './BreathPrimer.jsx';
import ErrorBanner from '../../components/ErrorBanner.jsx';
import LumoMascot from '../../components/LumoMascot.jsx';
import SessionBackButton from '../../components/SessionBackButton.jsx';

// Eine Warteseite, während die Karten entstehen (oft 20–50 s): Satz zur Stimmung, freiwillige Aufwärmfrage, ein Hauptknopf.
// Atemübung, Fehler und neuer Versuch liegen auf derselben Seite, damit getippter Text dabei nie verloren geht.

// Sind die Karten da und hat niemand etwas berührt, geht es nach dieser Pause von selbst weiter. Kurz genug, um nicht zu
// bremsen, lang genug, um „Deine Karten sind da“ zu lesen und noch in das Feld zu tippen.
const AUTO_START_DELAY_MS = 2500;
// Erst nach der Zeit, die der Satz darüber ankündigt.
const SLOW_HINT_AFTER_MS = 60000;

const MOOD_SENTENCES = {
  focused: 'Gut – heute gehen wir rein.',
  tired: 'Passt. Dann heute kurz und einfach.',
  stressed: 'Verstanden. Ich halte es übersichtlich.',
  overwhelmed: 'Kein Problem – Schritt für Schritt.',
};
const DEFAULT_SENTENCE = 'Alles klar, dann fangen wir an.';

function warmupQuestion(title) {
  if (!title) return 'Was fällt dir spontan zu diesem Thema ein?';
  const questions = [`Was fällt dir spontan zu „${title}“ ein?`, `Was glaubst du, worum es bei „${title}“ geht?`];
  return title.length < 30 ? questions[0] : questions[Math.floor(Math.random() * questions.length)];
}

const isOpen = (b) => b?.confidence === 'unsicher' || b?.confidence === 'grosse_luecken';

export default function WarmupPhase({ block, allBlocks, mood, status, error, retryWait = 0, onRetry, onStart, onBack }) {
  const [answer, setAnswer] = useState('');
  const [breathing, setBreathing] = useState(false);
  const [slow, setSlow] = useState(false);
  // Einmal wählen: Beim Neuzeichnen darf die Frage nicht wechseln, während jemand tippt.
  const [question] = useState(() => warmupQuestion(block?.title));
  const ready = status === 'ready';

  // Einmal berührt heißt: Ab jetzt entscheidet der Mensch, wann es weitergeht. Am ganzen Dokument, damit auch ein Tipp in den
  // Feedback-Bogen zählt: Das Feld der ersten Karte würde ihm sonst mitten im Schreiben den Fokus nehmen.
  const touchedRef = useRef(false);
  const touch = () => { touchedRef.current = true; };
  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    const events = ['pointerdown', 'keydown', 'focusin', 'wheel', 'input'];
    events.forEach((e) => document.addEventListener(e, touch, { capture: true, passive: true }));
    return () => events.forEach((e) => document.removeEventListener(e, touch, { capture: true }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const startRef = useRef(onStart);
  startRef.current = onStart;
  useEffect(() => {
    if (!ready) return undefined;
    const doc = typeof document === 'undefined' ? null : document;
    // Liegt die App gerade im Hintergrund, wartet sie, bis jemand hinsieht.
    const go = () => { if (!touchedRef.current && doc?.visibilityState !== 'hidden') startRef.current(); };
    let timer = setTimeout(go, AUTO_START_DELAY_MS);
    const onVisible = () => { clearTimeout(timer); timer = setTimeout(go, AUTO_START_DELAY_MS); };
    doc?.addEventListener('visibilitychange', onVisible);
    return () => { clearTimeout(timer); doc?.removeEventListener('visibilitychange', onVisible); };
  }, [ready]);

  useEffect(() => {
    setSlow(false);
    if (status !== 'loading') return undefined;
    const t = setTimeout(() => setSlow(true), SLOW_HINT_AFTER_MS);
    return () => clearTimeout(t);
  }, [status]);

  const endBreathing = useCallback(() => setBreathing(false), []);

  if (breathing) {
    return (
      <div className="screen">
        <SessionBackButton onClick={endBreathing} label="Zurück zur Frage" />
        <div className="screen-content" style={{ maxWidth: '400px' }}>
          <BreathPrimer onDone={endBreathing} />
        </div>
      </div>
    );
  }

  // Der Block, der gerade beginnt, zuerst: Seine Lücke ist die, um die es jetzt geht.
  const openBlocks = (allBlocks || []).filter(isOpen).sort((a, b) => (b.id === block?.id) - (a.id === block?.id));

  return (
    <div className="screen">
      <SessionBackButton onClick={onBack} />
      <div className="screen-content" style={{ gap: '14px', maxWidth: '440px', width: '100%' }}>
        <LumoMascot state={ready ? 'idle' : 'thinking'} size={72} />

        <div style={{ textAlign: 'center', width: '100%' }}>
          <h1 style={{ fontSize: '20px', fontFamily: 'inherit', fontStyle: 'normal', fontWeight: 700, lineHeight: 1.3, margin: 0 }}>
            {MOOD_SENTENCES[mood] || DEFAULT_SENTENCE}
          </h1>
          {/* role=status macht den Wechsel für Screenreader hörbar */}
          <div role="status" aria-live="polite" style={{ marginTop: '6px', fontSize: '14px', lineHeight: 1.5, color: 'var(--text-secondary)' }}>
            {status === 'loading' && (slow
              ? 'Das dauert gerade etwas länger – du musst nichts tun.'
              : 'Deine Karten entstehen gerade. Das kann eine Minute dauern.')}
            {ready && 'Deine Karten sind da.'}
          </div>
          {openBlocks.length > 0 && (
            <p style={{ display: 'flex', justifyContent: 'center', gap: '4px', margin: '4px 0 0', fontSize: '13px', lineHeight: 1.5, color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
              <span>Letztes Mal noch offen:</span>
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{openBlocks[0].title}</span>
              {openBlocks.length > 1 && <span>+ {openBlocks.length - 1}</span>}
            </p>
          )}
        </div>

        {status === 'error' && (
          <ErrorBanner
            message={retryWait > 0 ? `${error} (noch ${retryWait} s)` : error}
            onRetry={retryWait > 0 ? undefined : onRetry}
            onExit={onBack}
          />
        )}

        <div style={{ width: '100%' }}>
          <label htmlFor="lumo-warmup" style={{ display: 'block', fontSize: '16px', fontWeight: 600, lineHeight: 1.4, marginBottom: '8px' }}>
            <span style={{ display: 'block', fontSize: '13px', fontWeight: 400, color: 'var(--text-secondary)' }}>Wenn du magst, zum Warmwerden:</span>
            {question}
          </label>
          <textarea
            id="lumo-warmup"
            rows={3}
            value={answer}
            onChange={(e) => { touch(); setAnswer(e.target.value); }}
            onKeyDown={(e) => {
              if (ready && (e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                e.preventDefault();
                onStart();
              }
            }}
            placeholder="Stichworte, halbe Sätze, egal …"
            style={{ width: '100%', resize: 'none' }}
          />
          <p style={{ fontSize: '12px', color: 'var(--text-secondary)', margin: '4px 0 0' }}>
            Kein Test, kein Richtig oder Falsch. Es wird nicht gespeichert.
          </p>
        </div>

        {status !== 'error' && (
          // Haftet unten: Mit langem Blocktitel und einem Banner (Speicher, Cookies) läge der Hauptknopf sonst außerhalb des Bildes.
          <div style={{ position: 'sticky', bottom: 'var(--cookie-banner-h, 0px)', zIndex: 5, width: '100%', padding: '10px 0', background: 'linear-gradient(to top, var(--bg) 80%, transparent)' }}>
            <button
              className={`lumo-btn lumo-btn--${ready ? 'primary' : 'waiting'}`}
              onClick={onStart}
              disabled={!ready}
              style={{ width: '100%' }}
            >
              Los geht's →
            </button>
          </div>
        )}
        <button type="button" className="text-link" onClick={() => { touch(); setBreathing(true); }}>
          Kurz durchatmen
        </button>
      </div>
    </div>
  );
}
