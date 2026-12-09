# F009 Stufe 2 – Abgleich mit dem Server: Analyse und Entwurf

**Nachtrag 2026-12-09 (Entwurfs-PR „Variante A“):** Szenarien 5 und 9 sind im Branch `fix/f009-variante-a` behoben (gemeinsamer Maßstab `countProgress` in Reducer und `mergeStates`; Karten werden je Karte gemischt, `src/utils/stateMerge.js`). Szenario 6 (verschiedene Blöcke bei gleichem Fortschritt), 8, 10, 12 bleiben offen (voller Merge C). Beleg: `tests/merge-property.test.js`, F2-03/F2-05 in `tests/char-f009-stufe2.test.js`.

Stand: 2026-12-06 · Nur Analyse und Entwurf. **Kein Produktionscode geändert.** Beleg-Tests: `tests/char-f009-stufe2.test.js` (Zwei-Clients-Szenarien gegen den echten Server-Speicher, echten Reducer und echtes `mergeStates`).

Sicherheit der Aussagen: **belegt** = Code gelesen und Test läuft grün · **wahrscheinlich** = aus Code und Dokumentation abgeleitet, nicht live geprüft · **offen** = nicht geprüft.

## 1. Kurzfassung

| | |
|---|---|
| Wie heute? | Der Server speichert einen Stand pro Browser-Cookie und überschreibt ihn bei jedem Speichern (**letzter Schreiber gewinnt**, keine Prüfung). Beim Start entscheidet der Client mit `mergeStates` (Fortschritts-Zahl), übernimmt den Stand aber nur, wenn der andere Stand **mehr Blöcke** hat. Beide Kriterien passen nicht zusammen. (belegt) |
| Wichtigste Erkenntnis | Es gibt **keine Geräteverknüpfung**. Die Identität ist ein Cookie pro Browser. Zwei Geräte sind zwei verschiedene Server-Nutzer und sehen sich nie. Ein „zweites Gerät" im Sinne von Stufe 2 existiert heute nicht; Gerätewechsel geht nur per Backup-Datei. (belegt: `server/index.js` Session-Middleware, `tests/session-security.test.js` Nr. 13) |
| Wo ist es real? | Nur bei **gleichem Cookie, aber auseinandergelaufenem lokalem Stand**: wiederhergestellter Speicher, veralteter Tab, Import. Zwei Tabs im selben Browser deckt Stufe 1 (`tabSync.js`) schon ab. |
| Datenverlust belegt | Ja, in drei Szenarien (Abschnitt 4: Nr. 5, 6, 10). Alle brauchen aber einen Stand, der sich vom Server unterscheidet; im Beta-Alltag mit einem Browser pro Person selten. |
| Empfehlung | **Nicht als volle Stufe 2 vor der Beta.** Vor der Beta nur die zwei kleinen Dinge aus Abschnitt 7 (Backup-Format-Lücke, ehrliche Texte). **Vor dem Store: „Stufe 2-light"** (ca. 2–3 Personentage). **Der volle Merge erst zusammen mit Konten/Geräteverknüpfung** (ca. 8–12 Personentage). |

## 2. Wie es heute funktioniert (belegt)

**Speichern (Client → Server).** `App.jsx` baut bei jeder Änderung einen Snapshot (`buildSnapshot`, 17 Felder, **ohne** `streak`, ohne `materialText`) und schreibt ihn sofort in `localStorage`, nach 300 ms in IndexedDB und – nur mit Einwilligung (`lumo_cookie_consent === 'accepted'`) – nach 2 s per `POST /api/state`.

**Speichern (Server).** `POST /api/state` prüft Größe (1 MB), Tiefe (10) und gefährliche Schlüssel, entfernt `blocksAnalyzedTotal` und ruft `saveUserState`: ein `INSERT … ON CONFLICT DO UPDATE`. Es gibt **keine Versionsnummer, keinen Zeitstempel-Vergleich und keinen Fortschritts-Vergleich**. Wer zuletzt ankommt, gewinnt (`char-db-state` CD-02).

**Start (Server → Client).** `App.jsx initStorage`:
1. Lokal laden (localStorage sofort, IndexedDB danach) → `HYDRATE_FROM_STORAGE`.
2. Nur mit Einwilligung: `GET /api/state`; der Zähler `blocksAnalyzedTotal` kommt vom Server.
3. `mergeStates(lokal, server)` wählt den Stand mit der höheren **Fortschritts-Zahl** (`progress.js`: erledigte Blöcke ×10, „sicher" ×5, Projekt-Blöcke ×10, Analysen ×3, Sitzungen ×2, Karten-Wiederholungen ×1). Gleichstand: lokal. Gewinnt der Server, ersetzt sein Stand **alles**, es wird nichts feldweise gemischt.
4. Ist das Ergebnis anders als der lokale Stand, folgt `HYDRATE_FROM_STORAGE` – und **der Reducer übernimmt außerhalb des Onboardings nur, wenn der Payload mehr Blöcke hat als der aktuelle Stand**.

**Tab-Abgleich (Stufe 1, gelöst für gemeinsamen Browser-Speicher).** `tabSync.js`: Revisions-Schlüssel in localStorage; ein veralteter Tab schreibt nicht blind, vergleicht per `countProgress` und übernimmt je Karte die mit mehr Wiederholungen. Der Server kommt dabei nicht vor.

**Löschen.** `DELETE /api/state` löscht den Stand und widerruft die Sitzung; der Client entfernt dabei nur die Einwilligung, lokale Daten bleiben. Ein späteres „Ja" legt eine **neue** anonyme Sitzung mit Zähler 0 an.

## 3. Wer ist ein „zweiter Client"? (Identität)

| Konstellation | Gleicher Server-Nutzer? | Gleicher lokaler Speicher? | Was gilt heute |
|---|---|---|---|
| Zwei Tabs, ein Browser | ja | ja | Stufe 1 deckt es ab (`tests/multitab-sync.test.js`) – belegt |
| Browser-Tab + installierte App, gleiches Profil (Chrome/Edge/Android) | ja | ja (wahrscheinlich) | wie Tabs – wahrscheinlich, nicht live geprüft |
| iOS-Safari + App vom Home-Bildschirm | wahrscheinlich nein | wahrscheinlich nein | getrennt wie zwei Geräte – **offen**, Quellenlage unklar (WebKit-Bugtracker, Suche vom 2026-12-06: Ausnahme für Home-Bildschirm-Apps erwähnt, Umfang nicht bestätigt) |
| Zwei Geräte / zwei Browser | **nein** | nein | kein Abgleich, nur Backup-Datei – belegt |
| Gleicher Browser, lokaler Speicher gelöscht (z. B. Safari-7-Tage-Grenze für per Skript geschriebene Daten; HTTP-Cookies vom Server sind davon nicht betroffen) | ja | nein | Wiederherstellung vom Server funktioniert (`F2-01`) – belegt; der Mechanismus der 7-Tage-Grenze ist wahrscheinlich, Quelle: [WebKit Bug 211775](https://bugs.webkit.org/show_bug.cgi?id=211775) |
| Nach Serverwechsel/Deploy mit flüchtiger Platte | Sitzung unbekannt → neue Sitzung | ja | Clients laden ihren Stand beim nächsten Speichern wieder hoch (`docs/RENDER-PERSISTENCE.md`) – belegt im Code, nicht live geprüft |

## 4. Szenarien (zwei Clients, ein Server-Nutzer)

„Verlust" meint: Lernfortschritt, der vor dem Ereignis an irgendeiner Stelle vorhanden war, ist danach nirgends mehr vorhanden.

| # | Szenario | Heute | Verlust? | Test |
|---|---|---|---|---|
| 1 | Zwei Tabs im selben Browser | Stufe 1 übernimmt den neueren Stand, schreibt nichts blind | nein | `multitab-sync` |
| 2 | Lokaler Speicher leer, Server hat den Stand | wird übernommen | nein | F2-01 |
| 3 | Server hat mehr Blöcke **und** mehr Fortschritt | wird übernommen | nein | F2-02 |
| 4 | Lokal hat mehr Fortschritt | Server wird beim Speichern nachgezogen | nein | F2-06 |
| 5 | **Gleich viele Blöcke, Server hat mehr Fortschritt** (z. B. Block 2 woanders erledigt) | `mergeStates` wählt den Server, der Reducer lehnt ab, das nächste Speichern **überschreibt den Server mit dem älteren Stand** | **ja, auf dem Server** | F2-03 |
| 6 | **Beide haben gleich viel Fortschritt, aber in verschiedenen Blöcken** (A: 1+2, B: 1+3) | lokal gewinnt auf beiden Seiten, letzter Schreiber bestimmt den Server; Block 3 bzw. 2 fehlt auf dem anderen | **ja** | F2-04 |
| 7 | Offline-Änderungen später hochgeladen | wie 5/6, je nach Zahlen | ja | F2-03/04 |
| 8 | Beide ändern gleichzeitig | letzter Schreiber gewinnt (Eintreffen am Server) | ja | CD-02 |
| 9 | **Karten:** A hat Karte x 5×, B hat Karte y 4× wiederholt | der Stand mit der größeren Summe gewinnt als Ganzes, die andere Seite verliert ihre Wiederholungen (y: 4 → 1) | **ja, Lernplan** (Karte erscheint zu früh/zu spät) | F2-05 |
| 10 | Langsamer Server-Start (Render Free schläft), Tab wird früh geschlossen | der beim Start geplante Speicherlauf sendet den lokalen, älteren Stand nach 2 s | ja, bis zum nächsten Öffnen (der Client heilt sich über Szenario 3, falls er wieder Server-Stand sieht) | F2-07 |
| 11 | Backup einer älteren Sitzung importieren | gewollt: „neuester Stand", überschreibt den Server | gewollt | F2-08 |
| 12 | Karte/Projekt löschen | wirkt lokal; ein Merge **ohne Löschmarkierung** würde sie zurückholen | (nur bei neuem Merge) | – |
| 13 | Serverdaten löschen und neu zustimmen | Stand weg; neue Sitzung, **Zähler der Freigrenze startet bei 0** | Freigrenze umgehbar | F2-09 |
| 14 | Serverdaten löschen ohne Netz | Oberfläche meldet trotzdem „Serverdaten gelöscht" | Daten bleiben auf dem Server, Nutzer glaubt das Gegenteil | F2-09 |
| 15 | Einwilligung widerrufen (Onboarding neu starten) | Sync stoppt, der Server-Stand bleibt liegen, bis jemand „Serverdaten löschen" drückt | Datenschutzfrage – rechtlich zu prüfen, keine Rechtsberatung | Quelltext (`RESET_TO_ONBOARDING`) |

## 5. Wo Daten verloren gehen können (nach Wirkung)

| Rang | Stelle | Warum | Betrifft |
|---|---|---|---|
| 1 | `saveUserState` überschreibt ohne Prüfung | keine Versionsnummer, kein „weniger Fortschritt"-Schutz | 5, 6, 8, 10 |
| 2 | Zwei verschiedene Maßstäbe | `mergeStates` zählt Fortschritt, `HYDRATE_FROM_STORAGE` zählt Blöcke | 5 |
| 3 | `mergeStates`: Gewinner ersetzt alles | nichts wird feldweise oder pro Karte gemischt | 6, 9 |
| 4 | Keine stabile Identität von Projekten und Blöcken | Block-ids sind kleine Zahlen je Analyse (1, 2, 3 …); `activeProjectId` ist anfangs `null`. Zwei getrennte Analysen haben beide „Block 1". Ein Merge nach id würde sie vermischen | jeder Merge-Entwurf |
| 5 | Keine Löschmarkierungen | Vereinigung holt gelöschte Karten/Projekte zurück | 12 |
| 6 | Server-Platte flüchtig (Render Free, `DB_PATH=/tmp`) | Server-Stand ist nur eine Sicherung, die bei jedem Deploy leer sein kann | Wiederherstellung (2) |
| 7 | Zwei Backup-Formate, die nicht zueinander passen | Backup aus der Speicher-Warnung (v2) lässt sich in den Einstellungen nicht importieren (`char-export-import` CE-03, PR #88) | Gerätewechsel, Wiederherstellung |

## 6. Entwurf: Merge-Konzept

### 6.1 Grundsätze

1. **Nichts verlieren geht vor Aktualität.** Fortschritt (erledigt, Wiederholungen) darf nur steigen.
2. **Merge im Client, Server bleibt „dumm".** Eine reine Funktion `mergeProjectStates(a, b)` in `src/utils/` (testbar wie `tabSync.js`). Der Server speichert nur und führt eine Versionsnummer.
3. **Ohne gemeinsame Herkunft nicht mischen.** Nur wenn beide Stände aus **derselben Analyse** stammen (gleiche Block-Titel-Folge als Fingerabdruck, später eine echte `projectId`), wird gemischt. Sonst bleibt es bei „einen Stand wählen" wie heute, aber mit ruhiger Rückfrage statt stillem Überschreiben.

### 6.2 Regeln pro Feld

| Feld | Regel |
|---|---|
| `blocks[]` (je id) | `status` nur aufwärts: `not-started` < `in-progress` < `completed`. Bei zwei `completed`: Auswertung (`confidence`, `selfRating`, `goodPoints`, `uncertainPoints`, `completedAt`) vom **späteren** `completedAt`. `cards` (erzeugte Karten): vorhandene behalten, bei zwei verschiedenen den lokalen (spart einen bezahlten KI-Aufruf). |
| `recommendedOrder`, `blocks`-Reihenfolge | vom Stand mit mehr Blöcken |
| `flashcards[]` (je id) | Karte mit mehr `fsrs.reps`; bei Gleichstand späteres `lastReviewed`; **ganzes Kartenobjekt übernehmen, keine Feld-Mischung** (wie `tabSync.resolveSnapshots`). `reps` wächst bei jeder Bewertung → natürlicher, nur steigender Zähler pro Karte. Anzeige-`difficulty` unangetastet. |
| `sessionsTotal` | Maximum |
| `blocksAnalyzedTotal` | Server-Zähler (bleibt so) |
| `projects[]` (je id) | Vereinigung; je Projekt `blocks` wie oben |
| `goalType`, `goalDate`, `sprintMode`, `learningStyle`, `subjectColor` | letzte Änderung gewinnt; dafür ein `_meta.updatedAt` am Stand (einfach, Einstellungen sind unkritisch) |
| `examResult` | der mit späterem `examResultAskedAt` |
| `streak` | höherer `days`-Wert (wie `mergeStreak`); zusätzlich das Feld im Snapshot mitsenden oder serverseitiges Streak-Feld abschaffen (heute löscht jedes Speichern den Server-Streak, `char-db-state` CD-04) |
| Löschungen | `_meta.deleted = { cards: { id: iso }, projects: { id: iso } }`; ein gelöschtes Element wird nur dann zurückgeholt, wenn es **nach** der Löschung weiter bearbeitet wurde |

### 6.3 Server

- Neue Spalte `rev INTEGER NOT NULL DEFAULT 0` in `user_state` (**neue Migration 5**, `SCHEMA_VERSION` 5; alte Migrationen bleiben unberührt).
- `GET /api/state` liefert `rev`. `POST /api/state` nimmt `baseRev`: stimmt er mit der gespeicherten `rev` überein → speichern, `rev + 1`. Sonst **409** mit dem aktuellen Stand; der Client mischt und sendet erneut.
- Ohne `baseRev` (alte, noch gecachte App-Versionen: die PWA wartet auf „Neu laden") bleibt vorerst das heutige Verhalten, aber mit Schutz: **nie einen Stand mit weniger Fortschritt über einen mit mehr schreiben**, wenn `baseRev` fehlt.
- Eine Version zurück aufheben (`state_json_prev`), damit ein fehlerhafter Merge rückgängig zu machen ist.

### 6.4 Client

- Speichern erst **nach** der ersten Abstimmung beim Start (heute läuft der Mount-Speicherlauf schon vor der Server-Antwort, Szenario 10).
- Übernehmen mit demselben Maßstab wie beim Vergleichen (`countProgress` statt Blockanzahl) oder – mit Merge – immer das Merge-Ergebnis.
- Vor dem ersten Merge eine Sicherungskopie des lokalen Stands (`lumo_pre_merge`, eine Version).
- Texte ruhig, ohne Schuld: z. B. „Ich habe zwei Lernstände gefunden und beide zusammengeführt." Keine Wahl nötig, solange gemischt werden kann.

### 6.5 Monotonie-Prüfung (Tests, die der Merge bestehen muss)

Für zufällige Stände A, B, C: `merge(A,B) == merge(B,A)` (kommutativ), `merge(A,A) == A` (idempotent), `merge(merge(A,B),C) == merge(A,merge(B,C))` (assoziativ), jede Karte hat danach `reps ≥ max(repsA, repsB)`, kein erledigter Block wird offen. Die drei SOLL-Tests in `tests/char-f009-stufe2.test.js` (heute übersprungen, mit `LUMO_RUN_KNOWN_GAPS=1` rot) sind der Anfang.

## 7. Aufwand, Risiko, Migration, Rückfall, Empfehlung

| Baustein | Aufwand (Schätzung) | Risiko | Nutzen |
|---|---|---|---|
| **A. Klein, sofort:** Backup-Format-Lücke schließen (Import erkennt beide Formate) und ehrliche Meldung bei „Serverdaten löschen" ohne Netz | 0,5–1 Tag | gering | schließt die zwei Befunde, die Nutzer heute treffen können |
| **B. Stufe 2-light:** Speichern erst nach der ersten Abstimmung; Übernahme nach `countProgress`; Karten je Karte mischen (`resolveSnapshots` wiederverwenden); Server lehnt „weniger Fortschritt" bei fehlender `baseRev` ab | 2–3 Tage inkl. Tests | mittel (Start-Ablauf in `App.jsx`) | schließt 5, 9, 10; kein Schema-Wechsel |
| **C. Voller Merge:** Regeln aus 6.2, Herkunfts-Fingerabdruck, Löschmarkierungen, `rev`/409, Migration 5, Rückfall, Monotonie-Tests | 8–12 Tage | hoch (Datenform, alte App-Versionen, Datenschutz-Text) | schließt 6, 8, 12; nötig, sobald es mehr als einen Browser pro Person gibt |
| **D. Geräteverknüpfung/Konten** (Voraussetzung dafür, dass C überhaupt gebraucht wird) | eigenes Projekt | hoch (Datenschutz, Login, Support) | erst damit gibt es echte Mehrgeräte-Nutzung |

**Migration.** Bestehende Stände haben weder `_meta` noch Löschmarkierungen: beim Lesen mit Standardwerten auffüllen, nie umschreiben, ohne dass sich etwas ändert. `user_state.rev` startet bei 0. Tolerant gegenüber alten Formen (numerisches `difficulty`, SM-2-Karten ohne `fsrs`): die Charakterisierungstests aus PR #88 decken sie ab.

**Rückfall.** (1) Schalter `SYNC_MERGE=0` (Umgebungsvariable und Client-Konstante) stellt das heutige Verhalten wieder her. (2) Server hält eine Version zurück. (3) Client hält `lumo_pre_merge`. (4) Backup-Datei bleibt der Notausgang.

**Empfehlung.**

| Zeitpunkt | Was |
|---|---|
| **Vor der Beta** | Nur **A** (0,5–1 Tag). Die Gerätewechsel-Frage bleibt ehrlich beantwortet: „Zum Umziehen: Backup exportieren und importieren." Volle Stufe 2 bringt in der Beta kaum etwas, weil es keine Mehrgeräte-Identität gibt. |
| **Vor dem Store** | **B**, wenn ein Store-Auftritt Nutzer mit Telefon *und* Tablet erwarten lässt; sonst reicht A. |
| **Später (mit Konten)** | **C** zusammen mit **D**. Ohne D baut man den Merge für einen Fall, der nicht vorkommt. |

## 8. Offene Entscheidungen

1. Soll es überhaupt Mehrgeräte-Nutzung ohne Konto geben (z. B. Verknüpfung per Code)? Das wäre ein Datenschutz-Thema (rechtlich zu prüfen, keine Rechtsberatung).
2. Soll „Daten auf dem Server behalten" nach Widerruf der Einwilligung automatisch gelöscht werden (Szenario 15)? Rechtlich zu prüfen.
3. Soll die Freigrenze (Szenario 13) an etwas Stabileres als die anonyme Sitzung gebunden werden? (Hängt mit Bekanntem Fehler 9 zusammen.)
