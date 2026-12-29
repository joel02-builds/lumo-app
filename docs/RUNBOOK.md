# Lumo Betriebs-Handbuch (Runbook)

Für dich als Betreiber, ohne Programmieren. Kurze Schritte, Menüwege, was du danach sehen musst.
Stand: 2026-12-06. Menüwege sind aus den Hersteller-Dokus gelesen (Quellen am Ende), nicht live im Dashboard geprüft: **Wo etwas leicht anders heißt, gilt die Oberfläche, nicht dieses Papier.**

**Drei Regeln, die immer gelten**
1. **Schlüssel (API-Keys) nie in Chat, Repo, Mail oder Screenshots.** Nur direkt vom Anthropic-Konto ins Render-Feld „Environment" kopieren.
2. **Erst atmen, dann klicken.** Fast alles hier ist rückgängig zu machen. Löschen (Disk, Datenbank, Key) nicht.
3. **Eine Sache pro Mal ändern**, danach prüfen (Abschnitt „Prüfen" im jeweiligen Fall).

**Adressen** (zum Eintragen): App-URL `https://_______________` · Render-Dashboard `https://dashboard.render.com` · Anthropic-Konsole `https://platform.claude.com` · GitHub-Repo `https://github.com/joel02-builds/lumo-app`

**Wie sich Lumo bei Problemen zeigt:** Nutzer sehen nur ruhige Sätze, nie Fehlercodes. Die Ursache steht im Render-Log (Dashboard → dein Service → **Logs**).

| Nutzer sieht | Ursache | Fall |
|---|---|---|
| „Lumo macht für heute Pause. Morgen geht es weiter." | Tagesbudget erreicht | a |
| „Lumo ist gerade nicht erreichbar. Bitte versuch es später nochmal." | Guthaben leer / Monatsgrenze, oder Anthropic gestört | b, c |
| „Gerade kommen sehr viele Anfragen. In etwa N Minuten …" / „Hier wurde gerade viel analysiert …" | Rate-Limit (Schutz, kein Fehler) | h |
| App lädt gar nicht / sehr lange (erste Seite nach Pause) | Render schläft (Free) oder gestört | d |
| „Daten gehen verloren"-Meldungen von Testern | Browser-Speicher geleert / Server-DB leer | e, g |

---

## a) Tagesbudget erreicht

**Erkennen:** Nutzer sehen „Lumo macht für heute Pause." Im Log: Zeilen `[AI] … "klass":"budget"`; vorher bei 80 %: `[AI-BUDGET] {"level":"warn", … "spent_usd":…, "limit_usd":…}`.

**Das ist normal** und schützt dein Geld. Das Budget (Standard 3 $ pro UTC-Tag) endet um **01:00 Uhr (Winterzeit) / 02:00 Uhr (Sommerzeit)** deutscher Zeit. Sync, Speichern und Lernstände laufen weiter, nur KI-Aufrufe pausieren.

**Wenn du es erhöhen willst (bewusst):**
1. Render → dein Service → **Environment** → `DAILY_AI_BUDGET_USD` → Wert ändern (z. B. `5`) → **Save**. Render deployt neu.
2. Wichtig: **Jeder Neustart/Deploy setzt den Tageszähler auf 0** (er liegt nur im Arbeitsspeicher). Ein Neustart „spendet" dir also ein neues Tagesbudget. Die echte letzte Grenze ist das Limit in der Anthropic-Konsole (Fall h).

**Prüfen:** Eine Aktion mit KI in der App ausprobieren; im Log erscheint wieder `[AI] … "klass":null`.

---

## b) Guthaben leer oder Monatsgrenze erreicht

**Erkennen:** Nutzer sehen „Lumo ist gerade nicht erreichbar." Im Log: `[AI] … "klass":"billing"`. Beim eigenen Test-Lauf erschien die API-Meldung „credit balance is too low" (HTTP 400); die Doku nennt für Zahlungsprobleme HTTP 402 `billing_error`, bei erreichter Nutzungsgrenze eine Meldung „reached your specified API usage limits". Lumo ordnet alle drei als `billing` ein.

**Schritte:**
1. Anthropic-Konsole öffnen (`platform.claude.com`) → Einstellungen → **Billing** (Guthaben, Zahlungsmittel; Menüname bitte in der Oberfläche prüfen, die Doku nennt ihn nicht) → Guthaben aufladen.
2. Falls es die eigene Monatsgrenze ist: **Spend limits** (`platform.claude.com/spending/spend-limits`) → „Workspace limits" → deinen Workspace wählen → **Adjust limit**. Du kannst nur unter dem Maximum deiner Stufe einstellen (Start 500 $, Build 1.000 $ pro Monat laut Doku).
3. Es braucht keinen Neustart von Lumo. Der nächste KI-Aufruf geht wieder durch.

**Prüfen:** Aktion mit KI in der App; Log zeigt `"klass":null`. Danach empfohlen: Auto-Aufladen oder eine Benachrichtigung bei niedrigem Guthaben einrichten, falls die Konsole sie anbietet (nicht geprüft, ob und wo).

---

## c) Anthropic ist gestört

**Erkennen:** Nutzer sehen „Lumo ist gerade nicht erreichbar." oder „Gerade kommen sehr viele Anfragen." Im Log: `"klass":"overloaded"` (HTTP 429/529) oder `"klass":"timeout"`, viele Aufrufe mit `ms` ≈ 55000. Kontrolle: **status.claude.com** (offizielle Statusseite; Adresse per Suche am 2026-12-06 bestätigt).

**Schritte:**
1. Status prüfen. Liegt es bei Anthropic: **nichts an Lumo ändern.** Lernstände sind lokal sicher.
2. Optional, wenn die Störung lang ist: den Testern kurz schreiben (Vorlage: „Lumo kann gerade keine neuen Karten erzeugen, weil der KI-Dienst gestört ist. Dein Fortschritt ist sicher. Probier es später nochmal.").
3. Erst wenn Anthropic wieder „operational" meldet, testen.

**Prüfen:** eine Aktion mit KI; Log `"klass":null`. **Nicht** das Budget erhöhen oder den Key tauschen – das hilft bei einer Störung nicht.

---

## d) Render ist gestört oder Neustart nötig

**Erkennen:** App lädt nicht, `https://<URL>/api/health` antwortet nicht mit `{"ok":true}`. Auf Render **Free** schläft der Dienst nach 15 Minuten ohne Besuch ein; der erste Aufruf danach dauert **etwa eine Minute** (laut Render-Doku). Das ist keine Störung.

**Schritte:**
1. Render-Statusseite ansehen (Adresse aus dem Gedächtnis: `status.render.com`, bitte einmal bestätigen). Liegt es bei Render, abwarten.
2. Sonst: Dashboard → Service → **Events**: steht dort „Deploy failed"? Dann Fall j (Rollback).
3. Neustart (wenn der Dienst hängt): im Dashboard „Manual Restart" (so in `docs/RENDER-PERSISTENCE.md` beschrieben).
4. **Folgen eines Neustarts:** Tagesbudget-Zähler auf 0; auf **Free** ist das Dateisystem flüchtig, die Server-Datenbank ist danach leer (Nutzer-Browser schicken ihren Stand wieder hoch, siehe `docs/RENDER-PERSISTENCE.md`).

**Prüfen:** `curl.exe -s https://<URL>/api/health` in PowerShell → `{"ok":true}`.

---

## e) Datenbank- oder Disk-Problem

**Erkennen im Log (Dashboard → Logs, Suche nach `[DB]`):**

| Zeile | Bedeutung | Was tun |
|---|---|---|
| `[DB] SQLite initialisiert: /data/lumo.db` | alles gut | – |
| `[DB] WARNUNG: DB_PATH ist flüchtig …` | Daten gehen bei Deploy/Neustart verloren | Fall k (Disk) |
| `[DB] FATAL: Kein persistenter Datenbankpfad …` | `DB_PATH` fehlt, Server startet nicht | Environment → `DB_PATH` setzen (z. B. `/data`) |
| `[DB] FATAL: Datenbankverzeichnis nicht zugänglich` | Pfad existiert nicht/kein Schreibrecht | Disk-Mountpfad und `DB_PATH` vergleichen |
| `[DB] FATAL … Datenbankversion … neuer als die unterstützte` | Du hast auf älteren Code zurückgerollt, die Datenbank ist neuer | Fall j: nicht auf einen Stand vor der letzten Datenbank-Änderung zurückrollen; auf den neueren Stand wechseln |
| `[DB] Fehler beim Initialisieren` + Absturz-Schleife | Datei kaputt oder voll | siehe unten |

**Disk voll:** Dashboard → Service → **Disks** → Größe erhöhen (laut Doku nur erhöhen, nie verkleinern; kein Ausfall beim Erhöhen). Die Datenbank ist klein (Textstände), 1 GB reicht lange.

**Datenbank kaputt (letzter Ausweg, erst Kopie):**
1. Dashboard → **Shell** (nicht auf Free vorhanden): `cp /data/lumo.db /data/lumo.db.kaputt` (auch `lumo.db-wal` und `lumo.db-shm` mitkopieren, falls vorhanden).
2. Dann `mv /data/lumo.db /data/lumo.db.alt` und **Manual Restart**: Lumo legt eine neue, leere Datenbank an.
3. **Folge:** Sitzungen, Server-Stände und der Zähler der Freigrenze sind leer. Die Browser der Nutzer schicken ihren Stand wieder hoch. Wer nur lokal hatte, verliert nichts.
4. Render legt täglich Disk-Snapshots an und hält sie 7 Tage (Doku). Wiederherstellung über **Disks** → Snapshots (Menüpunkt nicht geprüft; bei Unsicherheit Render-Support fragen).

---

## f) Schlüssel tauschen (Rotation)

Gilt für den **Render-Key** (Produktion) und den **Test-Key** (lokal, in der Datei `.env` auf deinem Rechner; die Datei ist per `.gitignore` aus Git ausgeschlossen und darf nie hochgeladen werden).

**Jedes Mal so (neuen Key anlegen → einsetzen → prüfen → alten sperren):**
1. Anthropic-Konsole → **API keys** (`platform.claude.com/keys/api-keys`) → **Create key**.
   - **Scope**: den passenden Workspace wählen (Produktion: „Lumo Produktion"; Test: „Lumo Test", mit eigenem Monatslimit, siehe Fall h).
   - Ablauf („Expiration") nach Wunsch; er lässt sich später nicht ändern.
2. Der Key wird **nur einmal** angezeigt. **Direkt kopieren** und in Schritt 3 einfügen. Nicht in Chat, Notizen, Screenshot.
3. Produktion: Render → Service → **Environment** → `ANTHROPIC_API_KEY` → Wert ersetzen → **Save** (Deploy läuft). Test: `.env` auf deinem Rechner öffnen, Wert ersetzen, speichern.
4. **Prüfen:** Log nach dem Deploy: keine Zeile `"klass":"config"`; Aktion mit KI in der App klappt. In Produktion steht bewusst keine Zeile „Key geladen", nur eine Warnung, wenn er fehlt.
5. **Alten Key** in der Konsole **Disable** (rückgängig machbar) – nach ein, zwei Tagen ohne Probleme **Delete** (endgültig).

**Wenn ein Key irgendwo gelandet ist, wo er nicht hingehört** (Chat, Repo, Screenshot): zuerst **Disable** des alten Keys (sofort), dann neuen anlegen wie oben. Bei Repo-Fund zusätzlich GitHub informieren; nicht versuchen, die Git-Historie selbst zu „reparieren".

Der Ordner „Lumo Render Key" und die `.env` werden **nie** in Tools, Chat oder Commits geöffnet.

---

## g) Tester meldet verlorene Daten

**Erst Ruhe, dann 4 Fragen an den Tester:** Welches Gerät und welcher Browser (Safari/Chrome)? Hast du „Nur lokal" oder „Mit Server" gewählt (Cookie-Banner)? Hast du Browser-Daten gelöscht oder lange nicht geöffnet (iPhone-Safari löscht Website-Daten nach 7 Tagen Nichtnutzung; Quelle in `docs/F009-STUFE2-ENTWURF.md`)? Hast du ein Backup?

**Was du als Betreiber kannst:** Du kannst Lernstände einzelner Nutzer **nicht** einsehen oder wiederherstellen – es gibt keine Konten, die Daten sind anonym (nur ein Cookie im Browser). Der einzige Ort der Daten ist das Gerät und der Browser, in dem der Tester Lumo benutzt hat. Bei „Mit Server" holt Lumo den Stand beim Öffnen vom Server zurück, **wenn** die Server-Datenbank dauerhaft ist (Fall k) und der Cookie noch da ist.

**Anleitung für Tester (zum Kopieren):**
> **So sicherst du deinen Lernstand (1 Minute)**
> 1. In Lumo oben auf Einstellungen.
> 2. „Backup exportieren" tippen. Eine Datei `lumo-backup-….json` wird gespeichert. Leg sie an einen sicheren Ort (z. B. Cloud-Ordner).
> 3. Zum Zurückholen: Einstellungen → „Backup importieren" → Datei wählen → bestätigen. Lumo lädt neu.
> Tipp iPhone: Lumo zum Home-Bildschirm hinzufügen, dann bleibt dein Stand sicherer. Bitte sichere vor Updates oder wenn du Browser-Daten löschst.
> **Wichtig:** Nimm bitte das Backup aus den **Einstellungen**. Das Backup aus dem orangen Speicher-Hinweis lässt sich dort zurzeit nicht wieder einlesen (bekannter Befund, PR #88 von 2026-12-06 – streichen, sobald behoben).

**Danach:** Was passiert ist, kurz notieren (Gerät, Zeitpunkt, was fehlte). Wenn mehrere dasselbe melden: Fall e (Server-Datenbank leer nach Deploy?).

---

## h) Missbrauch oder ungewöhnliche Kosten erkennen

**Täglicher 2-Minuten-Blick (Beta):**
1. **Anthropic-Konsole → Usage** (`platform.claude.com/spending/api-usage`): Linie der Tokens und Kosten. Ein plötzlicher Sprung ist das Signal.
2. **Render → Logs**, Suche `[AI-BUDGET]`: eine Zeile bei 80 % des Tagesbudgets bedeutet: heute ist mehr los als üblich.
3. **Render → Logs**, Suche `[AI]`: jede Zeile ist ein KI-Aufruf mit `route`, `input_tokens`, `output_tokens`, `ms`, `klass`. Auffällig: sehr viele Aufrufe von `/api/analyze` in kurzer Zeit, `input_tokens` im Bereich 30.000 und mehr (sehr großes Material), viele Aufrufe pro Stunde.
4. Viele 429-Zeilen oder „viel analysiert"-Meldungen: Das Limit greift (Analysen 10/Stunde je Sitzung, 40/Stunde je IP, Rest 200 je 15 Minuten je IP). Hinter einer gemeinsamen IP (Uni-WLAN) sind das legitime Nutzer.

**Bekannte Lücken (kein Grund zur Panik, aber wissen):** Wer bei jeder Anfrage ein neues Cookie schickt, umgeht die Sitzungsgrenze; die IP-Grenze 40/Stunde bleibt. Wer „Nur lokal" nutzt, hat keinen Server-Zähler der Freigrenze. Das Tagesbudget bremst die Kosten, die Monatsgrenze in der Konsole ist die letzte Mauer.

**Schutz einrichten (einmalig, empfohlen vor Beta-Start):**
1. Konsole → **Workspaces** (`platform.claude.com/settings/workspaces`) → **Create workspace**: „Lumo Produktion" und „Lumo Test" (nur Organisations-Admins).
2. **Spend limits** (`platform.claude.com/spending/spend-limits`) → „Workspace limits" → jeweils **Set limit**: z. B. Produktion 30 $ / Monat, Test 5 $ / Monat. Organisationsweit gelten Limits immer zusätzlich (Doku).
3. Produktions-Key im Workspace „Lumo Produktion" anlegen (Fall f).

**Not-Aus bei Verdacht:** Render → Environment → `DAILY_AI_BUDGET_USD` auf `0` → Save. Alle KI-Aufrufe zeigen die Pause-Meldung, Lernen mit vorhandenen Karten, Speichern und Sync laufen weiter. Danach in Ruhe prüfen, wieder hochsetzen.

---

## i) Deploy-Checkliste (bei jedem Update)

Jeder Merge nach `main` löst bei Render automatisch einen Deploy aus und erreicht damit sofort die Nutzer.

**Vorher**
- [ ] GitHub → **Actions**: Der Lauf für den Merge-Commit ist grün (Tests, Build, Health-Smoke).
- [ ] Die Änderung enthält keine Datenbank-Änderung, oder du weißt, dass es eine gibt (dann **kein** Rollback auf älteren Code mehr, Fall e/j).
- [ ] Eine Analyse, die beim Neustart gerade läuft, geht verloren (sie liegt nur im Arbeitsspeicher). Der Nutzer liest dann „Diese Analyse ist leider nicht mehr da“, sein Formular ist noch gefüllt. Nach dem Neuladen muss er das Material neu wählen.
- [ ] Der Zeitpunkt ist nicht mitten im Tester-Betrieb (abends, nach 20 Uhr, wird die App „Dusk"-Modus gezeigt; Tester lernen oft abends).

**Nachher (5 Minuten)**
- [ ] Render → **Events**: der Deploy steht auf „live".
- [ ] Render → **Logs** (seit Neustart): `[DB] SQLite initialisiert: …`, **keine** Zeile `DB_PATH ist flüchtig`, **keine** `WARNUNG: FRONTEND_URL`/`ANTHROPIC_API_KEY`.
- [ ] Health (PowerShell):
  ```powershell
  curl.exe -s https://<URL>/api/health
  ```
  erwartet: `{"ok":true}`
- [ ] Sicherheits-Köpfe (PowerShell):
  ```powershell
  curl.exe -sI https://<URL>/
  ```
  erwartet unter anderem: `strict-transport-security`, `content-security-policy`, `x-content-type-options: nosniff`, `x-frame-options` (oder CSP `frame-ancestors`), `permissions-policy`, `referrer-policy`.
- [ ] **Ein echter Testdurchlauf** im Browser (kostet ein paar Cent): Material einfügen → analysieren → einen Block starten → eine Karte beantworten → App neu laden: Stand ist noch da. Bei Problemen: Browser-Konsole/Log lesen, im Zweifel Fall j.
- [ ] Log nach dem Testlauf: `[AI]`-Zeilen mit `"klass":null`.

---

## j) Rollback auf den vorigen Stand

**Weg 1 – Render (am schnellsten):** Dashboard → Service → **Events** (oder **Deploys**) → den letzten **guten** Deploy öffnen → **Rollback to this deploy** → bestätigen.
- Folgen (laut Render-Doku): Ein Rollback im Dashboard **schaltet Auto-Deploy für den Service aus.** Danach: Fix bauen, und Auto-Deploy unter **Settings** wieder einschalten. Render hält nur die letzten Deploys für Rollbacks vor (bei Free sind es zwei).
- **Die Datenbank wird nicht zurückgerollt.** Hat der schlechte Deploy die Datenbank verändert (neue Migration), startet der ältere Code nicht mehr (`Datenbankversion … neuer`). Dann nicht zurückrollen, sondern den Fehler im neuen Code beheben.

**Weg 2 – GitHub (ohne Render-Schalter):** GitHub → **Pull requests** → **Closed/Merged** → den PR öffnen → **Revert**. Das legt einen neuen PR an, der die Änderung rückgängig macht. Wenn die Tests grün sind, mergen; Render deployt automatisch den früheren Stand. (Dauert länger, ändert aber keine Render-Einstellung.)

**Prüfen:** Fall i „Nachher".

---

## k) Wechsel auf Render Starter + Disk (dauerhafte Server-Daten)

Zweck: Server-Stände, Sitzungen, Streak und Freigrenzen-Zähler überleben Deploys und Neustarts. Ohne das ist der Server nur eine Kopie, die jeder Deploy leert.

**Kosten (Quelle `render.com/pricing.md` und `docs/compute-plans.md`, gelesen 2026-12-06; Preise ändern sich, bitte beim Umstellen im Dashboard gegenlesen):**

| Posten | Preis |
|---|---|
| Web-Service **Starter** (0,5 CPU, 512 MB RAM) | **7 $/Monat** (aus der Zuordnung „starter → 0.5c-512mb" abgeleitet, nicht als Wort „Starter" auf der Preisseite) |
| Persistent Disk | **0,25 $ pro GB und Monat** → 1 GB = **0,25 $** |
| Zusammen | **ca. 7,25 $/Monat** (ohne Steuern). Free-Dienste daneben (z. B. Staging) kosten 0 $. |

**Wichtige Eigenschaften (Render-Doku):** Eine Disk gehört zu **genau einer** Instanz (kein Hochskalieren auf mehrere). Mit Disk gibt es **kein Deployment ohne Ausfall**: der alte Dienst wird gestoppt, bevor der neue startet, wenige Sekunden nicht erreichbar. Auf **Free** gibt es keine Disk. Free-Dienste schlafen nach 15 Minuten ein; Starter schläft nicht.

**Schritte (Basis: `docs/RENDER-PERSISTENCE.md`, dort auch Rückfall):**
1. Aktuellen `DB_PATH` im Environment notieren.
2. Service → **Settings** → Instanztyp auf **Starter** ändern (Zahlungsmittel nötig).
3. Service → **Disks** → **Add Disk**: Name `lumo-data`, Mount Path `/data`, Größe 1 GB.
4. Service → **Environment** → `DB_PATH` = `/data` → **Save** (Deploy läuft).
5. **Prüfen:** Log zeigt `[DB] SQLite initialisiert: /data/lumo.db`, keine Zeile `DB_PATH ist flüchtig`.
6. **Neustart-Probe:** Shell → `ls -l /data` (`lumo.db` mit Größe/Zeit notieren) → **Manual Restart** → `ls -l /data`: Datei da, nicht kleiner.
7. **Rückfall:** `DB_PATH` zurück auf den alten Wert; die Disk bleibt bestehen, wird nur nicht benutzt (kostet weiter 0,25 $; zum Beenden bewusst löschen).

**Annahmen, die du bestätigen musst:** (1) Dein Render-Konto hat ein Zahlungsmittel und darf Starter wählen. (2) Der Preis „Starter 7 $" gilt für Web-Services in deinem Workspace-Plan. (3) Du willst, dass 1 GB reicht (Datenbank besteht aus Text-Ständen; Größe lässt sich später erhöhen).

---

## Quellen und Lücken

| Aussage | Quelle (gelesen 2026-12-06) | Sicherheit |
|---|---|---|
| Free: 15 Min Leerlauf → Schlaf, ca. 1 Min Start, flüchtiges Dateisystem, 750 Stunden/Monat | render.com/docs/free.md | belegt |
| Disk: 0,25 $/GB/Monat, nur bezahlte Services, nur eine Instanz, Deploy mit kurzem Ausfall, Snapshots 7 Tage | render.com/pricing.md, docs/disks.md | belegt |
| Starter 7 $ | render.com/docs/compute-plans.md (Zuordnung) | abgeleitet |
| Rollback-Schritte, Auto-Deploy wird ausgeschaltet, begrenzte Aufbewahrung | render.com/docs/rollbacks | belegt (Suchergebnis) |
| Spend limits, Workspaces, API-Keys, Fehlerformate | platform.claude.com/docs/en/manage-claude/workspaces, api-keys, api/errors | belegt, Teile als Zusammenfassung gelesen |
| Menü für Guthaben/Auto-Aufladen in der Konsole | nicht in den gelesenen Seiten | **offen** |
| Statusseite Anthropic: status.claude.com | Suche 2026-12-06 | belegt |
| Statusseite Render: status.render.com | Gedächtnis | **offen** |
| Verhalten der Lumo-Logzeilen (`[AI]`, `[AI-BUDGET]`, `[DB]`) | Quelltext `server/index.js`, `server/aiBudget.js`, `server/db.js` | belegt |

Datenschutz-/Rechtsfragen (z. B. Aufbewahrung von Logs, Löschfristen) sind hier nicht entschieden: **rechtlich zu prüfen, keine Rechtsberatung.**
