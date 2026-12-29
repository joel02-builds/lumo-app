/**
 * LegalScreen — Impressum + Datenschutzerklärung + Nutzungsbedingungen
 *
 * Erreichbar über:
 * – Footer-Link im Onboarding (OnboardingScreen1)
 * – Settings-Menü
 *
 * Rechtliche Grundlagen:
 * – Impressumspflicht: § 5 DDG (Digitale-Dienste-Gesetz), § 18 MStV – rechtlich zu prüfen
 * – Datenschutz: DSGVO Art. 13 (Informationspflicht bei Erhebung)
 * – Cookie: ePrivacy Directive 2002/58/EC
 * – Nutzungsbedingungen: §§ 305 ff. BGB
 *
 * ADHS-Design:
 * – Kein Modal, eigener Screen mit Back-Button
 * – Klare Struktur, keine Wand aus Juristen-Deutsch
 * – Kurze, verständliche Sprache wo rechtlich vertretbar
 *
 * Änderungshistorie:
 * – Oktober 2026: Datenschutz aktualisiert für Server-Sync + lumo_uid Cookie
 *   + Google Fonts + ToS ergänzt
 */

import { useState } from 'react';

// ── Shared styles — VOR der Funktion, damit Vite keine TDZ erzeugt ──────────
const headingStyle = {
  fontSize: '18px',
  fontWeight: '700',
  color: 'var(--text-primary)',
  margin: '0 0 16px',
};

const subHeadingStyle = {
  fontSize: '14px',
  fontWeight: '700',
  color: 'var(--gold)',
  margin: '24px 0 8px',
  textTransform: 'uppercase',
  letterSpacing: '0.05em',
};

const textStyle = {
  fontSize: '14px',
  color: 'var(--text-secondary)',
  lineHeight: '1.7',
  margin: '0',
};

const TAB_STYLE_ACTIVE = {
  padding: '8px 18px',
  borderRadius: '999px',
  fontSize: '13px',
  fontWeight: '700',
  cursor: 'pointer',
  background: 'var(--gold)',
  color: '#1a1206',
  border: 'none',
};

const TAB_STYLE_INACTIVE = {
  padding: '8px 18px',
  borderRadius: '999px',
  fontSize: '13px',
  fontWeight: '500',
  cursor: 'pointer',
  background: 'var(--bg-card)',
  color: 'var(--text-secondary)',
  border: '1px solid var(--border)',
};

export default function LegalScreen({ onBack }) {
  const [tab, setTab] = useState('privacy');

  return (
    <div className="screen" style={{ justifyContent: 'flex-start', paddingTop: '60px', paddingBottom: '40px' }}>
      <div className="screen-content" style={{ maxWidth: '600px', gap: '0', alignItems: 'flex-start' }}>

        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', width: '100%', marginBottom: '20px' }}>
          <button
            onClick={onBack}
            style={{ background: 'none', border: 'none', color: 'var(--text-secondary)', fontSize: '14px', cursor: 'pointer', padding: '0' }}
          >
            ← Zurück
          </button>
          <h2 aria-level={1} style={{ fontSize: '20px', fontWeight: '700', margin: '0' }}>Rechtliches</h2>
        </div>

        {/* Tab Navigation */}
        <div style={{ display: 'flex', gap: '8px', marginBottom: '28px', flexWrap: 'wrap' }}>
          <button style={tab === 'privacy' ? TAB_STYLE_ACTIVE : TAB_STYLE_INACTIVE} onClick={() => setTab('privacy')}>
            Datenschutz
          </button>
          <button style={tab === 'tos' ? TAB_STYLE_ACTIVE : TAB_STYLE_INACTIVE} onClick={() => setTab('tos')}>
            Nutzungsbedingungen
          </button>
          <button style={tab === 'impressum' ? TAB_STYLE_ACTIVE : TAB_STYLE_INACTIVE} onClick={() => setTab('impressum')}>
            Impressum
          </button>
        </div>

        {/* ── TAB: IMPRESSUM ── */}
        {tab === 'impressum' && (
          <section style={{ width: '100%' }}>
            <h3 aria-level={2} style={headingStyle}>Impressum</h3>
            <p style={textStyle}>
              Angaben gemäß § 5 DDG:
            </p>
            <p style={{ ...textStyle, marginTop: '12px', lineHeight: '1.9' }}>
              Joel Heiden<br />
              Borgloher Senke 1<br />
              49176 Hilter am Teutoburger Wald<br />
              Deutschland
            </p>
            <p style={{ ...textStyle, marginTop: '12px' }}>
              <strong style={{ color: 'var(--text-primary)' }}>E-Mail:</strong>{' '}
              <a href="mailto:lumo.perceive@gmail.com" style={{ color: 'var(--gold)', textDecoration: 'none' }}>
                lumo.perceive@gmail.com
              </a>
            </p>
            <p style={{ ...textStyle, marginTop: '16px', color: 'var(--text-secondary)', fontSize: '13px' }}>
              Verantwortlich für den Inhalt nach § 18 Abs. 2 MStV: Joel Heiden, Anschrift wie oben.
            </p>
          </section>
        )}

        {/* ── TAB: NUTZUNGSBEDINGUNGEN ── */}
        {tab === 'tos' && (
          <section style={{ width: '100%' }}>
            <h3 aria-level={2} style={headingStyle}>Nutzungsbedingungen</h3>
            <p style={{ ...textStyle, marginBottom: '16px' }}>
              Stand: Dezember 2026 · Diese Nutzungsbedingungen gelten für die Verwendung der Webanwendung Lumo
              (nachfolgend „Dienst“).
            </p>

            <h4 aria-level={3} style={subHeadingStyle}>1. Beschreibung des Dienstes</h4>
            <p style={textStyle}>
              Lumo ist eine KI-gestützte Lernanwendung, die es Nutzern ermöglicht, eigene Lernmaterialien hochzuladen
              und mithilfe von Künstlicher Intelligenz aufzubereiten. Lumo befindet sich in einer öffentlichen,
              kostenlosen Beta.
            </p>

            <h4 aria-level={3} style={subHeadingStyle}>2. Nutzungsvoraussetzungen</h4>
            <p style={textStyle}>
              Die Nutzung von Lumo setzt voraus, dass du mindestens 16 Jahre alt bist. Mit der Nutzung bestätigst du,
              diese Altersanforderung zu erfüllen. Für Nutzer unter 18 Jahren ist die Zustimmung eines
              Erziehungsberechtigten erforderlich.
            </p>

            <h4 aria-level={3} style={subHeadingStyle}>3. Erlaubte Nutzung</h4>
            <p style={textStyle}>
              Lumo darf ausschließlich für rechtmäßige Zwecke genutzt werden. Es ist insbesondere untersagt:
            </p>
            <ul style={{ ...textStyle, marginTop: '8px', paddingLeft: '20px', lineHeight: '2' }}>
              <li>Urheberrechtlich geschütztes Material ohne Berechtigung hochzuladen</li>
              <li>Den Dienst zur Generierung von illegalem, schädlichem oder irreführendem Inhalt zu verwenden</li>
              <li>Den Dienst automatisiert (z. B. durch Bots oder Scraping) zu nutzen</li>
              <li>Sicherheitsmechanismen zu umgehen oder den Dienst zu manipulieren</li>
            </ul>

            <h4 aria-level={3} style={subHeadingStyle}>4. Deine Inhalte</h4>
            <p style={textStyle}>
              Du behältst alle Rechte an deinen hochgeladenen Materialien. Indem du Inhalte hochlädst, räumst du uns
              das Recht ein, diese zur Erbringung des Dienstes zu verarbeiten – insbesondere durch Weitergabe an
              Anthropic (Claude API) zur Generierung von Lerninhalten. Diese Verarbeitung erfolgt ausschließlich
              zur Bereitstellung der Lumo-Funktionen.
            </p>
            <p style={{ ...textStyle, marginTop: '8px' }}>
              Du bist dafür verantwortlich sicherzustellen, dass du das Recht hast, die von dir hochgeladenen
              Inhalte zu verwenden und zu übertragen.
            </p>

            <h4 aria-level={3} style={subHeadingStyle}>5. KI-generierte Inhalte</h4>
            <p style={textStyle}>
              Die von Lumo generierten Erklärungen, Zusammenfassungen und Fragen werden durch KI erstellt.
              Diese Inhalte können Fehler enthalten und ersetzen keine professionelle Beratung oder
              geprüfte Lernmaterialien. Wir übernehmen keine Gewähr für die inhaltliche Richtigkeit der
              generierten Inhalte.
            </p>

            <h4 aria-level={3} style={subHeadingStyle}>6. Verfügbarkeit</h4>
            <p style={textStyle}>
              Da sich Lumo in der Beta-Phase befindet, können wir keine dauerhaft störungsfreie Verfügbarkeit
              garantieren. Wir behalten uns vor, den Dienst jederzeit zu ändern, einzuschränken oder einzustellen.
              Es besteht kein Anspruch auf dauerhafte Verfügbarkeit.
            </p>

            <h4 aria-level={3} style={subHeadingStyle}>7. Haftungsbeschränkung</h4>
            <p style={textStyle}>
              Lumo wird als kostenloses Beta-Projekt ohne Gewährleistung zur Verfügung gestellt.
              Wir haften nicht für Schäden, die durch die Nutzung des Dienstes entstehen,
              soweit dies gesetzlich zulässig ist. Insbesondere haften wir nicht für
              den Verlust von Lernmaterialien oder -fortschritten.
            </p>

            <h4 aria-level={3} style={subHeadingStyle}>8. Änderungen</h4>
            <p style={textStyle}>
              Diese Nutzungsbedingungen können sich ändern. Die aktuelle Fassung ist immer in der App abrufbar.
            </p>

            <h4 aria-level={3} style={subHeadingStyle}>9. Anwendbares Recht</h4>
            <p style={textStyle}>
              Es gilt deutsches Recht. Gerichtsstand ist, soweit gesetzlich zulässig,
              Osnabrück, Deutschland.
            </p>
          </section>
        )}

        {/* ── TAB: DATENSCHUTZ ── */}
        {tab === 'privacy' && (
          <section style={{ width: '100%' }}>
            <h3 aria-level={2} style={headingStyle}>Datenschutzerklärung</h3>

            <h4 aria-level={3} style={subHeadingStyle}>1. Wer ist verantwortlich?</h4>
            <p style={textStyle}>
              Joel Heiden, Borgloher Senke 1, 49176 Hilter am Teutoburger Wald.
              E-Mail: lumo.perceive@gmail.com
            </p>

            <h4 aria-level={3} style={subHeadingStyle}>2. Was speichert Lumo?</h4>
            <p style={textStyle}>
              Lumo speichert deine Lernfortschritte in zwei Bereichen (a und b). Dazu kommt ein kurzer
              Zwischenspeicher während einer Analyse (c):
            </p>
            <p style={{ ...textStyle, marginTop: '10px' }}>
              <strong style={{ color: 'var(--text-primary)' }}>a) Lokal in deinem Browser</strong> (IndexedDB/localStorage):
              Dein Lernthema, der Dateiname deines Materials, deine Lernblöcke mit den KI-Kurzfassungen,
              dein Lernfortschritt, Karteikarten, Notizen und Streak. Das passiert auch ohne Zustimmung zur
              Server-Sicherung. Den Text oder die Datei, die du hochlädst, speichert Lumo dabei nicht als Ganzes.
              Die KI-Kurzfassungen geben den Stoff aber ausführlich wieder und können bei kurzen Texten fast
              wortgleich mit deinem Material sein.
              Trotzdem verlassen Inhalte dein Gerät: Für die KI-Funktionen gehen sie über unseren Server an
              die KI von Anthropic (Abschnitt 4). Wenn du zustimmst, speichern wir außerdem deinen
              Lernstand auf unserem Server (siehe b).
            </p>
            <p style={{ ...textStyle, marginTop: '10px' }}>
              <strong style={{ color: 'var(--text-primary)' }}>b) Auf unserem Server</strong> (wenn du dem zustimmst):
              Wir speichern auf unserem Server eine Sicherung deines Lernstands. Dazu wird ein Cookie
              (<code style={{ background: 'var(--bg-card)', borderRadius: '4px', padding: '1px 5px', fontSize: '12px' }}>lumo_uid</code>)
              gesetzt, der einen zufällig generierten Code enthält – keine personenbezogenen Daten.
              Die Sicherung ist an diesen Browser gebunden: Ein Wechsel auf ein anderes Gerät funktioniert
              derzeit nicht. Löschst du die Cookies, kommst du nicht mehr an sie heran. Zum Umziehen kannst du
              in den Einstellungen ein Backup exportieren und es auf dem anderen Gerät importieren.
            </p>
            <p style={{ ...textStyle, marginTop: '10px' }}>
              Das ist mehr als ein Fortschrittszähler. Gespeichert werden: Projektname, Dateiname deines
              Materials, Lernziel und Prüfungsdatum, Lernstil und Fachfarbe, bisherige Fächer und deine
              Lernblöcke. Zu jedem Block gehören Titel, eine von der KI erstellte Kurzfassung des Stoffs,
              Unterthemen, Schwierigkeit und Dauer, Status, die KI-Einschätzung samt den KI-Hinweisen zu
              deiner Erklärung (was gut war, was noch fehlte), deine optionale Selbsteinschätzung und die
              erzeugten Lernkarten. Dazu kommen deine Karteikarten (Frage und Antwort mit Wiederholungsstand),
              ein eingetragenes Prüfungsergebnis, Zähler (z. B. abgeschlossene Sessions), dein Streak sowie
              ein Zähler der analysierten Blöcke.
            </p>
            <p style={{ ...textStyle, marginTop: '10px' }}>
              <strong style={{ color: 'var(--text-primary)' }}>Nicht</strong> auf unserem Server gespeichert werden
              der Text oder die Datei, die du hochgeladen hast, und die Antworten und Erklärungen, die du
              selbst eingibst. Für die KI-Auswertung laufen sie über unseren Server an Anthropic
              (siehe Abschnitt 4). Die KI-Kurzfassungen in der Sicherung geben den Stoff aber ausführlich
              wieder und können bei kurzen Texten fast wortgleich mit deinem Material sein. Da die
              KI-Kurzfassungen und -Hinweise Inhalte deines Materials und deiner Erklärungen wiedergeben
              können, kann der gespeicherte Lernstand Personenbezug enthalten.
            </p>
            <p style={{ ...textStyle, marginTop: '10px' }}>
              <strong style={{ color: 'var(--text-primary)' }}>c) Kurz im Arbeitsspeicher unseres Servers</strong> (auch
              ohne Zustimmung): Während dein Material analysiert wird, liegt es im Arbeitsspeicher des Servers,
              nicht auf einer Festplatte, und wird danach sofort verworfen. Das Ergebnis, also Thema, Lernziel
              und die Lernblöcke mit den KI-Kurzfassungen, bleibt dort, bis deine App es abgeholt hat, höchstens
              15 Minuten nach dem Start der Analyse. So geht es nicht verloren, wenn du das Handy sperrst oder
              kurz keine Verbindung hast. Solange merkt sich dein Browser eine zufällige Nummer, mit der nur
              deine App das Ergebnis bekommt.
            </p>

            <h4 aria-level={3} style={subHeadingStyle}>3. Cookie – lumo_uid</h4>
            <p style={textStyle}>
              Wenn du der Server-Sicherung zustimmst, setzen wir den Cookie <code style={{ background: 'var(--bg-card)', borderRadius: '4px', padding: '1px 5px', fontSize: '12px' }}>lumo_uid</code>.
            </p>
            <div style={{
              marginTop: '10px',
              background: 'var(--bg-card)',
              border: '1px solid var(--border)',
              borderRadius: '10px',
              padding: '14px 16px',
            }}>
              {[
                ['Name', 'lumo_uid'],
                ['Zweck', 'Anonyme Nutzeridentifikation für die Server-Sicherung'],
                ['Inhalt', 'Zufälliger Code (64 Zeichen), keine personenbezogenen Daten; der Server speichert davon nur einen Hash'],
                ['Gültigkeit', '1 Jahr'],
                ['Anbieter', 'Dieser Dienst (First-Party-Cookie)'],
                ['Übertragung', 'Nur an diesen Dienst (Hosting bei Render, vorgeschaltet Cloudflare)'],
                ['Eigenschaften', 'HttpOnly, Secure und SameSite=Strict (in der Produktivumgebung)'],
              ].map(([k, v]) => (
                <div key={k} style={{ display: 'flex', gap: '12px', borderBottom: '1px solid var(--border)', padding: '6px 0' }}>
                  <span style={{ fontSize: '12px', fontWeight: '700', color: 'var(--text-primary)', minWidth: '80px', flexShrink: 0 }}>{k}</span>
                  <span style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>{v}</span>
                </div>
              ))}
            </div>
            <p style={{ ...textStyle, marginTop: '10px' }}>
              Du kannst deine Zustimmung jederzeit zurücknehmen: Einstellungen → „Serverdaten löschen“
              entfernt deinen gespeicherten Lernstand auf dem Server und den Cookie und setzt deine
              Entscheidung zurück. Deine lokalen Daten bleiben dabei erhalten.
            </p>

            <h4 aria-level={3} style={subHeadingStyle}>4. Werden Daten an externe Dienste gesendet?</h4>
            <p style={textStyle}>
              Ja. Für die KI-Funktionen sendet unser Server Inhalte an die API von Anthropic (anthropic.com):
              das Lernmaterial, das du eingibst oder hochlädst, sowie deine Antworten, Erklärungen und
              Nachfragen im Chat. Die Verarbeitung erfolgt gemäß der Datenschutzrichtlinie von Anthropic:{' '}
              <a
                href="https://www.anthropic.com/privacy"
                target="_blank"
                rel="noopener noreferrer"
                style={{ color: 'var(--gold)', textDecoration: 'none' }}
              >
                anthropic.com/privacy
              </a>
            </p>
            <p style={{ ...textStyle, marginTop: '8px' }}>
              Lumo sendet keine Namen, E-Mail-Adressen oder deinen Standort mit. Was du selbst in Texte
              schreibst, wird so übertragen, wie du es schreibst. Bitte gib nichts ein, was du nicht
              übertragen möchtest.
            </p>
            <p style={{ ...textStyle, marginTop: '10px' }}>
              <strong style={{ color: 'var(--text-primary)' }}>Cloudflare:</strong> Vor unserem Server ist
              Cloudflare geschaltet. Deine Aufrufe von Lumo laufen dadurch über Cloudflare-Server, wobei
              technisch bedingt auch deine IP-Adresse verarbeitet wird.
            </p>
            <p style={{ ...textStyle, marginTop: '10px' }}>
              <strong style={{ color: 'var(--text-primary)' }}>YouTube (Google):</strong> Wenn du dir zu einem
              Konzept ein Erklärvideo vorschlagen lässt, fragt unser Server bei YouTube nach passenden Videos
              (den Suchbegriff erstellt zuvor die KI bei Anthropic aus Konzept und Blocktitel). Die Vorschaubilder lädt dein Browser von der Adresse,
              die YouTube dafür liefert; dabei erhält der Anbieter deine IP-Adresse. Ein Video wird erst
              eingebunden, wenn du es antippst, und zwar über die datensparsamere Adresse
              youtube-nocookie.com.
            </p>
            <h4 aria-level={3} style={subHeadingStyle}>Spracheingabe (optional)</h4>
            <p style={textStyle}>
              In manchen Bereichen kannst du deine Antwort einsprechen. Das passiert nur, wenn du selbst auf
              den Mikrofon-Knopf tippst. Die Umwandlung von Sprache in Text übernimmt dein Browser, nicht
              Lumo. Dafür kann dein Browser den Ton an seinen Anbieter übertragen, der ihn verarbeitet.
              Welche Daten das sind, regelt die Datenschutzerklärung deines Browser-Anbieters. Lumo erhält nur
              den erkannten Text. Wenn du das nicht möchtest, tippe deine Antwort einfach.
            </p>
            <h4 aria-level={3} style={subHeadingStyle}>5. Schriftarten</h4>
            <p style={textStyle}>
              Die Schriftarten von Lumo werden von unserem eigenen Server ausgeliefert. Beim Laden der Seite
              wird dafür keine Verbindung zu Google oder anderen Schriftanbietern aufgebaut.
            </p>

            <h4 aria-level={3} style={subHeadingStyle}>6. Hosting und Zugriffsdaten</h4>
            <p style={textStyle}>
              Unser Server wird bei Render (render.com) betrieben, davor ist Cloudflare geschaltet. Beim Aufruf
              von Lumo fallen technisch bedingt Zugriffsdaten an, zum Beispiel IP-Adresse, Zeitstempel und
              aufgerufene Adresse.
            </p>

            <h4 aria-level={3} style={subHeadingStyle}>7. Deine Rechte (DSGVO)</h4>
            <p style={textStyle}>
              Du hast das Recht auf Auskunft, Berichtigung, Löschung und Einschränkung der Verarbeitung
              deiner Daten (Art. 15–18 DSGVO), auf Datenübertragbarkeit (Art. 20 DSGVO) und das Recht,
              der Verarbeitung zu widersprechen (Art. 21 DSGVO).
            </p>
            <p style={{ ...textStyle, marginTop: '8px' }}>
              <strong style={{ color: 'var(--text-primary)' }}>Lokale Daten löschen:</strong> Einstellungen → „Daten auf diesem Gerät löschen“.
              Das entfernt Fächer, Fortschritt, Karteikarten, Notizen und Streak von diesem Gerät; vorher kannst du ein Backup sichern.
              Alternativ geht das in den Einstellungen deines Browsers, indem du die Websitedaten für Lumo löschst.
            </p>
            <p style={{ ...textStyle, marginTop: '8px' }}>
              <strong style={{ color: 'var(--text-primary)' }}>Server-Daten löschen:</strong> Einstellungen → „Serverdaten löschen“.
            </p>
            <p style={{ ...textStyle, marginTop: '8px' }}>
              <strong style={{ color: 'var(--text-primary)' }}>Daten mitnehmen:</strong> Einstellungen → „Backup exportieren“
              speichert deine Daten als Sicherungsdatei (JSON).
            </p>
            <p style={{ ...textStyle, marginTop: '8px' }}>
              <strong style={{ color: 'var(--text-primary)' }}>Einwilligung widerrufen:</strong> Eine erteilte Zustimmung
              kannst du jederzeit mit Wirkung für die Zukunft widerrufen. Für die Server-Sicherung geht das über
              Einstellungen → „Serverdaten löschen“.
            </p>
            <p style={{ ...textStyle, marginTop: '8px' }}>
              <strong style={{ color: 'var(--text-primary)' }}>Beschwerde:</strong> Du hast das Recht, dich bei einer
              Datenschutz-Aufsichtsbehörde zu beschweren (Art. 77 DSGVO).
            </p>
            <p style={{ ...textStyle, marginTop: '8px' }}>
              Bei weiteren Fragen zum Datenschutz: lumo.perceive@gmail.com
            </p>

            <h4 aria-level={3} style={subHeadingStyle}>8. Änderungen dieser Erklärung</h4>
            <p style={textStyle}>
              Diese Datenschutzerklärung kann sich ändern. Die aktuelle Version ist immer in der App abrufbar.
              Stand: Dezember 2026.
            </p>
          </section>
        )}

        {/* Footer */}
        <div style={{ width: '100%', marginTop: '48px', textAlign: 'center' }}>
          <button
            onClick={onBack}
            style={{
              background: 'var(--bg-card)',
              border: '1px solid var(--border)',
              borderRadius: '12px',
              padding: '12px 24px',
              fontSize: '14px',
              color: 'var(--text-secondary)',
              cursor: 'pointer',
            }}
          >
            ← Zurück zu Lumo
          </button>
        </div>

      </div>
    </div>
  );
}
