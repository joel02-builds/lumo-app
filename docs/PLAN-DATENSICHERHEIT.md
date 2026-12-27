# Plan: Datensicherheit

Stand 2026-12-26, Basis `main` = `85429a0`. Umsetzung in sechs gestapelten PRs, dazu ein Korrektur-PR aus der zweiten Gegenprüfung (Abschnitt 8). Fortschritt in `docs/SPRINT-STATUS.md`.
„Nachgestellt“ heißt: mit einem Wegwerf-Skript gegen die echten Module gezeigt. „Gelesen“ heißt: nur Codestelle.

## 1. Ursachen am Code geprüft

| Punkt aus dem Auftrag | Ergebnis | Codestelle | Beleg |
|---|---|---|---|
| Bewertungen gehen verloren (Neuladen, „frei nachfragen“, Pause) | stimmt: Sie liegen bis zum Ende der Runde nur im Arbeitsspeicher der Kartenphase | `CardLearningPhase.jsx` (`answerResults`), `SessionScreen.jsx` (`onAskFreely`, `onExit`) | gelesen |
| Löschen vor der ersten Server-Antwort kommt zurück | stimmt | `syncController.js` `markReplace` merkt sich das Löschen nur im Zustand `ready`, `stateMerge.js` `mergeCardLists` vereinigt | nachgestellt |
| Sicherungen überholen sich | stimmt: Während eine langsame Sicherung läuft, startet eine zweite. Am Ende steht der ältere Stand auf dem Server | `syncController.js` `flush` | nachgestellt |
| Prüfungsdatum springt zurück | stimmt: Der Vergleich zählt den Analyse-Zähler mit, der dem Server gehört. Ein älterer Server-Stand gewinnt dadurch | `progress.js` `countProgress`, `serverSync.js` `mergeStates` | nachgestellt |
| Gleiches Material in zwei Fächern überträgt Fortschritt | stimmt, **und schlimmer als gedacht**: Ein Fach, dessen Blocktitel alle auch in einem anderen Fach vorkommen, verschwindet beim Abgleich ganz | `stateMerge.js` `keepProgress`, `addSubject` | nachgestellt (Verschwinden) |
| IndexedDB nicht lesbar, aber beschreibbar | stimmt: „nicht lesbar“ wird wie „leer“ behandelt, danach überschreibt die ältere Kopie | `storage.js` `loadProjectAsync`, `migrateFromLocalStorage`, `saveProjectAsync` | gelesen |
| „Neues Fach“ löscht Notizen | **nur zur Hälfte richtig**: Gelöscht wird nur `lumo_notes` (Notizen im Chat). Die Karten-Notizen `lumo_note_<Block>_<Begriff>` bleiben und erscheinen im neuen Fach unter derselben Blocknummer | `App.jsx` `handleStartFreshProject`, `notesStorage.js` | gelesen |
| Ziel, Datum, Lernstil, Sprint je Fach | Ziel wird schon je Fach gespeichert, Datum, Sprint-Modus und Lernstil nicht. **Der Lernstil ist in der heutigen Oberfläche nirgends wählbar** (alle vier Wege im Onboarding senden `null`), es gibt ihn nur in alten Ständen | `appReducer.js` `SAVE_CURRENT_PROJECT`, `OnboardingScreen3.jsx` | gelesen |
| Schutzlücke bei einem Fach ohne erledigten Block | stimmt: Das alte Fach wird durch das neue Material ersetzt | `projectGuard.js` `activeIdForWork` | nachgestellt |

**Neu gefunden durch den Zufallstester** (alle nachgestellt, Abläufe in `tests/random/cases.js`) und durch die Fremdprüfung (F1 bis F7, ebenfalls nachgestellt); F8 bis F10 fanden danach weitere Zufallsläufe (F9 und F10 ein Wegwerf-Skript, daraus wurde die gezielte Reihe ab Startwert 1000001):

| Neuer Fehler | Ursache | Codestelle | Teil |
|---|---|---|---|
| Ein eingespieltes Backup wird still überschrieben | Zwischen Import und Neuladen (1,5 s) speichert die alte Seite weiter, z. B. wenn noch eine KI-Antwort eintrifft | `projectExport.js` `importProject` | 3 |
| Gelöschte Karte kommt zurück, wenn `localStorage` voll ist | Die Löschung steht nur in IndexedDB. Beim Start gewinnt bei gleichem Fortschritt die ältere Kopie aus `localStorage` | `appReducer.js` `HYDRATE_FROM_STORAGE`, `storage.js` | 3 |
| Backup enthält dann einen alten Stand | Der Export liest nur `localStorage` | `projectExport.js` `exportProject` | 3 |
| „Serverdaten löschen“ und trotzdem liegt danach wieder ein Stand auf dem Server | Eine Sicherung ist noch unterwegs und kommt nach dem Löschen an | `serverSync.js` `deleteServerState`, `server/index.js` | 3 |
| Neues, schwächeres Ergebnis eines wiederholten Blocks springt auf das alte zurück; ein Prüfungsergebnis verschwindet | Der ältere Server-Stand gewinnt, weil „sicher“ und der Analyse-Zähler mehr zählen | `serverSync.js` `mergeStates` | 3 |
| Sitzungszähler fällt, wenn das einzige Fach vor der Server-Antwort gelöscht wird | Ein leerer Stand verliert immer ganz | `serverSync.js` `mergeStates` | 3 |
| Notiz der ersten Karte wird beim nächsten Mal nicht angezeigt, wer neu tippt, überschreibt sie | Die Notiz wird geladen, bevor die Karten da sind | `CardLearningPhase.jsx` (Effekt auf `currentIndex`) | 5 |
| „Neu analysieren“ abgebrochen, danach „+ Neues Fach“: Das Fach ist weg | Die erste Analyse steht noch ungespeichert im Arbeitsstand, der Abbruch führt aber in die Fächer-Übersicht | `appReducer.js` `ANALYSIS_CANCELLED` | 5 |
| Einspielen eines Backups scheitert an vollem Speicher, der Stand ist trotzdem schon ersetzt | Zuerst wird der Stand geschrieben, dann Streak und Notizen | `projectExport.js` `importProject` | 5 |
| Alter Server-Stand ohne Fach-Nummer, zwei Fächer aus gleichem Material: Das zweite bekommt den Fortschritt des ersten (gefunden beim Wechsel alte → neue App-Version) | Ohne Nummer passten beide Fächer gleich gut | `stateMerge.js` `twinsOf` | 6 |
| F1: „+ Neues Fach“ → „Zurück“ → „+ Neues Fach“ leert den Speicher des Geräts, nach dem nächsten Öffnen ist alles weg (**auch auf `main`**) | Der Knopf leerte den Speicher und verließ sich darauf, dass der Speicher-Effekt sofort zurückschreibt. Beim zweiten Mal ändert sich am Stand nichts, also schreibt er nicht | `App.jsx` `handleStartFreshProject`, `clearProject` (entfernt) | 6 |
| F2: Abgleich dauerhaft gesperrt, der Server lehnt jede Sicherung ab (aus Teil 3) | Browser-Speicher weg, Cookie noch da, Backup **vor** der Einwilligung eingespielt: Der Stand vom Gerät sollte den auf dem Server ersetzen, der Server nimmt weniger Fortschritt aber nicht an | `stateMerge.js` `mergeStates` | 6 |
| F3: „Neu analysieren“ scheitert, danach „Zurück“ und ein anderes Fach: Die erste Analyse ist weg (**auch auf `main`**) | Sie steht noch ungespeichert im Arbeitsstand, wie beim Abbrechen | `appReducer.js` `BACK_TO_STEP2` | 6 |
| F4: Mit überlangen Nummern lässt sich der Stand auf dem Server aufblähen (nur mit Absicht, aus Teil 3) | Die Länge der Nummern in den Löschmarkierungen war nicht begrenzt | `deletions.js` `joinMarks` | 6 |
| F5: Ein zweiter Tab wird nur geöffnet, trotzdem lädt der erste bei „Hier weitermachen“ neu: angefangener Text oder Platz in der Kartenrunde weg (aus Teil 4) | Schon das Öffnen ändert den Stand: Blöcke-Zähler vom Server, nachgeholte Kartenrunde | `App.jsx` Speicher-Effekt | 6 |
| F6: Ein Tab mit alter App-Version neben einem neuen drückt ein gerade angelegtes Fach weg (**auch auf `main`**) | Die alte Version schreibt ungefragt, bei gleichem Fortschritt gilt der gespeicherte Stand | `tabSync.js` `resolveSnapshots` | bewusst nicht geändert, siehe Abschnitt 5 |
| F7: Ein leerer Eintrag in einer gespeicherten Liste, und die App zeigt bei jedem Start die Fehlerseite (kein Auslöser bekannt, **auch auf `main`**) | Bildschirme und Reducer erwarten in jeder Liste nur Objekte | `appReducer.js` `withCleanLists` | 6 |
| F8 (Zufallstester, Startwert 503157): Der Stand vom Server oder aus einem anderen Tab kommt an, während „Meine Fächer“ offen ist: Dort steht weiter „Noch keine Fächer“, „Erstes Fach starten“ verwirft das übernommene Fach, und „Weiter lernen“ lädt eine ältere Kopie, erledigte Blöcke sind dann wieder offen (**auch auf `main`**) | Die Übernahme legt das Fach nur in den Arbeitsstand. Die Übersicht zeigt und lädt aber nur die Liste | `appReducer.js` `ADOPT_SNAPSHOT` | 6 |
| F9 (gezielter Zufallslauf): Allererstes Fach, „Neu analysieren“ verlassen oder gescheitert, mit „← Zurück“ ins Formular und anderes Material eingegeben: Die neue Analyse ersetzt das erste Fach (**auch auf `main`**) | Ohne gespeicherte Fächer führt der Weg ins Formular statt in die Übersicht, die erste Analyse steht dabei nur im Arbeitsstand | `appReducer.js` `SET_MATERIAL` | 6 |
| F10 (gezielter Zufallslauf): Der Server antwortet, während jemand Lernkarten bewertet, und hat etwas, das hier fehlt. Beim Verlassen der Karten geht die Bewertung der Runde verloren (**auch auf `main`**) | Runde verrechnen und Server-Stand übernehmen passieren im selben Moment; abgeglichen wurde noch mit dem Stand vor der Bewertung | `appReducer.js` `APPLY_SERVER_STATE` | 6 |

Leere Werte (z. B. kein Prüfungsdatum) werden beim Laden außerdem durch den alten Wert ersetzt (`p.x || state.x`).
`FSRS` ist bei fester Uhrzeit wiederholbar (50-mal gleich), die Bewertung lässt sich also gefahrlos mit einem festen Zeitpunkt nachholen.

## 2. Was gelten soll

1. **Bewertung:** Je Runde und Begriff zählt die letzte Bewertung genau einmal, und nur bei genau einer passenden Karteikarte
   (`rateTarget.js`, unverändert). „Karten nochmal ansehen“ nach einem Wiedereinstieg zählt wie heute nicht.
2. **Löschen** schlägt jede gleichzeitige Änderung. Ein **Import** ist ein bewusstes Ersetzen und schlägt ältere Löschungen: auf dem Gerät, in
   anderen Tabs und, wenn schon eingewilligt ist, auf dem Server. Wer erst nach dem Import einwilligt, hat den Stand auf dem Server nie
   gesehen. Dann wird zusammengeführt, sonst wäre neuerer Fortschritt dort still weg.
3. **Gerät = Server** wird ohne `blocksAnalyzedTotal` und `streak` (gehören dem Server), Notizen und offene Bewertungen (bleiben auf dem Gerät) verglichen.

## 3. Datenform vorher und nachher

Alle neuen Felder sind freiwillig. Fehlen sie, gilt das bisherige Verhalten. Nichts Vorhandenes wird umgeschrieben, es gibt **keine Datenbank-Migration**
(`runMigrations` bricht ab, wenn die Datenbank neuer ist als der Code; ein Rückweg würde den Server lahmlegen).

| Phase | Ort | Vorher | Nachher |
|---|---|---|---|
| 2 | Stand auf dem Gerät | – | `pendingRounds: [{ id, projectId, blockId, blockTitle, ratings: { Begriff: { q, at } } }]`; nur so lange, bis die Runde angewendet ist. Geht **nie** an den Server |
| 3 | Stand (Gerät und Server) | – | `deletions: { subjects: { id: Zeit }, cards: { id: Zeit } }`: nur Nummern (höchstens 100 Zeichen) und Zeiten, höchstens 200 Fächer und 1.000 Karten, die ältesten fallen weg |
| 3 | Stand | – | `restoredAt`: Zeit des letzten Backup-Imports. Ältere Löschmarkierungen gelten danach nicht mehr |
| 3 | Anfrage `POST /api/state*` | `{ state }` | `{ state, sync: { by, seq } }`: zufällige Kennung dieses Speichers und aufsteigende Nummer. Der Server merkt sich beides im gespeicherten JSON, lehnt Älteres desselben Geräts ab und nennt es beim Laden |
| 3 | `localStorage` | – | `lumo_sync_sent`: zuletzt gesendetes `{ by, seq }`. Kennt das Gerät den Server-Stand als eigene, ältere Sicherung, gilt der Stand auf dem Gerät ganz, ohne Zusammenführen |
| 3 | `localStorage` | `lumo_idb_behind` | dazu `lumo_idb_unread` (IndexedDB war beim Start nicht lesbar: Sie wird dann nicht beschrieben, und der nächste lesbare Start führt beide Kopien zusammen) |
| 3 | IndexedDB, nur dort | – | `_newerThanLs: true` im Stand: Schreiben in `localStorage` ist gescheitert (voll), dieser Stand ist der neuere. Geplant war ein eigener Schlüssel im `localStorage`, aber der ist in dem Moment ja voll |
| 3 | Fach-Nummer | wird beim Bestätigen des Materials oder beim ersten Block vergeben | schon mit dem Ergebnis der Analyse. Sonst liegt ein frisches Fach ohne Nummer auf dem Server, und eine Löschmarkierung trifft es dort nicht |
| 4 | `localStorage` | – | `lumo_active_tab`: `<Tab>.<Inhalt>`, zwei zufällige Kennungen. Die erste sagt, welcher Tab schreiben darf. Die zweite ändert sich mit jeder gespeicherten Änderung: Ist sie bei „Hier weitermachen“ noch dieselbe, geht es ohne Neuladen weiter |
| 5 | Fach in `projects[]` | ohne Datum, Sprint, Lernstil | dazu `goalDate`, `sprintMode`, `learningStyle`. Der Dateiname war auch geplant, bleibt aber, wie er ist: Er wird nur für die nächste Analyse gebraucht und nach einem Wechsel nirgends gezeigt |
| 5 | Notizen im `localStorage` | `lumo_notes` und `lumo_note_<Block>_<Begriff>` | neu geschrieben wird nur noch `lumo_note_fach_<Fach>_<Block>_…`. Die alten Schlüssel bleiben unverändert liegen |
| 5 | Backup-Datei v1 | `notes` (nur `lumo_note_…`) | in `notes` steht auch `lumo_notes`. Ein eigenes Feld war geplant; so bleiben die Felder der Datei gleich |
| 5 | Backup-Datei v2 | ohne Notizen | dazu `notes`, wenn es welche gibt |
| 6 | alles | – | kein neues Feld. Leere oder unbrauchbare Einträge in Listen fallen beim Laden weg, Heiles bleibt dasselbe Objekt |
| 7 | offene Runde, nur auf dem Gerät | `{ q, at }` je Begriff | dazu `card` und `reps`: welche Karteikarte beim Tipp gemeint war und wie oft sie da schon wiederholt war. Runden ohne diese Angaben werden wie vorher nach der Uhrzeit beurteilt |
| 7 | `localStorage` | `lumo_idb_unread`: `1` | jetzt ein Buch: die Bewertungen, von denen IndexedDB noch nichts weiß, `[{ card, q, at, round? }]`, höchstens 1.000. Verschwindet, sobald beide Hälften zusammen in IndexedDB liegen: beim nächsten Start, der sie lesen kann, oder noch auf derselben Seite (F28) |
| 7 | IndexedDB, nur dort | – | `_counted`: Tipps aus Kartenrunden, die in diesem Stand schon verrechnet sind. Nur solange `localStorage` etwas Älteres enthalten kann |

## 4. Alte Daten, alte App-Versionen, alte Backups

| Fall | Verhalten |
|---|---|
| Stand ohne die neuen Felder | wie bisher; leere Markierungen, keine offenen Bewertungen |
| Karten ohne `projectId`, ohne Art, mit Zahl in `difficulty` | byte-gleich durch alle Wege |
| Altes Fach ohne Datum, Sprint, Lernstil | Datum und Sprint leer (nicht die des vorigen Fachs); der Lernstil bleibt der zuletzt benutzte, weil er bisher für alle Fächer galt |
| Alte Notizen | werden keinem Fach zugeordnet, bleiben an einer ruhigen Stelle lesbar und stehen im Backup |
| Tab mit alter App-Version (Service Worker wartet auf „Neu laden“) | schreibt den Stand ohne die neuen Felder. Der Server behält seine Markierungen und filtert Gelöschtes aus dem Stand; Anfragen ohne `sync` werden angenommen, der Stand gilt dann als fremd und wird wie bisher zusammengeführt |
| Alte Version ruft `/api/state/replace` auf | gilt als bewusstes Ersetzen: Markierungen zu enthaltenen Fächern und Karten entfallen |
| Backup v1 und v2 | lesbar wie bisher. Beim Import wird `restoredAt` gesetzt, Markierungen aus der Datei werden nicht übernommen |
| Neues Backup in alter Version | lesbar: Format bleibt `1.0`, zusätzliche Felder und `lumo_notes` werden übergangen, die neuen Notiz-Schlüssel beginnen weiter mit `lumo_note_` |

## 5. Risiken und Gegenmaßnahmen

| Risiko | Gegenmaßnahme |
|---|---|
| Bewertung wird doppelt angewendet (zweiter Tab, Abgleich) | Anwenden und Entfernen der Runde in **einem** Reducer-Schritt; zusätzlich zählt eine Bewertung nicht, wenn die Karte danach schon bewertet wurde |
| Markierung löscht etwas, das der Nutzer behalten will | nur bei bewusstem Löschen gesetzt, Import hebt auf, Nummern neuer Fächer und Karten sind einmalig |
| Markierungen gehen nach dem letzten Fach verloren | alle vier Prüfungen auf „leer“ kennen Markierungen |
| Dauernde Schreibschleife zwischen Tabs | kein Zeitstempel beim Bauen des Standes; Zeiten entstehen nur in der Aktion, die etwas ändert |
| Sync bleibt nach verstellter Uhr stehen | der Server nennt seine Nummer, der Client zählt von dort weiter |
| Ein altes Browser-Profil wird zurückgespielt und überschreibt den neueren Server-Stand | die Nummer des Servers ist dann höher als die zuletzt gesendete: Es wird zusammengeführt wie bisher |
| Nutzer ist aus der App ausgesperrt | fehlende Kennung oder blockierter Speicher heißt „aktiv“; „Hier weitermachen“ geht immer |
| Ein versehentlich geöffneter zweiter Tab bricht Analyse oder Lerneinheit im ersten ab | Der erste Tab blendet seinen Inhalt nur aus. Hat der zweite nichts geändert, geht es genau dort weiter. Was der zweite beim Öffnen von selbst tut (Zähler vom Server holen, offene Kartenrunde nachholen), zählt nicht als Änderung. Hat er etwas geändert, gilt dessen Stand: Eine laufende Analyse, angefangener Text oder noch nicht angekommene Karteikarten im ersten Tab sind dann weg |
| Tab lädt im Hintergrund und löst den benutzten ab (Browserstart, neue Version) | Er startet die App erst, wenn man ihn ansieht |
| Ein Tab mit alter App-Version ist noch neben der neuen offen (F6) | Er schreibt ungefragt wie heute, dagegen hilft in der neuen Version wenig. Geprüft: beide Stände vereinen statt einen zu wählen. In 3.000 gemischten Abläufen (Startwerte ab 10001) verschwand ein Fach dann 8- statt 11-mal, dafür kam ein gelöschtes 26- statt 16-mal zurück, weil die alte Version keine Markierung setzt. Deshalb bleibt es, wie es ist. Selten: Nach „Neu laden“ laden alle offenen Tabs neu (am Code der Bibliothek gelesen) |
| Die alte Version hat ein frisch analysiertes Fach ohne Nummer auf den Server gelegt, und es wird nach dem Update gelöscht, bevor der Server geantwortet hat (Startwert 32409 beim Versionswechsel) | Markierungen kennen nur Nummern: Das Fach kommt einmal zurück. Beim zweiten Löschen ist es endgültig weg (geprüft). Nur in der Übergangszeit, die neue Version vergibt die Nummer mit der Analyse |
| Notizen landen auf dem Server | Notizen bleiben außerhalb des Standes, wie bisher nur auf dem Gerät |
| Nutzer sucht nach dem Update seine alten Notizen im Notizfeld und hält sie für verloren | Am leeren Notizfeld steht „Ältere Notizen findest du in den Einstellungen.“, dort liegen sie unter „Notizen ohne Fach“ |

## 6. Rückweg

Jeder PR lässt sich von oben nach unten einzeln zurücknehmen. Eine ältere Version ignoriert die neuen Felder:
offene Bewertungen verfallen (wie heute), Gelöschtes kann zurückkommen (wie heute), neue Notizen sind unsichtbar, liegen aber weiter im
Speicher und im Backup. Am Server ist nichts umzustellen, weil Datenbank und Tabellen gleich bleiben.

## 7. Reihenfolge

| PR | Inhalt | Basis |
|---|---|---|
| 1 | Zufallstester, dieser Plan | `main` |
| 2 | Bewertungen sofort sichern | PR 1 |
| 3 | Löschen gilt | PR 2 |
| 4 | Nur ein aktiver Tab | PR 3 |
| 5 | Alles hängt am Fach | PR 4 |
| 6 | Gegenprüfung: Funde aus langem Lauf, Versionswechsel und Fremdprüfung | PR 5 |
| 7 | Zweite Gegenprüfung: falsche Geräteuhr, hängende IndexedDB, kaputte Fächer, Vorlesen, „Serverdaten löschen“ | PR 6 |

Gemergt wird von unten nach oben. Die Branches werden nicht gelöscht, deshalb muss die Basis des nächsten PRs vor seinem Merge auf `main` umgestellt werden.

## 8. Zweite Gegenprüfung (PR 1 bis 6 als fremde Arbeit gelesen)

Alle Funde sind nachgestellt und behoben, jeweils mit einem Test, der vorher rot war. „Auf `main`“ meint den Stand `85429a0`.

| Fund | Ursache | Codestelle | Auf `main`? | Test |
|---|---|---|---|---|
| F11: Die Uhr steht vor der letzten Wiederholung (zurückgestellt, oder sie ging damals vor): Die Karte beginnt beim nächsten Bewerten wieder bei null | `ts-fsrs` bricht bei einer letzten Wiederholung in der Zukunft ab, die App legte daraufhin eine neue Karte an | `fsrs.js` `reviewAt` | ja | UH-01 |
| F12: Bewertungen einer nachgeholten Runde zählen bei falscher Uhr nicht | „Schon gezählt?“ wurde an Uhrzeiten entschieden | `ratingJournal.js` `isCounted` | dort geht jede Bewertung beim Neuladen verloren | UH-02 |
| F13: Eine gelöschte Karte kommt zurück, wenn sie bei vorgehender Uhr entstand oder ihre alte Nummer (`1-0`) zweimal vergeben war | Die Markierung war älter als die Karte, sie galt als „danach entstanden“ | `deletions.js` `addMark` | dort kommt jede gelöschte Karte zurück | UH-03 |
| F14: Ein eingespieltes Backup verschwindet nach der Einwilligung ganz oder teilweise wieder | Eine Löschmarkierung aus der Zukunft auf dem Server oder im anderen Tab galt als neuer | `stateMerge.js` `mergeStates` (`restoredLast`), `progressGuard.js` `planSave`, `tabSync.js` `resolveSnapshots` | nein, mit PR 3 gekommen | UH-04 |
| F15: Zweimal ein Backup eingespielt, die Uhr dazwischen zurückgestellt: Das zweite galt als das ältere | `restoredAt` war nur die Uhrzeit | `deletions.js` `asRestored` | nein | UH-04 |
| F16: Ein gespeichertes Fach ohne `blocks` oder ein leerer Eintrag in `subjectHistory`: Fehlerseite bei jedem Start (kein Auslöser bekannt) | F7 deckte nur die Listen selbst ab | `appReducer.js` `withCleanLists` | ja | KL-01 |
| F17: IndexedDB antwortet nie, weder mit Ergebnis noch mit Fehler: Ein neues Fach ist beim nächsten Start weg, ein eingespieltes Backup wird nie fertig | Es gab keine Frist. Jetzt gilt sie nach 4 Sekunden als nicht lesbar | `storage.js` `inTime` | ja, dort schlimmer | LP-09 |
| F18: Nach einem gescheiterten Laden versucht es der Abgleich nicht wieder, solange die Uhr zurückgestellt ist | Vergleich mit der Uhrzeit des Fehlschlags | `syncController.js` `save` | nicht geprüft | UH-05 |
| F19: Der Server antwortet beim Laden oder Löschen nie: kein Abgleich bis zum Neuladen | nur das Senden hatte eine Frist | `serverSync.js` `deadline` | ja (gelesen) | SG-04 |
| F20: Der Server lehnt jede Sicherung ab | Der Abgleich legte ein Zweitfach unter der Nummer eines gelöschten Fachs an (`…-sync`), dort verschwand es sofort wieder | `stateMerge.js` `keepProgress` | nein, mit PR 3 gekommen | LM-02b |
| F21: Beim Zusammenführen von localStorage und IndexedDB geht eine offene Kartenrunde verloren | Es blieb nur die Runde der Grundlage | `joinStores.js` | nein, dort gibt es keine Runden | LP-06b |
| F22: „Serverdaten löschen“ meldet „gelöscht“, obwohl die Datenbank gescheitert ist | Das Ergebnis wurde nicht geprüft | `server/index.js` `DELETE /api/state` | ja | CC-11 |
| F23: Beide Speicher fallen nacheinander aus (localStorage voll, beim nächsten Start IndexedDB nicht lesbar), und dieselbe Karte wird in beiden Hälften bewertet: Eine Bewertung fehlt | Beim Zusammenführen galt je Karte nur die weitere der beiden. Jetzt führt die Seite ohne IndexedDB Buch, und ihre Bewertungen werden nachgerechnet | `joinStores.js`, `storage.js` `noteRatings` | ja, dort geht die ganze erste Hälfte verloren | LP-10 |
| F24: Nach so einem Ausfall zählt eine laufende Runde doppelt, wenn IndexedDB erst nach dem Tipp antwortet | Die Runde stand in beiden Ständen (mit F21 gekommen). Ein Tipp wird jetzt an Runde und Karte erkannt | `joinStores.js`, `appReducer.js` `HYDRATE_FROM_STORAGE` | nein | LP-10 |
| F25: Mitten in der Runde neu geladen, und dieselbe Karte kommt weiter, bevor die Runde nachgeholt ist (als Karteikarte wiederholt, durch eine zweite Runde, durch den Stand aus IndexedDB): Der offene Tipp zählt nicht | Er galt als schon gezählt, weil die Karte öfter wiederholt war | `ratingJournal.js` `keepOpen` | ja, dort geht jede offene Runde beim Neuladen verloren | RJ-04, LP-10 |
| F26: IndexedDB antwortet erst, wenn schon eine Sitzung läuft, und dort ist ein anderes Fach offen: Bewertungen, neue Karten und der erledigte Block landen im falschen Fach | Der geladene Stand wechselte das Fach unter der laufenden Sitzung | `appReducer.js` `stayInSubject` | in diesem Ablauf nein | LP-07 |
| F27: Nach falscher Uhr kommt beim Zusammenführen das alte Ergebnis eines wiederholten Blocks zurück | Es gilt das spätere Datum, und das neue Ergebnis trug das frühere | `appReducer.js` `nowAfter` | in diesem Ablauf nein, `main` führt dort nichts zusammen | UH-06 |
| F28: IndexedDB ist nur beim Start gestört, auf derselben Seite wird später localStorage voll: Neue Fächer, Blöcke und Karten sind beim Schließen weg, obwohl IndexedDB längst wieder geht | Eine Seite, die IndexedDB beim Start nicht lesen konnte, schrieb dort nie wieder hin. Jetzt liest sie nach, sobald localStorage nicht mehr alles aufnimmt, und legt beide Hälften zusammen ab, immer aus dem Stand, der dort zuerst stand | `storage.js` `askAgain`, `joinOther` | nein, mit PR 3 gekommen (`main` schreibt dort gleich wieder hin und überschreibt, was die Seite nicht kennt) | LP-11 |
| F29: Das Backup aus dem Hinweis „kann nichts speichern“ enthält in diesem Fall nur eine der beiden Hälften | Es nahm nur den Stand der Seite | `StorageBlockedNotice.jsx` | ja | `cases.js` |
| F30: Beide Speicher fallen kurz aus, danach ändert sich nichts mehr: Der letzte Stand ist beim Schließen weg, obwohl längst wieder Platz ist | Gespeichert wurde nur bei einer Änderung. Jetzt versucht es die Seite alle 5 Sekunden wieder, und der Hinweis verschwindet, sobald gesichert ist | `App.jsx` (Speicher-Effekt, `SAVE_RETRY_MS`) | ja | DS-08, `cases.js` |
| F31: localStorage ist voll, und die Seite geht gleich nach einem Tipp zu (unter 300 ms): Eine eben gelöschte Karte kommt zurück, eine Bewertung fehlt | IndexedDB bekam jeden Stand erst nach 300 ms. Die Pause setzt voraus, dass localStorage ihn schon hat | `App.jsx` (Speicher-Effekt) | ja | DS-09, `cases.js` |
| F32: Ein Tab konnte IndexedDB nicht lesen, ein zweiter legt beide Hälften zusammen. Geht es im ersten weiter, bevor IndexedDB das bestätigt hat, ist die andere Hälfte weg | Der erste Tab erfuhr davon erst nach der Bestätigung und überschrieb mit seinem überholten Stand. Jetzt erfährt er es sofort und lädt neu | `storage.js` `justJoined` | nicht geprüft, dort geht die erste Hälfte schon vorher verloren (F23) | AT-10b, `cases.js` |
| F33: War IndexedDB beim Start nicht lesbar, fehlt im Backup die andere Hälfte, auch wenn sie längst wieder geht. Die App meldet trotzdem „Backup gespeichert.“, und danach löscht oder ersetzt man vielleicht alles | Der Export nahm nur, was die Seite kennt. Jetzt fragt jeder Backup-Knopf noch einmal nach. Geht IndexedDB weiter nicht, sagt Lumo, dass etwas fehlen kann | `storage.js` `readOtherHalf`, `projectExport.js` `saveBackup` | ja | DS-10, `cases.js` |
| F34: Daten von `main`, Uhr war falsch: Beim ersten Abgleich nach dem Update kommt das alte Ergebnis eines wiederholten Blocks zurück | Vorne stand das neue Ergebnis mit dem früheren Datum, in der Fächerliste desselben Stands noch das alte mit dem späteren. Die Liste ist nie die neuere, jetzt gilt der Arbeitsstand | `stateMerge.js` `subjectsOf` | nein, `main` gleicht dort nichts ab | UH-06 |
| F35: Wie F34, aber der Server hält noch den Stand vor der Wiederholung: Beim ersten Abgleich nach dem Update kommt das alte Ergebnis zurück | Die alte Version sicherte ohne Nummer. Bei falscher Uhr trug das alte Ergebnis das spätere Datum. Sie sicherte aber immer zuerst auf dem Gerät: Beim ersten Kontakt bleibt jetzt das Ergebnis von dort | `stateMerge.js`, `syncController.js` (`isFirst`) | nein (gelesen), mit PR 3 gekommen | UH-06 |
| F36: IndexedDB hing in der alten Version eine Weile, das Neueste steht nur in localStorage: Beim ersten Start gilt der ältere Stand aus IndexedDB, ein erledigter Block ist wieder offen | Es galt der Stand mit mehr Blöcken im offenen Fach. Jetzt gilt der mit mehr Sitzungen ganz, bei gleich vielen zählen beide | `storage.js` `readNewest` | ja (Startwert 2530111 beim harten Versionswechsel) | LP-12 |
| F37: IndexedDB antwortet erst nach Sekunden, und inzwischen entsteht ein neues Fach: Dessen Blöcke setzen sich auf das zuletzt offene Fach, ein erledigter Block dort ist weg | Der alte Stand galt auch dann als neuer, wenn beide Speicher vorher gleich waren, nur weil das neue Fach noch keine Blöcke hatte. Jetzt wird Gleiches nie übernommen, und Formular und Analyse laufen weiter | `storage.js` `readNewest`, `appReducer.js` `stayInForm` | ja (nachgestellt) | LP-13, `cases.js` |
| F38: Beide Speicher fielen nacheinander aus, in jeder Hälfte blieb eine Kartenrunde mit derselben Karte offen, und danach wurde die Uhr zurückgestellt: Eine der beiden Bewertungen fehlt | Beim Zusammenlegen bekamen beide Tipps dieselbe Uhrzeit, der zweite galt deshalb als schon gezählt. Verglichen wird jetzt nur mit den Zeitpunkten, die wirklich in IndexedDB stehen | `joinStores.js` | dort gibt es keine Runden, jede offene geht verloren | LP-10 (Startwerte 4062964, 4064314) |
| F39: Nach dem Zurückstellen der Uhr fehlt eine Bewertung, wenn IndexedDB beim Start nicht lesbar war und wiederkommt | Der nachgeholte Tipp lag in der Zukunft und bekam die Uhrzeit von jetzt. Fiel in derselben Millisekunde ein neuer Tipp, galt der als schon gezählt. Der nachgeholte weicht jetzt aus | `joinStores.js` | dort gibt es keine Runden, jede offene geht verloren | LP-11 (Startwert 4080882) |
| F40: Ein altes Fach ohne Nummer wird gelöscht, während IndexedDB nicht lesbar ist: Es kommt beim nächsten Start zurück, und ein neues Fach aus demselben Material verschwindet oder übernimmt dessen erledigte Blöcke | Die Löschmarkierung kannte nur Nummern, und dort lag das Fach noch ohne. Alte Fächer bekommen jetzt eine Nummer, die aus Name und Blöcken berechnet ist: Daran erkennt die Markierung sie in jedem Speicher und auf dem Server. Sie liegt nie vor dem letzten erledigten Block, auch wenn der bei vorgehender Uhr entstand | `deletions.js` `legacyId`, `projectGuard.js` | nicht geprüft; dort kann jedes gelöschte Fach zurückkommen | LP-14, LM-13 (Startwerte 2653996, 2643068) |
| F41: Erster Start nach dem Update: Das ältere Ergebnis eines wiederholten Blocks gilt wieder, wenn dort IndexedDB hing und die Uhr zurückgestellt wurde | Verglichen wurde nur das Datum. Die alte Version sicherte aber immer zuerst in localStorage: Der Stand dort ist nur dann der ältere, wenn der neue keinen Platz mehr hatte. Das rechnet die App jetzt nach | `storage.js` `fitsHere`, `stateMerge.js` `isHereNewer` | ja, wenn das ältere Ergebnis `sicher` war; dazu verliert `main` das neue, wenn localStorage voll war | LP-12, UH-06 (Startwert 2570109 beim Wechsel) |
| F42: Dasselbe in der neuen Version: erst localStorage voll, dann IndexedDB nicht lesbar, die Uhr dazwischen zurückgestellt, derselbe Block in beiden Zeiten wiederholt | Welches Ergebnis jünger ist, war am Datum nicht zu sehen. IndexedDB vermerkt jetzt jedes Ergebnis, das es bis dahin gab (`_doneSeen`, nur auf dem Gerät). Nur was dort fehlt, kam danach | `storage.js` `newerHere` | dort geht die ganze erste Hälfte verloren (F23) | gezielter Ablauf, 80 Abläufe |
| F43: Wie F42, aber mit Einwilligung: Beide Gerätespeicher haben das neue Ergebnis, und der Server bringt das ältere zurück | Auf dem Server lag das ältere mit dem späteren Datum. Steht fest, welches Ergebnis das jüngere ist, bekommt es jetzt auch das spätere Datum. Und die App merkt sich, welche Ergebnisse es schon gab, als sie den Server zuletzt gefragt hat, auch über Neuladen hinweg (`lumo_sync_known`): Was danach entstand, ist jünger als seine Antwort | `stateMerge.js` `dated`, `syncController.js` | dort geht die ganze erste Hälfte verloren (F23) | UH-06, gezielter Ablauf (Startwert 4137520) |
| F44: Eine Karte wurde in beiden Gerätespeichern wiederholt und ist dadurch gemeistert, bevor eine offene Runde nachgeholt wird: Deren Tipp fehlt | Die Runde suchte ihre Karte noch einmal neu, und gemeisterte zählen dabei nicht. Der Tipp gehört jetzt der Karte, der er galt | `ratingJournal.js` `rateCards` | dort gibt es keine Runden | RJ-04, gezielter Ablauf (Startwert 5082543) |
| F45: Erster Abgleich nach dem Update: Das ältere Ergebnis eines wiederholten Blocks gilt wieder, wenn vorher ohne Netz eine schon wiederholte Karte gelöscht wurde | Mit der gelöschten Karte sah der Server weiter aus, und dann galt sein Ergebnis ohne Blick auf das Datum. Der Fehler kam mit F35 | `stateMerge.js` `isFirst` | nein | UH-06 (Startwert 2592781 beim Wechsel) |
| F46: IndexedDB war gestört, eine Karte wurde erst als Karteikarte und dann in der Kartenrunde bewertet. Führen zwei Tabs die Speicher kurz nacheinander zusammen, zählt die erste Bewertung doppelt | IndexedDB vermerkte nur Tipps aus Kartenrunden als verrechnet (`_counted`). Jetzt hat jede Bewertung eine Kennung, wiederholte Karteikarten den Zeitpunkt | `joinStores.js` `tapOf` | dort geht die Bewertung verloren (F23) | LP-10, gezielter Ablauf (Startwert 4166925) |
| F47: localStorage ist voll, IndexedDB nicht lesbar: Der Stand passt nicht mehr hinein, das kleine Buch der Bewertungen schon. Beim nächsten Start galt alles aus dem Buch als im Stand enthalten. Fehlte die Karte in IndexedDB, war die Bewertung weg | Jeder Eintrag im Buch weiß jetzt, wie oft die Karte vorher wiederholt war. Ist sie im Stand noch genau so weit, wird er gleich beim Laden nachgerechnet. Ein eingespieltes Backup leert das Buch. Dazu sichert die App nach einer hängenden IndexedDB sofort statt 300 ms später | `joinStores.js` `withBook`, `storage.js` `loadProjectSync` | dort gibt es kein Buch, alles seit dem Ausfall ist weg | LP-09, LP-10, UH-02b (Startwert 4174810) |

Dazu drei kleine Fehler: Lässt sich eine Backup-Datei nicht anlegen, meldete die App trotzdem „Backup gespeichert.“ (DS-10). Karteikarten stürzten ohne Sprachausgabe ab (`src/utils/speechOutput.js`, SP-01 bis SP-05). „Serverdaten löschen“ legt ohne
Einwilligung und ohne Sitzung nichts mehr an und setzt kein Cookie (CC-08 bis CC-10); die gelockerte Regel `ohne-einwilligung` ist wieder streng.

**Bekannte Grenzen, bewusst so gelassen** (alle selten, der Tester kennt sie). Ein erledigter Block, ein Fach oder eine Karte geht nur in der zweiten Zeile verloren, und dort sagt es die App nach spätestens 5 Sekunden:

| Grenze | Warum sie bleibt |
|---|---|
| Nur beim ersten Start nach dem Update, wenn dieselbe Lage wie bei F41 anders entstand: Der alte Stand hat mehr als 2 Millionen Zeichen, oder localStorage nahm in der alten Version eine Zeit lang nichts an, obwohl der Stand klein ist. Dazu muss die Uhr falsch gegangen und derselbe Block wiederholt worden sein: Dann kann sein älteres Ergebnis gelten (Startwert 4150418) | Die alte Version hat nicht vermerkt, welcher Speicher der neuere ist. Block, Karten und Bewertungen bleiben |
| Bis zum Schließen der Seite nimmt wirklich keiner der beiden Gerätespeicher etwas an: Was seit der letzten gelungenen Sicherung dazukam, ist weg. Ebenso der letzte Tipp, wenn localStorage voll ist und die Seite zugeht, während IndexedDB noch mit Früherem beschäftigt ist | Dann lässt sich auf dem Gerät nirgends speichern. Die App sagt es und bietet ein Backup an. Geht einer der beiden wieder, sichert sie von selbst: nach höchstens 5 Sekunden, nach 9, wenn IndexedDB gar nicht antwortet |
| Was noch die alte App-Version gelöscht hat, während einer der beiden Speicher ausfiel oder der Server nicht erreichbar war, kommt beim ersten Start der neuen einmal zurück | Die alte Version schrieb keine Markierungen. Beim zweiten Löschen ist es endgültig weg |
| Ein Block, der bei vorgehender Uhr erledigt wurde, zeigt nach dem Wiederholen weiter das Datum aus der Zukunft | Sonst gewönne beim Zusammenführen sein altes Ergebnis (F27). Ein falsches Datum wiegt weniger als ein verlorenes Ergebnis |
| Eine offene Bewertung steckt in beiden Gerätespeichern, und die Uhr wurde nach dem Tipp zurückgestellt: Der Zeitpunkt der Bewertung kann sich beim Zusammenführen verschieben, höchstens um die Zeit zwischen zwei Starts (Startwerte 3302490, 3363122, beim Wechsel 2732801 und 2741397). Die Karte kann dadurch einen Tag früher oder später fällig sein | Der Tipp liegt dann in der Zukunft, und welche Uhrzeit stimmt, weiß die App nicht. Die Bewertung zählt genau einmal |
| Nach F23 nimmt der Sitzungszähler den höheren Wert, nicht die Summe | Er wird nirgends angezeigt und dient nur dem Vergleich zweier Stände |
| Im Stand einer sehr alten Version zeigt die Nummer auf ein anderes Fach (Onboarding-Problem von damals), und IndexedDB antwortet beim ersten Start der neuen nicht: Das Fach steht danach zweimal in der Übersicht, einmal mit dem neuen, einmal mit dem alten Stand (Startwert 2665876). Wird so ein Fach gelöscht, während IndexedDB noch hängt, kommt es einmal zurück (2724758, 2726452) | Nichts geht verloren. Die alte Kopie lässt sich löschen, kann aber noch einmal erscheinen, solange einer der Speicher den alten Stand hat. Die Nummern sind verschieden, ein Name allein ist kein sicheres Merkmal |
| Ein altes Fach ohne Nummer verschmilzt mit einem zweiten Fach aus demselben Material (Startwert 1510215 beim Versionswechsel) | Ohne Nummer gibt es kein anderes Merkmal, verloren geht kein Fortschritt |
| Wer Karten bei vorgehender Uhr bewertet, sieht sie um diese Zeit später wieder | Der Abstand selbst stimmt. Beim nächsten Bewerten zählt die richtige Uhr |

Nur mit Absicht herzustellen und nicht geändert: Steht in einem Textfeld des gespeicherten Stands ein Objekt statt Text, stürzt die Übersicht ab (auch auf `main`).
