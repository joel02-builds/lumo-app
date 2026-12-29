/**
 * Rate-Limits (nur in Produktion eingehängt, siehe server/index.js)
 * ─────────────────────────────────────────────────────────────────────────────
 * Mehrere Tester teilen sich oft eine IP (Uni-WLAN, Familien-WLAN). Seit trust proxy 3 (#64)
 * zählt die echte Client-IP – ein ganzer Hörsaal ist dann EIN Zähler. Deshalb:
 *
 *   Analyse   10 / Stunde je Sitzung (Cookie lumo_uid) und zusätzlich 40 / Stunde je IP.
 *             Ohne Sitzung gilt nur die IP-Grenze. Neue Cookies umgehen die Sitzungsgrenze,
 *             nicht aber die IP-Grenze; das Tagesbudget (aiBudget.js) bremst die Kosten.
 *   /api/state  120 / 15 Min je SITZUNG (Cookie lumo_uid); ohne Sitzung je IP. Zusätzlich eine
 *             IP-Obergrenze von 600 / 15 Min. Ein aktiver Lerner synct grob 3–10-mal je 15 Min
 *             (2-s-Entprellung, nur bei Änderungen am gespeicherten Stand) plus 1 Abruf beim Start.
 *             Vorher zählte nur die IP (120): ein Hörsaal hinter einer IP teilte sich 120 Anfragen,
 *             Lasttest #85: 15 Nutzer → 345 von 450 Anfragen 429. Jetzt hat jede Sitzung ihr eigenes
 *             Kontingent; die IP-Obergrenze (600 ≈ 60–200 Lernende je IP) bremst nur Missbrauch, etwa
 *             frei erfundene Cookies, die die Sitzungsgrenze umgehen würden.
 *   /api/analysis/*  Nachfragen zu einer laufenden Analyse (analyzeJobs.js): 400 / 15 Min je NUMMER (alle 3 s sind 300) und 3.000 je IP.
 *             So viel brauchen alle Aufträge, die es zugleich geben kann (3 laufen, 6 warten), auch wenn sie aus demselben WLAN
 *             kommen. Sie zählen weder zum Analyse-Limit noch zu den 200 unten: Sonst wäre das WLAN nach zehn Minuten für alle zu.
 *   alles andere unter /api  200 / 15 Min je IP, ohne /api/health, /api/state und /api/analysis.
 *
 * Bei 429 bekommt der Client die Wartezeit: Header Retry-After und retryAfter (Sekunden) im Body.
 *
 * Analyse-Anfragen, die die Route mit 400 ablehnt (Validierung, Dateiprüfung – immer VOR jedem
 * KI-Aufruf), werden erstattet: refundAnalyzeAttempt(). Bewusst nicht skipFailedRequests: Das würde
 * auch abgebrochene Verbindungen und 5xx erstatten, bei denen schon ein KI-Aufruf Kosten hatte.
 */
import { createHash } from 'node:crypto';
import { rateLimit, ipKeyGenerator, MemoryStore } from 'express-rate-limit';
import { isJobNumber } from './analyzeJobs.js';

const SESSION_TOKEN_RE = /^[0-9a-f]{64}$/;
const LEGACY_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const LIMITS = {
  analyzePerSession: { max: 10, windowMs: 60 * 60 * 1000 },
  analyzePerIp: { max: 40, windowMs: 60 * 60 * 1000 },
  state: { max: 120, windowMs: 15 * 60 * 1000 }, // je Sitzung, ohne Sitzung je IP
  stateIp: { max: 600, windowMs: 15 * 60 * 1000 }, // Obergrenze je IP über alle Sitzungen
  analysisPerJob: { max: 400, windowMs: 15 * 60 * 1000 },
  analysisPerIp: { max: 3000, windowMs: 15 * 60 * 1000 },
  api: { max: 200, windowMs: 15 * 60 * 1000 },
};

const ipKey = (req) => ipKeyGenerator(req.ip);
const hashOf = (value) => createHash('sha256').update(value).digest('hex');

/** Sitzung aus dem Cookie; nur im erwarteten Format. Der Zähler sieht nur einen Hash, nie das Token. */
function sessionKey(req) {
  const value = req.cookies?.lumo_uid;
  if (typeof value !== 'string' || !(SESSION_TOKEN_RE.test(value) || LEGACY_UUID_RE.test(value))) return null;
  return 'session:' + hashOf(value);
}

/** Pfad ohne Query, unabhängig davon, unter welchem Einstieg der Limiter hängt. */
const fullPath = (req) => String(req.originalUrl || req.url || '').split('?')[0];

export function minutesUntil(resetTime, now = Date.now()) {
  const ms = resetTime instanceof Date ? resetTime.getTime() - now : 60_000;
  return Math.max(1, Math.ceil(ms / 60_000));
}

function retryAfterSeconds(req) {
  const reset = req.rateLimit?.resetTime;
  return reset instanceof Date ? Math.max(1, Math.ceil((reset.getTime() - Date.now()) / 1000)) : 60;
}

export const analyzeLimitText = (minutes) =>
  `Hier wurde gerade viel analysiert. In etwa ${minutes} ${minutes === 1 ? 'Minute' : 'Minuten'} geht es weiter.`;
export const busyText = (minutes) =>
  `Gerade kommen sehr viele Anfragen. In etwa ${minutes} ${minutes === 1 ? 'Minute' : 'Minuten'} geht es weiter.`;

const body = (text) => (req) => {
  const minutes = minutesUntil(req.rateLimit?.resetTime);
  return { error: text(minutes), retryAfter: retryAfterSeconds(req) };
};

const common = { standardHeaders: true, legacyHeaders: false };

// Eigene Speicher für die beiden Analyse-Limiter, damit die Route abgelehnte Anfragen erstatten kann.
let analyzeStores = null;

/**
 * Zählerschritt dieser Anfrage zurücknehmen (IP und, falls vorhanden, Sitzung), höchstens einmal. Ohne Limiter (Dev): nichts.
 * Die Rückgabe hält nur die beiden Schlüssel fest, nie die Anfrage: Ein Auftrag erstattet erst Minuten später, und an der Anfrage hinge das Material.
 */
export function analyzeRefund(req) {
  const stores = analyzeStores;
  if (!stores) return () => {};
  return refundOnce(stores, ipKey(req), sessionKey(req));
}
function refundOnce(stores, ip, session) {
  let isDone = false;
  return () => {
    if (isDone) return;
    isDone = true;
    stores.ip.decrement(ip).catch(() => {});
    if (session) stores.session.decrement(session).catch(() => {});
  };
}
/** 400 der Analyse-Route: sofort erstatten. */
export const refundAnalyzeAttempt = (req) => analyzeRefund(req)();

/** Hängt die Limiter an. Reihenfolge: vor den Routen, nach cookieParser. */
export function mountRateLimits(app) {
  analyzeStores = { ip: new MemoryStore(), session: new MemoryStore() };
  app.use('/api/', rateLimit({
    ...common,
    ...LIMITS.api,
    keyGenerator: ipKey,
    message: body(busyText),
    // Health (Uptime, Keep-alive) und Sync haben eigene Regeln.
    skip: (req) => fullPath(req) === '/api/health' || fullPath(req).startsWith('/api/state') || fullPath(req).startsWith('/api/analysis/'),
  }));

  app.use('/api/analysis', rateLimit({ ...common, ...LIMITS.analysisPerIp, keyGenerator: ipKey, message: body(busyText), identifier: 'analysis-ip' }));
  app.use('/api/analysis', rateLimit({
    ...common,
    ...LIMITS.analysisPerJob,
    // Ohne gültige Nummer teilt sich eine IP ein Kontingent. Auch hier steht nur ein Hash.
    keyGenerator: (req) => (isJobNumber(req.body?.jobId) ? 'job:' + hashOf(req.body.jobId) : 'ip:' + ipKey(req)),
    message: body(busyText),
    identifier: 'analysis-job',
  }));

  // Zuerst die IP-Obergrenze, dann das Kontingent der Sitzung (ohne gültiges Cookie: der IP).
  app.use('/api/state', rateLimit({ ...common, ...LIMITS.stateIp, keyGenerator: ipKey, message: body(busyText), identifier: 'state-ip' }));
  app.use('/api/state', rateLimit({
    ...common,
    ...LIMITS.state,
    keyGenerator: (req) => sessionKey(req) ?? 'ip:' + ipKey(req),
    message: body(busyText),
    identifier: 'state-session',
  }));

  // Zuerst die IP-Obergrenze, dann die Sitzungsgrenze (nur mit Sitzung).
  app.use('/api/analyze', rateLimit({
    ...common,
    ...LIMITS.analyzePerIp,
    keyGenerator: ipKey,
    message: body(analyzeLimitText),
    identifier: 'analyze-ip',
    store: analyzeStores.ip,
  }));
  app.use('/api/analyze', rateLimit({
    ...common,
    ...LIMITS.analyzePerSession,
    keyGenerator: (req) => sessionKey(req),
    skip: (req) => sessionKey(req) === null,
    message: body(analyzeLimitText),
    identifier: 'analyze-session',
    store: analyzeStores.session,
  }));
}
