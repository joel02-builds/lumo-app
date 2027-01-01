import path from 'path';
import { fileURLToPath } from 'url';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import { mountRateLimits, refundAnalyzeAttempt, analyzeRefund } from './rateLimits.js';
import { createAnalyzeGate } from './analyzeGate.js';
import { fetchWithPdfs, withPdfMarks } from './pdfWire.js';
import { announcedBytes, cleanUp, createByteBudget, readAnalyzeBody } from './analyzeBody.js';
import { createAnalyzeJobs, isJobNumber } from './analyzeJobs.js';
import { isLongMaterial } from '../src/utils/material.js';
import { secondTryMs } from './secondTry.js';
import { applySources, cardsUserContent } from './cardSources.js';
import Anthropic from '@anthropic-ai/sdk';
import {
  initDB,
  createNewUser,
  loadUserState,
  saveUserState,
  deleteUserState,
  updateStreak,
  createSession,
  validateSession,
  revokeSession,
  migrateLegacySession,
  IS_RAILWAY,
  FREE_BLOCK_LIMIT,
  getBlocksAnalyzedTotal,
  incrementBlocksAnalyzed,
} from './db.js';
import {
  MAX_TOTAL_FILE_SIZE,
  tooLargeText,
  MAX_MATERIAL_CHARS,
  isDocxFile,
  truncateMaterialText,
  processLumoResponse,
  normalizeMisconceptions,
  normalizeCardMisconception,
  escapeLernmaterialTags,
  validateAnalyzeData,
  dropPlaceholderBlocks,
  hasReadableText,
  isPdfFile,
  NO_MATERIAL_TEXT,
  noContentText,
} from './materialUtils.js';
import {
  getAnalyzeSystem,
  analyzeSchema,
  EXPLAIN_CHAT_SYSTEM_SIMPLE,
  EXPLAIN_CHAT_SYSTEM_DETAILED,
  getExplainChatSystem,
  explainChatSchema,
  UNDERSTANDING_HINT_SYSTEM,
  understandingHintSchema,
  EVALUATE_UNDERSTANDING_SYSTEM,
  evaluateUnderstandingSchema,
  getCardSystem,
  cardSchema,
  EVALUATE_CARD_ANSWER_SYSTEM,
  evaluateCardAnswerSchema,
  getLernzettelSystem,
  lernzettelSchema,
  REEXPLAIN_SYSTEM,
  reexplainSchema,
  TERM_EXPLAIN_SYSTEM,
  termExplainSchema,
  CONCEPT_MAP_SYSTEM,
  conceptMapSchema,
  FLASHCARD_SYSTEM,
  flashcardSchema,
  YOUTUBE_SEARCH_SYSTEM,
  youtubeSearchSchema,
} from './prompts.js';
import { sanitizeClientError } from './clientError.js';
import { cleanSync, planSave } from './progressGuard.js';
import { classifyAiError, userMessageFor, FRIENDLY_ERROR, TIMEOUT_ERROR } from './aiErrors.js';
import { cacheControlFor, REVALIDATE_CACHE } from './cachePolicy.js';
import { createAiBudget, limitFromEnv, costUsd, estimateInputTokens, estimateTokensFromChars } from './aiBudget.js';
import { inspectPdf, pdfTokenEstimate, MAX_PDF_PAGES, PDF_TOO_MANY_PAGES_TEXT, PDF_TOTAL_PAGES_TEXT, PDF_UNREADABLE_TEXT } from './pdfPages.js';
import {
  validate,
  ANALYZE_REQ,
  EXPLAIN_CHAT_REQ,
  UNDERSTANDING_HINT_REQ,
  EVALUATE_UNDERSTANDING_REQ,
  GENERATE_CARDS_REQ,
  EVALUATE_CARD_ANSWER_REQ,
  CLIENT_ERROR_REQ,
  GENERATE_LERNZETTEL_REQ,
  REEXPLAIN_REQ,
  EXPLAIN_TERM_REQ,
  GENERATE_CONCEPT_MAP_REQ,
  GENERATE_FLASHCARDS_REQ,
  YOUTUBE_VIDEOS_REQ,
} from './validation.js';
import { flashcardUserContent, applyCoverage } from './flashcardPrompt.js';
import { enforceCardRules } from './cardRules.js';
import { keepToMaterial } from './materialGuard.js';
import { forModel, fromModel } from './quotes.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const MODEL = 'claude-sonnet-4-6';

// Kein separates Start-Skript-Tool (z. B. cross-env) mehr nötig, um NODE_ENV zu
// setzen: ohne gesetzten Wert gilt lokal "development" als sicherer Default.
if (!process.env.NODE_ENV) process.env.NODE_ENV = 'development';

// "Sind wir wirklich in Production?" IS_RAILWAY aus db.js importiert —
// keine doppelte Erkennungslogik mehr. db.js prüft die vier dokumentierten
// Railway-Plattformvariablen (Stand Nov 2025, docs.railway.com/variables/reference).
const isProd = process.env.NODE_ENV === 'production' || IS_RAILWAY;

// dotenv nur lokal laden: in Production (z. B. Railway) liefert die Plattform
// Umgebungsvariablen bereits direkt in process.env, bevor der Prozess überhaupt
// startet. dotenv würde einen dort schon gesetzten Wert ohnehin nie überschreiben
// (es füllt nur fehlende Werte auf) – das Laden hier ganz wegzulassen macht aber
// klarer, dass process.env in Production die einzige Quelle der Wahrheit ist.
if (!isProd) {
  await import('dotenv/config');
}

// Diagnose-Logging NACH dem dotenv-Schritt, damit es überall (lokal wie in
// Production) den tatsächlichen Endzustand von process.env zeigt.
console.log('PORT:', process.env.PORT);
console.log('NODE_ENV:', process.env.NODE_ENV);
// Diagnose: Railway-Erkennung über dokumentierte Plattformvariablen
console.log('RAILWAY_ENVIRONMENT_ID:', process.env.RAILWAY_ENVIRONMENT_ID);
console.log('RAILWAY_ENVIRONMENT_NAME:', process.env.RAILWAY_ENVIRONMENT_NAME);
// F008: Kein Log über die Existenz des API-Keys mehr (stand in jedem Produktions-Log).
// Fehlt der Key, warnt der Start-Block unten – das reicht fürs Deployen.
// Nur die Namen, keine Werte – ausschließlich in Entwicklung, da die vollständige
// ENV-Key-Liste in Production nicht benötigt wird und unnötige Offenlegung birgt.
// isProd ist bereits in Zeile 74 definiert (NODE_ENV === 'production' || IS_RAILWAY).
if (!isProd) {
  console.log('Verfügbare ENV Keys:', Object.keys(process.env).join(', '));
}

// In Produktion (z. B. Railway) gibt es keinen separaten Frontend-Dev-Server mehr –
// Express ist der einzige Prozess, und die Plattform verlangt, dass er auf dem von
// ihr vergebenen PORT lauscht. Im Dev-Modus ist PORT dagegen unzuverlässig: lokale
// Dev-/Preview-Tools setzen ihn oft schon für den Frontend-Server, was hier zu einer
// Portkollision führt – deshalb dort bewusst LUMO_API_PORT statt PORT.
const PORT = isProd ? process.env.PORT || 3001 : process.env.LUMO_API_PORT || 3001;

// FRIENDLY_ERROR / TIMEOUT_ERROR und die übrigen Meldungen je Fehlerklasse: server/aiErrors.js
const CLAUDE_TIMEOUT_MS = 55000; // knapp unter dem 60s-Timeout des Frontends (H-02)
// Nur /api/generate-cards: 4–5 Karten brauchen mehr Platz, und der erste Aufruf nach einer
// Schema-Änderung oder 24 h Pause wartet laut Messung (2026-11-30) 27–34 s auf das erste Token.
// Bei 1.500 Tokens waren 7 von 8 Test-Antworten abgeschnitten. Client: 95 s (src/api/lumo.js);
// Cloudflare wartet standardmäßig 125 s auf die Antwort (Connection limits, Stand 2026-11-13).
const CARDS_TIMEOUT_MS = 90000;
const CARDS_MAX_TOKENS = 2500;
// Nur analyze: Sie darf bis zu ANALYZE_MAX_TOKENS schreiben. Gemessen schrieb das Modell 32 bis 94 Tokens je Sekunde; bei 40 sind das
// 200 s, dazu bis zu 34 s bis zum ersten Token (siehe oben). An einer offenen Verbindung hängt das nicht mehr: Die Analyse ist ein
// Auftrag, den die App abholt (analyzeJobs.js). Zusammen mit der Wartezeit davor muss sie in dessen Lebensdauer passen.
export const ANALYZE_TIMEOUT_MS = 240000;
export const ANALYZE_MAX_TOKENS = 8000;

// DB initialisieren — non-blocking, App läuft auch ohne DB
initDB();

const COOKIE_NAME = 'lumo_uid';
const COOKIE_MAX_AGE = 365 * 24 * 60 * 60 * 1000; // 1 Jahr

// ─── Session-Token Regex ──────────────────────────────────────────────────
// Neues Format: 32 Byte hex = 64-char Kleinbuchstaben-String
const SESSION_TOKEN_RE = /^[0-9a-f]{64}$/;
// Legacy-Format: UUID v4 (alte lumo_uid-Werte waren direkt UUIDs)
const LEGACY_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const app = express();

// E-01: Trust Proxy für Render + Cloudflare
// Annahme: Client → Cloudflare → Render → App. Ein Produktions-Log (2026-11-24) zeigte:
//   socket = 127.0.0.1, XFF = "<Client>, <Cloudflare-Edge>, <interne Render-IP>"
// proxy-addr liest von rechts: [socket, Render-intern, Cloudflare-Edge, Client]
// → trust proxy 3 ergibt req.ip = Client. Mit 2 war es die wechselnde Cloudflare-Edge:
// Die IP-Limits zählten dann je Edge statt je Client.
// Fälschungsschutz: Cloudflare HÄNGT an ein mitgeschicktes XFF an; Einträge des Clients stehen
// links von seiner echten Adresse und werden nicht gelesen. Das gilt nur, solange jede Anfrage
// genau diese Kette durchläuft. Bei Hosting-Wechsel neu prüfen (tests/trust-proxy.test.js).
app.set('trust proxy', 3);

// S-02: HTTP Security Headers via Helmet
// Helmet setzt eine sichere Basis für HTTP-Headers. Die CSP wird nach den
// tatsächlich benötigten Quellen kalibriert (kein Wildcard, kein unsafe-eval
// in Production).
//
// CSP-Quellen analysiert aus:
//   - Google Fonts: fonts.googleapis.com (Stylesheets) + fonts.gstatic.com (Schriften)
//   - YouTube-Embeds: youtube-nocookie.com/embed/* (YoutubePanel.jsx, frame-src; F004)
//   - Service Worker (PWA, Production): worker-src 'self'
//   - Vite-HMR (Development): benötigt eval für ESM-Hot-Module-Replacement
//   - API: 'self' (gleicher Origin in Production; proxy in Dev via Vite)
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc:  ["'self'"],
      scriptSrc:   isProd
        // Production: kein eval, kein unsafe-inline (Vite-Build hat Content-Hashes)
        // 'self' reicht für den statisch ausgelieferten Bundle
        ? ["'self'"]
        // Dev: Vite-HMR und React-Devtools brauchen 'unsafe-eval' + 'unsafe-inline'
        : ["'self'", "'unsafe-inline'", "'unsafe-eval'"],
      // F005: Schriften sind selbst gehostet (public/fonts) – kein Google mehr in style-src/font-src.
      styleSrc:    ["'self'", "'unsafe-inline'"],
      fontSrc:     ["'self'"],
      imgSrc:      ["'self'", "data:", "blob:", "https:"],
      // YouTube-Embeds aus YoutubePanel.jsx
      frameSrc:    ["https://www.youtube-nocookie.com"],
      // API-Calls: gleicher Origin (Production) bzw. localhost-proxy (Dev)
      connectSrc:  isProd
        ? ["'self'"]
        : ["'self'", "ws://localhost:*", "http://localhost:*"],
      // Service Worker (PWA in Production), keine Worker in Dev (devOptions.enabled: false)
      workerSrc:   ["'self'", "blob:"],
      objectSrc:   ["'none'"],
      baseUri:     ["'self'"],
      formAction:  ["'self'"],
      // Upgrade-Requests zu HTTPS nur in Production
      ...(isProd ? { upgradeInsecureRequests: [] } : {}),
    },
  },
  // Referrer-Policy: nur Origin senden, keine vollständige URL
  referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  // X-Frame-Options: DENY (kein Einbetten als iframe, außer youtube.com per CSP)
  frameguard: { action: 'deny' },
  // HSTS: nur in Production mit einem Jahr Laufzeit
  hsts: isProd ? { maxAge: 31536000, includeSubDomains: true, preload: true } : false,
  // X-Content-Type-Options: nosniff (immer)
  noSniff: true,
  // X-DNS-Prefetch-Control: off (Privacy)
  dnsPrefetchControl: { allow: false },
  // Cross-Origin-Embedder-Policy: deaktiviert (YouTube-Embeds brauchen Ausnahmen)
  crossOriginEmbedderPolicy: false,
}));

// F019: Permissions-Policy. Helmet 8.x hat dafür keine Option mehr (permissionsPolicy
// wurde entfernt), deshalb ein eigener Header. Gesperrt wird nur, was Lumo nie braucht
// (Kamera, Standort, Zahlung, USB); das Mikrofon bleibt für die Spracheingabe
// (useSpeechInput / Web Speech API) auf der eigenen Origin erlaubt.
// Bewusst NICHT eingeschränkt: autoplay, clipboard-write, encrypted-media, accelerometer,
// gyroscope, fullscreen – das YouTube-Embed (youtube-nocookie.com) bekommt sie über sein
// allow-Attribut; eine Sperre hier würde es still kaputtmachen.
export const PERMISSIONS_POLICY = 'camera=(), microphone=(self), geolocation=(), payment=(), usb=()';
app.use((_req, res, next) => {
  res.setHeader('Permissions-Policy', PERMISSIONS_POLICY);
  next();
});

// P0-SEC-01: CORS Whitelist statt origin:true (any-origin war ein Sicherheitsproblem)
const ALLOWED_ORIGINS = [
  process.env.FRONTEND_URL,
  'http://localhost:5173',
  'http://localhost:4173',
].filter(Boolean);

// CORS gilt NUR für die API (app.use('/api', …)), nie für die ausgelieferte Seite und ihre statischen
// Dateien. Vorher lief die Whitelist über alle Pfade: Eine Origin außerhalb von FRONTEND_URL (www/Apex,
// zweite Domain, onrender.com-Adresse) oder ein fehlendes FRONTEND_URL in Produktion ergab HTTP 500 für
// index.html, JS, CSS, Manifest und Icons – eine leere Seite. Module-Skripte senden einen Origin-Header,
// auch bei Aufruf von der eigenen Adresse. Statische Dateien sind öffentlich; die Whitelist schützt, wer die
// API-Antworten im Browser lesen darf, und die bleibt streng.
//
// S-03: CORS Null-Origin absichern
// Zuvor wurde jede Anfrage ohne Origin-Header stillschweigend durchgelassen.
// Das ermöglichte direkten Server-Zugriff von curl, Postman, Server-zu-Server-
// Calls und Sandboxed-iframes (null-origin). Nur /api/health darf ohne Origin
// aufgerufen werden (Uptime-Monitoring, Load-Balancer-Checks).
app.use('/api', cors({
  origin: (origin, callback) => {
    // S-03-FIX: kein implizites Zulassen von Origin-losen Requests mehr.
    // Ohne Origin-Header: CORS-Header werden nicht gesetzt (kein Allow-Origin).
    // Browser-Requests brauchen immer einen Origin-Header → kein Einfluss auf
    // normalen Betrieb. Direktzugriffe ohne Origin werden nicht blockiert —
    // sie erhalten nur keinen Access-Control-Allow-Origin-Header.
    if (!origin) return callback(null, false);
    if (ALLOWED_ORIGINS.includes(origin)) return callback(null, true);
    callback(new Error(`CORS: Origin ${origin} not allowed`));
  },
  credentials: true, // für Cookie-Handling nötig
}));
app.use(cookieParser());
// P-BE-05: Globaler Body-Parser überspringt /api/analyze POST und /api/state POST.
// Admission Control muss BEFORE dem Body gelesen wird greifen.
// Die Route-Handler bringen ihren eigenen route-spezifischen Parser mit.
app.use((req, res, next) => {
  if (req.method === 'POST' && req.path === '/api/analyze') return next();
  if (req.method === 'POST' && (req.path === '/api/state' || req.path === '/api/state/replace')) return next();
  express.json({ limit: '100kb' })(req, res, next);
});

// ─── Session-Middleware ───────────────────────────────────────────────────
// Validiert Session-Tokens und bindet req.userId.
// Löst Legacy-UUIDs transparent auf (Migration alter lumo_uid-Cookies).
// Erstellt bei Bedarf eine neue anonyme Session.
// Immer vor API-Routen.
app.use('/api/', (req, res, next) => {
  try {
    const cookieVal = req.cookies?.[COOKIE_NAME];
    let userId = null;
    let newToken = null;

    // ePrivacy: lumo_uid ist kein technisch notwendiges Cookie. Eine NEUE
    // anonyme Session (und damit ein Cookie) entsteht deshalb nur auf den
    // Sync-Routen /api/state*, die der Client ausschließlich nach erteilter
    // Einwilligung aufruft. Alle anderen Routen (auch /api/health und die
    // KI-Routen) lesen ein vorhandenes Cookie, setzen aber nie eines.
    // Folge: wer "Nur lokal" wählt, hat serverseitig keine Identität.
    // „Serverdaten löschen“ (DELETE) geht auch ohne Einwilligung: Nach dem Leeren des Geräts kann hier noch
    // etwas liegen. Löschen legt aber nie etwas an und setzt nie ein Cookie.
    const maySetCookie = req.method !== 'DELETE' && (req.path === '/state' || req.path.startsWith('/state/'));
    const startAnonymousSession = () => {
      if (!maySetCookie) return;
      userId = createNewUser();
      newToken = userId ? createSession(userId) : null;
    };

    if (cookieVal && SESSION_TOKEN_RE.test(cookieVal)) {
      // ── Neues Format: Session-Token ──────────────────────────────────────
      userId = validateSession(cookieVal);
      if (!userId) {
        // Token unbekannt oder widerrufen → neue anonyme Session (nur auf Sync-Routen)
        startAnonymousSession();
      }
      // Kein Cookie-Refresh bei gültigem Token (spart unnötige Writes)

    } else if (cookieVal && LEGACY_UUID_RE.test(cookieVal)) {
      // ── Legacy-Format: UUID-Cookie (transparente Migration) ───────────────
      const migrated = migrateLegacySession(cookieVal);
      if (migrated) {
        // Bekannter Legacy-User → neues Token ausstellen
        userId = migrated.userId;
        newToken = migrated.token;
      } else {
        // Unbekannte UUID ODER bereits migrierter User (session_hash ≠ NULL):
        // Kein Zugriff → neue anonyme Session. Verhindert UUID-Injection.
        startAnonymousSession();
      }

    } else {
      // ── Kein Cookie oder unbekanntes Format → neue anonyme Session ────────
      startAnonymousSession();
    }

    if (newToken && req.method !== 'DELETE') {
      res.cookie(COOKIE_NAME, newToken, {
        maxAge: COOKIE_MAX_AGE,
        httpOnly: true,
        sameSite: isProd ? 'strict' : 'lax',
        secure: isProd,
      });
    }

    req.userId = userId;
  } catch {
    // Middleware nie crashen lassen
  }
  next();
});

// ─────────────────────────────────────────────────────────────────────────────
// Rate Limiting – schützt vor Missbrauch und unkontrollierten API-Kosten
//
// Warum wichtig: Ohne Rate-Limiting könnte jeder, der die URL kennt,
// beliebig viele Anthropic-API-Calls auslösen. Bei einem Beta-Rollout mit
// Studierenden kann das schnell teuer werden.
//
// Werte und Begründung: server/rateLimits.js (Analyse je Sitzung und je IP, eigenes Limit für
// den Sync, Health ausgenommen).
//
// In Production aktiviert; lokal deaktiviert damit Dev-Reload nicht blockiert.
// ─────────────────────────────────────────────────────────────────────────────
if (isProd) {
  mountRateLimits(app);
}
// ─────────────────────────────────────────────────────────────────────────────

// H-03: maxRetries: 0 — keine automatischen Wiederholungsversuche.
// Standard wären 2 Retries, die bei Verbindungsfehlern bis zu 3 API-Aufrufe
// und entsprechende Kosten verursachen können. Fehler sollen kontrolliert und
// verständlich an den Client gelangen, nicht unkontrolliert wiederholt werden.
let _client = new Anthropic({ timeout: CLAUDE_TIMEOUT_MS, maxRetries: 0, fetch: fetchWithPdfs }); // liest ANTHROPIC_API_KEY aus der Umgebung

// Nur für Integrationstests: ermöglicht das Injizieren eines Mock-Clients,
// damit keine echten Anthropic-API-Aufrufe ausgelöst werden.
// In Production niemals aufrufen.
export function __setClientForTesting(c) { _client = c; }

// Tagesbudget (server/aiBudget.js): gilt für alles, was durch askLumo läuft – also nur für die
// KI-Routen. Zähler im Arbeitsspeicher, ein Neustart setzt ihn zurück.
let aiBudget = createAiBudget({ limitUsd: limitFromEnv(process.env.DAILY_AI_BUDGET_USD) });
// Nur für Tests: Budget mit eigener Grenze und Uhr einsetzen.
export function __setAiBudgetForTesting(b) { aiBudget = b; }

// Nur für Integrationstests: wie viele Analysen laufen und warten.
// Ermöglicht direkte Slot-Zähler-Assertions ohne White-Box-Zugriff auf Closures.
// In Production niemals aufrufen.
export function __getActiveAnalyzeCountForTesting() { return analyzeJobs.running(); }
export function __getWaitingAnalyzeCountForTesting() { return analyzeJobs.waiting(); }
export function __getUploadCountForTesting() { return uploadGate.active(); }
export function __getAnalyzeJobCountForTesting() { return analyzeJobs.size(); }
/** Alle Aufträge vergessen, wie nach einem Neustart. */
export function __clearAnalyzeJobsForTesting() { analyzeJobs.clear(); }

// Eine Logzeile je KI-Antwort – NUR technische Felder (Route, stop_reason, Tokens, Dauer,
// Fehlerklasse). Nie Inhalte, Dateinamen, IP, Cookie oder Nutzer-Kennung, auch keinen
// Fehlertext der API. Dient dazu, bei "es war so langsam / Fehler" zu sehen, was passiert ist.
function logAiCall({ route, startedAt, response = null, err = null, firstTokenMs = null, extra = null }) {
  const entry = {
    route: route || null,
    stop_reason: response?.stop_reason ?? null,
    input_tokens: response?.usage?.input_tokens ?? null,
    output_tokens: response?.usage?.output_tokens ?? null,
    ms: Date.now() - startedAt,
    // Trennt "Warten auf den Anfang" (Warteschlange, Schema-Vorbereitung) vom Schreiben der Antwort.
    ms_first_token: firstTokenMs,
    klass: err ? classifyAiError(err) : null,
    status: Number.isInteger(err?.status) ? err.status : null,
    // Zusatz einer Route, nur Zahlen (z. B. invalid_covers).
    ...extra,
  };
  console.log('[AI]', JSON.stringify(entry));
}

/**
 * Kosten eines Aufrufs ohne fertige Antwort.
 *   Hatte die Antwort begonnen: echte Eingabe-Tokens + Ausgabe aus der empfangenen Länge.
 *   Hat die API abgelehnt (HTTP-Status, z. B. 400/429/529): nichts.
 *   Abbruch, Timeout oder Verbindungsfehler davor: die geschätzte Eingabe (lieber zu viel).
 */
function estimateAbortedCost({ err, startUsage, receivedChars, estimatedInput }) {
  if (startUsage) {
    const output = Math.max(startUsage.output_tokens || 0, estimateTokensFromChars(receivedChars));
    return costUsd({ ...startUsage, output_tokens: output });
  }
  if (Number.isInteger(err?.status)) return 0;
  return costUsd({ input_tokens: estimatedInput });
}

/**
 * Ein KI-Aufruf für eine Route. War die Antwort kein lesbares JSON oder endet ein Text mitten in einem Zitat, genau ein zweiter
 * Versuch in derselben Zeitgrenze (secondTry.js). Hilft auch der nicht, gilt die Antwort ohne den angebrochenen Satz (err.rest),
 * außer die Route will nur ganze Texte (wholeOnly): Halber Lernstoff wäre schlimmer als eine ruhige Meldung.
 */
async function askLumo(options = {}) {
  const startedAt = Date.now();
  let failed;
  try {
    return await askOnce(options);
  } catch (err) { failed = err; }
  let rest = failed.rest;
  const timeoutMs = secondTryMs(failed, Date.now() - startedAt, options.timeoutMs ?? CLAUDE_TIMEOUT_MS);
  if (timeoutMs) {
    try {
      return await askOnce({ ...options, timeoutMs });
    } catch (err) { failed = err; rest = err.rest ?? rest; }
  }
  if (!rest || options.signal?.aborted) throw failed;
  return rest();
}

async function askOnce({ route, system, userContent, schema, maxTokens = 2048, signal: externalSignal, timeoutMs = CLAUDE_TIMEOUT_MS, knownFileTokens = null, material = null, finish = null, wholeOnly = false } = {}) {
  // P-BE-07: Globales Concurrency-Gate — wirft AiCapacityError wenn MAX_CONCURRENT_AI erreicht.
  if (_activeAiCalls >= MAX_CONCURRENT_AI) {
    const e = new Error('ai_at_capacity');
    e.name = 'AiCapacityError';
    throw e;
  }
  _activeAiCalls++;

  // H-03: AbortController deckt den vollständigen Anfragelebenszyklus ab:
  // Verbindungsaufbau, Streaming und finalMessage() laufen alle unter einer Deadline.
  // Der SDK-Timeout (timeout: CLAUDE_TIMEOUT_MS) schützt nur die initiale
  // HTTP-Verbindung; dieser setTimeout schützt die Gesamtdauer.
  const abortController = new AbortController();
  let timedOut = false;
  const timeoutId = setTimeout(() => {
    timedOut = true;
    abortController.abort();
  }, timeoutMs);

  // Optionalen externen Abbruch-Signal (z. B. Client-Disconnect) weiterleiten.
  // Trennung: timedOut bleibt false, damit Client-Abbrüche keine Timeout-Meldung auslösen.
  if (externalSignal) {
    if (externalSignal.aborted) {
      clearTimeout(timeoutId);
      const e = new Error('client_aborted');
      e.name = 'ClientAbortError';
      throw e;
    }
    externalSignal.addEventListener('abort', () => abortController.abort(), { once: true });
  }

  const startedAt = Date.now();
  // Das Modell sieht Zitate nur als »…« und schreibt sie auch so: Ein gerades " beendete sonst mitten im Satz das Textfeld (quotes.js).
  const message = forModel(userContent);
  const hasFile = Array.isArray(userContent) && userContent.some((part) => part?.type !== 'text');
  let response = null;
  let firstTokenMs = null;
  // Für das Tagesbudget: settle() ersetzt die Reservierung durch die echten Kosten.
  let settle = null;
  let estimatedInput = 0;
  let startUsage = null; // aus message_start: echte Eingabe-Tokens, auch wenn der Aufruf abbricht
  let receivedChars = 0; // nur die Länge, für die Schätzung abgebrochener Antworten
  try {
    estimatedInput = estimateInputTokens({ system, userContent: message, schema, knownFileTokens });
    // Wirft AiBudgetError oder AiBudgetBusyError, bevor etwas an Anthropic geht.
    settle = aiBudget.reserve(costUsd({ input_tokens: estimatedInput, output_tokens: maxTokens }));
    // SDK-Dokumentation v0.117.1: RequestOptions.signal?: AbortSignal wird
    // als zweites Argument an stream() übergeben und in MessageStream.ts
    // auf stream.controller.abort() weitergeleitet.
    const stream = _client.messages.stream({
      model: MODEL,
      max_tokens: maxTokens,
      system,
      messages: [{ role: 'user', content: message }],
      output_config: { format: { type: 'json_schema', schema } },
    // timeout je Anfrage: Das SDK hat eine eigene Frist bis zum Antwortbeginn (Client-Standard
    // 55 s) und würde sonst vor einem längeren Wecker abbrechen.
    }, { signal: abortController.signal, timeout: timeoutMs });
    // Vom Inhalt werden nur Zeitpunkt und Länge benutzt, nie der Text selbst.
    // (Die Mock-Clients einiger Tests haben kein on().)
    stream.on?.('streamEvent', (event) => {
      if (event?.type === 'message_start') startUsage = event.message?.usage ?? null;
      if (event?.type !== 'content_block_delta') return;
      if (firstTokenMs === null) firstTokenMs = Date.now() - startedAt;
      receivedChars += event.delta?.text?.length ?? 0;
    });
    response = await stream.finalMessage();
    clearTimeout(timeoutId);
    settle(costUsd(response?.usage));
    // finish: Nachbearbeitung einer Route vor der Logzeile, damit es bei EINER [AI]-Zeile je Antwort bleibt.
    const parsed = fromModel(processLumoResponse(response), !hasFile, userContent);
    // material: der Stoff dieser Anfrage. Sätze über ADHS, die darin kein Gegenstück haben, entfallen (materialGuard.js).
    const checked = keepToMaterial(parsed.data, material);
    const { data, log } = finish ? finish(checked.data) : { data: checked.data };
    if (parsed.cut) {
      // rest ist eine Funktion, damit der Inhalt nie in einem Log landet
      throw Object.assign(new Error('broken_quote'), {
        shape: { ...checked.log, ...log, broken_quotes: parsed.cut },
        rest: wholeOnly && parsed.sure ? undefined : () => data,
      });
    }
    logAiCall({ route, startedAt, response, firstTokenMs, extra: { ...checked.log, ...log } });
    return data;
  } catch (err) {
    clearTimeout(timeoutId);
    // Noch nicht abgerechnet, also keine fertige Antwort: schätzen (settle zählt nur einmal).
    settle?.(estimateAbortedCost({ err, startUsage, receivedChars, estimatedInput }));
    // Fehler (auch max_tokens aus processLumoResponse) mit Klasse loggen; bei Timeout: unsere Klasse.
    // Ist der Nutzer gegangen, zählt das Signal, nicht der Fehler: Das SDK wirft APIUserAbortError mit
    // name „Error“, das Log zeigte darum „other“.
    let loggedErr = err;
    if (timedOut) loggedErr = new Error('request_timeout');
    else if (externalSignal?.aborted) loggedErr = Object.assign(new Error('client_aborted'), { name: 'ClientAbortError' });
    logAiCall({ route, startedAt, response, firstTokenMs, err: loggedErr, extra: err?.shape });
    // Nur wenn unser eigener Timer den Abbruch ausgelöst hat, einen
    // Timeout-Fehler werfen — nicht bei Client-Abbruch oder API-Fehlern.
    if (timedOut) {
      throw new Error('request_timeout');
    }
    throw err;
  } finally {
    // P-BE-07: Slot immer freigeben — auch bei Fehler, Timeout oder Client-Abbruch.
    _activeAiCalls--;
  }
}

function describeAnthropicError(err) {
  // Anthropic SDK errors carry status/name/error body beyond err.message.
  return {
    message: err?.message,
    name: err?.name,
    status: err?.status,
    type: err?.error?.type || err?.type,
    requestId: err?.requestID || err?.request_id,
    body: err?.error,
  };
}

const BUDGET_BUSY_RETRY_S = 10;

function sendFriendlyError(res, err) {
  const { status, body } = friendlyError(err);
  // Retry-After auch als HTTP-Header (Standard), nicht nur im JSON-Body.
  if (body.retryAfter) res.set('Retry-After', String(body.retryAfter));
  res.status(status).json(body);
}

/** Fehler → { status, body }, ohne zu senden: Ein Auftrag (analyzeJobs.js) hebt die Antwort auf, bis die App sie abholt. */
function friendlyError(err) {
  // P-BE-07: KI-Kapazität erschöpft → 429 statt 500 (kein Logging nötig, kein API-Fehler)
  if (err?.name === 'AiCapacityError' || err?.message === 'ai_at_capacity') {
    return { status: 429, body: {
      error: 'Gerade lernen viele gleichzeitig. Warte ein paar Sekunden, dann geht es weiter.',
      retryAfter: 5,
    } };
  }

  // Tagesbudget erreicht: kein API-Fehler, nur eine ruhige Meldung. 503, nicht 429 – ein neuer
  // Versuch in ein paar Sekunden hilft nicht.
  if (err?.name === 'AiBudgetError') {
    return { status: 503, body: { error: userMessageFor('budget', err, { isProd }) } };
  }

  // Der Rest des Budgets ist nur für laufende Aufrufe zurückgelegt, nicht ausgegeben: Gleich ist meist wieder Platz.
  if (err?.name === 'AiBudgetBusyError') {
    return { status: 429, body: { error: userMessageFor('budget_busy', err, { isProd }), retryAfter: BUDGET_BUSY_RETRY_S } };
  }

  const details = describeAnthropicError(err);
  console.error('Lumo API-Fehler:', details);

  // Meldung je Fehlerklasse (server/aiErrors.js). max_tokens (H-02) heißt nicht mehr
  // "Material zu umfangreich": Die Ausgabe hängt nicht von der Eingabegröße ab, es ist kein
  // Fehler des Nutzers. "Zu umfangreich" gibt es nur noch bei wirklich zu großer Eingabe (400/413).
  const errorMessage = userMessageFor(classifyAiError(err), err, { isProd });

  const payload = { error: errorMessage };
  if (!isProd) {
    // Nur in Entwicklung: exakter Fehlertext fürs Debugging im Browser sichtbar.
    payload.details = details;
  }
  // Verweigerte Antwort ist keine Störung des Servers: 422 statt 500 (Client zeigt den ruhigen Text).
  return { status: classifyAiError(err) === 'refused' ? 422 : 500, body: payload };
}

// P-BE-05: Concurrency-Limit — je Node-Prozess werden höchstens 3 Anfragen an /api/analyze gleichzeitig eingelesen und höchstens
// 3 Analysen laufen, dahinter je eine Warteschlange (Zahlen und Begründung: server/analyzeGate.js).
// Schützt vor OOM-Kill bei simultanen PDF-Uploads auf Railway (512 MB–1 GB RAM). Vorher bekam jeder weitere Nutzer sofort 429
// (Lasttest #85: 15 von 20 Nutzern scheiterten).
// Hinweis: Dieses Limit gilt pro Node-Instanz. Bei mehreren Railway-Replicas ist kein
// globaler Koordinations-Mechanismus vorhanden — das ist dokumentiert (finding P-BE-05). Auch die Aufträge kennt nur die Instanz,
// die sie angenommen hat.
const uploadGate = createAnalyzeGate();
const analyzeJobs = createAnalyzeJobs();
const analyzeBytes = createByteBudget(); // hochladend, wartend und laufend zusammen (server/analyzeBody.js)
// Nur für Tests:
export function __getHeldAnalyzeBytesForTesting() { return analyzeBytes.held(); }
const ANALYZE_BUSY_RETRY_S = 60;
const ANALYZE_BUSY = { status: 429, body: {
  error: 'Gerade analysiere ich schon mehrere Unterlagen. Versuch es in ein paar Minuten nochmal.', retryAfter: ANALYZE_BUSY_RETRY_S,
} };
/**
 * Eine App-Version von vor den Aufträgen: Sie könnte das Ergebnis nicht abholen, also startet auch keine Analyse. Neu laden allein reicht oft
 * nicht: Der Service Worker liefert wieder die alte Seite, bis man in der Leiste (UpdatePrompt.jsx) auf „Neu laden“ tippt.
 */
const RELOAD_TEXT = 'Es gibt eine neue Version von Lumo. Lade die Seite neu und tippe auf „Neu laden“, falls oben eine Leiste erscheint. Dann kannst du dein Material hochladen.';

// P-BE-07: Globales Limit paralleler KI-Aufrufe über alle Endpunkte.
// Ergänzt P-BE-05 (das nur /api/analyze schützt) um einen gemeinsamen Zähler für alle
// askLumo-Aufrufe (generate-cards, chat, youtube, reexplain, …).
// MAX_CONCURRENT_AI = 5 erlaubt simultane KI-Nutzung mehrerer User ohne vollständige
// Blockierung, begrenzt aber gleichzeitig den Anthropic-API-Druck und RAM-Verbrauch.
let _activeAiCalls = 0;
const MAX_CONCURRENT_AI = 5;
// Nur für Tests:
export function __getActiveAiCallsForTesting() { return _activeAiCalls; }

/**
 * Der KI-Teil einer Analyse als Auftrag. Steht für sich und bekommt nur, was er braucht: Hielte er die Anfrage fest, bliebe das Material
 * im Arbeitsspeicher, bis das Ergebnis abgeholt ist. `run` wirft nie, sein Ergebnis ist die Antwort für die App.
 */
function analyzeWork({ system, userContent, knownFileTokens, material, hasPdfFile, userId, refund, release }) {
  return {
    release, // der belegte Arbeitsspeicher, frei nach dem KI-Aufruf
    busy: () => { refund(); return ANALYZE_BUSY; }, // zu lange gewartet: keine Leistung des Nutzers, zählt nicht
    failed: () => ({ status: 500, body: { error: FRIENDLY_ERROR } }),
    async run(signal) {
      const wire = withPdfMarks(userContent); // die PDFs selbst setzt erst pdfWire.js ein
      userContent = null;
      try {
        const answer = await askLumo({ route: '/api/analyze',
          system,
          userContent: wire.content,
          schema: analyzeSchema,
          maxTokens: ANALYZE_MAX_TOKENS,
          timeoutMs: ANALYZE_TIMEOUT_MS,
          signal, // „Zurück“ und Wortmarke (POST /api/analysis/end)
          knownFileTokens,
          material,
          wholeOnly: true, // aus content entsteht alles Weitere
        });
        // Kein lesbarer Lernstoff (leere Seiten, unlesbarer Scan): Das ist eine Antwort und kein Fehler. Kein neuer Versuch, nichts zählt.
        if (answer?.blocks?.length === 0) {
          refund();
          return { status: 422, body: { error: noContentText(hasPdfFile) } };
        }
        const data = dropPlaceholderBlocks(answer);

        // S-12d: Minimale Strukturvalidierung als Defense-in-Depth.
        // Primäre Schutzmaßnahme ist das API-Schema-Enforcement (output_config).
        // validateAnalyzeData() fängt edge-cases ab (leere blocks[], fehlende
        // Pflichtfelder), die das JSON-Schema theoretisch durchlassen könnte.
        // Wirft bei Fehler → catch-Block → friendlyError → 500 ohne Details.
        validateAnalyzeData(data);

        // S-07: Erfolgreiche Analyse → Server-Zähler inkrementieren
        // Zählt die tatsächlich zurückgegebenen Blöcke, nicht eine vorab-Schätzung.
        // Bei DB-Fehler (incrementBlocksAnalyzed gibt -1) → stille Warnung, kein
        // Block für den Client (Fail-Open-Strategie, da kein Payment-Backend).
        const blockCount = Array.isArray(data?.blocks) ? data.blocks.length : 0;
        // Ohne Sitzung (vor der Einwilligung oder "Nur lokal") gibt es keinen Zähler – das ist kein
        // Fehler. analyze legt bewusst keine Sitzung an. Gewarnt wird nur, wenn es eine gibt.
        if (blockCount > 0 && userId) {
          const newTotal = incrementBlocksAnalyzed(userId, blockCount);
          if (newTotal < 0) {
            console.warn('[analyze] S-07: incrementBlocksAnalyzed fehlgeschlagen (DB offline?)');
          }
        }
        return { status: 200, body: { data } };
      } catch (err) {
        if (err?.name === 'AiBudgetBusyError') refund(); // Lumo bittet selbst um einen neuen Versuch
        if (signal.aborted) return { status: 500, body: {} }; // verlassen: Das holt niemand mehr ab
        return friendlyError(err);
      } finally { wire.release(); }
    },
  };
}

app.post('/api/analyze',
  // 1. Admission Control — BEFORE Body wird eingelesen. Freier Platz: sofort weiter. Sonst warten
  //    (FIFO, höchstens 25 s, höchstens 10 Wartende). Sind alle Plätze bei der KI belegt und die Schlange davor voll, kommt die
  //    Absage sofort und nicht erst nach dem Hochladen. „Gerade voll“ ist keine Leistung des Nutzers:
  //    die Anfrage wird dem Stundenlimit wieder gutgeschrieben.
  async (req, res, next) => {
    const busy = () => {
      refundAnalyzeAttempt(req);
      return res.status(ANALYZE_BUSY.status).set('Retry-After', String(ANALYZE_BUSY_RETRY_S)).json(ANALYZE_BUSY.body);
    };
    if (analyzeJobs.isFull()) return busy();
    // Platz für das Material, bevor es gelesen wird. Der Auftrag übernimmt ihn (req.releaseBytes = null), sonst gibt ihn die Antwort frei.
    req.releaseBytes = analyzeBytes.reserve(announcedBytes(req));
    if (!req.releaseBytes) return busy();
    res.on('close', () => req.releaseBytes?.());
    const ticket = uploadGate.acquire();
    if (ticket.state === 'full') return busy();
    // 'finish': Antwort vollständig gesendet (Normal, Fehler, 403, 400, etc.)
    // 'close': Verbindung vorzeitig getrennt (Client-Abbruch, auch während des Wartens).
    // leave() ist mehrfach aufrufbar: gibt den Platz zurück bzw. verlässt die Warteschlange.
    res.on('finish', ticket.leave);
    res.on('close', ticket.leave);
    const gotSlot = await ticket.wait;
    if (!gotSlot) {
      // Wartezeit abgelaufen (Client noch da) oder Client weg (dann antwortet niemand mehr).
      if (res.writableEnded || res.destroyed) { refundAnalyzeAttempt(req); return undefined; }
      return busy();
    }
    return next();
  },
  // 2. Route-spezifischer Body-Parser — nur nach erfolgreichem Slot-Erwerb
  // Grenze und Lesart: server/analyzeBody.js. Die Grenze folgt aus MAX_TOTAL_FILE_SIZE (src/utils/material.js).
  readAnalyzeBody,
  // Zu groß, kaputt oder mittendrin abgebrochen: Es gab keinen KI-Aufruf, also zählt es nicht.
  (err, req, res, next) => {
    refundAnalyzeAttempt(req);
    if (res.destroyed) return undefined;
    if (err.type === 'entity.too.large') return res.status(413).json({ error: tooLargeText() });
    return next(err);
  },
  // 3. Eigentlicher Handler: prüft alles sofort, startet den Auftrag und antwortet mit seiner Nummer. Eine getrennte Verbindung (Handy
  //    gesperrt, Netz gewechselt, neu geladen) bricht ihn nicht ab, nur POST /api/analysis/end.
  async (req, res) => {
  // S-05: Dateianzahl-Limit
  const MAX_FILES = 5;

  try {
    const { jobId, subject, learningStyle, topic, materialText, fileBase64, fileMediaType, files: filesArray, goalType, goalDate, sprintMode } = req.body || {};

    // F001/F002: topic-Pflichtfeld prüfen — verhindert hängende Requests bei {}
    const _analyzeCheck = validate(ANALYZE_REQ, req.body);
    if (!_analyzeCheck.ok) {
      refundAnalyzeAttempt(req); // abgelehnt vor dem KI-Aufruf: zählt nicht aufs Analyse-Limit
      return res.status(400).json({ error: _analyzeCheck.error });
    }
    if (!isJobNumber(jobId)) {
      refundAnalyzeAttempt(req);
      return res.status(409).json({ error: RELOAD_TEXT });
    }

    // S-07: Free-Block-Limit serverseitig prüfen
    // Lese den server-seitigen Zähler (nicht den Client-bereitgestellten).
    // Bei DB-Ausfall (getBlocksAnalyzedTotal gibt 0 zurück) → Analyse erlaubt
    // (fail-open, da kein Payment-Backend dahintersteht).
    const currentBlocksTotal = getBlocksAnalyzedTotal(req.userId);
    if (currentBlocksTotal >= FREE_BLOCK_LIMIT) {
      return res.status(403).json({
        error: 'Du hast die Blöcke dieser Beta genutzt. Schreib mir an lumo.perceive@gmail.com, wenn du mehr brauchst.',
        limitReached: true,
        blocksAnalyzedTotal: currentBlocksTotal,
        limit: FREE_BLOCK_LIMIT,
      });
    }

    const goalContext =
      goalType === 'exam'
        ? `Der Nutzer lernt für eine Prüfung${goalDate ? ` am ${goalDate}` : ''}.`
        : goalType === 'homework'
          ? `Der Nutzer arbeitet an einer Hausarbeit${goalDate ? ` mit Abgabe am ${goalDate}` : ''}.`
          : 'Der Nutzer möchte das Thema einfach verstehen, ohne festen Termin.';

    const userContent = [];

    // Multi-File: neues `files`-Array (Array von { base64, mediaType, name })
    // Backward-compatible: Einzeldatei über fileBase64/fileMediaType weiterhin unterstützt
    const filesToProcess = filesArray?.length
      ? filesArray
      : fileBase64 ? [{ bytes: fileBase64, mediaType: fileMediaType }] : [];

    // S-05: Dateianzahl-Limit serverseitig prüfen (unabhängig von Client-Validierung)
    if (filesToProcess.length > MAX_FILES) {
      refundAnalyzeAttempt(req);
      return res.status(400).json({
        error: `Zu viele Dateien (max. ${MAX_FILES}). Bitte wähle weniger Dateien aus.`,
      });
    }

    // H-01b: DOCX serverseitig ablehnen — Binärdaten als materialText würden
    // zu garbage-Text führen. Nutzer sollen als PDF exportieren oder Text
    // direkt einfügen. Diese Prüfung verhindert auch das Umgehen der
    // Frontend-Validierung.
    const docxFile = filesToProcess.find(isDocxFile);
    if (docxFile) {
      refundAnalyzeAttempt(req);
      return res.status(400).json({
        error: 'DOCX-Dateien werden nicht unterstützt. Bitte exportiere die Datei als PDF oder füge den Text direkt ein.',
      });
    }

    // H-02/H-05: Größe vor allem anderen prüfen, für alle PDFs zusammen wie im Browser
    const pdfBytes = filesToProcess.filter(isPdfFile).map((f) => f.bytes.length);
    const totalBytes = pdfBytes.reduce((sum, n) => sum + n, 0);
    if (totalBytes > MAX_TOTAL_FILE_SIZE) {
      refundAnalyzeAttempt(req);
      return res.status(400).json({ error: tooLargeText(totalBytes, pdfBytes.length) });
    }

    // Geschätzte Eingabe-Tokens aller PDFs nach Seitenzahl (Budget-Reservierung, server/pdfPages.js)
    let pdfFileTokens = 0;
    let pdfPageSum = 0; // nur, was sich zählen lässt; jede Datei ohne Zahl rechnet das Budget vorsichtig (UNKNOWN_PDF_TOKENS)
    for (const f of filesToProcess) {
      if (isPdfFile(f)) {
        // Seiten und Lesbarkeit prüfen, bevor etwas an Anthropic geht (kostet nichts, zählt nicht
        // aufs Analyse-Limit). Details und Grenzen der Zählung: server/pdfPages.js.
        const pdf = inspectPdf(f.bytes, cleanUp);
        cleanUp(f.bytes.length);
        if (!pdf.ok) {
          refundAnalyzeAttempt(req);
          console.log(`[analyze] PDF abgelehnt: ${pdf.reason}`);
          return res.status(400).json({ error: PDF_UNREADABLE_TEXT });
        }
        if (pdf.pages !== null && pdf.pages > MAX_PDF_PAGES) {
          refundAnalyzeAttempt(req);
          console.log(`[analyze] PDF abgelehnt: ${pdf.pages} Seiten (max. ${MAX_PDF_PAGES})`);
          return res.status(400).json({ error: PDF_TOO_MANY_PAGES_TEXT });
        }
        pdfPageSum += pdf.pages ?? 0;
        if (pdfPageSum > MAX_PDF_PAGES) {
          refundAnalyzeAttempt(req);
          console.log(`[analyze] PDFs abgelehnt: zusammen über ${MAX_PDF_PAGES} Seiten`);
          return res.status(400).json({ error: PDF_TOTAL_PAGES_TEXT });
        }
        pdfFileTokens += pdfTokenEstimate(pdf.pages);
        userContent.push({
          type: 'document',
          source: { type: 'base64', media_type: 'application/pdf', data: f.bytes },
        });
      }
    }

    // Ohne lesbares Material keine KI: Sie erfände sonst Blöcke zum bloßen Thema, und Lumo lehrt nur, was im Material steht.
    const hasPdfFile = filesToProcess.some(isPdfFile);
    if (!hasPdfFile && !hasReadableText(materialText)) {
      refundAnalyzeAttempt(req);
      return res.status(400).json({ error: NO_MATERIAL_TEXT });
    }

    // H-01a: Textlimit auf 32.000 Zeichen erhöht (importiert aus materialUtils.js).
    // Lumo läuft auf Railway — kein 30s-Hard-Limit mehr. Ursprüngliche Länge
    // vor dem Kürzen für serverseitiges Logging erhalten.
    const originalMaterialLength = materialText?.length ?? 0;
    const { text: trimmedMaterialText, truncated: materialTruncated } =
      truncateMaterialText(materialText) || { text: materialText, truncated: false };

    if (materialTruncated) {
      console.log(
        `[analyze] Materialtext gekürzt: ${originalMaterialLength} → ${MAX_MATERIAL_CHARS} Zeichen` +
        ` (${Math.round(MAX_MATERIAL_CHARS / originalMaterialLength * 100)}% verarbeitet)`
      );
    }

    let textPrompt = `Thema/Titel: ${topic || '(kein Titel angegeben)'}\n${goalContext}`;
    if (trimmedMaterialText && trimmedMaterialText.trim()) {
      // S-12: Lernmaterial in XML-Tags einschließen, um die Datengrenze zwischen
      // vertrauenswürdigen System-Anweisungen und nicht-vertrauenswürdigem Nutzermaterial
      // explizit zu markieren. Das System-Prompt referenziert diese Tags.
      //
      // S-12 (Härtung): Strukturell bedeutsame Tags im Materialinhalt escapen,
      // damit ein Materialtext der </lernmaterial> enthält nicht die Tag-Grenze
      // aufbrechen kann. Legitimer Lerninhalt – auch mit Anweisungsformulierungen –
      // wird nicht abgelehnt, sondern nur die zwei konkreten Tags ersetzt.
      const escapedMaterialText = escapeLernmaterialTags(trimmedMaterialText);
      textPrompt += `\n\n<lernmaterial>\n${escapedMaterialText}\n</lernmaterial>`;
    }
    userContent.push({ type: 'text', text: textPrompt });

    const info = {
      // Danach richten sich die Wartetexte. Der Server zählt auch Seiten, die der Browser nicht findet.
      long: isLongMaterial(trimmedMaterialText, pdfPageSum),
      // Wofür bestellt wurde. Nach einem Neuladen kennt die App nur noch die Nummer; `subject` ist ihre eigene Fach-Nummer.
      order: { subject: cut(subject), topic, goalType: cut(goalType), goalDate: cut(goalDate), sprintMode: Boolean(sprintMode), learningStyle: cut(learningStyle) },
    };
    const outcome = analyzeJobs.start(jobId, info, analyzeWork({
      system: getAnalyzeSystem(goalType, Boolean(sprintMode)),
      userContent,
      knownFileTokens: pdfFileTokens > 0 ? pdfFileTokens : null,
      // Ein PDF kennt der Server nicht als Text: dann nicht prüfen
      material: hasPdfFile ? null : [topic, trimmedMaterialText],
      hasPdfFile,
      userId: req.userId,
      refund: analyzeRefund(req),
      release: req.releaseBytes,
    }));
    if (outcome === 'started') req.releaseBytes = null;
    req.body = null; // das Material gehört jetzt dem Auftrag
    if (outcome !== 'started') refundAnalyzeAttempt(req); // dieselbe Nummer noch einmal, schon verlassen oder kein Platz: kein neuer Aufruf
    if (outcome === 'full') return res.status(ANALYZE_BUSY.status).set('Retry-After', String(ANALYZE_BUSY_RETRY_S)).json(ANALYZE_BUSY.body);
    res.status(202).json({ data: { jobId, state: outcome === 'ended' ? 'unknown' : 'accepted', long: info.long } });
  } catch (err) {
    if (!res.headersSent) sendFriendlyError(res, err);
  }
  } // end async handler
); // end app.post('/api/analyze')

const MAX_ORDER_CHARS = 100;
const cut = (value) => (typeof value === 'string' ? value.slice(0, MAX_ORDER_CHARS) : '');

/**
 * Nachfragen: Wie steht es um meinen Auftrag? Die Nummer kommt im Body, nie in der Adresse (Adressen landen in Logs). Eine erfundene, eine
 * abgelaufene und eine aus der Zeit vor einem Neustart sehen gleich aus. Das ist eine Antwort und kein Fehler, darum 200: So verwechselt
 * die App sie nicht mit einer Störung unterwegs.
 */
app.post('/api/analysis/status', (req, res) => {
  const job = isJobNumber(req.body?.jobId) ? analyzeJobs.look(req.body.jobId) : null;
  res.set('Cache-Control', 'no-store').json({ data: job ? { state: job.state, ...job.info, ...(job.result && { result: job.result }) } : { state: 'unknown' } });
});

/** Ergebnis gesichert oder Analyse verlassen: Der Auftrag wird gelöscht, ein laufender KI-Aufruf endet. */
app.post('/api/analysis/end', (req, res) => {
  if (isJobNumber(req.body?.jobId)) analyzeJobs.end(req.body.jobId);
  res.json({ data: { ok: true } });
});

// S-04: Chat-History-Limits
// Unbegrenzte History → unbeschränkte Anthropic-Token-Kosten + mögliche Injections.
// Strategie: Harte Limits, klare Fehlermeldungen, keine stille Kürzung.
const MAX_HISTORY_MESSAGES = 20;   // Max. Nachrichten (Hin + Rück)
const MAX_MESSAGE_CHARS    = 2000; // Max. Zeichen pro Nachricht
const MAX_HISTORY_TOTAL_CHARS = MAX_HISTORY_MESSAGES * MAX_MESSAGE_CHARS; // 40.000

app.post('/api/explain-chat', async (req, res) => {
  try {
    const _explainChatCheck = validate(EXPLAIN_CHAT_REQ, req.body);
    if (!_explainChatCheck.ok) return res.status(400).json({ error: _explainChatCheck.error });

    const { blockTitle, blockContent, difficulty, depth, history } = req.body || {};
    const system = getExplainChatSystem(depth, difficulty);

    // S-04: History-Validierung — Anzahl und Einzelgröße prüfen
    const rawHistory = Array.isArray(history) ? history : [];

    if (rawHistory.length > MAX_HISTORY_MESSAGES) {
      return res.status(400).json({
        error: `Der Chat-Verlauf ist zu lang (max. ${MAX_HISTORY_MESSAGES} Nachrichten).`,
      });
    }

    const oversizedMsg = rawHistory.find(
      (m) => typeof m.text === 'string' && m.text.length > MAX_MESSAGE_CHARS
    );
    if (oversizedMsg) {
      return res.status(400).json({
        error: `Eine Chat-Nachricht ist zu lang (max. ${MAX_MESSAGE_CHARS} Zeichen).`,
      });
    }

    // Gesamtgröße als zusätzliche Absicherung (z. B. viele Nachrichten nahe am Limit)
    const totalChars = rawHistory.reduce((sum, m) => sum + (m.text?.length || 0), 0);
    if (totalChars > MAX_HISTORY_TOTAL_CHARS) {
      return res.status(400).json({
        error: 'Der gesamte Chat-Verlauf ist zu groß.',
      });
    }

    const contextBlock = `Block-Titel: ${blockTitle}\nSchwierigkeit: ${difficulty}\nInhalt:\n${blockContent}`;
    const transcript = rawHistory
      .map((m) => `${m.role === 'user' ? 'Nutzer' : 'Lumo'}: ${m.text}`)
      .join('\n');

    const userContent = transcript
      ? `${contextBlock}\n\nBisheriger Chat-Verlauf:\n${transcript}\n\nGib jetzt deine Antwort auf die letzte Nutzer-Nachricht.`
      : `${contextBlock}\n\nGib jetzt deine Eröffnungserklärung.`;

    const data = await askLumo({ route: '/api/explain-chat', system, userContent, schema: explainChatSchema, maxTokens: 768,
      material: [blockTitle, blockContent, transcript] });
    res.json({ data });
  } catch (err) {
    sendFriendlyError(res, err);
  }
});

app.post('/api/understanding-hint', async (req, res) => {
  try {
    const _uhCheck = validate(UNDERSTANDING_HINT_REQ, req.body);
    if (!_uhCheck.ok) return res.status(400).json({ error: _uhCheck.error });

    const { blockTitle, blockContent } = req.body || {};
    const userContent = `Block-Titel: ${blockTitle}\nInhalt:\n${blockContent}`;
    const data = await askLumo({ route: '/api/understanding-hint',
      system: UNDERSTANDING_HINT_SYSTEM,
      userContent,
      schema: understandingHintSchema,
      maxTokens: 256,
      material: [blockTitle, blockContent],
    });
    res.json({ data });
  } catch (err) {
    sendFriendlyError(res, err);
  }
});

app.post('/api/evaluate-understanding', async (req, res) => {
  try {
    const _euCheck = validate(EVALUATE_UNDERSTANDING_REQ, req.body);
    if (!_euCheck.ok) return res.status(400).json({ error: _euCheck.error });

    const { blockTitle, blockContent, userExplanation } = req.body || {};
    const userContent = `Block-Titel: ${blockTitle}\nInhalt des Blocks:\n${blockContent}\n\nErklärung des Nutzers in eigenen Worten:\n${userExplanation}`;
    const data = await askLumo({ route: '/api/evaluate-understanding',
      system: EVALUATE_UNDERSTANDING_SYSTEM,
      userContent,
      schema: evaluateUnderstandingSchema,
      maxTokens: 1024,
      material: [blockTitle, blockContent, userExplanation],
    });
    res.json({ data: normalizeMisconceptions(data) });
  } catch (err) {
    sendFriendlyError(res, err);
  }
});

app.post('/api/generate-cards', async (req, res) => {
  // H-03 wie bei /api/analyze: Trennt der Client die Verbindung, wird der KI-Aufruf abgebrochen,
  // statt unbemerkt (und bezahlt) weiterzulaufen. Socket statt req.on('close'), siehe dort.
  let clientAborted = false;
  const clientAbortController = new AbortController();
  const onClientClose = () => {
    clientAborted = true;
    clientAbortController.abort();
  };
  req.socket?.on('close', onClientClose);
  try {
    const _gcCheck = validate(GENERATE_CARDS_REQ, req.body);
    if (!_gcCheck.ok) return res.status(400).json({ error: _gcCheck.error });

    const { blockTitle, blockContent, difficulty, goalType, mood, learningStyle } = req.body || {};
    const data = await askLumo({ route: '/api/generate-cards',
      system: getCardSystem(goalType, mood, learningStyle),
      userContent: cardsUserContent({ blockTitle, difficulty, blockContent }),
      schema: cardSchema,
      maxTokens: CARDS_MAX_TOKENS,
      timeoutMs: CARDS_TIMEOUT_MS,
      signal: clientAbortController.signal,
      material: [blockTitle, blockContent],
      // Frage ohne gültige Belegstelle: ersetzen, die Karte bleibt (server/cardSources.js).
      finish: (parsed) => applySources(parsed, { blockTitle, blockContent }),
    });
    // Kartenregeln je Stimmung erzwingen (server/cardRules.js): Das Modell hält Zahl und Zusatzfragen nicht
    // zuverlässig ein. Nur Zähler im Log, kein Inhalt.
    const { data: ruled, cut, cleared } = enforceCardRules(data, mood);
    if (cut || cleared) console.log(`[cards] Regeln erzwungen: mood=${mood ?? '-'} abgeschnitten=${cut} geleert=${cleared}`);
    res.json({ data: ruled });
  } catch (err) {
    // Keine Antwort senden, wenn der Client schon weg ist.
    if (!clientAborted && !res.headersSent) sendFriendlyError(res, err);
  } finally {
    // Wichtig bei Keep-Alive: Sonst sammelt dieselbe Verbindung je Anfrage einen Listener an.
    req.socket?.off('close', onClientClose);
  }
});

app.post('/api/evaluate-card-answer', async (req, res) => {
  try {
    const _ecaCheck = validate(EVALUATE_CARD_ANSWER_REQ, req.body);
    if (!_ecaCheck.ok) return res.status(400).json({ error: _ecaCheck.error });

    const { concept, explanation, question, modelAnswer, userAnswer } = req.body || {};
    // Karten von früher haben keine Musterantwort: Dann ist die Anfrage wie bisher und die Erklärung der Maßstab.
    const model = modelAnswer?.trim() ? `\nMusterantwort: ${modelAnswer.trim()}` : '';
    const data = await askLumo({ route: '/api/evaluate-card-answer',
      system: EVALUATE_CARD_ANSWER_SYSTEM,
      userContent: `Konzept: ${concept}\nErklärung: ${concept} bedeutet: ${explanation}\nFrage: ${question}${model}\nAntwort des Nutzers: ${userAnswer}`,
      schema: evaluateCardAnswerSchema,
      maxTokens: 400, // feedback (≤35 Wörter) + ggf. misconception (1–2 Sätze)
      material: [concept, explanation, question, modelAnswer, userAnswer],
    });
    res.json({ data: normalizeCardMisconception(data, userAnswer) });
  } catch (err) {
    sendFriendlyError(res, err);
  }
});

app.post('/api/generate-lernzettel', async (req, res) => {
  try {
    const _glCheck = validate(GENERATE_LERNZETTEL_REQ, req.body);
    if (!_glCheck.ok) return res.status(400).json({ error: _glCheck.error });

    const { blockTitle, blockContent, cards, goalType } = req.body || {};
    const data = await askLumo({ route: '/api/generate-lernzettel',
      system: getLernzettelSystem(goalType),
      userContent: `Block: ${blockTitle}\nInhalt: ${blockContent}\nGelernte Konzepte: ${cards?.map((c) => c.concept + ': ' + c.explanation).join('\n') || ''}`,
      schema: lernzettelSchema,
      maxTokens: 800,
      material: [blockTitle, blockContent],
    });
    res.json({ data });
  } catch (err) {
    sendFriendlyError(res, err);
  }
});

app.post('/api/reexplain', async (req, res) => {
  try {
    const _reCheck = validate(REEXPLAIN_REQ, req.body);
    if (!_reCheck.ok) return res.status(400).json({ error: _reCheck.error });

    const { concept, originalExplanation, blockTitle } = req.body || {};
    const data = await askLumo({ route: '/api/reexplain',
      system: REEXPLAIN_SYSTEM,
      userContent: `Block: ${blockTitle}\nKonzept: ${concept}\nUrsprüngliche Erklärung: ${originalExplanation}`,
      schema: reexplainSchema,
      maxTokens: 300,
      material: [blockTitle, concept, originalExplanation],
    });
    res.json({ data });
  } catch (err) {
    sendFriendlyError(res, err);
  }
});

app.post('/api/explain-term', async (req, res) => {
  try {
    const _etCheck = validate(EXPLAIN_TERM_REQ, req.body);
    if (!_etCheck.ok) return res.status(400).json({ error: _etCheck.error });

    const { term, blockTitle, blockContext } = req.body || {};
    const data = await askLumo({ route: '/api/explain-term',
      system: TERM_EXPLAIN_SYSTEM,
      userContent: `Block: ${blockTitle}\nKontext: ${blockContext}\nBegriff: ${term}`,
      schema: termExplainSchema,
      maxTokens: 150,
      material: [blockTitle, blockContext, term],
    });
    res.json({ data });
  } catch (err) {
    sendFriendlyError(res, err);
  }
});

app.post('/api/generate-concept-map', async (req, res) => {
  try {
    const _cmCheck = validate(GENERATE_CONCEPT_MAP_REQ, req.body);
    if (!_cmCheck.ok) return res.status(400).json({ error: _cmCheck.error });

    const { blockTitle, blockContent, cards } = req.body || {};
    const data = await askLumo({ route: '/api/generate-concept-map',
      system: CONCEPT_MAP_SYSTEM,
      userContent: `Block: ${blockTitle}\nKernkonzepte: ${cards?.map((c) => c.concept).join(', ') || ''}\nInhalt: ${blockContent}`,
      schema: conceptMapSchema,
      maxTokens: 600,
      material: [blockTitle, blockContent],
    });
    res.json({ data });
  } catch (err) {
    sendFriendlyError(res, err);
  }
});

app.post('/api/generate-flashcards', async (req, res) => {
  try {
    const _gfCheck = validate(GENERATE_FLASHCARDS_REQ, req.body);
    if (!_gfCheck.ok) return res.status(400).json({ error: _gfCheck.error });

    const data = await askLumo({ route: '/api/generate-flashcards',
      system: FLASHCARD_SYSTEM,
      userContent: flashcardUserContent(req.body || {}),
      schema: flashcardSchema,
      maxTokens: 1200,
      material: [req.body.blockTitle, req.body.blockContent, ...(req.body.uncertainConcepts || [])],
      finish: (parsed) => {
        if (!Array.isArray(parsed?.flashcards)) return { data: parsed };
        const { flashcards, invalid } = applyCoverage(parsed.flashcards, req.body.existingCards);
        return { data: { ...parsed, flashcards }, log: { invalid_covers: invalid } };
      },
    });
    res.json({ data });
  } catch (err) {
    sendFriendlyError(res, err);
  }
});

// F016: Eigenes Fehler-Log für Client-Fehler (ErrorBoundary, window.onerror). Kein Drittanbieter,
// keine neue Abhängigkeit. Gespeichert wird nichts – es entsteht eine Zeile im Server-Log:
// nur Typ, Screen-Name und gekürzte, bereinigte Meldung (siehe server/clientError.js).
// Kein Cookie, keine IP, keine Nutzer-Kennung im Log. Eigenes Limit, auch lokal aktiv.
const clientErrorLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Zu viele Meldungen.' },
});
app.post('/api/client-error', clientErrorLimiter, (req, res) => {
  const check = validate(CLIENT_ERROR_REQ, req.body);
  if (!check.ok) return res.status(400).json({ error: check.error });
  const entry = sanitizeClientError(req.body);
  if (!entry) return res.status(400).json({ error: 'Ungültige Meldung.' });
  // JSON.stringify maskiert Anführungszeichen und Zeilenumbrüche: immer genau eine Zeile.
  console.error('[ClientError]', JSON.stringify(entry));
  res.status(204).end();
});

app.post('/api/youtube-videos', async (req, res) => {
  const _ytCheck = validate(YOUTUBE_VIDEOS_REQ, req.body);
  if (!_ytCheck.ok) return res.status(400).json({ error: _ytCheck.error });

  const { concept, blockTitle } = req.body || {};
  const apiKey = process.env.YOUTUBE_API_KEY;

  if (!apiKey) {
    // Fallback ohne API Key: direkte Suche
    const query = encodeURIComponent(`${concept} ${blockTitle} einfach erklärt`);
    return res.json({
      data: {
        fallback: true,
        searchUrl: `https://www.youtube.com/results?search_query=${query}`,
        query: `${concept} einfach erklärt`,
      }
    });
  }

  try {
    // Zuerst Lumo nach optimaler Suchanfrage fragen
    let searchQuery = `${concept} einfach erklärt`;
    try {
      const queryData = await askLumo({ route: '/api/youtube-videos',
        system: YOUTUBE_SEARCH_SYSTEM,
        userContent: `Konzept: ${concept}\nBlock: ${blockTitle}`,
        schema: youtubeSearchSchema,
        maxTokens: 100,
      });
      searchQuery = queryData.query || searchQuery;
    } catch {}

    // YouTube Data API v3
    const ytUrl = `https://www.googleapis.com/youtube/v3/search?` +
      `part=snippet&q=${encodeURIComponent(searchQuery)}&` +
      `type=video&maxResults=3&` +
      `videoEmbeddable=true&` +
      `relevanceLanguage=de&` +
      `key=${apiKey}`;

    const response = await fetch(ytUrl);
    const ytData = await response.json();

    if (!response.ok || !ytData.items?.length) {
      const query = encodeURIComponent(searchQuery);
      return res.json({
        data: {
          fallback: true,
          searchUrl: `https://www.youtube.com/results?search_query=${query}`,
          query: searchQuery,
        }
      });
    }

    const videos = ytData.items.map(item => ({
      videoId: item.id.videoId,
      title: item.snippet.title,
      channel: item.snippet.channelTitle,
      thumbnail: item.snippet.thumbnails?.medium?.url,
      description: item.snippet.description?.slice(0, 100),
    }));

    res.json({ data: { videos, query: searchQuery, fallback: false } });
  } catch (err) {
    sendFriendlyError(res, err);
  }
});

// ─── Persistent State Endpoints ──────────────────────────────────────────

/**
 * GET /api/state — Lädt den gespeicherten State für diesen User.
 * Gibt { state: null } wenn kein State vorhanden (Neuer User).
 *
 * S-07: blocksAnalyzedTotal wird aus dem server-seitigen Zähler (users-Tabelle)
 * überschrieben, nicht aus dem gespeicherten State-JSON. Damit ist der Wert
 * unveränderbar für den Client und spiegelt die tatsächliche Nutzung wider.
 */
app.get('/api/state', (req, res) => {
  try {
    const stored = loadUserState(req.userId);
    const { _sync: sync, ...state } = stored ?? {};
    // S-07: Server-seitigen Zähler in den State einmischen (autoritativer Wert)
    const serverBlocksTotal = getBlocksAnalyzedTotal(req.userId);
    const responseState = stored
      ? { ...state, blocksAnalyzedTotal: serverBlocksTotal }
      : null;
    // sync: Nummer der Sicherung, von der dieser Stand stammt (syncController.js). Fehlt bei alten Ständen.
    res.json({ state: responseState, sync }); // S-08: userId nie in API-Antworten exponieren
  } catch (err) {
    console.error('[State] Load-Fehler:', err.message);
    res.json({ state: null });
  }
});

// S-06: State-Schema-Validierung
// Maximale Payload-Größe (als String, da JSON.stringify für die Größenprüfung):
const MAX_STATE_JSON_BYTES = 1024 * 1024; // 1 MB – P-DB-01: Limit angehoben (war 500 KB)
const MAX_STATE_DEPTH = 10;              // Max. Verschachtelungstiefe

/**
 * Prüft rekursiv die Verschachtelungstiefe eines Objekts.
 * @param {unknown} val
 * @param {number} maxDepth
 * @param {number} [current=0]
 * @returns {boolean} true wenn Tiefe überschritten
 */
// P-BE-06: Iterative Tiefenprüfung statt Rekursion.
// Vorteile gegenüber der alten rekursiven Version:
//   • Kein Call-Stack-Overflow bei ungewöhnlich tiefen, breiten Strukturen.
//   • Früher Abbruch: sobald ein Knoten maxDepth überschreitet, kehrt die
//     Funktion sofort zurück (wie früher via .some() – jetzt via while-break).
//   • Kein Overhead für N Stack-Frames pro Rekursionsebene.
// Semantik ist identisch zur rekursiven Version.
function isTooDeep(val, maxDepth) {
  const stack = [[val, 0]];
  while (stack.length > 0) {
    const [node, depth] = stack.pop();
    if (depth > maxDepth) return true;
    if (node === null || typeof node !== 'object') continue;
    const nextDepth = depth + 1;
    if (Array.isArray(node)) {
      for (const child of node) stack.push([child, nextDepth]);
    } else {
      for (const child of Object.values(node)) stack.push([child, nextDepth]);
    }
  }
  return false;
}

/**
 * Prüft auf Prototype-Pollution-Schlüssel (__proto__, constructor, prototype).
 * Nur die oberste Ebene muss geprüft werden — JSON.parse erlaubt __proto__
 * zwar als String-Key, aber das V8-Parsing via express.json() normalisiert ihn
 * bereits. Zusätzliche Prüfung als Defense-in-Depth.
 * @param {object} obj
 * @returns {boolean} true wenn gefährliche Keys enthalten
 */
function hasDangerousKeys(obj) {
  if (!obj || typeof obj !== 'object') return false;
  const dangerousKeys = new Set(['__proto__', 'constructor', 'prototype']);
  function check(val, depth = 0) {
    if (depth > 5 || !val || typeof val !== 'object') return false;
    for (const key of Object.keys(val)) {
      if (dangerousKeys.has(key)) return true;
      if (typeof val[key] === 'object' && check(val[key], depth + 1)) return true;
    }
    return false;
  }
  return check(obj);
}

/**
 * POST /api/state — Speichert den State für diesen User.
 * Body: { state: { ... }, sync?: { by, seq } }   (sync: Nummer der Sicherung, fehlt bei alten App-Versionen)
 * Eigener Parser mit 1 MB Limit — State kann bis zu 1 MB groß sein
 * (viele Projekte, FSRS-Karten etc.). Globaler Parser überspringt diese Route.
 */
const saveStateRoute = ({ replace }) => (req, res) => {
  try {
    const { state } = req.body || {};

    // S-06: Basis-Typ-Check
    if (!state || typeof state !== 'object' || Array.isArray(state)) {
      return res.status(400).json({ error: 'Ungültiger State: erwartet ein Objekt.' });
    }

    // S-06: Payload-Größe prüfen (tatsächliche UTF-8-Bytes des serialisierten JSON).
    // Buffer.byteLength(str, 'utf8') zählt Bytes, nicht JS-String-Länge (UTF-16 Code-Units).
    // Für ASCII-Payloads sind beide identisch; für CJK/Emoji ist Buffer.byteLength korrekt.
    const stateJson = JSON.stringify(state);
    const stateByteSize = Buffer.byteLength(stateJson, 'utf8');
    if (stateByteSize > MAX_STATE_JSON_BYTES) {
      return res.status(400).json({
        error: `State zu groß (${Math.round(stateByteSize / 1024)} KB, max. ${MAX_STATE_JSON_BYTES / 1024} KB).`,
      });
    }

    // S-06: Tiefencheck gegen rekursive/verschachtelte Payload-Bomben
    if (isTooDeep(state, MAX_STATE_DEPTH)) {
      return res.status(400).json({ error: 'State-Verschachtelung zu tief.' });
    }

    // S-06: Prototype-Pollution-Schutz
    if (hasDangerousKeys(state)) {
      return res.status(400).json({ error: 'Ungültige Schlüssel im State.' });
    }

    // S-07: blocks_analyzed_total aus dem Client-State entfernen.
    // Der Server pflegt diesen Wert selbst (users.blocks_analyzed_total).
    // Client darf ihn nicht überschreiben — das wäre das primäre Angriffsvektor.
    const { blocksAnalyzedTotal: _stripped, ...sanitizedState } = state;

    // Nie mit weniger Fortschritt oder einer überholten Sicherung überschreiben (progressGuard.js) – außer bei bewusstem Löschen.
    const plan = planSave(loadUserState(req.userId), sanitizedState, { sync: cleanSync(req.body.sync), replace });
    if (plan.reject) {
      return res.status(409).json({ error: 'Auf dem Server liegt ein neuerer Lernstand.', code: plan.reject });
    }

    const ok = saveUserState(req.userId, plan.state);
    res.json({ ok }); // S-08: userId nie in API-Antworten exponieren
  } catch (err) {
    console.error('[State] Save-Fehler:', err.message);
    res.json({ ok: false });
  }
};
app.post('/api/state', express.json({ limit: '1mb' }), saveStateRoute({ replace: false }));
/** POST /api/state/replace — nur für absichtlich verringerte Stände (Fach/Karte gelöscht, Backup importiert). */
app.post('/api/state/replace', express.json({ limit: '1mb' }), saveStateRoute({ replace: true }));

/**
 * DELETE /api/state — Löscht den State (Nutzer-Reset). Ohne Sitzung gibt es nichts zu löschen: auch das ist „gelöscht“.
 */
app.delete('/api/state', (req, res) => {
  try {
    if (req.userId) {
      if (!deleteUserState(req.userId)) return res.json({ ok: false }); // Datenbankfehler: nicht „gelöscht“ sagen
      revokeSession(req.userId); // Session serverseitig ungültig machen (S-00/S-01)
    }
    if (req.cookies?.[COOKIE_NAME]) res.clearCookie(COOKIE_NAME);
    res.json({ ok: true });
  } catch {
    res.json({ ok: false });
  }
});

/**
 * POST /api/state/streak — Aktualisiert den Streak nach einer Session.
 */
app.post('/api/state/streak', (req, res) => {
  try {
    const streak = updateStreak(req.userId);
    res.json({ streak });
  } catch {
    res.json({ streak: null });
  }
});

app.get('/api/health', (req, res) => {
  // S-10: Keine internen Konfigurationsdetails (z.B. hasApiKey) in öffentlich
  // erreichbarer Response. Der Endpunkt dient ausschließlich als Liveness-Probe
  // für Railway-Monitoring und als Keep-Alive-Ping vom Frontend (keepAlive.js).
  // Kein Consumer liest den Response-Body – nur HTTP 200 zählt.
  res.json({ ok: true });
});

// S-11: Globaler JSON-Parse-Fehler-Handler
// Express' Default-Handler gibt bei ungültigem JSON eine HTML-Fehlerseite mit
// Stack-Trace und internen Pfaden zurück. Dieser Handler fängt entity.parse.failed-
// Fehler (z.B. malformed request body) ab und liefert stattdessen eine saubere
// JSON-400-Antwort ohne interne Details – in Produktion wie in Entwicklung.
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, _next) => {
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Ungültige Anfrage: Fehlerhaftes JSON.' });
  }
  // F002: Body zu groß → 413 statt 500
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Anfrage zu groß. Bitte kleinere Daten senden.' });
  }
  // Alle anderen Fehler: Standard-Express-Behandlung
  res.status(err.status || 500).json({ error: 'Interner Serverfehler.' });
});

if (isProd) {
  // Production: kein separater Vite-Dev-Server mehr – Express liefert den
  // fertigen Frontend-Build direkt aus (kein CORS-Problem, da alles vom selben
  // Origin kommt). Muss NACH den /api-Routen stehen, damit die nicht vom
  // Catch-all verschluckt werden.
  // LUMO_DIST_PATH nur für Tests (eigenes Temp-dist); in Produktion nie gesetzt.
  const distPath = process.env.LUMO_DIST_PATH || path.join(__dirname, '..', 'dist');
  // Cache-Header (server/cachePolicy.js): Hash-Dateien unter /assets ein Jahr + immutable;
  // index.html, sw.js, manifest.json: no-cache (per ETag prüfen), damit Updates ankommen.
  app.use(express.static(distPath, {
    setHeaders(res, filePath) {
      const urlPath = '/' + path.relative(distPath, filePath).split(path.sep).join('/');
      const value = cacheControlFor(urlPath);
      if (value) res.setHeader('Cache-Control', value);
    },
  }));
  // Middleware statt app.get('*', ...): Express 5s path-to-regexp verlangt für
  // Wildcard-Routen einen benannten Parameter (z. B. '/*splat') und wirft sonst
  // beim Start. Ein pfadloses app.use greift ohnehin erst, wenn nichts vorher
  // gematcht hat, und ist dadurch unabhängig von der jeweiligen Express-Version.
  app.use((req, res) => {
    // Auch fehlende Dateien landen hier (z. B. alter Chunk-Name nach einem Deploy). Die Antwort ist die
    // Seite, nie "immutable": no-cache, damit sie nicht als JavaScript für ein Jahr hängen bleibt.
    res.setHeader('Cache-Control', REVALIDATE_CACHE);
    res.sendFile(path.join(distPath, 'index.html'));
  });
} else {
  app.get('/', (req, res) => {
    res.send('Lumo backend läuft.');
  });
}

// Explizit auf '0.0.0.0' statt nur dem Default (127.0.0.1) binden: Railways
// externer Traffic-Router leitet Requests an alle Interfaces weiter, nicht nur
// an localhost – ohne dieses Argument bleibt die App von außen unerreichbar,
// auch wenn sie lokal auf dem richtigen PORT lauscht.
const HOST = '0.0.0.0';

// H-03: app exportieren, damit Integrationstests den Server selbst starten können
// ohne dieses Modul als Skript auszuführen.
export { app };

// Server nur starten wenn dieses Modul direkt aufgerufen wird (nicht bei import).
// path.resolve() normalisiert relative process.argv[1]-Pfade sicher.
const isMain = process.argv[1] ? path.resolve(process.argv[1]) === __filename : false;
if (isMain) {
  const server = app.listen(PORT, HOST, () => {
    console.log(`Lumo backend läuft auf http://${HOST}:${PORT}`);

    // AUDIT-D-01: In Produktion muss FRONTEND_URL gesetzt sein.
    // Fehlt sie, enthält ALLOWED_ORIGINS nur Localhost-Origins – jeder
    // Browser-Request von der Produktions-URL scheitert mit CORS-Fehler,
    // der Server startet aber ohne Fehlermeldung.
    if (isProd && !process.env.FRONTEND_URL) {
      console.warn('WARNUNG: FRONTEND_URL ist nicht gesetzt.');
      console.warn('In Produktion werden alle Browser-Requests abgelehnt (CORS).');
      console.warn('Bitte FRONTEND_URL im Railway-Dashboard setzen (z. B. https://lumo-app.up.railway.app).');
    }

    const key = process.env.ANTHROPIC_API_KEY;
    if (!key) {
      const hint = isProd
        ? 'Prüfe im Dashboard deiner Hosting-Plattform (z. B. Render → "Environment", Railway → "Variables"), ob ANTHROPIC_API_KEY dort wirklich gesetzt ist (Name exakt, kein Leerzeichen, Wert nicht leer) und ob seitdem neu deployed wurde.'
        : 'Bitte .env Datei anlegen (siehe .env.example).';
      console.warn(`WARNUNG: ANTHROPIC_API_KEY ist nicht gesetzt. ${hint}`);
    } else if (!isProd) {
      // F008: in Produktion nicht loggen, dass ein Geheimnis existiert.
      console.log('ANTHROPIC_API_KEY geladen.');
    }
  });

  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.error(
        `FEHLER: Port ${PORT} ist bereits belegt. Läuft noch ein alter "npm run dev"-Prozess? Beende ihn und starte neu.`
      );
      process.exit(1);
    }
    throw err;
  });
}
