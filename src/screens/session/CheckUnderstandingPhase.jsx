import { useCallback, useState } from 'react';
import Icon from '../../components/Icon.jsx';
import LumoMascot from '../../components/LumoMascot.jsx';
import Button from '../../components/Button.jsx';
import ErrorBanner from '../../components/ErrorBanner.jsx';
import { useSpeechInput } from '../../hooks/useSpeechInput.js';
import { lumoApi } from '../../api/lumo.js';

// Phase 2 + 3 – Aktiver Abruf & direktes Feedback: erzwungene Selbsterklärung
// (mit optionalem Hinweis bei "Keine Ahnung"), danach sofortige Bewertung statt
// eines separaten Quiz. Kein Zurückscrollen zur Erklärung möglich.
// Gleiche Grenze wie der Server (EVALUATE_UNDERSTANDING_REQ.userExplanation). Der Zähler erscheint
// erst kurz davor, damit niemand auf eine Zahl starrt.
const MAX_EXPLANATION_CHARS = 2000;
const SHOW_COUNTER_FROM = 1800;

export default function CheckUnderstandingPhase({ block, onDone, onExit, onReviewCards, timeRow }) {
  const [answer, setAnswer] = useState('');
  const [hint, setHint] = useState('');
  const [hintLoading, setHintLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const [failedAction, setFailedAction] = useState(null); // 'submit' | 'hint'
  // P2-UX-04: Musterantwort — opt-in Accordion nach Ergebnis
  const [showSampleAnswer, setShowSampleAnswer] = useState(false);
  // F013: optionale Selbsteinschätzung nach dem Feedback (Metakognition).
  const [selfRating, setSelfRating] = useState(null);

  async function handleSubmit() {
    if (!answer.trim() || submitting || hintLoading) return;
    setSubmitting(true);
    setError(null);
    try {
      const data = await lumoApi.evaluateUnderstanding({
        blockTitle: block.title,
        blockContent: block.content,
        userExplanation: answer.trim(),
      });
      setResult(data);
    } catch (err) {
      setError(err.message);
      setFailedAction('submit');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleNoIdea() {
    if (hintLoading || submitting) return;
    setHintLoading(true);
    setError(null);
    try {
      const data = await lumoApi.getUnderstandingHint({
        blockTitle: block.title,
        blockContent: block.content,
      });
      setHint(data.hint);
    } catch (err) {
      setError(err.message);
      setFailedAction('hint');
    } finally {
      setHintLoading(false);
    }
  }

  function handleRetry() {
    if (failedAction === 'hint') {
      handleNoIdea();
    } else {
      handleSubmit();
    }
  }

  // Voice-Input: transkribierten Text an bestehende Antwort anhängen
  const handleVoiceResult = useCallback((transcript) => {
    setAnswer((prev) => (prev ? `${prev} ${transcript}` : transcript).slice(0, MAX_EXPLANATION_CHARS));
  }, []);
  const { isListening, isSupported: voiceSupported, hint: voiceHint, startListening, stopListening } = useSpeechInput({ onResult: handleVoiceResult });

  if (result) {
    return (
      <div className="screen" key="check-result">
        <div className="screen-content">
          {timeRow}
          <LumoMascot state={result.status === 'sicher' ? 'cheer' : 'learning'} />
          <p className="feedback-text" role="heading" aria-level={1}>{result.summaryText}</p>

          {result.goodPoints.length > 0 && (
            <div style={{
              width: '100%',
              background: 'var(--green-soft)',
              border: '1px solid var(--green)',
              borderRadius: '12px',
              padding: '14px 18px',
            }}>
              <p style={{ fontSize: '11px', fontWeight: '700', color: 'var(--green)', margin: '0 0 8px', textTransform: 'uppercase', letterSpacing: '1px' }}>
                Das hast du gut erklärt
              </p>
              {result.goodPoints.map((p, i) => (
                <p key={i} style={{ fontSize: '14px', color: 'var(--text-primary)', margin: '0 0 4px', lineHeight: '1.4' }}>
                  • {p}
                </p>
              ))}
            </div>
          )}
          {/* F024: aktive Fehlvorstellung – etwas Falsches, das der Nutzer behauptet
              hat (nicht bloß eine Lücke). Amber statt Rot (Kein-Rot-Regel); Text in
              --text-primary, damit der Kontrast auch im Dusk-Modus über 4,5:1 bleibt. */}
          {result.misconceptions?.length > 0 && (
            <div style={{
              width: '100%',
              background: 'var(--amber-soft)',
              border: '1px solid rgba(196, 122, 43, 0.4)',
              borderLeft: '3px solid var(--amber)',
              borderRadius: '12px',
              padding: '14px 18px',
            }}>
              <p style={{ fontSize: '11px', fontWeight: '700', color: 'var(--gold-light)', margin: '0 0 8px', textTransform: 'uppercase', letterSpacing: '1px' }}>
                Ein Gedanke zum Nachschärfen
              </p>
              {result.misconceptions.map((m, i) => (
                <p key={i} style={{ fontSize: '14px', color: 'var(--text-primary)', margin: '0 0 6px', lineHeight: '1.5' }}>
                  {m}
                </p>
              ))}
            </div>
          )}
          {result.uncertainPoints.length > 0 && (
            <div style={{
              width: '100%',
              background: 'var(--bg-card)',
              border: '1px solid var(--border)',
              borderLeft: '3px solid var(--gold)',
              borderRadius: '12px',
              padding: '14px 18px',
            }}>
              <p style={{ fontSize: '11px', fontWeight: '700', color: 'var(--gold)', margin: '0 0 8px', textTransform: 'uppercase', letterSpacing: '1px' }}>
                Das fehlte noch
              </p>
              {result.uncertainPoints.map((p, i) => (
                <p key={i} style={{ fontSize: '14px', color: 'var(--text-secondary)', margin: '0 0 4px', lineHeight: '1.4' }}>
                  • {p}
                </p>
              ))}
            </div>
          )}

          {/* P2-UX-04: Musterantwort — opt-in Accordion. Zeigt wie eine gute Erklärung
              hätte klingen können. Nicht als Kritik – als Orientierung. Barkley 2011:
              Unmittelbares Vergleichs-Feedback verankert Konzepte besser als
              reines Aufzählen von Lücken. */}
          {result.sampleAnswer && (
            <div style={{ width: '100%' }}>
              <button
                onClick={() => setShowSampleAnswer(v => !v)}
                style={{
                  width: '100%',
                  background: 'var(--bg-card)',
                  color: 'var(--text-secondary)',
                  border: '1.5px solid rgba(255,255,255,0.15)',
                  borderRadius: '12px',
                  padding: '12px 16px',
                  fontSize: '14px',
                  cursor: 'pointer',
                  textAlign: 'left',
                  transition: 'all 0.2s ease',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                }}
              >
                <span style={{ fontSize: '12px' }}>{showSampleAnswer ? '▾' : '▸'}</span>
                So hätte ich es erklärt
              </button>
              {showSampleAnswer && (
                <div style={{
                  marginTop: '8px',
                  padding: '14px 18px',
                  background: 'var(--bg-card)',
                  border: '1px solid var(--border)',
                  borderLeft: '3px solid var(--gold)',
                  borderRadius: '12px',
                  animation: 'fadeIn 0.25s ease',
                }}>
                  <p style={{
                    fontSize: '11px',
                    fontWeight: '700',
                    color: 'var(--gold)',
                    margin: '0 0 8px',
                    textTransform: 'uppercase',
                    letterSpacing: '1px',
                  }}>
                    Musterantwort
                  </p>
                  <p style={{
                    fontSize: '14px',
                    color: 'var(--text-secondary)',
                    margin: '0',
                    lineHeight: '1.6',
                  }}>
                    {result.sampleAnswer}
                  </p>
                </div>
              )}
            </div>
          )}

          <p style={{ fontSize: '13px', color: 'var(--text-secondary)', margin: 0, lineHeight: '1.5', textAlign: 'center' }}>
            Meine Einschätzung kann danebenliegen. Im Zweifel gilt dein Skript.
          </p>

          {/* F013: Wie sicher fühlst du dich jetzt? Optional und ohne Wertung – Selbst-
              und Fremdbild nebeneinander schärfen die Einschätzung (Koriat & Bjork
              2005); ADHS-Nutzer neigen zu Überschätzung. Ändert den Status NICHT. */}
          <div style={{ width: '100%', textAlign: 'center' }}>
            <p style={{ fontSize: '13px', color: 'var(--text-secondary)', margin: '0 0 8px' }}>
              Wie sicher fühlst du dich jetzt? <span style={{ opacity: 1 }}>(optional)</span>
            </p>
            <div style={{ display: 'flex', gap: '8px', justifyContent: 'center', flexWrap: 'wrap' }}>
              {[
                { value: 'sicher', label: 'Ziemlich sicher' },
                { value: 'unsicher', label: 'Eher unsicher' },
                { value: 'noch_nicht', label: 'Noch nicht' },
              ].map(({ value, label }) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={selfRating === value}
                  onClick={() => setSelfRating(selfRating === value ? null : value)}
                  style={{
                    background: selfRating === value ? 'var(--gold-soft)' : 'var(--bg-card)',
                    color: 'var(--text-primary)',
                    border: `1px solid ${selfRating === value ? 'var(--gold)' : 'var(--border)'}`,
                    borderRadius: '999px',
                    padding: '10px 16px',
                    minHeight: '44px',
                    fontSize: '14px',
                    cursor: 'pointer',
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
            {selfRating === 'sicher' && result.status !== 'sicher' && (
              <p style={{ fontSize: '13px', color: 'var(--text-secondary)', margin: '10px 0 0', lineHeight: 1.5 }}>
                Du fühlst dich sicherer, als ich es gerade sehe. Das ist normal – deshalb schauen wir später nochmal drauf.
              </p>
            )}
          </div>

          <button
            onClick={() => onDone(selfRating ? { ...result, selfRating } : result)}
            style={{
              width: '100%',
              background: 'var(--gold)',
              color: '#1a1206',
              border: 'none',
              borderRadius: '12px',
              padding: '15px',
              fontSize: '16px',
              fontWeight: '700',
              cursor: 'pointer',
              marginTop: '8px',
            }}
          >
            {result.status === 'sicher' ? 'Weiter →' : 'Notiert, weiter →'}
          </button>
        </div>
      <style>{`
        @keyframes fadeIn {
          from { opacity: 0; transform: translateY(4px); }
          to { opacity: 1; transform: translateY(0); }
        }
      `}</style>
      </div>
    );
  }

  return (
    <div className="screen" key="check-asking">
      <div className="screen-content">
        {timeRow}
        <LumoMascot state="learning" />
        <p style={{ fontSize: '13px', color: 'var(--text-secondary)', margin: '0 0 4px' }}>
          {onReviewCards ? 'Du machst da weiter, wo du aufgehört hast.' : 'Lumo hört zu. Kein Zurückschauen.'}
        </p>
        {/* Worum geht es? Nach den Karten (oder einer Pause) steht das sonst nirgends auf dem Bildschirm. */}
        {block?.title && (
          <p style={{ fontSize: '16px', fontWeight: 700, color: 'var(--text-primary)', margin: 0, textAlign: 'center', overflowWrap: 'anywhere', hyphens: 'auto' }}>
            {block.title}
          </p>
        )}
        <h1 style={{ fontSize: '22px', lineHeight: '1.3' }}>
          Stell dir vor, du erklärst es deinem besten Freund.<br />Was würdest du sagen?
        </h1>
        {hint && <p className="hint-text">{hint}</p>}

        {/* Textarea + Mikrofon-Button nebeneinander */}
        <div style={{ width: '100%', position: 'relative' }}>
          <textarea
            rows={5}
            style={{
              width: '100%',
              paddingRight: voiceSupported ? '56px' : undefined,
              borderColor: isListening ? 'var(--gold)' : undefined,
            }}
            value={answer}
            maxLength={MAX_EXPLANATION_CHARS}
            onChange={(e) => setAnswer(e.target.value)}
            placeholder={isListening ? 'Ich höre zu … sprich einfach.' : 'Fang einfach an – auch ein Satz reicht …'}
            autoFocus
          />
          {voiceSupported && (
            <button
              type="button"
              onClick={isListening ? stopListening : startListening}
              disabled={submitting || hintLoading}
              title={isListening ? 'Aufnahme stoppen' : 'Antwort einsprechen'}
              aria-label={isListening ? 'Aufnahme stoppen' : 'Antwort einsprechen'}
              style={{
                position: 'absolute',
                right: '10px',
                bottom: '10px',
                background: isListening ? 'var(--gold)' : 'var(--bg-elevated)',
                color: isListening ? '#1a1206' : 'var(--text-secondary)',
                border: isListening ? 'none' : '1px solid var(--border)',
                borderRadius: '10px',
                width: '38px',
                height: '38px',
                fontSize: '16px',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                transition: 'all 0.15s ease',
                animation: isListening ? 'lumo-pulse 1.2s ease-in-out infinite' : 'none',
              }}
            >
              <Icon name="mic" size={20} />
            </button>
          )}
        </div>

        {voiceHint && (
          <p role="status" style={{ fontSize: '13px', color: 'var(--text-secondary)', margin: 0 }}>{voiceHint}</p>
        )}
        {answer.length >= SHOW_COUNTER_FROM && (
          <p style={{ fontSize: '13px', color: 'var(--text-secondary)', margin: '-4px 0 0', alignSelf: 'flex-end' }}>
            {answer.length.toLocaleString('de-DE')} / {MAX_EXPLANATION_CHARS.toLocaleString('de-DE')} Zeichen
          </p>
        )}
        {error && (
          <ErrorBanner message={error} onRetry={handleRetry} onClose={() => setError(null)} onExit={onExit} />
        )}
        <div className="action-stack">
          <Button onClick={handleSubmit} disabled={!answer.trim() || submitting || hintLoading}>
            {submitting ? 'Lumo liest …' : 'Abschicken'}
          </Button>
          {!hint && (
            <button className="text-link" onClick={handleNoIdea} disabled={submitting || hintLoading}>
              {hintLoading ? 'Ich denke …' : 'Zeig mir einen Einstieg'}
            </button>
          )}
          {/* Nur nach einer Pause: Dann ist das Lernen eine Weile her. Direkt nach den Karten bleibt es beim freien Abruf. */}
          {onReviewCards && (
            <button className="text-link" onClick={onReviewCards} disabled={submitting || hintLoading}>
              Karten nochmal ansehen
            </button>
          )}
          {/* Ausweg wie in der Kartenphase: Der Block bleibt offen, die Karten-Bewertungen sind schon gespeichert.
              Nur hier, nicht nach der Bewertung – dort würde eine Pause das Ergebnis verwerfen. */}
          <button className="text-link" onClick={onExit}>
            Pause machen
          </button>
        </div>
      </div>
    </div>
  );
}
