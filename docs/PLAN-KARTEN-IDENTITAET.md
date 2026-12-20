# Plan: Lernkarte, Karteikarte und Fach stabil verknüpfen

Stand 20.12.2026, `main` 361fc66. **Bereit.** Die Entscheidungen sind getroffen (siehe „Entschieden 20.12.2026“). Keine Messung aus diesem Plan wurde ausgeführt.

**Umsetzungsreihenfolge** (die Nummern der Schritte bleiben): zuerst Schritt 2 und 3 zusammen, dabei nur die Begriffe der vorhandenen **Karteikarten** in den Prompt, nicht die der Lernkarten. Dann Schritt 1, der die Lernkarten-Liste ergänzt (mehr wortgleiche Begriffe treffen ohne `rateTarget.js` öfter die falsche Karte). Dann Schritt 4.

## Worum es geht

Es gibt zwei Arten von Karten, und zwischen ihnen keine gemeinsame Nummer:

| | Lernkarte | Karteikarte |
|---|---|---|
| Entsteht durch | `generate-cards`, zu Beginn eines Blocks | `generate-flashcards`, nach der Bewertung des Blocks |
| Liegt in | `block.cards` | `state.flashcards` |
| Hat FSRS-Werte | nein | ja |
| Seit #114 mit Fach | über den Block | `projectId` (nur neue) |

Daraus folgen drei Probleme:

1. **Doppelkarten.** Die Sperre aus #111 vergleicht nur die Frage. Umformulierte Fragen zur selben Lücke kommen durch. Gemessen am 20.12.2026: drei Abschlüsse mit denselben drei Lücken ergaben 8 Karten; 5 der 6 Folgekarten waren nur umformuliert, der Begriff war jedes Mal wortgleich.
2. **Bewertungen ohne sicheres Ziel.** Die Sitzung bewertet Lernkarten. `handleSaveCardResults` (`App.jsx`) sucht dazu die **erste** Karteikarte mit gleichem Begriff, über alle Fächer und Blöcke.
   - Die Karteikarten eines Abschlusses entstehen erst **nach** diesem Speichern. Beim ersten Durchgang eines Blocks kann ein Treffer also nur eine Karte aus einem früheren Abschluss, einem anderen Block oder einem anderen Fach sein.
   - Die Begriffe stammen aus zwei getrennten KI-Aufrufen. Wie oft sie übereinstimmen, ist **nicht gemessen**; möglicherweise selten.
3. **Zwei Karten zum selben Begriff können richtig sein** (verstehen und anwenden). Eine reine Begriffssperre würde das verbieten.

## Regeln für alle Schritte

- Vorhandene Karten werden weder geändert noch gelöscht oder zusammengelegt. Nummern und FSRS-Werte bleiben. Einzige Ausnahme: das ausdrückliche Löschen eines Fachs (Schritt 4).
- Ein neues Feld muss fehlen dürfen (alte Karten, ältere App-Versionen).
- Keine Lerninhalte ins Log.

## Schritt 1: Bewertung eindeutig zuordnen (Teil b)

**Regel.** Kandidaten sind Karteikarten mit gleichem normalisiertem Begriff **und** gleicher Blocknummer **und**
- `projectId` = aktuelles Fach (`<nummer>` und `<nummer>-sync` gelten als dasselbe, solange das Original fehlt), oder
- ohne `projectId` (alt): `blockTitle` passt zum Blocktitel. Gibt es eine Karte mit passendem `projectId`, zählen alte nicht.

**Nur offene Karten** (`status` ungleich `mastered`) sind Kandidaten. **Genau einer → bewerten, sonst nichts.** Mehrdeutige alte Karten werden nicht bewertet und bleiben normal fällig. Nie über Fächer hinweg. Sobald Schritt 2 da ist, zählen dabei nur Kandidaten mit `aspect` „verstehen“ oder ohne `aspect`.

**Erster Durchgang eines Blocks.** Zum Zeitpunkt der Bewertung gibt es seine Karteikarten noch nicht: kein Ziel, nichts wird geändert, die neuen Karten starten als „neu“. Ab dem zweiten Durchgang trifft die Bewertung die Karte aus dem früheren Abschluss desselben Blocks und Fachs.

**Folge für alte Karten.** Ohne `blockTitle` oder `blockId`, oder bei mehreren gleichen, bewertet die Sitzung sie nicht mehr. Im Karteikarten-Bildschirm lassen sie sich weiter bewerten.

| Punkt | Inhalt |
|---|---|
| Dateien | neu `src/utils/rateTarget.js` (reine Funktion), `src/App.jsx` |
| FSRS-Risiko für Bestandsdaten | null: gespeicherte Werte werden nicht angefasst. **Künftige** Bewertungen treffen andere und weniger Karten als heute. Falsch zugeordnete Bewertungen aus der Vergangenheit lassen sich nicht zurückholen |
| Tests | zwei Fächer mit gleichem Begriff; alte Karten; mehrdeutig → nichts; gemeisterte plus neue offene Karte zum selben Begriff → nur die offene wird bewertet; 200 zufällige Stände: alle Nicht-Ziele byte-gleich |
| Messung | Trefferquote: 3 Blöcke, je 1× `generate-cards` und 1× `generate-flashcards`, zählen, wie viele Begriffe übereinstimmen. 3 × (etwa 0,05 $ + 0,012 $) ≈ 0,19 $ (`generate-cards` ist **nicht gemessen**: bis 0,0375 $ allein für 2.500 Ausgabe-Tokens, dazu die Eingabe) |

## Schritt 2: vorhandene Begriffe in den Prompt, Karten-Art (Teile a und c)

`generate-flashcards` bekommt optional zwei Listen des Blocks und Fachs: Begriffe der vorhandenen Karteikarten (mit Art) und Begriffe der Lernkarten. Prompt sinngemäß:

> Gehört eine Lücke zu einem dieser Begriffe, übernimm den Begriff wortgleich. Eine zweite Karte zu einem Begriff ist nur sinnvoll, wenn sie etwas anderes prüft.

Die Lernkarten-Begriffe in der Liste sollen auch die Trefferquote aus Schritt 1 erhöhen.

**Karten-Art (Teil c).** Neues Feld `aspect`: `'verstehen' | 'anwenden'`. Fehlt es, gilt „verstehen“. Erlaubt ist je Fach, Block und Begriff eine offene Karte **je Art**, also höchstens zwei.

| Punkt | Inhalt |
|---|---|
| Dateien | `server/prompts.js` (Text und Schema), `server/validation.js` (neues Feld, höchstens 10 × 2.000 Zeichen), `server/index.js`, `src/api/lumo.js`, `src/utils/requestLimits.js`, `src/utils/aiResponse.js`, `BlockCompletePhase.jsx`, `SessionScreen.jsx` |
| FSRS-Risiko für Bestandsdaten | null: geändert werden nur die Anfrage und neue Karten |
| Tests | Eingabeprüfung; alte App ohne das Feld funktioniert; Route gibt die Listen weiter (Mock); Antwort mit und ohne `aspect` |
| Messung | 2 Blöcke × 3 Abschlüsse × mit und ohne Liste = 12 Aufrufe, dazu 1 Block × 3 × 2 mit **umformulierten** Lücken = 6 Aufrufe. 18 × etwa 0,012 $ ≈ 0,22 $ (Budget 0,30 $). Gemessen: Anteil wortgleich übernommener Begriffe; prüfen „anwenden“-Karten wirklich Anwendung (von Hand lesen) |

## Schritt 3: Sperre über den Begriff (Teil a)

Eine neue Karte entsteht nicht, wenn es im selben Fach und Block schon eine **offene** Karte mit gleichem normalisiertem Begriff und gleicher Art gibt. Die Sperre über die Frage aus #111 bleibt.

**Reicht der Prompt-Zusatz allein? Nein.** Ein Modell folgt ihm nicht sicher; die Sperre bleibt als Sicherung. Die Sperre allein reicht aber auch nicht: Formuliert die Bewertung dieselbe Lücke anders, heißt der Begriff anders. Erst beides zusammen greift.

| Punkt | Inhalt |
|---|---|
| Dateien | `src/utils/cardLimits.js`, `src/state/appReducer.js`, `src/utils/projectGuard.js` |
| Stolperstein | `pickNewCards` läuft in `ADD_FLASHCARDS`, **bevor** `projectId` gesetzt wird. Für den Vergleich muss die Fach-Nummer vorher feststehen; `guardedBlocksFor` nutzt dieselbe Funktion und muss mitgehen |
| FSRS-Risiko für Bestandsdaten | null: es wird nur entschieden, ob eine neue Karte angelegt wird |
| Tests | der offene „todo“-Test in `tests/card-inflation.test.js` wird echt (10 Abschlüsse); „verstehen“ und „anwenden“ nebeneinander; anderes Fach wird nicht gesperrt; Bestand byte-gleich |
| Messung | die drei Läufe vom 20.12. erneut durch die neue Funktion: erwartet 3 statt 8 Karten. 0 $ |
| Möglich, spart wenig | den bezahlten Aufruf auslassen, wenn jede Lücke schon wortgleich als offene Karte existiert. Greift nur bei identischem Wortlaut |

Reihenfolge: 1, 2, 3. Schritt 3 vor Schritt 2 würde eine Anwendungskarte zum selben Begriff verbieten. Messungen zusammen: etwa 0,41 $, mit ausgeschöpftem Budget in Schritt 2 etwa 0,49 $.

## Schritt 4: Fach löschen entfernt die Karteikarten des Fachs mit

Heute entfernt `DELETE_PROJECT` nur das Fach, seine Karteikarten bleiben gespeichert und in der Sicherung (Live-Test 20.12.2026: 7 Karten).

**Regel.** Beim Löschen eines Fachs gehen genau die Karten mit dessen `projectId` mit. Karten ohne `projectId` und Karten anderer Fächer bleiben byte-gleich. Bereits verwaiste Karten werden nicht automatisch aufgeräumt. Der Löschweg bleibt `markReplace` und `/api/state/replace`.

| Punkt | Inhalt |
|---|---|
| Dateien | `src/state/appReducer.js` |
| FSRS-Risiko für Bestandsdaten | **nicht null:** Die Karten des gelöschten Fachs verlieren ihre FSRS-Werte, weil der Nutzer das Fach löscht. Alle anderen Karten bleiben byte-gleich |
| Tests | Fach mit und ohne Karten; fremde und alte Karten byte-gleich; `progressGuard`: dieselbe Löschung 409 über `/api/state`, 200 über `/api/state/replace` |
| Messung | keine KI. Im Browser: Kartenzahl vor dem Löschen, danach und nach dem Neuladen |

## Messkriterien (Schritte 2 und 3)

Ausgangswert aus dem Live-Test vom 20.12.2026: erster Abschluss **4 Karten für 2 Lücken** (3 davon um Chlorophyll), zweiter Abschluss **3 Karten, alle 3 umformulierte Doppelte**, der Textfilter erkannte **0 von 3**.

| | Frage | Wie gezählt wird |
|---|---|---|
| (a) | Wie viele Karten entstehen beim ersten und beim zweiten Abschluss desselben Blocks, und wie viele davon sind umformulierte Doppelte? | Zahl vom Skript; Doppelte mit gleichem normalisiertem Begriff vom Skript, alle anderen von Hand gelesen |
| (b) | Vergibt das Modell die Art ehrlich, oder etikettiert es Umformulierungen als „anwenden“? | jede „anwenden“-Karte neben ihrer „verstehen“-Karte von Hand lesen. **Risiko:** ein falsches „anwenden“ lässt ein Doppel an der Sperre vorbei. Schwelle: offen, vor dem Lauf festlegen |
| (c) | Stimmen die Kartenzahlen mit den Lücken? | Karten je Abschluss gegen Zahl der Lücken |

**Grenze der Sperre:** Sie erkennt nur **gleiche normalisierte Begriffe**. Ob die drei Chlorophyll-Karten denselben Begriff trugen, ist nicht bekannt; eine Senkung von 3 auf 1 wird daher nicht vorhergesagt.

## Entschieden 20.12.2026

1. Ein **gemeisterter** Begriff, der wieder eine Lücke ist, bekommt eine neue Karte. Die Sperre und die Bewertungsregel zählen nur offene Karten. Die alte Karte wird nicht zurückgesetzt.
2. Zwei Arten: „verstehen“ und „anwenden“.
3. Mehrdeutige alte Karten werden nicht bewertet (`rateTarget.js`); sie bleiben normal fällig.
4. Die Bewertungen der Sitzung werden **nicht** auf gerade erzeugte Karten angewendet.

## Belegt und Annahmen

| Aussage | Status |
|---|---|
| Treffer läuft über den ersten gleichen Begriff, ohne Fach und Block | im Code gelesen (`App.jsx`, `handleSaveCardResults`) |
| Bewertungen werden vor dem Anlegen der Karteikarten gespeichert | im Code gelesen (`SessionScreen.jsx`, `BlockCompletePhase.jsx`) |
| 8 Karten nach drei Abschlüssen, Begriff jedes Mal wortgleich | gemessen 20.12.2026, mit **fest vorgegebenen** Lücken |
| Begriffe von Lern- und Karteikarten stimmen selten überein | **Annahme**, nicht gemessen |
| Das Modell übernimmt vorgegebene Begriffe | **Annahme**, Messung in Schritt 2 |
| Etwa 0,012 $ je `generate-flashcards` | gemessen (1.459 Eingabe-, 529 Ausgabe-Tokens im Testaufruf) |

## Nicht enthalten

Vorhandene Doppelkarten aufräumen, Notizen je Fach (Schritt 3 in `PLAN-KARTE-FACH.md`), Begriffe mit gleicher Bedeutung, aber anderem Wortlaut erkennen.
