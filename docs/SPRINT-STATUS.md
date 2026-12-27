# Stand des Datensicherheits-Sprints

Auftrag: Prompt 48 vom 2026-12-23. Plan: `docs/PLAN-DATENSICHERHEIT.md`. Eine neue Sitzung macht beim Punkt „Nächster Schritt“ weiter.
Regeln: nur Entwurfs-PRs, **kein Merge**, kein Deploy, keine echten KI-Aufrufe, keine Aufrufe gegen die Live-Seite.

| Phase | Branch | Basis | Stand |
|---|---|---|---|
| 0 Plan | `test/zufallstester` | `main` | fertig |
| 1 Zufallstester | `test/zufallstester` | `main` | fertig |
| 2 Bewertungen sofort sichern | `fix/bewertungen-sofort-sichern` | PR 1 | fertig |
| 3 Löschen gilt | `fix/loeschen-gilt` | PR 2 | fertig |
| 4 Nur ein aktiver Tab | `fix/ein-aktiver-tab` | PR 3 | fertig |
| 5 Alles hängt am Fach | `fix/alles-am-fach` | PR 4 | fertig |
| 6 Gegenprüfung | – | alle | offen |

**Nächster Schritt:** Phase 6. Reihenfolge: Tab mit alter App-Version (gebaut aus `85429a0`) in den Zufallstester aufnehmen und lang laufen lassen, frischer Subagent prüft alle fünf PRs, belegte Funde beheben (im PR, zu dem sie gehören, dann nach oben mergen), Browser mit echtem lokalem Server, Doppeltipp-Schutz gegen Tastatur und Screenreader.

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
