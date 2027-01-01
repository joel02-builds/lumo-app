# PDF-Grenzen: Methode, Grenzen, Verhalten

Stand: 2026-12-09 · Code: `server/pdfPages.js` (verbindlich), `src/utils/pdfPages.js` (Vorprüfung im Browser), Tests `tests/pdf-limits.test.js`. Grundlage: `docs/PDF-LIMITS-ANALYSE.md` (dort stehen die Kostenrechnung und die Anthropic-Regeln).

## Was gilt

| Regel | Wert | Wo |
|---|---|---|
| Seiten je PDF | höchstens **50** (`MAX_PDF_PAGES`) | Server (400), Browser (Hinweis vor dem Hochladen) |
| Größe | seit 1.1.2027 **20 MB** gesamt (vorher 7 MB), 5 Dateien (`MAX_TOTAL_FILE_SIZE` in `src/utils/material.js`, Messung: `docs/MESSUNG-2027-01-01.md`) | Server, Browser |
| Dateikopf | muss mit `%PDF-` beginnen (Vorspann bis 1024 Bytes erlaubt) | Server, Browser |
| Verschlüsselt (`/Encrypt`) | abgelehnt | Server, Browser |
| Seitenzahl nicht ermittelbar | **nicht** abgelehnt; Budget reserviert pauschal 150.000 Token (≈ 33 Seiten, 0,45 $) | Server |
| Budget-Reservierung | Seiten × 4.568 Token (3.000 Text + 1.568 Bild, Obergrenze der Anthropic-Angaben); vorher nur Bytes ÷ 50 | `server/aiBudget.js` (`knownFileTokens`) |

Beide Abweisungen passieren **vor** jedem KI-Aufruf, kosten nichts und zählen nicht aufs Analyse-Limit (`refundAnalyzeAttempt`).

## Texte (ruhig, „du“, ohne Rot)

| Fall | Text |
|---|---|
| mehr als 50 Seiten | „Dieses PDF hat mehr als 50 Seiten. Wähle einen Abschnitt oder teile die Datei auf.“ |
| kein PDF / verschlüsselt | „Dieses PDF kann ich nicht öffnen. Wenn es mit einem Passwort geschützt ist, speichere es ohne Passwort neu oder füge den Text direkt ein.“ |

Server und Browser nutzen dieselben Sätze; der Test PL-09 prüft, dass sie gleich bleiben.

## Methode der Seitenzählung (ohne neue Abhängigkeit)

1. Jede Seite ist ein Objekt `/Type /Page` (nicht `/Pages`, das ist der Seitenbaum). Gezählt werden die **verschiedenen Objektnummern** (`12 0 obj`), damit mehrfach gespeicherte Seiten (inkrementelle Speicherung) nur einmal zählen.
2. PDFs ab Version 1.5 packen viele Objekte in komprimierte **Objektströme** (`/Type /ObjStm`, FlateDecode). Der Server entpackt sie mit dem in Node eingebauten `zlib` (je Strom höchstens 16 MB, insgesamt 48 MB, gegen Zip-Bomben) und liest die Objektnummern aus der Kopftabelle des Stroms.
3. Der Browser zählt nur Seiten im Klartext. Er kann zu **wenig** zählen, nie zu viel; er lehnt also nur ab, wenn das PDF sicher über der Grenze liegt. Alles andere entscheidet der Server.

## Grenzen der Methode (ehrlich)

- Es ist eine **Zählung, kein PDF-Parser**. Kaputte oder absichtlich gebaute Dateien können eine falsche Zahl liefern (zu wenig: das Tagesbudget und die 20-MB-Grenze fangen es; zu viel: ein gültiges PDF wird abgelehnt – dann hilft Teilen oder Text einfügen).
- Nicht entpackbare Objektströme (beschädigt, anderer Filter wie LZW oder Predictor) ergeben „Seitenzahl unbekannt“. Dann greift nur die Byte-Grenze plus die vorsichtige Reservierung.
- **Verschlüsselte PDFs werden auch dann abgelehnt, wenn sie sich ohne Passwort öffnen lassen** (nur Besitzer-Passwort, z. B. Kopierschutz). Anthropic verlangt „Standard PDF (no passwords/encryption)“ (platform.claude.com/docs/en/build-with-claude/pdf-support, gelesen 2026-12-09). Wer so ein PDF hat, kann es „als PDF drucken“ und ohne Schutz speichern.
- Gescannte PDFs ohne Textebene zählen wie andere (jede Seite ein Bild, bis 1.568 Token).
- **Nicht gemessen:** Wie genau die Zählung bei den Exportprogrammen der Zielgruppe ist (Word, Preview, Scanner-Apps, Google Docs) und wie lange eine echte 50-Seiten-Analyse dauert. Getestet ist die Zählung nur an selbst gebauten PDFs (Klartext, Objektstrom, inkrementell, verschlüsselt, beschädigt). Fünf echte Dateien der Tester sollten vor der Beta durchgelaufen sein (`node -e` mit `inspectPdf` genügt, ohne KI-Aufruf).
- Die 50 Seiten gelten seit dem 29.12.2026 auch für alle PDFs zusammen, im Browser und auf dem Server. Ein PDF mit unbekannter Seitenzahl kann nicht mitzählen, dafür werden 150.000 Token reserviert.
- Wenn `MODEL` auf ein Modell mit Kontext unter 1 Mio. Token wechselt, gilt bei Anthropic eine Grenze von 100 Seiten je Anfrage; 50 bleibt darunter.
