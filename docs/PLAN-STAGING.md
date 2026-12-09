# Plan: Staging-Umgebung (F015)

Stand: 2026-12-06 · Nur Plan, nichts umgestellt. Preise und Regeln aus den Render-Seiten, gelesen am 2026-12-06 (Quellen unten); sie ändern sich, vor dem Umstellen im Dashboard gegenlesen.

**Ziel:** Änderungen vor den Nutzern ausprobieren können, ohne dass Tester oder du echte Nutzerdaten, den Produktions-Schlüssel oder das Produktions-Guthaben berühren. Heute geht jeder Merge nach `main` per Auto-Deploy sofort live.

## 1. Die Wahl in einem Satz

**Zweiter Render-Service „lumo-staging" (Free), aus einem eigenen Branch `staging`, mit eigenem Anthropic-Workspace samt Key und Limit, eigener Datenbank und eigener URL.** Einrichtung ca. 1–2 Stunden, keine Code-Änderung nötig, Zusatzkosten 0 $ – aber erst **nach** dem Wechsel der Produktion auf Starter (siehe 3).

## 2. Optionen auf Render

| Option | Wie | Kosten | Vorteil | Nachteil / Risiko |
|---|---|---|---|---|
| **A. Zweiter Service** (empfohlen) | Neuer Web-Service aus demselben Repo, Branch `staging`, eigene Umgebungsvariablen | Free: 0 $ (Starter: 7 $/Monat) | Ein klarer, fester Ort; eigene URL, eigene Keys, eigene DB. Du entscheidest, wann `staging` auf `main` aufschließt | Free schläft (≈ 1 Min Start); eigene flüchtige DB (für Tests ok) |
| B. Vorschau je Pull Request (Service Previews / Preview Environments) | `previews.generation` in `render.yaml` auf `manual` oder `automatic` | wird „wie normale Services, sekundengenau" abgerechnet | Jede Änderung hat eine eigene Vorschau-URL | **Viele Dienste gleichzeitig** (bei `automatic` einer je PR; du hast 8 offene Entwürfe). Geheimnisse mit `sync: false` werden **nicht** in Vorschauen kopiert, Werte brauchen `previewValue`. Die Doku widerspricht sich, ob Preview Environments einen Pro-Plan brauchen (Preisseite: Hobby hat „Single-service previews", Doku-Seite: „Pro oder höher"). Nicht geprüft, was dein Plan erlaubt. |
| C. Render „Environments" im Projekt (Production/Staging getrennt) | Dashboard-Projekt mit zwei Umgebungen | laut Preisseite: Hobby 2 Umgebungen je Projekt, Pro unbegrenzt | saubere Trennung der Variablen | Ob getrennte Variablen je Umgebung möglich sind, habe ich nicht belegt (nur `previewValue` ist belegt). Mehr Umbau als A. |
| D. Lokal (`npm run build` + `npm start` mit Test-Key) | auf deinem Rechner, Anleitung in README | 0 $ | schon möglich, keine Cloud | Nicht dasselbe wie Render (Proxy-Kette, Schlaf, Header); Tester können nicht mitmachen |

## 3. Kosten (Quelle und Datum)

| Posten | Preis | Quelle (gelesen 2026-12-06) |
|---|---|---|
| Free-Web-Service | 0 $, schläft nach 15 Min Leerlauf, ca. 1 Min Start, flüchtiges Dateisystem, **750 Instanz-Stunden pro Workspace und Monat** | render.com/docs/free.md |
| Starter-Web-Service | 7 $/Monat (aus der Zuordnung starter → 0.5c-512mb abgeleitet) | render.com/pricing.md, docs/compute-plans.md |
| Persistent Disk | 0,25 $ pro GB und Monat, nur bezahlte Services | render.com/pricing.md, docs/disks.md |
| Vorschau-Dienste | wie reguläre Dienste, sekundengenau | render.com/docs/preview-environments.md |
| Anthropic (Staging) | echte API-Kosten, begrenzt durch Workspace-Limit (z. B. 5 $/Monat) | platform.claude.com Workspaces, `docs/RUNBOOK.md` Fall h |

**Zusammenhang, der entscheidet:** Die 750 Free-Stunden gelten für den **ganzen Workspace**. Ein Monat hat 720–744 Stunden. Läuft die Produktion heute auf Free und wird sie viel besucht, geht fast die gesamte Zeit dafür drauf. Ein zweiter Free-Dienst (Staging) könnte die Stunden aufbrauchen – und was Render dann mit den Free-Diensten macht, ist von mir nicht belegt (angenommen: sie werden bis Monatsende angehalten, **auch die Produktion**). Darum: **Produktion zuerst auf Starter** (kein Verbrauch von Free-Stunden, Fall k im Runbook), erst **dann** Staging als Free-Dienst.

## 4. Wie Tester und du nie versehentlich Produktionsdaten berühren

| Maßnahme | Warum es schützt | Einrichtung |
|---|---|---|
| **Eigener Anthropic-Workspace „Lumo Staging" + eigener Key** mit eigenem Monatslimit (z. B. 5 $) | Staging kann nie das Guthaben der Produktion verbrennen; Key-Verwechslung bleibt klein | Konsole → Workspaces → Create; Spend limits → Set limit; Key mit Scope „Lumo Staging" |
| **Eigene Umgebungsvariablen**, nie eine gemeinsame Gruppe mit dem Produktions-Key | Ein Key in einer gemeinsamen Gruppe würde in jede Vorschau/jeden Dienst laufen | Beim Anlegen des Dienstes jede Variable einzeln setzen |
| **Eigene Datenbank**: `DB_PATH=/tmp` (flüchtig ist in Staging ok) | Eine Disk gehört genau einem Dienst; es gibt keine geteilte Datei | `DB_PATH` im Staging-Dienst |
| **Eigene URL und `FRONTEND_URL`** | Die CORS-Liste lässt nur die eigene URL zu; Cookies und lokaler Speicher sind je Adresse getrennt, Staging-Nutzer sind also nie Produktions-Nutzer | `FRONTEND_URL=https://<staging>.onrender.com` |
| **`DAILY_AI_BUDGET_USD=1`** in Staging | zweite Bremse, unabhängig vom Konsolen-Limit | Variable setzen |
| **Branch-Trennung**: Produktion = `main`, Staging = `staging`; Auto-Deploy nur von diesem Branch | Nichts landet auf Staging, was nicht ausdrücklich dorthin geschoben wurde (und umgekehrt) | Service-Einstellung „Branch" |
| **Keine echten Nutzerdaten in Staging** (keine importierten Backups echter Tester) | Datenschutz; Staging hat keine eigene Löschroutine. Rechtlich zu prüfen, keine Rechtsberatung. | Regel für dich und Tester |
| **Eigenes Browser-Profil** für Staging-Tests | Verwechslung der Adressen vermeiden | Chrome-Profil „Lumo Staging" |
| **Gut sichtbar machen** (später, braucht Code): Banner „Testumgebung" per Umgebungsvariable | Tester merken sofort, wo sie sind | kleine Änderung in der App, nicht Teil dieses Plans |

Namensregel: alles Staging-Eigene trägt „staging" im Namen (Dienst, Workspace, Key-Name, Browser-Profil).

## 5. Einrichtung (Option A), Schritt für Schritt

1. (Voraussetzung) Produktion auf Starter + Disk gestellt (`docs/RUNBOOK.md` Fall k), damit die Free-Stunden frei sind.
2. GitHub: Branch `staging` von `main` anlegen (Pull Request-Seite → Branch-Auswahl → neuen Branch tippen).
3. Anthropic-Konsole: Workspace „Lumo Staging" anlegen, Monatslimit setzen, Key erstellen (nur dort kopieren, nicht in Chat).
4. Render → **New +** → **Web Service** → dasselbe Repo → Branch `staging` → Instanztyp **Free**; Build-Befehl `npm run build`, Start-Befehl `node server/index.js` (wie `render.yaml`).
5. Environment: `NODE_ENV=production`, `ANTHROPIC_API_KEY` (Staging-Key), `FRONTEND_URL` (nach dem ersten Deploy die zugeteilte URL eintragen und neu speichern), `DB_PATH=/tmp`, `DAILY_AI_BUDGET_USD=1`.
6. Prüfen (wie Runbook Fall i): `/api/health`, Sicherheits-Köpfe, ein Testdurchlauf.
7. Ablauf danach: Änderung → Pull Request nach `staging` → dort ausprobieren → Pull Request `staging` → `main`.

## 6. Aufwand und Empfehlung

| | |
|---|---|
| Aufwand Option A | ca. 1–2 Stunden Klicken, keine Code-Änderung; laufend ein Merge mehr je Änderung |
| Kosten | 0 $ zusätzlich (Free), nach Produktions-Wechsel auf Starter; Anthropic-Kosten für Tests ≤ Workspace-Limit |
| Empfehlung | **Jetzt vorbereiten, mit dem Wechsel auf Starter einrichten (vor Beta-Start).** In der Beta wirkt jeder Merge sofort auf echte Tester; Staging ist die billigste Absicherung. Vorschau je PR (B) **nicht jetzt**: Kosten und Dienst-Zahl schwer zu überblicken, Plan-Voraussetzung ungeklärt. **Vor dem Store** zusätzlich: Banner „Testumgebung" und Staging als feste Stufe vor jedem Release. |

**Offen, bitte bestätigen:** Dein Render-Workspace-Plan (Hobby oder Pro) und was er für Vorschauen erlaubt; was Render bei aufgebrauchten Free-Stunden tut; ob Environments getrennte Variablen erlauben.

## 7. Quellen

- https://render.com/pricing.md · https://render.com/docs/compute-plans.md · https://render.com/docs/disks.md · https://render.com/docs/free.md · https://render.com/docs/preview-environments.md (alle gelesen 2026-12-06, ohne Veröffentlichungsdatum)
- https://platform.claude.com/docs/en/manage-claude/workspaces.md (Spend limits je Workspace, gelesen 2026-12-06)
- Interne Dokumente: `docs/RENDER-PERSISTENCE.md`, `docs/RUNBOOK.md`
