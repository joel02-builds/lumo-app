/**
 * CookieConsent — ePrivacy-konformes Cookie-Banner
 *
 * Rechtliche Grundlage:
 * – EU ePrivacy Directive 2002/58/EC (Cookie-Law)
 * – DSGVO Art. 7 (Consent muss informiert, freiwillig, eindeutig sein)
 *
 * Lumo setzt einen nicht-essentiellen Cookie (`lumo_uid`) zur
 * anonymen Server-Sicherung. Dieser ist kein technisch notwendiger
 * Cookie (das App würde ohne ihn funktionieren — nur mit lokalem Storage),
 * daher ist Consent erforderlich.
 *
 * Verhalten:
 * – Erscheint beim ersten Besuch (kein Consent in localStorage)
 * – "Akzeptieren" → speichert Consent + setzt Cookie-Flag
 * – "Nur lokal" → speichert Ablehnung, App läuft ohne Server-Sync
 * – Consent-Status wird in localStorage gespeichert: 'lumo_cookie_consent'
 *   Werte: 'accepted' | 'declined'
 *
 * ADHS-Design:
 * – Kein Modal (blockiert den Flow)
 * – Bottom-Banner, nicht aufdringlich
 * – Zwei klare Optionen — keine Dark Patterns
 */

import { useState, useEffect, useLayoutEffect, useRef } from 'react';
import { markChanged } from '../utils/activeTab.js';

const CONSENT_KEY = 'lumo_cookie_consent';

export function useCookieConsent() {
  const [consent, setConsent] = useState(() => {
    try { return localStorage.getItem(CONSENT_KEY); }
    catch { return null; }
  });

  function accept() {
    try { localStorage.setItem(CONSENT_KEY, 'accepted'); } catch {}
    markChanged();
    setConsent('accepted');
  }

  function decline() {
    try { localStorage.setItem(CONSENT_KEY, 'declined'); } catch {}
    markChanged();
    setConsent('declined');
  }

  return { consent, accept, decline };
}

export default function CookieConsent({ onAccept, onDecline }) {
  const [visible, setVisible] = useState(false);
  const bannerRef = useRef(null);

  // Der Banner liegt fixiert über dem Seitenende und verdeckte auf dem
  // Onboarding-Startbildschirm den Start-Button. Er meldet deshalb seine Höhe
  // als CSS-Variable --cookie-banner-h; das Onboarding endet darüber.
  // CLS: Die Höhe wird schon vor dem ersten Paint gemeldet (der Banner steht ab Mount im DOM,
  // nur noch nach unten weggeschoben), nicht erst beim Einblenden nach 1,8 s. Sonst rutscht der
  // untere Onboarding-Inhalt dann um die Bannerhöhe nach oben (gemessen: CLS 0,19, Grenze 0,1).
  useLayoutEffect(() => {
    const el = bannerRef.current;
    if (!el) return undefined;
    const root = document.documentElement;
    const publish = () => root.style.setProperty('--cookie-banner-h', `${Math.ceil(el.getBoundingClientRect().height)}px`);
    publish();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(publish) : null;
    ro?.observe(el);
    return () => {
      ro?.disconnect();
      root.style.removeProperty('--cookie-banner-h');
    };
  }, []);

  useEffect(() => {
    // Verzögerung: erst nach 1.8s zeigen, damit Hook+Intro ungestört bleiben
    const t = setTimeout(() => setVisible(true), 1800);
    return () => clearTimeout(t);
  }, []);

  return (
    <div
      ref={bannerRef}
      role="dialog"
      aria-label="Cookie-Einwilligung"
      aria-modal="false"
      style={{
        position: 'fixed',
        bottom: 0,
        left: 0,
        right: 0,
        zIndex: 100,
        padding: '12px 16px',
        paddingBottom: 'calc(12px + env(safe-area-inset-bottom))',
        transform: visible ? 'translateY(0)' : 'translateY(110%)',
        opacity: visible ? 1 : 0,
        transition: 'transform 0.4s cubic-bezier(0.4, 0, 0.2, 1), opacity 0.3s ease',
        pointerEvents: visible ? 'auto' : 'none',
      }}
    >
      <div style={{
        maxWidth: '520px',
        margin: '0 auto',
        background: 'rgba(25, 37, 48, 0.97)',
        backdropFilter: 'blur(20px)',
        WebkitBackdropFilter: 'blur(20px)',
        border: '1px solid rgba(212, 168, 67, 0.2)',
        borderRadius: '16px',
        padding: '14px 18px',
        boxShadow: '0 -4px 40px rgba(0,0,0,0.5), 0 2px 8px rgba(0,0,0,0.3)',
        display: 'flex',
        flexDirection: 'column',
        gap: '12px',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
          <p style={{ fontSize: '13px', color: 'var(--text-secondary)', margin: 0, lineHeight: '1.5', flex: 1, minWidth: '180px' }}>
            <span style={{ fontWeight: '700', color: 'var(--text-primary)' }}>Fortschritt speichern?</span>
            {' '}Anonymer Cookie: Unser Server sichert deinen Lernstand, nur für diesen Browser.
          </p>
          <div style={{ display: 'flex', gap: '8px', flexShrink: 0 }}>
            <button
              onClick={onAccept}
              style={{
                background: 'var(--gold)',
                color: '#1a1206',
                border: 'none',
                borderRadius: '10px',
                padding: '9px 18px',
                fontSize: '13px',
                fontWeight: '700',
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
            >
              Ja, gerne
            </button>
            <button
              onClick={onDecline}
              style={{
                background: 'transparent',
                color: 'var(--text-secondary)',
                border: '1px solid var(--border)',
                borderRadius: '10px',
                padding: '9px 14px',
                fontSize: '13px',
                fontWeight: '500',
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
            >
              Nur lokal
            </button>
          </div>
        </div>

        <p style={{ fontSize: '11px', color: 'var(--text-secondary)', margin: 0, textAlign: 'center' }}>
          <span
            role="button"
            tabIndex={0}
            onClick={() => {
              window.dispatchEvent(new CustomEvent('lumo:show-legal'));
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                window.dispatchEvent(new CustomEvent('lumo:show-legal'));
              }
            }}
            // F020: Der Link war doppelt abgedunkelt (opacity 0.8 am Link mal 0.5 am
            // umgebenden <p>) und fiel auf ca. 2:1. Jetzt --gold-light ohne jede
            // opacity: 13,0:1 normal, 10,9:1 im Dusk-Modus (im Browser gemessen).
            // Klickziel ≥ 24×24 px (WCAG 2.2, 2.5.8): Padding vergrößert die Trefferfläche (14 px Zeile + 2×6 px = 26 px),
            // der gleich große negative Margin hält die Zeilenhöhe – der Banner wird dadurch nicht höher.
            style={{ color: 'var(--gold-light)', textDecoration: 'underline', cursor: 'pointer', display: 'inline-block', padding: '6px 8px', margin: '-6px -8px' }}
          >
            Datenschutzerklärung
          </span>
        </p>
      </div>
    </div>
  );
}
