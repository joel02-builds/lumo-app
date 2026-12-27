# Plan: Datensicherheit

Stand 2026-12-23, Basis `main` = `85429a0`. Umsetzung in fünf gestapelten Entwurfs-PRs, Fortschritt in `docs/SPRINT-STATUS.md`.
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

**Neu gefunden durch den Zufallstester** (alle nachgestellt, Abläufe in `tests/random/cases.js`):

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

Leere Werte (z. B. kein Prüfungsdatum) werden beim Laden außerdem durch den alten Wert ersetzt (`p.x || state.x`).
`FSRS` ist bei fester Uhrzeit wiederholbar (50-mal gleich), die Bewertung lässt sich also gefahrlos mit einem festen Zeitpunkt nachholen.

## 2. Was gelten soll

1. **Bewertung:** Je Runde und Begriff zählt die letzte Bewertung genau einmal, und nur bei genau einer passenden Karteikarte
   (`rateTarget.js`, unverändert). „Karten nochmal ansehen“ nach einem Wiedereinstieg zählt wie heute nicht.
2. **Löschen** schlägt jede gleichzeitige Änderung. Ein **Import** ist ein bewusstes Ersetzen und schlägt ältere Löschungen.
3. **Gerät = Server** wird ohne `blocksAnalyzedTotal` und `streak` (gehören dem Server), Notizen und offene Bewertungen (bleiben auf dem Gerät) verglichen.

## 3. Datenform vorher und nachher

Alle neuen Felder sind freiwillig. Fehlen sie, gilt das bisherige Verhalten. Nichts Vorhandenes wird umgeschrieben, es gibt **keine Datenbank-Migration**
(`runMigrations` bricht ab, wenn die Datenbank neuer ist als der Code; ein Rückweg würde den Server lahmlegen).

| Phase | Ort | Vorher | Nachher |
|---|---|---|---|
| 2 | Stand auf dem Gerät | – | `pendingRounds: [{ id, projectId, blockId, blockTitle, ratings: { Begriff: { q, at } } }]`; nur so lange, bis die Runde angewendet ist. Geht **nie** an den Server |
| 3 | Stand (Gerät und Server) | – | `deletions: { subjects: { id: Zeit }, cards: { id: Zeit } }`: nur Nummern und Zeiten, höchstens 200 Fächer und 1.000 Karten, die ältesten fallen weg |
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
| Ein versehentlich geöffneter zweiter Tab bricht Analyse oder Lerneinheit im ersten ab | Der erste Tab blendet seinen Inhalt nur aus. Hat der zweite nichts geändert, geht es genau dort weiter. Hat er etwas geändert, gilt dessen Stand: Eine laufende Analyse, angefangener Text oder noch nicht angekommene Karteikarten im ersten Tab sind dann weg |
| Tab lädt im Hintergrund und löst den benutzten ab (Browserstart, neue Version) | Er startet die App erst, wenn man ihn ansieht |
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

Gemergt wird von unten nach oben. Die Branches werden nicht gelöscht, deshalb muss die Basis des nächsten PRs vor seinem Merge auf `main` umgestellt werden.
