/**
 * Banner und Fehleroptionen (Prüfbericht 2026-12-03, Nr. 2, 3, 23, 25)
 *
 *   BO-01  Installations-Banner: Karte im Dashboard-Inhalt (kein position: fixed), nicht mehr in App.jsx;
 *          das Browser-Angebot wird beim Start abgefangen (main.jsx) und später gezeigt
 *   BO-02  Offline-Banner: sticky im Fluss statt fixed über dem Session-Kopf
 *   BO-03  Kein „Nochmal versuchen“ bei Tagespause und Rate-Limit mit Minuten; bei Sekunden-Wartezeit schon
 *   BO-04  Analyse-Limit: 400 (abgelehnt vor dem KI-Aufruf) zählt nicht; 200 und 500 zählen weiter
 *   BO-05  Zielwahl-Text ohne „Countdown“
 */
import { it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import express from 'express';
import cookieParser from 'cookie-parser';

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

it('BO-01 Installations-Banner im Inhalt', async () => {
  const banner = read('src/components/InstallBanner.jsx');
  const card = banner.slice(banner.indexOf('className="install-card"'), banner.indexOf('Lumo als App speichern'));
  assert.ok(card.length > 20, 'Karte fehlt');
  assert.doesNotMatch(card, /position: 'fixed'/);
  assert.doesNotMatch(read('src/App.jsx'), /<InstallBanner/);
  assert.match(read('src/screens/dashboard/DashboardScreen.jsx'), /<InstallBanner \/>/);
  assert.match(read('src/main.jsx'), /import '\.\/utils\/installPrompt\.js';/);
  assert.doesNotMatch(banner, /addEventListener\('beforeinstallprompt'/, 'Ereignis nur im Modul');
  // Modul: frühes Ereignis wird aufgehoben und Abonnenten bekommen spätere
  const handlers = {};
  globalThis.window = { addEventListener: (n, f) => { handlers[n] = f; } };
  try {
    const m = await import('../src/utils/installPrompt.js?t=' + Date.now());
    let prevented = false;
    const early = { preventDefault: () => { prevented = true; } };
    handlers.beforeinstallprompt(early);
    assert.equal(prevented, true);
    assert.equal(m.getInstallPrompt(), early);
    const seen = [];
    const off = m.onInstallPrompt((e) => seen.push(e));
    const later = { preventDefault() {} };
    handlers.beforeinstallprompt(later);
    off();
    handlers.beforeinstallprompt({ preventDefault() {} });
    assert.deepEqual(seen, [later]);
    m.clearInstallPrompt();
    assert.equal(m.getInstallPrompt(), null);
  } finally { delete globalThis.window; }
});

it('BO-02 Offline-Banner im Fluss', () => {
  const css = read('src/styles/app.css');
  const rule = css.slice(css.indexOf('.offline-banner {'), css.indexOf('}', css.indexOf('.offline-banner {')));
  assert.match(rule, /position: sticky;/);
  assert.doesNotMatch(rule, /position: fixed/);
});

it('BO-03 Nochmal versuchen nur, wenn es hilft', async () => {
  const { offersRetry } = await import('../src/utils/calmNotice.js');
  const { BUDGET_PAUSE_MESSAGE } = await import('../src/utils/budgetPause.js');
  const { analyzeLimitText, busyText } = await import('../server/rateLimits.js');
  assert.equal(offersRetry(BUDGET_PAUSE_MESSAGE), false);
  assert.equal(offersRetry(analyzeLimitText(57)), false);
  assert.equal(offersRetry(analyzeLimitText(1)), false);
  assert.equal(offersRetry(busyText(12)), false);
  assert.equal(offersRetry('Gerade ist viel los. Versuch es in ein paar Sekunden noch einmal.'), true);
  assert.equal(offersRetry('Gerade lernen viele gleichzeitig. Warte ein paar Sekunden, dann geht es weiter.'), true);
  assert.equal(offersRetry('Lumo hat gerade ein kleines Problem. Versuch es gleich nochmal.'), true);
  assert.match(read('src/components/ErrorBanner.jsx'), /\{onRetry && offersRetry\(message\) && \(/);
});

let server, port;
const mod = await import('../server/rateLimits.js');
before(async () => {
  const app = express();
  app.set('trust proxy', true);
  app.use(cookieParser());
  mod.mountRateLimits(app);
  app.post('/api/analyze', (req, res) => {
    const code = Number(req.query.code || 200);
    if (code === 400) { mod.refundAnalyzeAttempt(req); return res.status(400).json({ error: 'ungültig' }); }
    return res.status(code).json({ ok: code === 200 });
  });
  server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  port = server.address().port;
});
after(() => server && new Promise((r) => server.close(r)));

const post = (code, ip, cookie) => fetch(`http://127.0.0.1:${port}/api/analyze?code=${code}`, { method: 'POST', headers: { 'X-Forwarded-For': ip, ...(cookie ? { Cookie: `lumo_uid=${cookie}` } : {}) } }).then((r) => r.status);

it('BO-04 400 zählt nicht, 200 und 500 schon', async () => {
  const s = 'c'.repeat(64);
  const bad = [];
  for (let i = 0; i < 25; i++) bad.push(await post(400, '198.51.100.50', s));
  assert.deepEqual([...new Set(bad)], [400], '25 ungültige Anfragen, kein 429');
  const good = [];
  for (let i = 0; i < 10; i++) good.push(await post(i % 2 ? 500 : 200, '198.51.100.50', s));
  assert.deepEqual(good.filter((c) => c === 429), [], 'die ersten 10 echten Versuche gehen durch');
  assert.equal(await post(200, '198.51.100.50', s), 429, 'danach greift die Sitzungsgrenze (500 hat mitgezählt)');
  // ohne Sitzung: IP-Grenze 40 bleibt, 400 erstattet auch dort
  for (let i = 0; i < 45; i++) assert.equal(await post(400, '198.51.100.51'), 400);
  const ipOnly = [];
  for (let i = 0; i < 41; i++) ipOnly.push(await post(200, '198.51.100.51'));
  assert.equal(ipOnly.filter((c) => c === 200).length, 40);
  assert.equal(ipOnly[40], 429);
  const route = read('server/index.js');
  // ab dem Body-Parser: das Zugangstor davor (Warteschlange) erstattet „gerade voll“ eigens (tests/analyze-queue.test.js, AQ-06)
  const seg = route.slice(route.indexOf('// 2. Route-spezifischer Body-Parser'), route.indexOf("); // end app.post('/api/analyze')"));
  // + 3: zu groß, kaputt oder mittendrin abgebrochen (tests/big-pdf.test.js, GP-03), eine alte App-Version ohne Nummer (409) und dieselbe Nummer noch einmal oder kein Platz (tests/analyze-jobs.test.js). Was erst der Auftrag
  // erstattet (Budget nur reserviert, kein lesbarer Lernstoff, zu lange gewartet), steht davor in analyzeWork.
  assert.equal((seg.match(/return res\.status\(400\)/g) || []).length + 3, (seg.match(/refundAnalyzeAttempt\(req\);/g) || []).length);
});

it('BO-05 kein Countdown-Versprechen', () => {
  const s = read('src/screens/onboarding/OnboardingScreen3.jsx');
  assert.doesNotMatch(s, /zeigt dir einen Countdown/);
  // Prüfung vom 29.12.2026, Fund 12: Lumo plant nichts nach dem Termin und testet nicht „direkt“. Es zeigt die Tage.
  assert.ok(s.includes('Lumo zeigt dir, wie viele Tage noch bleiben.'));
  assert.doesNotMatch(s, /plant deine Blöcke|Direkt testen/);
});
