# Plan: Jede Karte merkt sich ihr Fach

Stand 14.12.2026, `main` 6ef49b8. **Nur ein Plan, noch kein Code.**

## Worum es geht

Seit #106 gehen keine neuen Karten mehr verloren. Eine Karte weiß aber weiter nicht, zu welchem Fach sie gehört. Wo die App Karten nach Blocknummer filtert, zählt Block 1 eines Fachs die Karten von Block 1 aller Fächer mit:

| Stelle | Wirkung |
|---|---|
| `src/screens/session/SessionSummaryScreen.jsx` (Zeile 13–17 und 94) | „nächste Wiederholung“ und Kartenzahl nach der Session |
| `src/screens/WelcomeBackScreen.jsx` (Zeile 20) | fällige Karten je Block |
| `CardLearningPhase.jsx` (Zeile 250, 261), `NotesPanel.jsx` + `utils/notesStorage.js` | Notizen zweier Fächer teilen sich einen Schlüssel |

Das Feld `card.subject` reicht nicht: Es ist ein frei von der KI vergebener Name, zwei Fächer können gleich heißen.

## Regeln, die der Umbau einhalten muss

1. **Bestehende Kartennummern nie ändern.** `server/progressGuard.js` lehnt sonst mit 409 ab, und `mergeCardLists` (`utils/stateMerge.js`) würde Karten verdoppeln.
2. FSRS-Werte und Fälligkeiten nicht anfassen.
3. Alte Karten ohne Fach verhalten sich wie heute. Keine Migration, die rät.
4. Ältere App-Versionen (zwischengespeicherte PWA) dürfen an dem neuen Feld nicht scheitern.

## Vorschlag in drei Schritten

### Schritt 0 (Voraussetzung): kein Fach überschreiben

Geräte mit dem alten Onboarding-Fehler können eine `activeProjectId` haben, die noch auf ein anderes Fach zeigt. Neue Karten würden dann dem falschen Fach zugeordnet. Deshalb zuerst den Schutz bauen: Würde `SAVE_CURRENT_PROJECT` erledigten Fortschritt entfernen (Prüfung `lostProgress`), dann als neues Fach ablegen.

### Schritt 1: Fach-Nummer früh vergeben und an neue Karten hängen

- Heute bekommt ein Fach seine Nummer erst beim ersten `SAVE_CURRENT_PROJECT`. Bis dahin ist `activeProjectId` leer.
- Neu: `CONFIRM_MATERIAL` setzt `activeProjectId`, falls leer. Bestehende Nummern bleiben.
- `ADD_FLASHCARDS` ergänzt `projectId: state.activeProjectId` an neuen Karten. Ein Feld, kein neuer Speicherplatz.
- Ist `activeProjectId` leer (Altbestand, noch nie „Meine Fächer“ geöffnet): Nummer in diesem Moment vergeben.

### Schritt 2: Anzeigen filtern nach Fach

- Eine gemeinsame Hilfsfunktion, zum Beispiel `cardsOfBlock(cards, projectId, block)`:
  - Karte mit `projectId`: Fach und Blocknummer müssen passen.
  - Karte ohne `projectId`: wie heute über die Blocknummer, zusätzlich nur, wenn `blockTitle` zum Blocktitel passt. Das ist reine Anzeige, es wird nichts geschrieben.
- Beim Abgleich kann ein wiederhergestelltes Fach die Nummer `<alt>-sync` bekommen (`stateMerge.js`, Zeile 143). Die Funktion muss `<alt>` und `<alt>-sync` als dasselbe Fach behandeln, solange das Original nicht mehr da ist.
- Die globale Zahl „x Karten heute fällig“ bleibt fachübergreifend.

### Schritt 3 (getrennt entscheiden): Notizen

- Neuer Schlüssel `lumo_note_<fach>_<block>_<konzept>`; er passt weiter zum Muster im Backup-Import.
- Alte Notizen lassen sich keinem Fach zuordnen. Sie nur dann anzeigen, wenn es genau ein Fach gibt, sonst bleiben sie im Export erhalten.
- Vorher klären: Es gibt zwei Notiz-Systeme (`lumo_notes` und `lumo_note_…`, CLAUDE.md §9 Punkt 4).

## Offene Entscheidung für den Inhaber

Sollen beim Löschen eines Fachs dessen Karten mitgelöscht werden? Heute bleiben sie. Empfehlung: so lassen. Wenn doch, dann mit zweiter Bestätigung und über `markReplace()`.

## Tests

- Zwei Fächer mit Block 1: Zählung je Fach getrennt.
- Alte Karten ohne `projectId`: Anzeige wie heute, Nummern und FSRS byte-gleich.
- Speichern, Holen, Abgleichen über die echten Routen: `projectId` bleibt, keine Doppel.
- Fach nach `-sync`-Wiederherstellung: Karten werden gefunden.
- Backup exportieren und importieren: Feld bleibt.
- Fach löschen: kein 409.

## Aufwand und Risiko

| Schritt | Aufwand | Risiko für Bestandsdaten |
|---|---|---|
| 0 Schutz vor Überschreiben | ½ Tag | niedrig |
| 1 Fach-Nummer an neue Karten | ½ Tag | niedrig; berührt den Abgleich, deshalb mit Sync-Tests |
| 2 Anzeigen | ½ Tag | keins (nur Anzeige) |
| 3 Notizen | ½ Tag | mittel (alte Notizen könnten aus dem Blick geraten) |

## Belegt und Annahmen

| Aussage | Status |
|---|---|
| Die Stellen in der Tabelle oben filtern Karten nur nach Blocknummer | im Code gelesen (6ef49b8), nicht im Browser ausprobiert |
| Wiederhergestellte Fächer bekommen `<alt>-sync` als Nummer | im Code gelesen (`stateMerge.js`, Zeile 143–144) |
| Ein Fach bekommt seine Nummer erst beim ersten `SAVE_CURRENT_PROJECT` | im Code gelesen (`appReducer.js`, Fall `SAVE_CURRENT_PROJECT`) |
| Geräte mit dem alten Onboarding-Fehler können auf ein fremdes Fach zeigen | **Annahme**: in Node mit dem echten Reducer nachgestellt, nie an einem echten Gerät gesehen |
| Ein neues Feld an der Karte übersteht eine ältere App-Version | **Annahme**: nicht geprüft |
| Aufwand je Schritt | **Schätzung** |

## Nicht geprüft

Alle Angaben sind aus dem Code gelesen, nichts davon wurde ausprobiert. Die Zeilennummern gelten für 6ef49b8.
