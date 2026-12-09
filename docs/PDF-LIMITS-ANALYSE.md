# PDF-Grenzen: Analyse (nur Analyse, kein Code geändert)

Stand: 2026-12-06 · Code gelesen auf `main` (`0ccfe9e`) · Anthropic-Doku gelesen am 2026-12-06 (ohne Veröffentlichungsdatum auf den Seiten). Es wurde **kein** echter KI-Aufruf und **keine** echte PDF-Datei getestet; alle Kosten sind Rechnung aus den dokumentierten Faktoren (Spalte „Sicherheit" sagt, was belegt ist).

## 1. Kurzfassung

| Frage | Antwort | Sicherheit |
|---|---|---|
| Gibt es heute eine Seiten- oder Token-Grenze für PDFs? | **Nein.** Nur Bytes: 7 MB je Datei und zusammen (Body-Limit 10 MB), höchstens 5 Dateien. Für Text gibt es 32.000 Zeichen, für PDFs nichts Vergleichbares. | belegt (Code) |
| Was kostet ein großes PDF? | Etwa 0,17–0,26 $ (10 Seiten) bis 1,02–2,86 $ (200 Seiten) je Analyse, inklusive maximaler Ausgabe. Das sind bis zu **95 % des Tagesbudgets (3 $)** für **einen** Aufruf. | gerechnet aus Doku-Faktoren |
| Wo liegt die Lücke? | Die App **schätzt** ein 7-MB-PDF auf 0,71 $ (197.000 Token, gerechnet); ob es echt bis ca. 2,9 $ sind, hängt von der Seitenzahl ab (Annahme: ca. 200 dichte Seiten in 7 MB). Das Tagesbudget bremst deshalb zu spät. Wenige große PDFs lassen Lumo für **alle** bis zum nächsten UTC-Tag pausieren. | App-Schätzung gerechnet mit den App-Funktionen; echte Kosten Annahme |
| Was passiert bei zu vielen Seiten? | Die Anthropic-Schnittstelle lehnt ab; Lumo zeigt „Das Material ist zu umfangreich. Teile es in kleinere Abschnitte auf." Die genaue Fehlermeldung von Anthropic ist in der Doku **nicht** beschrieben; der Code erkennt Muster wie „maximum of N pdf pages", ob die echte Meldung dazu passt, ist **nicht getestet**. | teils belegt, teils offen |
| Empfehlung | Vor der Beta: Seitenlimit **50 Seiten** (serverseitig als Näherung prüfen, höchstens ca. 0,81 $ je Aufruf) plus ruhiger Hinweis; 100 Seiten erst, wenn das Tagesbudget angehoben ist (bis 1,49 $ je Aufruf). Details in 7. | Vorschlag |

## 2. Wie der Server heute mit PDFs umgeht (Code)

| Schritt | Stelle | Verhalten |
|---|---|---|
| Body | `express.json({ limit: '10mb' })` auf `/api/analyze` | Base64 macht Dateien ein Drittel größer; ca. 7,3 MB roh passen. |
| Anzahl | `MAX_FILES = 5` (`server/index.js`) | 6+ Dateien → 400, wird nicht aufs Analyse-Limit gezählt (`refundAnalyzeAttempt`). |
| Größe je PDF | `MAX_PDF_BYTES_RAW = 7 MB` (`materialUtils.js`) | größer → 400 mit Meldung. Summe über mehrere PDFs wird nur durch das Body-Limit begrenzt (zu groß → pauschales 413). |
| Art der Datei | nur `mediaType === 'application/pdf'` vom Client; **keine** Prüfung auf `%PDF-` am Dateianfang | eine falsch benannte Datei geht an Anthropic und kommt als 400 zurück (Klasse „other", allgemeine Meldung). |
| Seiten | **keine Prüfung** | PDF wird als `document`-Block (Base64) an Anthropic gereicht. |
| Text neben PDF | `truncateMaterialText` kürzt nur den eingefügten Text auf 32.000 Zeichen | PDF-Inhalt wird **nicht** gekürzt. |
| Modell | `claude-sonnet-4-6`, `max_tokens` 8000 (Analyse), Timeout 55 s | Prompt begrenzt die Ausgabe auf höchstens 4 Blöcke im Sprint-Modus; sonst nach Konzepten. |
| Budget | `aiBudget.reserve(...)`: Schätzung für Dateien = Base64-Länge ÷ 50, höchstens 200.000 Token je Datei | Danach ersetzt `settle` die Reservierung durch die echten Tokens (auch bei Abbruch über `message_start`). |
| Fehlerklassen | `input_too_long` bei 413 oder 400 mit Mustern („too long", „maximum of N pdf pages" …) | Meldung: „Das Material ist zu umfangreich. Teile es in kleinere Abschnitte auf." |
| Client | `OnboardingScreen1.jsx`: 7 MB gesamt, 5 Dateien, PDF/TXT; **keine** Seitenzahl | der Nutzer erfährt erst nach dem Warten (bis 60 s), dass es zu viel war. |

## 3. Anthropic-Regeln (Quelle: platform.claude.com/docs/en/build-with-claude/pdf-support, gelesen 2026-12-06)

| Punkt | Wert |
|---|---|
| Größe der Anfrage | 128 MB (erste Hand API) |
| Seiten je Anfrage | **600**, aber **100**, wenn das Kontextfenster der Anfrage unter 1 Mio. Token liegt |
| Umwandlung | Jede Seite wird als Bild **und** als extrahierter Text geliefert |
| Textkosten | 1.500–3.000 Token je Seite („je nach Dichte") |
| Bildkosten | höchstens 1.568 Token je Seite |
| Preis | normale Token-Preise, kein PDF-Aufschlag |
| Modell `claude-sonnet-4-6` | Kontext 1 Mio. Token, Ausgabe max. 128K, **3 $ / 15 $ je Mio. Token** (Modellübersicht, gelesen 2026-12-06) |
| Hinweis der Doku | Dichte PDFs können das Kontextfenster füllen, **bevor** das Seitenlimit erreicht ist; große Anfragen können auch vorher scheitern. Empfohlen: in Abschnitte teilen. |
| Fehlermeldung bei Überschreitung | **nicht dokumentiert** |
| 1M-Kontext bei Sonnet 4.6 | **Standard, kein Beta-Header nötig**; der Code setzt auch keinen (`server/` enthält kein `betas`/`anthropic-beta`). Quelle: platform.claude.com/docs/en/build-with-claude/context-windows, gelesen 2026-12-06 |
| Aufschlag für Eingaben über 200.000 Token bei Sonnet 4.6 | **keiner**: „Claude 4.6 and later models … include the full 1M token context window at standard pricing“ (Preisseite, gelesen 2026-12-06) |

Ableitung für Lumo: Mit Sonnet 4.6 gelten 600 Seiten. **Wenn jemand `MODEL` auf ein Modell mit 200K-Kontext wechselt, gilt 100 Seiten** (und alle Kosten- und Größenwerte unten verschieben sich). Darum ist 100 Seiten auch die „sichere" Obergrenze, die modellunabhängig gilt.

## 4. Kosten je Seitenzahl (gerechnet)

Rechnung: Eingabe = Seiten × (1.500…4.568) Token (untere Grenze = nur Text, Bild ≥ 0; obere Grenze = 3.000 Text + 1.568 Bild), × 3 $ je Mio.; Ausgabe höchstens 8.000 Token × 15 $ je Mio. = **0,12 $**.

| Seiten | Eingabe-Token | Eingabe $ | + max. Ausgabe | Anteil am Tagesbudget (3 $) | 1-Mio.-Kontext |
|---|---|---|---|---|---|
| 10 | 15.000–45.680 | 0,05–0,14 | **0,17–0,26 $** | 6–9 % | passt |
| 50 | 75.000–228.400 | 0,23–0,69 | **0,35–0,81 $** | 12–27 % | passt |
| 200 | 300.000–913.600 | 0,90–2,74 | **1,02–2,86 $** | 34–95 % | passt (knapp) |
| 500 | 750.000–2.284.000 | 2,25–6,85 | 2,37–6,97 $ | 79–232 % | **obere Spanne passt nicht** (über 1 Mio. Token) → Fehler „zu lang" |

Zum Vergleich: der Höchstwert beim eingefügten Text (32.000 Zeichen ≈ 10.700 Token) kostet ca. **0,15 $** mit voller Ausgabe.

**Wie viele Seiten stecken in 7 MB?** Das hängt komplett vom PDF ab (Scan mit 20–40 Seiten oder reiner Text mit über 600 Seiten); Bytes sind ein schlechter Ersatz für Seiten. **Nicht gemessen**, weil keine Beispiel-PDFs verfügbar waren (bitte 5 echte Skripte der Tester testen, siehe 7).

## 5. Wo die Schätzung der App danebenliegt (gerechnet mit `server/aiBudget.js`)

| Fall | App schätzt | Echt (Spanne aus 4) |
|---|---|---|
| PDF mit 7 MB | 197.136 Token → reserviert **0,71 $** (gerechnet) | **Annahme:** 200 Seiten → 1,02–2,86 $ |
| PDF mit 1 MB | 29.297 Token → 0,21 $ (gerechnet) | **Annahme:** 10–60 Seiten → 0,17–0,95 $ |

Die Seitenzahlen pro Dateigröße sind Annahmen (nicht gemessen); belegt ist nur, was die App schätzt.

Folge: Die **Reservierung** vor dem Aufruf ist zu klein, die **Abrechnung danach** stimmt (echte Tokens). Parallele große PDFs können das Budget also kurz überlaufen (Code-Kommentar: „höchstens um einen Aufruf"; hier eher um mehrere).

## 6. Missbrauchs- und Fehlerfälle

| # | Fall | Wirkung | Schutz heute | Schwere |
|---|---|---|---|---|
| P1 | Ein Nutzer lädt dichte 200-Seiten-PDFs hoch | 1 Aufruf ≈ bis zu 2,9 $ → das Tagesbudget (3 $) ist für alle erschöpft („Lumo macht für heute Pause") | Tagesbudget, 10 Analysen/h je Sitzung, 40/h je IP | **stört, vor Beta klären** |
| P2 | Gleiches mit wechselnden Cookies | die Sitzungsgrenze (10/h) lässt sich umgehen (siehe Testbefund Teil 1), die IP-Grenze 40/h bleibt | IP-Limit, Tagesbudget | stört |
| P3 | Tester mit großem Skript, Aufruf läuft ins 55-s-Timeout und wird wiederholt | jeder Versuch kann **bezahlt** sein (Eingabe war schon verarbeitet), Nutzer sieht „zu langsam" | 10/h | stört (Dauer bei 500K+ Token **nicht gemessen**) |
| P4 | Über 600 Seiten (7 MB Text-PDF) | API lehnt ab; vermutlich 400/413 → „zu umfangreich" | Klassifizierung, aber echte Fehlermeldung ungeprüft | später |
| P5 | Datei ist kein PDF / verschlüsselt | API-400, allgemeine Meldung, vermutlich ohne Kosten | keine Magic-Byte-Prüfung | später |
| P6 | Zusammen > 7 MB, per Hand gebaut | pauschales 413 des Body-Limits | Body-Limit | später |
| P7 | Nutzer „Nur lokal" (kein Cookie) | Block-Zähler greift nicht (bekanntes Problem 9) | IP-Limit | wie bisher |

## 7. Vorschläge (nichts umgesetzt)

**Grundsatz:** Seiten sind die richtige Einheit. Bytes (7 MB) bleiben als zweites Netz.

| Stufe | Maßnahme | Aufwand | Risiko | Kommentar |
|---|---|---|---|---|
| **A (vor Beta, klein)** | Server schätzt die Seitenzahl aus den PDF-Bytes (Zählen von `/Type /Page`, ohne neue Abhängigkeit) und lehnt über **50 Seiten** mit 400 ab (`refundAnalyzeAttempt`, vor dem KI-Aufruf). Wenn die Zahl nicht lesbar ist (komprimierte Objektströme), wird nicht abgelehnt. | ca. 0,5 Tag inkl. Tests | falsche Zählung in manchen PDFs → in 3–5 echten Skripten **vorher messen** | 50 Seiten ≙ 0,35–0,81 $ (12–27 % des Tagesbudgets). Zum Vergleich 100 Seiten: 0,57–1,49 $ (19–50 %); 100 bleibt die technische Obergrenze, die auch bei einem 200K-Modell zulässig ist |
| **A2** | Schätzfunktion des Budgets anheben: pro Datei mindestens 150.000 Token reservieren, wenn die Seitenzahl unbekannt ist | 1–2 Std. | Budget sperrt früher (gewollt) | schließt die Lücke aus Abschnitt 5 |
| B | Dieselbe Seitenzahl-Näherung **im Browser** beim Auswählen: sofortiger ruhiger Hinweis, bevor der Nutzer wartet | 0,5–1 Tag | gleiche Genauigkeit wie A | bessere Erfahrung, nicht nötig vor Beta |
| C | Echte Seitenzahl mit PDF-Bibliothek (neue Abhängigkeit, braucht deine Freigabe) | 1–2 Tage | Abhängigkeit, Größe | nur wenn A zu ungenau ist |
| D | Anthropic-Token-Zählung vor dem Aufruf | 1 Tag | zusätzlicher Aufruf pro Analyse; Kosten und Limits der Zähl-Schnittstelle **hier nicht geprüft** | nur nach Rücksprache (CLAUDE.md: keine zusätzlichen KI-Aufrufe ohne dein Wissen) |
| E | Nur Bytes senken (z. B. 3 MB) | 5 Min. | trifft Scans (große Dateien, wenige Seiten) hart, lässt Text-PDFs mit vielen Seiten durch | **nicht empfohlen** |

**Empfehlung:** vor der Beta A + A2 (zusammen ca. 1 Tag), danach B. **Vor dem Store:** Seitenlimit als sichtbare Zahl im Upload („bis ca. 50 Seiten") und Tests mit echten Skripten.

### Ruhige Texte (Vorschläge, du, ohne Rot, ohne Druck)

| Wo | Text |
|---|---|
| Server/Client, über Limit | „Das ist ziemlich viel auf einmal. Lumo schafft am besten bis zu 50 Seiten. Teile das PDF in Abschnitte, zum Beispiel ein Kapitel pro Datei, oder füge den Teil als Text ein, den du gerade lernen willst." |
| Client, Vorwarnung ab 30 Seiten (nur Hinweis, kein Stopp) | „Das sind schon viele Seiten. Mit einem Kapitel startest du schneller. Du kannst auch so weitermachen." |
| Nicht lesbar / verschlüsselt | „Dieses PDF kann ich nicht öffnen. Wenn es mit Passwort geschützt ist, speichere es ohne Passwort neu oder füge den Text direkt ein." |
| Bestehend (Tagesbudget, 503) | „Lumo macht für heute Pause. Morgen geht es weiter." (unverändert) |

## 8. Offene Punkte / bitte prüfen

| Punkt | Wer |
|---|---|
| Wie lange dauert eine Analyse mit 50 / 100 / 200 echten Seiten? Läuft das in die 55 s? | Messung mit 1–2 echten PDFs (je ein Aufruf, geschätzt 0,2–1 $), nur mit deiner Freigabe |
| Wie viele Seiten haben die PDFs deiner Tester typischerweise? | du / Tester-Feedback |
| Echte Fehlermeldung von Anthropic bei > 600 Seiten oder zu langem Prompt | ein Aufruf mit Testdatei, mit Freigabe |
| Ob Zählen von `/Type /Page` bei den Exportprogrammen deiner Zielgruppe (Word, Preview, Scanner-Apps, Google Docs) funktioniert | Messung mit je einem Beispiel pro Programm |

## 9. Quellen

- https://platform.claude.com/docs/en/build-with-claude/pdf-support (gelesen 2026-12-06)
- https://platform.claude.com/docs/en/about-claude/models/overview (gelesen 2026-12-06)
- Code: `server/index.js` (`/api/analyze`), `server/materialUtils.js`, `server/aiBudget.js`, `server/aiErrors.js`, `server/rateLimits.js`, `src/screens/onboarding/OnboardingScreen1.jsx`
- Rechenskript: nutzt `estimateInputTokens` und `costUsd` aus `server/aiBudget.js` (ohne Netzwerk); die Zahlen in 4 und 5 lassen sich damit nachrechnen.
