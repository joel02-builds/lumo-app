# Stand des Datensicherheits-Sprints

Auftrag: Prompt 48 vom 2026-12-23 (Phasen 0 bis 6), Prompt 49 vom 2026-12-24 (Phasen 7 und 8), Prompt 50 vom 2026-12-27 (Phase 9), Prompt 51 vom 2026-12-27 (Phasen 10 und 11), danach Phase 12 (Merge der Karten-PRs) und Phase 13 (vollständige Kurzfassung, 28.12.2026). **Aktueller Stand und nächster Schritt: Abschnitt „Phase 18“.** Plan: `docs/PLAN-DATENSICHERHEIT.md`. Eine neue Sitzung macht beim Punkt „Nächster Schritt“ weiter.

| Freigabe des Eigentümers (Prompt 49) | |
|---|---|
| Mergen | #134 bis #139 der Reihe nach, zuletzt der Korrektur-PR (Phase 7). Nur mit Merge-Commit und grüner CI auf dem letzten Commit, Branches nicht löschen, kein `--admin`, kein Force-Push. Bedingung: kein offener Fund mit Datenverlust, Aussperren oder doppelten Bewertungen; F6 ist bekannt und bleibt |
| Nicht mergen | der Entwurf zu Phase 8 (Inhalte der Lernkarten); später freigegeben, siehe Phase 12 |
| Echte KI | nur für die Messung in Phase 8, höchstens 0,55 $ |
| Nie | Deploy, Änderungen an Render, Aufrufe gegen die Live-Seite |

| Phase | Branch | Basis | Stand |
|---|---|---|---|
| 0 Plan | `test/zufallstester` | `main` | gemergt am 27.12.2026 (#134) |
| 1 Zufallstester | `test/zufallstester` | `main` | gemergt am 27.12.2026 (#134) |
| 2 Bewertungen sofort sichern | `fix/bewertungen-sofort-sichern` | PR 1 | gemergt am 27.12.2026 (#135) |
| 3 Löschen gilt | `fix/loeschen-gilt` | PR 2 | gemergt am 27.12.2026 (#136) |
| 4 Nur ein aktiver Tab | `fix/ein-aktiver-tab` | PR 3 | gemergt am 27.12.2026 (#137) |
| 5 Alles hängt am Fach | `fix/alles-am-fach` | PR 4 | gemergt am 27.12.2026 (#138) |
| 6 Gegenprüfung | `fix/gegenpruefung` | PR 5 | gemergt am 27.12.2026 (#139) |
| 7 Zweite Gegenprüfung, dazu Vorlesen und „Serverdaten löschen“ | `fix/gegenpruefung-2` | PR 6 | gemergt am 27.12.2026 (#140) |
| 8 Inhalte der Lernkarten | `fix/lernkarten-inhalte` | `main` (`76bab4a`) | **mit #143 nach `main`** (Phase 12). Gebaut und gemessen, Kriterium I2 verfehlt (`docs/MESSUNG-2026-12-27.md`) |
| 9 Quelle der Lernkarten (Prompt 50) | `fix/lernkarten-quelle` | PR 8 (#141) | **mit #143 nach `main`** (Phase 12). #142: Teil 1 geklärt, unlesbare Antwort behoben. Teile 2 bis 4 nicht gebaut: Die Vermutung stützt sich nicht. Der Eigentümer hat danach Schritt A freigegeben (Phase 10), Schritt B zurückgestellt |
| 10 Fragen nach dem Text (Schritt A) | `fix/lernkarten-fragearten` | PR 9 (#142) | **#143 nach `main`** (Phase 12). Gebaut und gemessen: M4 und M5 erfüllt, M1, M2, M3 und M6 verfehlt (`docs/MESSUNG-2026-12-27-2.md`). Der Eigentümer liest die Karten selbst |
| 11 Kleine Funde aus dem Live-Test | `fix/live-funde` | `main` (`76bab4a`) | **gemergt (#144, `72cbb0f`)**, nicht deployt |

**Stand 27.12.2026: #134 bis #140 sind in `main` (`76bab4a`), dieser Auftrag hat nichts deployt. Phase 8 stand damals als Entwurf, seither siehe Phase 12.** Der Auftrag ist damit abgearbeitet. Was jetzt der Eigentümer entscheidet:

| Punkt | Worum es geht |
|---|---|
| Deploy | `main` als Ganzes, nicht einzelne Commits dazwischen (siehe „Mergen“). Alle sieben Merge-Commits tragen `[skip render]`. Auto-Deploy ist laut Eigentümer aus (28.12.2026), von hier aus nicht nachgesehen |
| Phase 8 | Die Karten fügen noch zu viel hinzu, was nicht im Material steht: 29 Stellen auf 31 Karten, erlaubt waren 3. Vor allem Geschichte: „Warum“-Fragen zu einem Text, der nur Daten aufzählt. Neue Messung nur mit neuer Freigabe |

| Geprüft auf `main` (`76bab4a`) | |
|---|---|
| Inhalt | gleich dem letzten Commit von #140 (`70237a5`), Unterschied 0 Zeichen |
| `npm test`, `npm run build` | 1754 von 1754, Build läuft durch |
| CI | grün auf allen sieben Merge-Commits |

Benutzte Startwerte (nicht mehr neu): 1 bis 33000, 100001 bis 115000, 200001 bis 225000, 400001 bis 418000, 500001 bis 660000, 700001 bis 936000, 937001 bis 939000, 1000001 bis 1012000, 1100001 bis 1108000, 1200001 bis 1205000, 1300001 bis 1474000, 1510001 bis 1640000, 2000001 bis 2002000, 2130001 bis 2131200, 2200001 bis 2202000, 2300001 bis 2305000, 2510001 bis 2780500, 3000001 bis 3000700, 3200001 bis 3202000, 3300001 bis 3422000, 4000001 bis 4231000, 5000001 bis 5125500.

**Mergen (erledigt):** Reihenfolge war #134, #135, #136, #137, #138, #139, #140. Jeder baut auf dem vorigen auf, deshalb vor jedem Merge die Basis auf `main` umstellen (`gh pr edit <Nr> --base main`), „bereit“ setzen und prüfen, dass die CI auf dem letzten Commit grün ist (umstellen startet keinen neuen Lauf). `[skip render]` an den Anfang der ersten Zeile jedes Merge-Commits: Auto-Deploy ist laut Eigentümer aus (28.12.2026); der Zusatz bleibt zur Sicherheit.

**In einem Zug mergen und erst danach deployen.** PR 3 und PR 4 bringen Fehler mit, die erst PR 6 und PR 7 beheben (F2, F4, F5, F14, F20), und machen einen alten schlimmer: F1 ist mit PR 4 leichter auszulösen und mit PR 3 kann es danach auch vom Server verschwinden (Fächer ohne erledigten Block, wenn der Server beim nächsten Öffnen nicht erreichbar ist und dann ein neues Fach entsteht).

## Phase 18: Große PDFs, Fachname, Farbpunkt, ehrlicher Hinweis (1.1.2027)

Auftrag: vier Funde aus dem ersten Test auf einem echten Android-Handy. #150 (Phase 17) ist in `main` (`478ae6d`), nicht deployt. Branch `feat/grosse-pdfs-und-fachname`, Entwurf-PR gegen `main`, **nicht mergen** (Entscheidung des Eigentümers). Keine echten KI-Aufrufe; Prompts und Datenbank unverändert, gespeicherte Kategorien und Karten auch. Neu und freiwillig ist nur das Feld `renamedAt`.

| Punkt | Stand |
|---|---|
| 1 Größere PDFs | gebaut: 20 MB zusammen statt 7. Gemessen mit 512 MB: höchstens 370 MB, auch nach 12 Runden mit je 12 Nutzern (`docs/MESSUNG-2027-01-01.md`). Vorher stürzte der Server schon bei 15 MB ab. Uploads zusammen sind auf drei volle Anfragen begrenzt, sonst ruhige Absage, die nicht zählt. Die Warteseite zeigt „Ich lade 3,0 MB hoch …“, Zeitlimit je nach Größe bis 290 s |
| 2 Fachname | gebaut: überall der Name des Nutzers statt der geratenen Kategorie, Karteikarten nach Fach gruppiert, umbenennen auf der Ergebnisseite und in der Übersicht |
| 3 Farbpunkt | gebaut: ein Punkt, ein gemeinsamer Baustein. Dabei behoben: Die auf der Ergebnisseite gewählte Farbe ging beim Weitergehen verloren (vorher schon so) |
| 4 Hinweis | gebaut: einmal auf der Ergebnisseite, einmal unter der Bewertung am Blockende |
| Alte Daten | Zeigt die Nummer des offenen Fachs auf ein anderes Fach, kam es nach dem Löschen ohne Netz vom Server zurück (vorher schon so, vom Zufallstester gefunden). Behoben: Es bekommt jetzt in jedem Speicher dieselbe berechnete Nummer |
| Tests | `tests/big-pdf.test.js`, `tests/subject-name.test.js`; 21 Änderungen einzeln zurückgebaut, jede wird gefunden |
| Browser, KI nachgestellt, 375 × 667 | 19,9 MB geht durch, 20,1 MB wird mit Größe und Rat abgelehnt, 11 + 9,5 MB zusammen auch; 3 MB über langsames Netz; kein Platz beim Hochladen; Name mit 130 und 300 Zeichen; zwei Fächer derselben Kategorie; Farbwahl; Dämmerungsmodus. Gefunden und behoben: Enter öffnete das Namensfeld gleich wieder |
| Zufallstester, langer Lauf | 24.500 Abläufe mit dem endgültigen Code, 0 Verstöße (Startwerte 20.001–24.000, 1.020.001–1.022.000, 2.020.001–2.022.000, 3.020.001–3.022.000, 4.020.001–4.022.000, 5.020.001–5.021.500, 6.020.001–6.021.500, 7.020.001–7.021.500, 8.020.001–8.021.500, 9.020.001–9.022.500, 9.030.001–9.034.000). Eine Erwartung des Testers war falsch und ist berichtigt: Nach einem leeren Namen bleibt, was dort stand (9.020.272) |

Bekannt und nicht geändert:

| Punkt | Was das heißt |
|---|---|
| Cloudflare | wartet höchstens 125 s auf eine Antwort. Ob das während des Hochladens zählt, sagt die Doku nicht. Im schlechten Fall bricht ein sehr langsamer Upload früher ab, ruhig und mit gefülltem Formular |
| Drei große Uploads | belegen alle großen Plätze, auch wenn sie langsam sind. Andere große bekommen so lange die ruhige Absage, Text nicht |
| Geänderte Blocktitel | gehen verloren, wenn man auf der Ergebnisseite „Jetzt starten“ tippt statt „Alle Blöcke ansehen“ (vorher schon so) |
| Farbe „Medizin“ | ist ohne eigene Wahl auf der Ergebnisseite und bei den Karten rot, in der Übersicht gold (vorher schon so, gespeicherte Fächer sollten ihre Farbe behalten). Entscheidung des Eigentümers |
| Datenschutztext | unverändert: PDFs liegen weiter nur kurz im Arbeitsspeicher |

## Phase 17: Analyse als Auftrag (29.12.2026)

Auftrag: Die Analyse bricht bei langem Material und bei Verbindungsabbrüchen nicht mehr ab. #148 (`9acac69`) und #149 (`ff9f4ac`) sind in `main`, nicht deployt. Branch `feat/analyse-als-auftrag`, Entwurf-PR gegen `main`, **nicht mergen** (Entscheidung des Eigentümers). Keine echten KI-Aufrufe; Prompts, Datenbank und gespeicherte Daten unverändert.

| Punkt | Stand |
|---|---|
| 1 Auftrag statt offener Leitung | gebaut: Der Server antwortet sofort, die App fragt alle 3 s nach (`server/analyzeJobs.js`, `src/utils/analysisJob.js`). Zeitlimit für den KI-Aufruf 240 s statt 90 s. Nur im Arbeitsspeicher, höchstens 15 Minuten ab dem Start und 100 Aufträge. Ein KI-Aufruf pro Tipp, auch wenn die erste Antwort verloren geht: Die Nummer würfelt die App, dieselbe startet nie zweimal. Höchstens 3 zugleich, 6 warten bis zu 8 Minuten |
| 2 Abholen | gebaut: nach Sperren, Netzausfall, Neuladen, Absturz und geschlossenem Tab. Merker `lumo_analysis` = nur die Nummer |
| 3 Wartetexte | gebaut: „Fast fertig“ ist weg. Langes Material: „ein bis drei Minuten“, „Handy weglegen“ |
| 4 Hinweis im Formular | gebaut: über 1.200 Wörter oder über 10 PDF-Seiten zusammen, keine Sperre |
| Alte App-Version | bekommt einen ruhigen Hinweis zum Neuladen, kein KI-Aufruf |
| Datenschutztext | neuer Abschnitt 2c, **rechtlich zu prüfen** (`docs/ENTWURF-datenschutz-F006-F007.md`, Frage 27) |
| Tests | `tests/analyze-jobs.test.js`, `tests/analysis-resume.test.js`; 16 Änderungen einzeln zurückgebaut, jede wird gefunden. Der Zufallstester stört die laufende Analyse (Reihe ab 8.000.001, Regel `analyse`, vier eingebaute Fehler) und fand dabei mehrere Fehler im neuen Code, alle behoben |
| Browser, KI nachgestellt, 375 × 667, Endstand | 5 s, 90 s, 200 s; 40 s ohne Netz, Neuladen, „Zurück“, zwei getrennte Browser zugleich, echter Neustart des Servers (mit und ohne Neuladen), 30 s eingefrorene Seite (wie gesperrt). Je Fall ein KI-Aufruf, keine Fehler in der Konsole, keine Nummer im Server-Log |
| Alte App mit Service Worker | im Browser geprüft: Einfaches Neuladen zeigt wieder die alte Seite, erst „Neu laden“ in der Leiste holt die neue. Darum nennt die Meldung die Leiste |
| Zufallstester, langer Lauf | 20.500 Abläufe, 0 Verstöße (Startwerte 1–4000, 1.000.001–1.002.000, 2.000.001–2.002.000, 4.000.001–4.002.000, 5.000.001–5.001.500, 6.000.001–6.001.500, 7.010.001–7.011.500, 8.010.001–8.016.000) |

Bekannt und nicht geändert:

| Punkt | Was das heißt |
|---|---|
| Deploy oder Neustart | verwirft laufende Analysen, der KI-Aufruf ist dann bezahlt und verloren. Lumo sagt es |
| Plätze | Drei lange Analysen belegen minutenlang drei der fünf KI-Plätze für alle |
| „Zurück“ ohne Netz | Der KI-Aufruf endet erst, wenn die App den Server wieder erreicht |
| Wortmarke ohne Netz | Die Leiste „Du bist gerade offline“ liegt darüber, das war schon vorher so. „Zurück“ bleibt frei |
| Warteschlange | 8 Minuten warten und 4 Minuten Analyse lassen im schlimmsten Fall rund 3 Minuten zum Abholen |
| Unlesbare Antwort | Der eine zweite Versuch von `askLumo` bleibt: dann zwei bezahlte Aufrufe für einen Tipp |

Schätzung, was langes Material **ganz** kostet (abschnittsweise, mehr als 6 Blöcke; gerechnet aus den Messungen vom 28. und 29.12.2026, nicht gemessen). Annahme: 900 Wörter je Abschnitt und Aufruf, daraus rund 6 Blöcke; 46 Tokens je Sekunde; drei Abschnitte zugleich. Der Preis bei PDFs hängt daran, ob man sie zerlegen kann: Dafür fehlt eine Bibliothek. Ohne sie geht das ganze PDF in jeden Aufruf.

| Material | Blöcke heute → ganz | Aufrufe | Kosten heute | ganz, PDF zerlegt | ganz, volles PDF je Aufruf (mit Zwischenspeicher der KI) | Dauer heute → ganz |
|---|---|---|---|---|---|---|
| Text, 32.000 Zeichen (rund 4.400 Wörter) | 6 → 30 | 5 | 0,09 $ | 0,27 $ | – | 1¼ → 2 min |
| PDF, 15 Seiten, wenig Text (gemessen: 1.900 Wörter) | 6 → 13 | 3 | 0,15 $ | 0,20 $ | 0,37 $ (0,22 $) | 1½ → 1 min |
| PDF, 15 Seiten, dicht (6.000 Wörter) | 6 → 40 | 7 | 0,18 $ | 0,44 $ | 1,12 $ (0,48 $) | 1½ → 2½ min |
| PDF, 50 Seiten Folien (6.400 Wörter) | 6 → 43 | 8 | 0,35 $ | 0,64 $ | 2,64 $ (0,84 $) | 1½ → 2½ min |
| PDF, 50 Seiten, dicht (20.000 Wörter) | 6 → 134 | 23 | 0,44 $ | 1,47 $ | 9,72 $ (2,15 $) | 1½ → 7 min |

| Folge | Was das heißt |
|---|---|
| 60-Block-Grenze | Ein Text mit 32.000 Zeichen braucht die Hälfte auf, ein dichtes 50-Seiten-Skript sprengt sie allein (134). Der Server prüft nur vor dem Start, ob die Grenze schon erreicht ist; er müsste vorher schätzen und sagen, was passt |
| Übersicht | 30 bis 134 Blöcke in einer Liste überfordern. Nötig: Kapitel als Ebene darüber, eine Reihenfolge über alle Abschnitte und fortlaufende Block-Nummern (jeder Abschnitt fängt sonst wieder bei 1 an, daran hängen Karten und Abgleich) |
| Folgekosten | Lernkarten kosten rund 0,03 $ je begonnenem Block, bei 40 Blöcken also 1,30 $ zusätzlich |
| Tagesbudget von 3 $ | reicht für 6 bis 7 dichte 15-Seiten-Skripte am Tag, ohne Karten und Bewertungen |
| Nötiger Umbau | Zerlegen nach Überschriften oder Seiten (bei PDFs eine neue Bibliothek), Auftrag mit Teilen, Fortschritt und neuem Versuch je Teil, faire Verteilung der drei Plätze, Prompt für Abschnitte und doppelte Inhalte, neue Messung, eigene Blockgrenze |

**Nächster Schritt:** Der Eigentümer sieht sich den Entwurf an und entscheidet über den Merge.

## Phase 16: Funde aus der Prüfung vor den Testern (29.12.2026)

#147 ist in `main` (`41e0193`), nicht deployt. Danach hat eine Prüfung aus Sicht eines fremden Studenten 15 Funde ergeben. Behoben werden sie in zwei getrennten Entwurf-PRs gegen `main`, **nicht mergen** (Entscheidung des Eigentümers): PR A mit den Funden 1 bis 5, PR B mit 6, 7, 8, 12, 13 und 15. Reihenfolge: erst A, dann B. Die Funde 9, 10, 11 und 14 kommen mit PR B in die offene Liste. Keine echten KI-Aufrufe.

| PR A, Branch `fix/material-und-budget` | Stand |
|---|---|
| 1 PDFs nur einmal senden | gebaut: PDFs gehen nur als Datei hinaus, nicht zusätzlich als Text. Vorher scheiterten sie ab etwa 2,7 MB am Server-Limit von 10 MB. Das Limit ist unverändert |
| 2 Text erst beim Absenden | gebaut: `src/utils/material.js`. Textfeld und alle noch gelisteten TXT; was nicht in 32.000 Zeichen passt, steht vorher beim Namen da |
| 3 50 Seiten zusammen, Budget | gebaut: Summe auf beiden Seiten geprüft. Ist das Tagesbudget nur reserviert, heißt es „gerade viel los“ (429, neuer Versuch), Tagespause nur, wenn es wirklich ausgegeben ist |
| 4 Nur lesbares Material | gebaut: leere TXT abgelehnt, Windows-Zeichensatz und UTF-16 gelesen. Der Server fragt die KI nicht ohne lesbaren Text oder ein PDF. Ein PDF ohne erkennbaren Text (leere Seiten) geht an die KI. Dort sind Thema und Dateiname nie Material (`ANALYZE_SYSTEM`): Ohne lesbaren Lernstoff kommt eine leere Blockliste, Lumo sagt es ruhig (422), nichts zählt aufs Analyse-Limit (MU-06). Mit echter KI gemessen: leere Seiten 2 von 2 richtig, Scan 2 von 2 ohne erfundenen Stoff, bekannter Text nicht schlechter, 15 Seiten ergeben Blöcke (`docs/MESSUNG-2026-12-29.md`). **Offen:** Die 15 Seiten brauchten 84 von erlaubten 90 Sekunden, dichtere Skripte könnten scheitern |
| 5 Gefülltes Formular | gebaut: „Zurück“ und jeder Fehler führen dorthin, nach Neuladen ein Hinweis. Dateien und Text liegen nie auf dem Gerät |
| Tests | `tests/material-upload.test.js` (39, davon 38 ohne die Änderung rot), `tests/ai-budget.test.js` AB-07 und AB-09 bis AB-11, Zufallstester mit eigener Reihe ab 7.000.001 und fünf eingebauten Fehlern |
| Zufallstester lang | 19.000 Abläufe ohne Verstoß: 1 bis 4000, 1000001 bis 1002000, 2000001 bis 2002000, 4000001 bis 4002000, 5000001 bis 5001500, 6000001 bis 6001500, 7000001 bis 7006000. Zwei frühere Läufe meldeten vier Verstöße. Drei waren Fehler im neuen Testschritt. Der vierte kommt auf dem unveränderten `main` genauso vor: Lädt man neu, bevor ein noch nicht analysiertes Formular gesichert ist, steht auf dem Server bis zur nächsten Sicherung sein alter Name. Es geht kein Fach verloren; der Tester vergleicht Name und Ziel deshalb erst, wenn es Blöcke gibt |
| Browser bei 375 × 667, KI nachgestellt | PDF mit 1, 3 und 6,9 MB, drei PDFs mit 6 MB, zwei TXT und eine davon entfernt, Windows-TXT, Zurück aus Zielwahl und Analyse, KI-Fehler, Tagespause, Neuladen während der Analyse |

**Nächster Schritt:** Der Eigentümer sieht sich beide Entwürfe an und entscheidet über den Merge.

## Phase 15: Schneller anfangen (28.12.2026)

#146 ist in `main` (`2cf12e3`), seit dem 28.12.2026 live und im Nachtest bestätigt. Branch `feat/schneller-anfangen`, Entwurf-PR [#147](https://github.com/joel02-builds/lumo-app/pull/147) gegen `main`, **nicht mergen** (Entscheidung des Eigentümers). Keine echten KI-Aufrufe, Prompts und Server unverändert, gespeicherte Daten unverändert.

| Teil | Stand |
|---|---|
| 1 Karten früher laden | gebaut: ein Aufruf ab dem Tipp auf die Stimmung (`src/hooks/useBlockCards.js`), Verlassen bricht ab, gespeicherte Karten ohne Aufruf und ohne Warteseite |
| 2 Eine Warteseite | gebaut: `WarmupPhase.jsx` ersetzt Atemübung, Bereit-Seite, Aufwärmfrage und Ladeansicht. Von selbst weiter nach 2,5 s, nur wenn niemand etwas berührt hat |
| 3 Überblick als Einleitung | gebaut: `OverviewIntro.jsx`, nur Anzeige. Der Hauptknopf haftet unten: Beim längsten gemessenen Überblick lag er sonst bei 667 px Höhe außerhalb des Bildes |
| 4 Zwei Texte | gebaut: echte Zahl neuer Karteikarten; genau 50 % heißt „die Hälfte geschafft“ |
| 5 Kommentare | unbelegte Studien- und Nutzertest-Angaben in den geänderten Dateien entfernt |
| Tests | `tests/fast-start.test.js`, Zufallstester mit eigener Reihe ab 6.000.001 und zwei eingebauten Fehlern |
| Browser bei 375 × 667, KI nachgestellt | Antwort nach 2 s und nach 80 s, Fehler und neuer Versuch, altes Fach mit Notiz zum Überblick, Neuladen auf der Warteseite, Dämmerung, Cookie-Hinweis mit langem Titel und offener Lücke, eine ganze Runde bis „4 neue Karteikarten angelegt.“ und „die Hälfte geschafft“ |

**Nächster Schritt:** Der Eigentümer sieht sich den Entwurf an und entscheidet über den Merge.

Für die offene Liste: Ein Bild auf der Überblickskarte wird in der Einleitung nicht gezeigt (8 von 55 gemessenen Karten hatten eines). Bei Tagespause und langer Wartezeit (Minuten) gibt es wie bisher kein „Nochmal versuchen“. Wer nach dem Tipp auf die Stimmung gleich wieder geht, hat einen abgebrochenen KI-Aufruf ausgelöst; vorher begann er erst nach der Aufwärmfrage. Nach der Vermutungsfrage ist die Einleitung nicht mehr abrufbar. Auf einem echten iPhone mit offener Tastatur nicht geprüft.

## Phase 16, PR B: Wege und Texte (29.12.2026)

Zweiter Teil der Funde aus der Prüfung vom 29.12.2026 (15 Funde aus Sicht eines fremden Studenten, geprüft auf `41e0193`). Branch `fix/wege-und-texte`, Entwurf-PR gegen `main`, **nicht mergen** (Entscheidung des Eigentümers). Unabhängig von PR A (`fix/material-und-budget`, Funde 1 bis 5), Reihenfolge: erst A, dann B. Keine echten KI-Aufrufe, Prompts und Server unverändert, gespeicherte Daten unverändert.

| Fund | Stand |
|---|---|
| 6 Kachel „Auch fällig“ | gebaut: Sie öffnet genau die Karten, die sie zählt. Vorher begann der Block von vorn, mit neuen KI-Aufrufen |
| 7a Karteikarten nach einem Fehler | gebaut: Der Link steht auch beim ersten Abschluss da, ein Aufruf pro Tipp |
| 7b Offene Punkte | gebaut: „Das war bei dir noch offen“ unter dem Lernzettel, auch beim Kopieren und Herunterladen. Beim Teilen mit anderen nicht, eigene Lücken sind privat |
| 8 Gerätedaten löschen | gebaut: „Auch meine Serverdaten löschen“ ist vorausgewählt, mit Grund, abwählbar |
| 12 Versprechen | gebaut: „Lumo zeigt dir, wie viele Tage noch bleiben.“; „Direkt testen statt lang erklären“ gestrichen |
| 13 Nächster Block, Nachtsätze | gebaut: Der Knopf startet den Block, der darüber steht. Sätze zu Nacht und Schlaf nur von 18 bis 5 Uhr |
| 15 „Weiter“ neben dem Cookie-Hinweis | gebaut: Die Beispielkarte gibt nach und lässt sich rollen. Gemessen bei 375 × 667: Knopf vorher bei 515 bis 568 px, der Hinweis beginnt bei 476; jetzt 375 bis 428. Auch „Jetzt starten“ auf der letzten Einstiegsseite war abgeschnitten (441 bis 494), jetzt 415 bis 468 |
| Tests | `tests/live-findings.test.js` LF-06, `tests/repeat-cards.test.js`, `tests/local-delete.test.js` LD-12, `tests/banner-options.test.js` BO-05, alle vorher rot. Zufallstester kennt die neuen Knöpfe und nimmt den Haken bei jedem zweiten Löschen weg |
| Zufallstester lang | 13.000 Abläufe ohne Verstoß: 1 bis 4000, 1000001 bis 1002000, 2000001 bis 2002000, 4000001 bis 4002000, 5000001 bis 5001500, 6000001 bis 6001500. Ein früherer Lauf meldete einen Verstoß (3033): Der Testschritt wartete nur 9 s auf das Löschen der Serverdaten, bei langsamem Netz dauert es länger. Die App sagt solange „Lumo löscht …“. „Nächsten Block starten“ drückte der Tester anfangs nie. Jetzt geht jede dritte Abschlussfrage bis dorthin, mit eigener Regel `naechster-block` |
| Browser bei 375 × 667, KI nachgestellt | Einstieg mit Cookie-Hinweis, Bewertung mit Lücken, Kartenfehler und neuer Versuch, beide Lernzettel, nächster Block, Kachel am nächsten Tag, Gerätedaten löschen, Terminseite, Sprint-Seite |

## Phase 14: Texte brechen an Zitaten ab (28.12.2026)

**#146 ist gemergt (`2cf12e3`), seit dem 28.12.2026 live und im Nachtest bestätigt.** Anlass war der Live-Test des Eigentümers mit `4c5c330`: Er fand abgebrochene Texte. Branch `fix/zitate-brechen-ab`, Entwurf-PR [#146](https://github.com/joel02-builds/lumo-app/pull/146) gegen `main`. Z4 (derselbe Punkt doppelt) hat der Eigentümer als bekannten Punkt akzeptiert. Die Messung zu Formeln und Code fand eine Stelle, die `quotes.js` selbst verändert (unten); auch sie ist akzeptiert.

| Teil | Stand |
|---|---|
| 1 Schutz für alle Routen | gebaut (das Sicherheitsnetz nach der Messung noch verschärft, ohne KI): `server/quotes.js`, in `askLumo` eingehängt; Tests `tests/quotes.test.js` |
| 2 Kleine Funde (8) | gebaut; Tests `tests/live-findings-2.test.js`, `tests/session-flow.test.js`, `tests/privacy-text.test.js`. Dazu schließen Zitate in der Oberfläche jetzt überall mit “ |
| 3 Messung | gelaufen, `docs/MESSUNG-2026-12-28-2.md`: 12 Aufrufe, 0,2287 $. Z1, Z2 und Z3 erfüllt, Z4 verfehlt (eine von zwei Bewertungen nennt einen Punkt doppelt). Nicht nachbessern, nicht nachmessen |
| Browser bei 375 px, KI nachgestellt | Neues Fach aus Übersicht, Startbildschirm und Liste, Zurück, Analyse mit einem abgebrochenen ersten Versuch, Karten, Schlussrunde, Blockende, Lernzettel, Chat mit zweimal abgebrochener Antwort, Datenschutztext, Dämmerung |
| 4 Formeln und Code | gebaut: Ableitungsstriche, Sekunden und einzelne Zeichen bleiben, Code bekommt gerade Zeichen zurück, f'(x) und f''(x) sind verschiedene Fragen. Tests `tests/formulas-code.test.js` |
| 5 Messung Formeln, Code, PDF | gelaufen, `docs/MESSUNG-2026-12-28-3.md`: 7 Aufrufe, 0,1643 $. F2 und F3 erfüllt, F1 und F4 verfehlt. Nicht nachbessern, nicht nachmessen |

**Fund, vom Eigentümer akzeptiert (28.12.):** Das Modell schrieb `gibt Sie sagt "Hallo" aus`, `quotes.js` machte daraus „Hallo“. Formeln und Codezeilen selbst hat `quotes.js` nicht verändert (0 von 37).

**Erledigt:** #146 ist gemergt und live (F1, F4 und Z4 sind bekannte Punkte). Vorher behoben: dynamischer Text steht nirgends mehr in Großbuchstaben (`tests/no-uppercase-content.test.js`).

Für die Auswahl der ersten Tester: **Mathe und Informatik: KI verändert einzelne Formeln und verkürzt Codezeilen.**

Anzeige-Funde aus F4 für die offene Liste: Backticks bleiben in Karten sichtbar; die Übersicht kürzt Blockinhalte auf 300 Zeichen, auch mitten in einer Formel, und bricht Code um.

Andere Zeichen, die ein Feld beenden können: nur das gerade `"`. Ein einzelner Rückstrich (Formeln wie `\\theta`) kann ein Zeichen verfälschen oder die Antwort unlesbar machen, schneidet aber nichts ab; in 1.925 gespeicherten Texten kam das nie vor.

Für die offene Liste: Derselbe Punkt kann als Missverständnis und als Lücke dastehen (Z4). Fächer, die vor diesem Stand mit Zitaten analysiert wurden, behalten ihre abgebrochenen Texte, bis man sie neu anlegt. Karten nennen vereinzelt etwas, das nicht im Material steht („mangelndes Vertrauen“).

## Phase 13: Vollständige Kurzfassung (28.12.2026)

Branch `fix/vollstaendige-kurzfassung`, Basis `main` (`8dda4f2`). Entwurf-PR gegen `main`, **kein Merge**: Der Eigentümer liest die Ergebnisse zuerst. Kein Deploy, keine Live-Seite.

| Freigabe für echte KI | nur für die Messung: höchstens 9 Aufrufe und 0,40 $, Test-Schlüssel aus dem Workspace `lumo-dev`. Stopp bei Fehlern zu Guthaben, Budget oder Schlüssel. Nicht nachbessern, nicht nachmessen |
|---|---|

| Schritt | Stand |
|---|---|
| 1 Prompts, Kartenzahl, Bewertung, Zeitgrenze, README | gebaut, Tests in `tests/full-summary.test.js` und `tests/card-rules.test.js` |
| 2 Tests, Build, Zufallstester | Tests und Build grün, 11.500 Abläufe mit den festen Startwerten ohne Verstoß |
| 3 Lernrunde im Browser, 375 px, nachgestellte KI | erledigt: altes Fach (alte Lernkarten zeichengleich, Karteikarte normal bewertet), lange Inhalte in der Übersicht (gekürzt, nichts ragt heraus, auch in der Dämmerung), 5 Karten bei „gestresst“, 3 bei „müde“, falsch Genanntes ergibt Karteikarten, Pause und Neuladen am Blockende. Keine neuen Konsolenfehler |
| 4 Entwurf-PR | [#145](https://github.com/joel02-builds/lumo-app/pull/145), nicht mergen |
| 5 Messung vorbereiten | erledigt: Kriterien N1 bis N6 in `docs/MESSUNG-2026-12-28.md`, Listen und neuer Text in `scripts/card-content-texts.mjs`, vor dem ersten Aufruf committet |
| 6 Messen | erledigt: 9 Aufrufe, 0,3140 $, Schlüssel …ygAA (vom Eigentümer am 28.12. als Test-Schlüssel aus `lumo-dev` bestätigt). **N4, N5, N6 erfüllt, N1, N2, N3 verfehlt.** Wichtigster offener Punkt: Der Kartenschritt lässt Einschränkungen („meist“, „oft“, „und soweit“) weg, die im `content` noch stehen. Nicht nachgebessert, nicht nachgemessen. Protokoll mit allen Inhalten und Karten: `docs/MESSUNG-2026-12-28.md` |
| 7 Entscheidung des Eigentümers (28.12.) | Kartenregel nicht ergänzen, Prompts sonst nicht mehr ändern. #145 darf gemergt werden, wenn Tests, Build, Zufallstester und CI auf dem letzten Commit grün sind (Merge-Commit, `[skip render]`) |
| 8 Vergleichsbilder | gebaut: `left_items` und `right_items`, Ursache belegt (`docs/MESSUNG-2026-12-28-2.md`). Im Browser bei 375 px geprüft, auch in der Dämmerung: lange Wörter, alte Karte mit `items`, fehlende Seite |
| 9 Prozent im Lernstand | zählt höchstens 2 offene Punkte, die Listen zeigen alle. Im Browser: 4 Konzepte, 4 offene Punkte, 50 % |
| 10 Echte KI für Vergleichsbilder | erledigt: 2 Läufe, 2 gefüllte Vergleiche, 0,0680 $, neuer Test-Schlüssel …jwAA (vom Eigentümer am 28.12. eingetragen). Davor 2 abgelehnte Aufrufe mit …ygAA, 0 $. Keine weiteren Aufrufe freigegeben |
| 11 Merge von #145 | freigegeben, sobald Tests, Build, Zufallstester und CI auf dem letzten Commit grün sind. Die API nimmt das geänderte Kartenschema an |

| Offene Liste, für das Tester-Feedback | |
|---|---|
| Karten | Karten lassen Einschränkungen teilweise weg |
| Langes Material | Bei sehr langem Material passt nicht alles in 6 Blöcke |
| Erster Kartenaufruf | Nach einer Änderung am Schema oder 24 h Pause dauerte er 78 s, die Grenze ist 90 s. Nach dem Ausliefern einmal selbst Karten erzeugen |
| Tastatur (Fund 9 vom 29.12.) | Dateifläche und Aufdecken der Karteikarte sind mit Tab nicht erreichbar. Kleinste Lösung: beide zu echten Knöpfen machen |
| Backup auf neuem Gerät (Fund 10) | „Backup importieren“ steht nur in den Einstellungen, und die erreicht man erst mit einem Fach. Kleinste Lösung: leiser Link im Einstieg |
| Frei nachfragen (Fund 11) | führt nicht zu den Karten zurück, nach einer Pause beginnt der Block bei Karte 1. Kleinste Lösung: „Zurück zu den Karten“ in Auswahl und Chat |
| Fokus und Ansagen (Fund 14) | Nach einem Bildschirmwechsel steht der Fokus am Seitenanfang; die Löschfrage in „Meine Fächer“ ist kein Dialog, Escape wirkt nicht, jedes ✕ heißt „Projekt löschen“; Bewertungen werden nicht angesagt. Mit echtem Screenreader nicht geprüft |

Gerechnet: 867 Wörter Material ergaben 1.717 Ausgabe-Tokens bei 467 Wörtern Kurzfassung, vollständig also etwa 3.300. Bei 32 bis 58 Tokens je Sekunde (Messung vom 27.12.) sind das 57 bis 103 s. Darum Analyse: Server 90 s, Client 120 s, mit 25 s Warteschlange unter Cloudflares 125 s.

Bekannte Grenze: 6 Blöcke zu etwa 150 Wörtern sind rund 900 Wörter. Viel längeres Material passt nicht vollständig hinein.

## Phase 12: Karten-PRs nach `main` (27.12.2026)

Freigabe des Eigentümers: #143 (enthält #141 und #142) gegen `main` mergen, wenn alle Schritte erfüllt sind. Merge-Commit mit `[skip render]`, kein Squash, kein `--admin`, Branches behalten, kein Deploy. In dieser Sitzung NUR das. Teil 2 (vollständige Kurzfassung) und Teil 3 (Messung) folgen in einer neuen Sitzung, der Auftrag dafür kommt vom Eigentümer.

| Schritt | Stand |
|---|---|
| 1 `main` geholt, Konflikte gelöst | erledigt: Testliste aus beiden Seiten, 130 Dateien, keine fehlt |
| 2 Lernrunde im Browser, 375 px, nachgestellte KI | erledigt: neue Karten, Ersatzfrage mit der Erklärung als Antwort, Karte ohne Warum-Frage, alte Karten (danach byte-gleich, FSRS-Daten auch, kein neuer KI-Aufruf), Pause am Blockende, Neuladen am Blockende und mitten in der Runde. Keine Satznummern im Gerätespeicher. Einzige Konsolenmeldung: „An unknown error occurred when fetching the script“ (Service Worker im eingebauten Browser), auf `main` (`72cbb0f`) genauso |
| 3 Tests, Build, Zufallstester, CI auf dem letzten Commit | Tests 1802 von 1802, Build grün, Zufallstester 11.500 Abläufe ohne Verstoß (feste Startwerte aus `npm run test:random`). CI: am PR #143 nachsehen, gemergt wird nur bei Grün |
| 4 Merge | #143 zeigt auf `main` und ist kein Entwurf mehr. **Steht diese Zeile auf `main`, ist er gemergt** (Commit: `git log --merges main`). Danach prüfen: Commits von #141 (`824890b`) und #142 (`f3ad904`) in `main`, beide PRs geschlossen |

**Nächster Schritt:** eine neue Sitzung mit Teil 2 (vollständige Kurzfassung) und Teil 3 (Messung), neuer Entwurf-PR gegen `main`, kein Merge. Den genauen Auftrag und die Freigabe für echte KI gibt der Eigentümer dort. Bekannt und gewollt mitgemergt: Die Messung vom 27.12. verfehlt M1, M2, M3 und M6 (`docs/MESSUNG-2026-12-27-2.md`), genau daran arbeitet Teil 2. Deploy von `main` nur als Ganzes und nur durch den Eigentümer.

## Phasen 10 und 11: Stand (27.12.2026)

| Freigabe | |
|---|---|
| Phase 10 | Entwurf-PR auf Basis von #142. Kein Merge von #141, #142 oder diesem PR: Der Eigentümer liest die Karten erst selbst |
| Phase 11 | eigener PR gegen `main`, Merge nur bei grüner CI auf dem letzten Commit, Merge-Commit, Branch behalten |
| Echte KI | nur für die Messung in Phase 10: höchstens 14 Aufrufe und 0,45 $ |
| Nicht bauen | Schritt B (Originalabsätze), Datenschutztext nicht ändern |

| Schritt | Stand |
|---|---|
| Fragearten, Zwänge, Belegstellen, Bewertung am Blockende, übrige Prompts | gebaut, Tests in `tests/card-sources.test.js` |
| Zufallstester mit dem neuen Feld | 5.000 neue Abläufe (937001 bis 939000, 1473001 bis 1474000, 2780001 bis 2780500, 4230001 bis 4231000, 5125001 bis 5125500). Ein Treffer: 4230105, Regel `stumm`. Er kommt auf `main` (`76bab4a`) genauso, gehört also nicht zu dieser Änderung und ist offen |
| Messung | 14 Aufrufe, 0,3822 $, beurteilt. Protokoll mit allen Karten: `docs/MESSUNG-2026-12-27-2.md` |
| Kleine Funde | #144 gemergt (`72cbb0f`): „Auch fällig“ mit neuen Karteikarten, Zusagen im Onboarding, Notiz-Knopf im Chat, Kartennummer am Blockende, Cookie-Hinweis. Tests: `tests/live-findings.test.js` und ein Fall in `tests/session-flow.test.js`. Langer Zufallslauf ohne Verstoß (11.500 Abläufe, die festen Startwerte aus `npm run test:random`) |
| Folge für die Entwürfe | Konflikte mit `main` in `CLAUDE.md` und `package.json`, in Phase 12 gelöst |

Messung: 14 Aufrufe, 0,3822 $, abgeschlossen und beurteilt. Wird nicht wiederholt und nicht nachgebessert.

Erledigt: Der Eigentümer hat den Merge freigegeben, siehe Phase 12.

## Phase 9: Stand (Prompt 50, 27.12.2026)

Der Auftrag verlangt: Ist die Vermutung falsch, das sagen und **vor dem Bauen** die Ursache vorschlagen. So ist es gekommen. Alles Weitere steht in `docs/KLAERUNG-2026-12-27.md`.

| Teil | Stand |
|---|---|
| 1.1 Welcher Text | In der App die Kurzfassung der Analyse, in der Messung das volle Original (155, 185, 162 Wörter). Vermutung „kurzer Block, mehr Erfundenes“ **nicht gestützt** |
| Live-Befund des Eigentümers, 27.12. | 41 Wörter Kurzfassung für 4 Karten, Material 124 Wörter in 3 Blöcken. Bestätigt, welcher Text ankommt. Ob so kurze Blöcke mehr Erfundenes bringen, ist weiter nicht gemessen. `learningStyle` ist immer `null` (Klärung, Nebenbefund); das Onboarding wird in diesem PR **nicht** geändert |
| Vermutete Ursache | Der Prompt verlangt „Warum“- und „Was würde passieren, wenn“-Fragen, auch wenn der Text keinen Grund nennt |
| 1.2 Unlesbare Antwort | nicht `max_tokens`, Rohtext nicht erhalten. Der Server fragt jetzt einmal neu an (`server/secondTry.js`) |
| 1.3 Alt gegen neu | #141 ist beim Gedächtnis-Text klar besser als `main`. Für Geschichte und Biologie fehlen alte Karten |
| 2 Originalabsätze | **nicht gebaut**, die Bedingung ist nicht erfüllt. Vorarbeit in der Klärung, Abschnitt 6 |
| 3 Inhaltsregeln | **nicht gebaut**, gehört zum Vorschlag (Schritt A) |
| 4 Messung | **nicht gelaufen, 0 $ ausgegeben.** K4 setzt Teil 2 voraus |
| Freigabe aus Prompt 50 | Entwurf-PR auf Basis von #141. Echte KI nur für Teil 4, höchstens 10 Aufrufe und 0,45 $, unbenutzt. Kein Merge, kein Deploy, keine Live-Seite |

**Nächster Schritt:** auf die Antwort des Eigentümers warten. Vorschlag: zuerst Schritt A (Fragearten nach dem Text, Belegstelle je Frage, Kartenzahl nach dem Stoff, Teil 3), dann messen: 3 Analysen, 4 Kartenläufe mit dem vollen Text, 3 mit der Kurzfassung aus den Analysen. Schritt B (Originalabsätze) danach als eigener Schritt.

## Phase 8: Ergebnis

| Punkt | Stand |
|---|---|
| Nur Stoff aus dem Material | Regel in allen Prompts, die Lernstoff erzeugen oder bewerten (`CONTENT_RULES`, `server/prompts.js`). Dazu `server/materialGuard.js`: Ein Satz über ADHS ohne Gegenstück im Material entfällt, wenn danach noch einer übrig bleibt; im Log stehen nur Zahlen |
| Musterantwort | neues Feld `model_answer`. „Hier die Antwort“ zeigt es, alte Karten zeigen wie bisher den Kartentext. Die Bewertung bekommt es und nennt den fehlenden Punkt |
| „Du hast drangeblieben“ | stand seit `a65e5a4` als Beispiel im Prompt, behoben mit `1e713c0` (#129) |
| „Mindestens 100 Wörter nötig“ | verschwindet jetzt, sobald genug Text da ist |
| Tests | `tests/card-content.test.js`, zusammen 1775 von 1775 |
| Messung | 20 Aufrufe, 0,4743 $: I1, I3, I4, I5 und I6 erfüllt (I3 nur, wenn eine ganz leere Karte nicht mitzählt), **I2 verfehlt**. Eine Antwort war kein lesbares JSON und zählt als misslungener Lauf |
| Vor einem Merge zu klären | Tabelle in `docs/MESSUNG-2026-12-27.md`: die übrigen Aufrufe und Bewertungen ganz richtiger und falscher Antworten. Der Vergleich mit den alten Karten und die unlesbare Antwort sind mit Phase 9 geklärt |
| Abweichungen vom Auftrag | Im Schema der KI ist `model_answer` Pflicht, damit es nicht fehlt; an gespeicherten Karten ist es optional. Die Prüfung lässt einen ADHS-Satz auch dann stehen, wenn sonst die Frage im Text fehlen würde. Nach der unlesbaren Antwort lief die Messung mit den Aufrufen weiter, die noch nie gestartet waren |

## Phase 7: Ergebnis

| Punkt | Stand |
|---|---|
| Fremdprüfung | Der ganze Unterschied `main`…#139 wurde wie fremder Code gelesen, Schwerpunkt #139 und das Zusammenspiel von Löschmarkierungen, laufender Nummer, aktivem Tab, offener Kartenrunde und Fach-Zuordnung. 37 Funde (F11 bis F47, Plan Abschnitt 8), alle nachgestellt und behoben, je mit einem Test, der vorher rot war |
| Schwerpunkt der Funde | Falsche Geräteuhr (F11 bis F15, F18, F27, F41 bis F43), Speicher oder Server, die nie antworten (F17, F19), zwei Gerätespeicher, die nacheinander oder zusammen ausfallen (F21, F23 bis F26, F28 bis F33, F38, F39, F44, F46, F47), und der erste Start mit Daten der alten Version (F34 bis F36, F40, F45). F37: IndexedDB antwortet erst, während schon ein neues Fach entsteht |
| Bekannte Grenzen | seltene Fälle, Tabelle im Plan, Abschnitt 8. Ein erledigter Block, ein Fach oder eine Karte geht dabei nur verloren, wenn die App es vorher sagt. F6 kommt dazu (Entscheidung des Eigentümers) |
| Unverändertes #139 | 23.000 neue Abläufe (Startwerte 100001 bis 115000 und 1100001 bis 1108000): 0 echte Verstöße, 1 Zählfehler des Testers (100681). Mit falscher Uhr 1.200 Abläufe (2130001 bis 2131200): 31-mal `bewertung-verloren`, 2-mal `block-veraendert`, 1-mal `karte-veraendert` |
| Mit den Korrekturen | 27.000 neue Abläufe: 210001 bis 225000, 1200001 bis 1205000, mit falscher Uhr 2300001 bis 2305000 und 3200001 bis 3202000: 0 echte Verstöße, 1 Zählfehler des Testers (211723, behoben). Dazu 2.744 gezielte Abläufe: offene Runde, zweiter Tab, Uhr vor dem Tipp, vor dem Wechsel und vor der Rückkehr je siebenmal anders, mit und ohne Einwilligung: 0 Verstöße |
| Wechsel der App-Version | Echte App von `main` (`85429a0`), dann mitten im Ablauf die neue: 7.283 Abläufe bis zum Ende (Startwerte 500001 bis 501600, 510001 bis 514000, 1510001 bis 1512000, 2510001 bis 2511000). Kein Verlust durch den Wechsel. Alle 23 Treffer einzeln eingeordnet: 9 Fächer waren schon in der alten Version weg, 1 Fach ohne Nummer und ohne Fortschritt verschmilzt mit demselben Material, 10-mal fehlt der Termin, den die alte Version nie am Fach gespeichert hat, 2-mal hatte die alte Version nach „Serverdaten löschen“ noch einmal gesichert (seit PR 3 behoben), 1-mal (2510130) wartet der Abgleich auf dem Einstieg, solange nur Karten ohne Fach da sind (nachgestellt, siehe „Karten ohne Fach“). Auf `4e0ac97` noch einmal 7.589 Abläufe bis zum Ende (640001 bis 644000, 1620001 bis 1622000, 2730001 bis 2733000) und 5.878, bei denen beim Wechsel auch Speicher und Netz ausfallen (650001 bis 651500, 1630001 bis 1631200, 2740001 bis 2743000, 4190001 bis 4191500), auf dem letzten Stand (`ff0a83c`) 1.248 und 1.278 (2770001 bis 2771500, 2775001 bis 2776500). Kein Verlust durch den Wechsel: Jeder Treffer kommt auch vor, wenn die alte Version einfach weiterläuft, war schon vorher da oder gehört zu den Grenzen im Plan (was die alte Version ohne Netz oder bei ausfallendem Speicher gelöscht hat, kommt einmal zurück) |
| Zwischenstand vor F28 | **35.000 neue Abläufe, kein Verlust, nichts doppelt, niemand ausgesperrt**: 700001 bis 715000, gezielt 1300001 bis 1306000, mit falscher Uhr 2600001 bis 2605000 und 3300001 bis 3303000, mit ausfallenden Speichern 4010001 bis 4016000. Vier Treffer, alle einzeln verfolgt: 710015, 2600269 und 4010160 waren Fehler im Merkbuch des Testers. Bei 3302490 verschiebt sich nur der Zeitpunkt einer Bewertung um 53 Sekunden (Plan Abschnitt 8, Grenzen). Mit dem korrigierten Tester sind alle vier sauber |
| **Endstand** | **30.000 neue Abläufe auf dem letzten Stand (`ff0a83c`), kein Verlust, nichts doppelt, niemand ausgesperrt**: 930001 bis 936000, gezielt 1470001 bis 1473000, mit falscher Uhr 2760001 bis 2764000 und 3420001 bis 3422000, mit ausfallenden Speichern 4220001 bis 4230000 und 5120001 bis 5125000. Ein Treffer, verfolgt: Bei 4227495 verschiebt sich nach zurückgestellter Uhr nur der Zeitpunkt einer Bewertung um 2 Sekunden (Plan, Abschnitt 8, Grenzen). `npm run test:random` (11.500 Abläufe): 0 Verstöße. Davor vier Läufe mit je 48.000 neuen Startwerten auf `c1ebd24`, `1fb50b2`, `51a030c` und `4e0ac97`. Sie fanden F42 bis F44, F46 und F47, alle behoben, jeder Startwert danach sauber. Die übrigen Treffer sind Grenzen aus dem Plan oder Zählfehler des Testers (behoben) |
| Neue Reihen im Tester | Startwerte ab 2000001 (`CLOCK_FROM`): dieselben Abläufe, dazwischen geht die Uhr des Geräts um eine Stunde, drei oder 400 Tage vor oder nach, manchmal antwortet IndexedDB nicht. Startwerte ab 4000001 (`STORAGE_FROM`): localStorage voll und IndexedDB unlesbar, hängend oder langsam im Wechsel. Dieselbe Reihe auf dem Stand vor F23 (`762b255`), Startwerte 4000001 bis 4001000: 210-mal `bewertung-verloren`, 18-mal `zwei-schreiber`. Startwerte ab 5000001 (`BOTH_FROM`): IndexedDB fällt auch bei vollem localStorage aus. Auf dem Stand vor F28 findet der heutige Tester dort in 1.500 Abläufen 17 Verstöße |
| Ausnahmen im Tester | Zwei pauschale Ausnahmen sind weg. Bisher prüfte er nach verstellter Uhr kein Blockergebnis mehr (dahinter steckte F27) und gar nichts mehr, wenn beide Speicher ausfielen. Jetzt merkt er sich genau, welcher Stand nirgends steht, und verlangt nach 9 Sekunden den Hinweis der App (Regel `stumm`). Entschuldigt ist nur, was auch die beste App nicht retten kann: Beim Schließen ging kein Speicher, oder IndexedDB war noch mit einer früheren Anfrage beschäftigt (auf eine, die nie beantwortet wird, wartet die App 4 Sekunden) |
| Karten ohne Fach | Zwei alte Karten ohne Fach-Nummer, kein Fach, Server-Stand gleich, weiter oder zurück: Der Abgleich wartet, bis ein Fach da ist, danach stehen Name, Block und beide Karten auf dem Server. Keine Änderung nötig |
| Absichtlich eingebaute Fehler | sechs, nacheinander in einer Wegwerf-Kopie, alle gefunden. Löschen (Markierung gilt beim Abgleich nicht für den Server-Stand): 11 Tests. Tab („Hier weitermachen“ lädt nie neu): 6 Tests und der Zufallstester (9 von 3.000 Abläufen). Kartenrunde (Nachgeholtes zählt ungeprüft): 7 Tests und der Zufallstester (`bewertung-doppelt`, 2 von 3.000). Fach-Zuordnung (späte Karteikarten im offenen Fach): 11 Tests und der Zufallstester (`karte-falsches-fach`, 358 von 3.000). Notizen (Löschen nimmt alle mit): 3 Tests und der Zufallstester (`notiz-verloren`, 182 von 3.000). Laufende Nummer (Server nimmt Überholtes an): 2 Tests. Den ersten und den letzten findet der Zufallstester nicht: Dafür muss ein fremder Stand auf dem Server liegen oder eine Sicherung eine andere überholen, beides verhindert die App selbst schon |
| Angepasste Tests aus PR 1 bis 6 | geprüft, keiner prüft weniger als nötig. Nur die Regel `ohne-einwilligung` war lockerer als nötig. Sie ist jetzt strenger als vorher: Ohne Einwilligung darf der Server nichts anlegen und kein Cookie setzen, auch nicht bei „Serverdaten löschen“ |
| Vorlesen | Ohne `speechSynthesis` (oder nur mit der Hälfte davon) kein Absturz und nirgends ein Knopf (`src/utils/speechOutput.js`). Die Spracheingabe war schon richtig |
| „Serverdaten löschen“ | legt ohne Sitzung nichts an und setzt kein Cookie. Scheitert die Datenbank, heißt es nicht mehr „gelöscht“ |
| Browser | Gebaute App, echter lokaler Server mit Wegwerf-Datenbank, KI nachgestellt, 375 px. Stand mit der alten Version (`85429a0`) angelegt, dann die neue: Karten byte-gleich, alte Notiz lesbar, Termin da. Bewertung mitten in der Runde neu geladen: zählt einmal, mit der Uhrzeit des Tipps. Zwei echte Tabs: Hinweis, Text bleibt, Bewertung zählt einmal. Fach gelöscht und sofort neu geladen: bleibt weg, auch auf dem Server. Altes Backup, Karteikarten ohne Sprachausgabe, „Serverdaten löschen“ mit und ohne Einwilligung |
| Browser, zweite Runde | F23 mit echter IndexedDB, gebaute App, 375 px: localStorage als voll gestellt, Karte bewertet, IndexedDB durch eine höhere Versionsnummer unlesbar gemacht, dieselbe Karte bewertet, IndexedDB wieder lesbar. Beide Bewertungen zählen, die Merker verschwinden, nach einem weiteren Start bleibt es so |
| Browser, dritte Runde | Mit echter IndexedDB: F28, F30 und F33 (Backup sagt, wenn eine Hälfte fehlen könnte; fallen beide Speicher aus, kommt der Hinweis, und sein Backup enthält beide Fächer) |
| Browser, vierte Runde | Block mit der alten Version (`85429a0`) erledigt, dann die neue auf denselben Daten: alles da, beide Gerätespeicher zeichengleich. Dann hielt ein zweiter Tab IndexedDB gesperrt, während ein neues Fach entstand (F37): Beide Fächer bleiben getrennt, der erledigte Block ist da, auch nach dem Neuladen und auf dem Server |
| Nicht prüfbar im eingebauten Browser | Service Worker („Neu laden“ bei neuer Version): Er lässt sich dort nicht anmelden, auch nicht mit der alten Version |

## Phase 6: Ergebnis

| Punkt | Stand |
|---|---|
| Fremdprüfung | Ein frischer Subagent ohne Vorwissen prüfte die PRs 1 bis 5 wie fremden Code: 7 belegte Funde (F1 bis F7, Tabelle im Plan). 6 behoben. F6 ist eine bewusste Abweichung vom Auftrag, der Eigentümer entscheidet (Plan, Abschnitt 5). Den Quelltext von PR 6 selbst hat niemand Fremdes geprüft |
| Selbst nachgefunden und behoben | F8, F9 und F10 durch weitere Zufallsläufe. Dazu ein Rest aus Teil 3: Bei alten Ständen ohne Fach-Nummer ging der Fortschritt auch an ein zweites Fach aus demselben Material (Startwerte 11925 und 12796 beim Versionswechsel) |
| Schon auf `main` | F1, F3, F6, F7, F8, F9 und F10. F1, F3, F8 und F9 lassen schon mit einem einzigen Tab ganze Fächer verschwinden. Bei F1 mit „Nur lokal“ endgültig, mit Einwilligung kommt beim nächsten Öffnen alles vom Server zurück |
| Lange Zufallsläufe mit dem Endstand | **47.000 Abläufe, 0 Verstöße**: Startwerte 1 bis 12000 und 600001 bis 612000, 1 bis 11000 ohne zweiten Tab, 1000001 bis 1012000 aus der gezielten Reihe. Zwei Treffer unterwegs: 603458 war ein Zählfehler des Testers (Karteikarte entsteht zwischen zwei Bewertungen desselben Begriffs). 1009701 war echtes Verhalten, die Regel dafür zu streng: „Serverdaten löschen“ fragt den Server auch ohne Einwilligung (nächste Zeile). Danach alle vier Reihen wiederholt |
| „Serverdaten löschen“ ohne Einwilligung | (Behoben in Phase 7.) Schon auf `main` so, nicht geändert. Wer nie eingewilligt hat und in den Einstellungen „Serverdaten löschen“ bestätigt, schickt eine Lösch-Anfrage ohne Inhalt. Der Server legt dafür eine leere Nutzerzeile an, setzt das Cookie und löscht es in derselben Antwort wieder. Den Knopf deshalb nicht verstecken: Nach „Daten auf diesem Gerät löschen“ kann auf dem Server noch etwas liegen, und er ist dann der Weg, es zu löschen. Kleinste Korrektur später: Der Server legt beim Löschen niemanden neu an |
| Wechsel der App-Version | Echte App von `main` (`85429a0`), dann die neue, mitten im Ablauf: 7.000 Abläufe (Startwerte 1001 bis 5000, 30001 bis 33000), dazu 4.000 neu → alt → neu (1 bis 4000). Ein echter Treffer (32409), die bekannte Grenze: Die alte Version legt ein frisches Fach ohne Nummer auf den Server. Wird es direkt nach dem Update ohne Netz gelöscht, kommt es einmal zurück, beim zweiten Löschen ist es endgültig weg |
| Vorher und nachher | Zwei Fassungen des Testers, nicht vermischen. Fassung aus PR 1, Startwerte 1 bis 11000: auf `main` 6.193 Verstöße, nach PR 5 noch 0. Geschärfte Fassung, Startwerte 1 bis 6000: vor den Korrekturen F1 bis F10 (`8884cea`) 120 Abläufe mit Verstoß, danach 0 |
| Tester geschärft | Tippt jetzt auch zufällige harmlose Knöpfe (`stoebern`), leert den Browser-Speicher bei erhaltenem Cookie (`geraetLeer`) und hat eine gezielte Reihe rund um Stellen, an denen schon Fehler saßen (Startwerte ab 1000001). Sein Cookie verhält sich jetzt wie im Browser (das letzte einer Antwort gilt). F8, F9 und F10 einzeln wieder ausgebaut: Die erste Fassung der gezielten Reihe fand in 9.000 Abläufen nur F8 (4-mal). Nachgeschärft findet sie jeden schon in 900 Abläufen: F8 37-mal `fach-weg` und 15-mal `block-offen`, F9 61-mal `fach-weg`, F10 44-mal `bewertung-verloren` |
| Startwerte | Die Startwerte aus den Phasen 1 bis 5 gehören zu `steps.js` bis `5d09390`; seit `stoebern` und `geraetLeer` ergeben sie andere Abläufe. Jeder Fund steht als gezielter Ablauf in `tests/random/cases.js` |
| Doppeltipp-Schutz (#133) | Klicks von Tastatur und Screenreader (`detail` 0 oder ohne Koordinaten) gehen immer durch (`tests/double-tap.test.js` DT-06, im Browser mit echten Tasten geprüft) |
| Browser | Gebaute App, echter lokaler Server mit Wegwerf-Datenbank, KI nachgestellt, 375 px, Dämmerung: F1 bis F3, F5 und F7 bis F10 nachgestellt; mit und ohne Einwilligung; zwei echte Tabs; löschen und sofort neu laden |
| Bewusste Grenzen | Ein vor der Einwilligung eingespieltes Backup wird mit dem Stand auf dem Server zusammengeführt, nicht ersetzt. Nach verlassenem „Neu analysieren“ des allerersten Fachs erscheint das Formular; das Fach steht in der Übersicht, sobald neues Material analysiert ist oder die App neu geladen wurde |

## Phase 5: Ergebnis

| Punkt | Stand |
|---|---|
| Wie | Notizen tragen die Fach-Nummer im Schlüssel (`src/utils/notesStorage.js`). Termin, Sprint-Modus und Lernstil stehen bei jedem Fach in `projects[]`. Der Fach-Schutz greift auch ohne erledigten Block (`wouldReplaceOther`) |
| 11.000 Abläufe mit zweitem Tab (Startwerte 1 bis 11000) | **0 Verstöße**. Vorher (nach Teil 4): `notiz-verloren` 2892, `fach-weg` 715, `termin` 669, `notiz-fremd` 53 |
| Dieselben Startwerte ohne zweiten Tab | ebenfalls **0 Verstöße**. Vorher: `notiz-verloren` 2894, `fach-weg` 715, `termin` 667, `notiz-fremd` 53 |
| Alte Notizen | werden nie verändert, in keinem Fach angezeigt und nicht geraten zugeordnet. Zu lesen unter Einstellungen → „Notizen ohne Fach“, in beiden Backup-Formaten enthalten |
| Neu gefunden und behoben | „Neu analysieren“ abgebrochen, danach „+ Neues Fach“: Fach weg (Startwert 2366, auch auf `main`). Notiz der ersten Karte wurde nicht wieder angezeigt. Einspielen eines Backups bei vollem Speicher ersetzte den Stand und meldete trotzdem einen Fehler |
| Tester geschärft | Jede Regel hat jetzt einen eingebauten Fehler, der sie auslöst (`RULES` und `FAULTS`); `termin` prüft auch die gespeicherten Fächer |
| Gegenprobe | 26 Korrekturen einzeln wieder ausgebaut: jedes Mal wird ein Test rot |
| Browser | gebaute App, 375 px, Dämmerung: Notizliste, Hinweis am Notizfeld, Notiz nach Neuladen, Fachwechsel mit Termin, Fach löschen nimmt nur seine Notiz mit |
| Bewusste Grenzen | In alten Daten mit mehreren Fächern kennt nur das offene Fach seinen Termin, und es gibt keinen Bildschirm, um ihn nachzutragen. Alte Notizen sind nur lesbar |

## Phase 4: Ergebnis

| Punkt | Stand |
|---|---|
| Wie | Der zuletzt geöffnete Tab schreibt, jeder andere nicht mehr (`src/utils/activeTab.js`, Prüfung direkt vor jedem Schreiben). Der ältere zeigt einen ruhigen Hinweis mit „Hier weitermachen“. Hat sich nichts geändert, geht es ohne Neuladen weiter, sonst lädt er den neuesten Stand |
| 11.000 Abläufe mit zweitem Tab (Startwerte 1 bis 11000) | nur noch `notiz-verloren` 2892, `fach-weg` 715, `termin` 669, `notiz-fremd` 53, alle aus Teil 5. Vorher dazu 13 weitere Regeln, zum Beispiel `bewertung-verloren` 53, `block-veraendert` 20, `karte-weg` 8 |
| Dieselben Startwerte ohne zweiten Tab | dieselben vier Regeln: 2894, 715, 667, 53 |
| Neue Regeln im Tester | `zwei-schreiber`: Ein abgelöster Tab schreibt (localStorage, IndexedDB oder Server). `stumm`: Der Tab vorne sagt nicht, dass er abgelöst ist. Beide 0 Verstöße |
| Gegenprobe | Jede Sperre einzeln ausgebaut: `tests/active-tab.test.js` oder der Zufallstester wird rot |
| Neu gefunden und behoben | Zweiter Tab wartet im Formular und benennt danach das Fach des ersten um (Startwert 13). Ein nur geöffneter Tab änderte den Stand (`materialName` von `null` auf leer), dadurch hätte der erste unnötig neu geladen |
| Tester korrigiert | Prüfzeitpunkt am Ende (8098, 8198); nichts speicherbar, wenn IndexedDB nicht lesbar und localStorage voll ist (7194, 10660): Die App sagt es, der Tester wertet es nicht mehr als Verlust |
| Browser | gebaute App, zwei echte Tabs, 375 px, Dämmerung: Hinweis, Übernahme ohne Neuladen, „Neu laden“ bei neuer Version |
| Bewusste Grenzen | Hat der andere Tab etwas geändert, gehen im älteren eine laufende Analyse, angefangener Text und noch nicht angekommene Karteikarten verloren. Tabs mit alter App-Version schreiben weiter wie bisher (`tabSync.js` bleibt dafür). iOS-Safari und die installierte App haben getrennte Speicher, dort gibt es nichts abzugleichen |

## Phase 3: Ergebnis

| Punkt | Stand |
|---|---|
| Wie | Löschmarkierungen im Stand (`src/utils/deletions.js`), vor jedem Abgleich auf beide Seiten angewendet, auch am Server. Sicherungen tragen eine Nummer, es läuft nur eine zur Zeit (`syncController.js`, `server/progressGuard.js`). Abgleich nach Fach-Nummer statt nach Blocktitel (`stateMerge.js`) |
| 11.000 Abläufe mit zweitem Tab (Startwerte 1 bis 11000) | `fach-zurueck` vorher 181, nachher 2; `karte-zurueck` 91 → 1; `karte-des-fachs-zurueck` 82 → 2; `server-nach-loeschen` 41 → 0; `zaehler` 41 → 1; `karte-weg` 18 → 8; `block-veraendert` 110 → 20; `bewertung-doppelt`, `reihenfolge` je 5 → 0; `server-ungleich` 2 → 1. Der Rest braucht zwei Tabs (Teil 4) |
| Dieselben Startwerte ohne zweiten Tab | nur noch `notiz-verloren` 2902, `fach-weg` 715, `termin` 667, `notiz-fremd` 53, alle aus Teil 5 |
| Neu gefunden und behoben | Frisch analysiertes Fach hatte auf dem Server noch keine Nummer (Startwert 8230: Fach kommt nach Löschen ohne Netz zurück; Startwerte 742 und 1194: Fortschritt aus dem Schwester-Fach) |
| Tester korrigiert | Backup gilt im Merkbuch nur, wenn die App es bestätigt hat (Startwert 1651); Karten, die auf dem Weg zum Export ankamen, stehen im Backup (855); Plan und Merkbuch sind nach einem Import getrennt (114) |
| Alte Daten | Stände ohne die neuen Felder bekommen keine. Alte App-Versionen dürfen weiter speichern und laden (`tests/deletions.test.js` LM-06) |

## Phase 2: Ergebnis

| Punkt | Stand |
|---|---|
| Wie | Jeder Tipp steht sofort als offene Runde im Stand (`pendingRounds`). Die Karten ändern sich beim Verlassen der Kartenphase, Rechnen und Entfernen sind ein Schritt (`src/utils/ratingJournal.js`) |
| `bewertung-verloren`, 11.000 Abläufe (Startwerte 1 bis 11000) | vorher 1104, nachher 57. Der Rest braucht zwei Tabs oder einen Speicherfehler (Teil 3 und 4) |
| Dasselbe ohne zweiten Tab und ohne Speicherfehler, 6.000 Abläufe (Startwerte 20001 bis 26000) | 0 verlorene, 0 doppelte Bewertungen |
| FSRS | Ende einer normalen Runde byte-gleich (200 Zufallsstände im Test). Dazu alte gegen neue `fsrs.js` mit 20.000 Karten bei fester Uhr: 0 Abweichungen (Wegwerf-Skript) |
| Tester korrigiert | Zwei Zählfehler im Merkbuch (`steps.js`): Runde endet auch, wenn ein Schritt gleich die nächste beginnt; der Pausen-Vorschlag galt als Abschlussfrage. Die Abläufe je Startwert blieben gleich |
| Neuer Ablauf für „Karte in einem Tab gelöscht, der andere bringt sie zurück“ | Mit dem alten Ablauf holt der zweite Tab die offene Bewertung nach, dadurch gewinnt sein Stand. Der Fehler selbst ist noch da (Teil 4) |

## Zufallstester gegen den heutigen Stand (vorher)

`node tests/random/run.js --runs 11000`, Startwerte 1 bis 11000, `src/` und `server/` unverändert wie auf `main` (`85429a0`).
Gezählt ist die Zahl der Abläufe, in denen die Regel mindestens einmal verletzt war. Ein Ablauf kann mehrere Regeln verletzen.

| Regel | Bedeutung | Abläufe mit Verstoß | Beispiele (Startwert) |
|---|---|---|---|
| `notiz-verloren` | Notiz ist weg oder wird nicht wieder angezeigt | 2902 | 6, 7, 8 |
| `bewertung-verloren` | abgegebene Bewertung zählt nicht | 1104 | 52, 55, 67 |
| `fach-weg` | Fach verschwindet ohne Löschen | 855 | 8, 13, 35 |
| `termin` | Datum, Ziel oder Sprint-Modus gehört zum anderen Fach | 663 | 8, 29, 32 |
| `fach-zurueck` | gelöschtes Fach kommt zurück | 181 | 6, 49, 86 |
| `block-veraendert` | Ergebnis oder Stand eines unbeteiligten Blocks ändert sich | 110 | 57, 364, 415 |
| `karte-zurueck` | gelöschte Karte kommt zurück | 91 | 168, 304, 431 |
| `karte-des-fachs-zurueck` | Karten eines gelöschten Fachs kommen zurück | 82 | 6, 86, 228 |
| `notiz-fremd` | Notiz erscheint im falschen Fach | 53 | 109, 272, 309 |
| `zaehler` | Sitzungszähler fällt | 41 | 49, 245, 399 |
| `server-nach-loeschen` | Server hat nach „Serverdaten löschen“ wieder einen Stand | 41 | 215, 611, 688 |
| `karte-weg` | Karte verschwindet ohne Löschen | 18 | 1651, 2958, 4000 |
| `block-offen` | erledigter Block ist wieder offen | 12 | 369, 3227, 3757 |
| `fortschritt-fremd` | Block gilt als erledigt, obwohl er es nicht ist | 11 | 531, 1770, 2793 |
| `karte-falsches-fach` | Karte gehört zum falschen Fach | 8 | 369, 531, 4126 |
| `block-fremd` | Block steht im falschen Fach | 6 | 369, 3540, 3757 |
| `bewertung-doppelt` | Bewertung zählt zweimal | 5 | 2491, 4076, 5230 |
| `reihenfolge` | Reihenfolge ändert sich | 5 | 1696, 3449, 6608 |
| `karte-veraendert` | unbeteiligte Karte ändert sich | 3 | 5599, 8239, 8972 |
| `server-ungleich` | Gerät und Server stimmen am Ende nicht überein | 2 | 138, 3874 |

Im Zufallslauf nie verletzt: `ergebnis` (Prüfungsergebnis ist weg; der gezielte Ablauf in `cases.js` findet den Fehler), `geraet-uneins` (die beiden Speicher auf dem Gerät stimmen nicht überein), `absturz` (App stürzt ab), `ausgesperrt` (Nutzer kommt nicht mehr weiter), `schleife` (App schreibt im Kreis), `ohne-einwilligung` (Anfrage ohne Einwilligung), `karte-doppelt` (zwei Karten mit derselben Nummer).
Ausgeführte Schritte: pruefen 19512, fach 18751, neuladen 15342, einwilligung 11680, netz 6933, warten 6822, karte 6536, wechseln 5947, karteikarten 4597, tab 4380, karteLoeschen 4338, notiz 4261, fachLoeschen 3610, backup 2308, speicher 2266, fragen 1809, tage 1517, serverLeer 1291, pause 1007, lernen 921, importieren 906, ki 687, einstieg 541, tabZu 77, ergebnis 29. Antworten von `/api/state`: 200: 126882, 409: 43, 429: 1692. Dauer 193 s.

Die Startwerte gelten nur für diesen Stand von `tests/random/steps.js`: Wer dort Schritte oder Gewichte ändert, bekommt andere Abläufe.
Die gekürzten Abläufe in `tests/random/cases.js` bleiben gültig.

## Prüfung, ob der Tester stark genug ist

| Prüfung | Ergebnis |
|---|---|
| Jeder bekannte Fehler wird durch einen gezielten Ablauf gefunden (`cases.js`, 25 Fälle) | ja |
| Fünf absichtlich eingebaute Fehler für Regeln, die heute nie anschlagen (Absturz, ausgesperrt, Versand ohne Einwilligung, Schleife, …) | werden gefunden |
| Zufallslauf verletzt nur Regeln, zu denen es einen offenen Fall gibt | ja |

## Regeln für die Zusammenarbeit der PRs

- Eine Korrektur an einem unteren PR geht durch Mergen nach oben (Branch für Branch), nie durch Rebase.
- Beim Mergen von unten nach oben: vor dem Merge des nächsten PRs seine Basis auf `main` umstellen.
