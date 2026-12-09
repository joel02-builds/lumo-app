# Golden Set für `/api/generate-cards`

Misst, wie gut und wie schnell Lumo Lernkarten erzeugt. Nur Skripte, kein Produktionscode.

> **Stand: unvollständig – M07–M12 und V1 fehlen.** Der erste Lauf (2026-12-06) brach nach 16 von 36 Matrix-Aufrufen ab, weil das Guthaben des Test-Schlüssels leer war („credit balance too low“). Gemessen sind M01–M05 in allen drei Stimmungen und M06 nur mit Standard. Nicht gelaufen: M06 müde/gestresst, M07–M12 (auch der lange Block M12) und das gesamte Experiment V1. Die Messwerte stehen in der Beschreibung von PR #87.

| Datei | Zweck |
|---|---|
| `golden-set-cards.json` | 12 Lernblöcke (Biologie, Geschichte, VWL, Statistik, Informatik, Psychologie, Jura, Physik, Englisch-Stichpunkte, ein langer Block) und die drei Stimmungen |
| `golden-set-cards-lib.mjs` | Prüfungen (ohne KI, im CI getestet): Schema, Kartenzahl, Satzlänge, Stimmungsregeln, Abschneiden, Statistik |
| `golden-set-cards.mjs` | Runner mit echter KI (kostet Geld, ohne `--yes` nur Trockenlauf) |
| `../tests/golden-set-cards-lib.test.js` | CI-Test der Sammlung und der Prüflogik (kein Schlüssel, keine Kosten) |

## Benutzung

```powershell
node scripts/golden-set-cards.mjs                      # Trockenlauf: Anzahl, Kostenschätzung, Materiallängen
node scripts/golden-set-cards.mjs --yes                # echter Lauf, Grenze 3,00 $ (Abbruch bei 95 %)
node scripts/golden-set-cards.mjs --yes --limit 1 --only M01,M02 --moods standard --no-variant --out erg.json
```

Der Schlüssel kommt aus `.env` (`ANTHROPIC_API_KEY`); gezeigt werden nur die letzten 4 Zeichen.

## Was gemessen wird

1. **Matrix (V0 = heutiges Schema):** 12 Materialien × 3 Stimmungen (Standard = `good`, müde = `bad`, gestresst = `okay`, so wie `toSessionMood()` sie zuordnet).
   Je Aufruf: `stop_reason`, Eingabe-/Ausgabetokens, Dauer, Zeit bis zum ersten Zeichen, Anzahl Karten, Feldlängen, Satzzahl der Erklärungen, Verstöße gegen die Stimmungsregeln des Prompts (Kartenzahl, Sätze, `why_question`/`pretest_question` bei „müde“) und Form von `pretest_question` (der Prompt sagt `null`, das Schema erlaubt nur `string`).
2. **Zweite KI als Stichprobe:** Ein günstigeres Modell (`--judge-model`, Standard `claude-haiku-4-5`, sonst Rückfall auf das Produktionsmodell) listet Aussagen der Karten, die **nicht** im Material stehen. Das ist eine Stichprobe, kein Beweis: sie kann Fehler übersehen oder fälschlich melden.
3. **Experiment V1:** dasselbe Material, Stimmung Standard, mit einem Schema mit **8 statt 16 optionalen Feldern** (`visual_data` ohne `analogy_*`, `concept_*`, `description`, `markers`; `visual_type` ohne `analogy`/`spectrum`). Nur in diesem Skript, das Produktionsschema bleibt unverändert.

## Grenzen (bitte lesen)

- **Eine Messung je Zelle.** KI-Antworten schwanken; Unterschiede von wenigen Sekunden oder wenigen Tokens zwischen V0 und V1 sind Rauschen.
- **Kalt/warm:** Der erste Aufruf des Laufs ist „kalt“ (neue Verbindung, Schema noch nicht im Cache des Anbieters). Eine saubere Trennung von Verbindungs- und Schema-Cache ist mit einem Lauf nicht möglich; V1 hat ein eigenes Schema und ist beim ersten Aufruf ebenfalls „kalt“.
- **Blocklänge:** Die Route lehnt `blockContent` über 20.000 Zeichen ab (HTTP 400). Ein 6.000-Wörter-Block (ca. 40.000 Zeichen) kommt deshalb nie bei dieser Route an; der längste Testblock hat rund 1.900 Wörter (13.000 Zeichen). Wie lang die Blöcke sind, die `/api/analyze` tatsächlich liefert, wurde hier nicht gemessen.
- **Ein Modell, ein Tag.** Zeiten hängen von Tageszeit und Last beim Anbieter ab.
- Die Sachprüfung durch die zweite KI ersetzt keine fachliche Durchsicht.
