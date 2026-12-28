# Lumo

KI-gestützter Lernbegleiter für neurodivergente Studierende (ADHS-freundlich).

## Setup (lokal)

1. Abhängigkeiten installieren:
   ```bash
   npm install
   ```
2. API-Key hinterlegen:
   ```bash
   cp .env.example .env
   ```
   Öffne `.env` und trage deinen eigenen `ANTHROPIC_API_KEY` ein. Der Key wird **nur serverseitig** verwendet (`server/index.js`) und niemals an den Browser ausgeliefert.
3. Frontend + Backend zusammen starten:
   ```bash
   npm run dev
   ```
   Frontend läuft auf `http://localhost:5173`, das Backend auf `http://localhost:3001` (Vite proxyt `/api` automatisch dorthin).

## Architektur

- **Frontend** (`src/`): React SPA, State ausschließlich über `useReducer`/`useState` plus `localStorage` für Projekt-Fortschritt und Notizen – keine Datenbank, kein Login.
- **Backend** (`server/`): Minimaler Express-Proxy zu Claude (`claude-sonnet-4-6`). Hält den API-Key serverseitig und erzwingt strukturierte JSON-Antworten (`output_config.format`) für jede Aufgabe (Material-Analyse, Chat-Erklärung, Verständnis-Hinweis, Verständnis-Bewertung).

## Design-Prinzipien

Dunkler Hintergrund, ein warmer Goldakzent, große Schrift (≥18px), maximal ein aktionsforderndes Element pro Bildschirm, kurze Textabschnitte, warme statt technische Fehlermeldungen. Details siehe `server/prompts.js` (System-Prompts) und `src/styles/`.

## Deployment (Render)

Der Live-Stand läuft auf Render. Auto-Deploy ist laut Eigentümer ausgeschaltet (Stand 28.12.2026): Ein Push auf `main` geht nicht von selbst live, ausgeliefert wird von Hand im Dashboard. Merge-Commits tragen zur Sicherheit trotzdem `[skip render]`. Im Render-Dashboard unter "Environment" müssen gesetzt sein:

| Variable | Wert | Wozu |
|---|---|---|
| `ANTHROPIC_API_KEY` | dein Anthropic-Key | KI-Aufrufe |
| `NODE_ENV` | `production` | Production-Modus (Security-Header, Rate-Limits, `dist/` ausliefern) |
| `FRONTEND_URL` | öffentliche URL der App, z. B. `https://lumo-app-pbgc.onrender.com` | CORS-Whitelist – fehlt sie, scheitern alle Browser-Anfragen |
| `DB_PATH` | beschreibbares Verzeichnis | Ablageort der SQLite-Datei `lumo.db` – fehlt sie, bricht der Server beim Start ab |
| `YOUTUBE_API_KEY` | optional | eingebettete Video-Vorschläge |
| `DAILY_AI_BUDGET_USD` | optional, Standard `3` | Tagesbudget für KI-Aufrufe in US-Dollar |

**Tagesbudget:** Ist es erreicht, antworten die KI-Routen bis zum nächsten UTC-Tag mit „Lumo macht für heute Pause. Morgen geht es weiter." (HTTP 503). Sync, Speichern und Health laufen weiter. Bei 80 % steht eine Zeile `[AI-BUDGET]` im Log. **Der Zähler liegt nur im Arbeitsspeicher: Jeder Neustart und jedes Deploy setzt ihn auf 0 zurück** (auf Render Free auch nach dem Einschlafen), und mehrere Instanzen zählen getrennt. Abgebrochene Aufrufe werden geschätzt. Die Rechnung ist eine Näherung; die letzte Grenze bleibt das Limit in der Anthropic-Console.

Umschalt-Schritte auf eine Persistent Disk: `docs/RENDER-PERSISTENCE.md`.

**Achtung Datenverlust:** Auf Render Free ist das Dateisystem flüchtig. Mit `DB_PATH=/tmp` gehen bei **jedem Deploy und Neustart** alle serverseitig gespeicherten Lernstände, Sessions und Free-Limit-Zähler verloren. Die Daten im Browser der Nutzer (IndexedDB/localStorage) bleiben erhalten. Vor einem öffentlichen Launch braucht es eine Persistent Disk (kostenpflichtig, dann z. B. `DB_PATH=/data`) oder eine externe Datenbank.

## Deployment (Railway.app)

Production-Modus: **ein einziger Prozess** – Express liefert sowohl die API als auch den fertigen Frontend-Build aus (`dist/`) über denselben Origin. Dadurch gibt es kein CORS-Problem und keinen zweiten Server, der separat konfiguriert werden müsste.

1. **Repo vorbereiten** (falls noch nicht geschehen): Projekt in ein Git-Repository packen und auf GitHub pushen.
   ```bash
   git init
   git add .
   git commit -m "Initial commit"
   ```
   `.env` wird durch `.gitignore` automatisch ausgeschlossen – der API-Key landet nie im Repo.
2. **Neues Projekt auf [railway.app](https://railway.app)**: "New Project" → "Deploy from GitHub repo" → dieses Repo auswählen.
3. **Umgebungsvariable setzen**: im Railway-Dashboard unter "Variables":
   - `ANTHROPIC_API_KEY` = dein Anthropic-Key
   
   `PORT` und `NODE_ENV` müssen **nicht** manuell gesetzt werden – Railway vergibt `PORT` automatisch, und `npm start` setzt `NODE_ENV=production` selbst.
4. **Build & Start**: Railway erkennt `railway.json` und nutzt Nixpacks automatisch:
   - Build: `npm run build` (baut den Vite-Frontend nach `dist/`)
   - Start: `npm start` (startet Express im Production-Modus, liest `PORT` aus der Railway-Umgebung, serviert `dist/` statisch und beantwortet `/api/*`)
5. Railway vergibt eine öffentliche URL (unter "Settings" → "Networking" → "Generate Domain") – fertig.

**Lokal die Production-Variante testen**, bevor du deployst:
```bash
npm run build
npm start
```
Öffne `http://localhost:3001` (nicht 5173 – dort läuft im Production-Modus kein separater Vite-Server mehr).
