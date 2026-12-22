/**
 * Fehlerwege ohne Schuld
 *
 *   EP-01  Karten-Bewertung: technischer Fehler → kein Urteil (isGood bleibt null, kein „Noch nicht ganz“),
 *          ruhiger Text, Box „Hier die Antwort“, Selbsteinschätzung bleibt
 *   EP-02  Wiederholungsrunde: technischer Fehler → kein Eintrag „wrong“
 *   EP-03  Lernzettel (Seite und aufklappbar): ruhige Meldung mit „Nochmal versuchen“, kein leerer Zettel,
 *          Kopieren/Download nur mit Inhalt
 *   EP-04  Fehlerbanner: Budget-Pause, Guthaben leer, Überlastung in neutralem Ton (kein --red-soft)
 *   EP-05  Texte: „Ein Gedanke zum Nachschärfen“, Konzeptkarte, Validierung ohne Technik (Details nur im Log)
 *   EP-06  „Erkläre in eigenen Worten“: höchstens 2.000 Zeichen, ruhiger Zähler ab 1.800
 */
import { it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BUDGET_ERROR, UNAVAILABLE_ERROR, OVERLOADED_ERROR, TIMEOUT_ERROR, FRIENDLY_ERROR } from '../server/aiErrors.js';

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const notice = await import('../src/utils/calmNotice.js').catch(() => ({}));
const { answerBoxText } = await import('../src/utils/answerBox.js');
const card = { explanation: 'Ein **Kanal** öffnet sich.' };
const EVAL_FAILED = 'Die Bewertung klappt gerade nicht. Vergleiche selbst mit der Antwort.';

it('EP-01 Karten-Bewertung ohne Urteil bei technischem Fehler', () => {
  const s = read('src/screens/session/CardLearningPhase.jsx');
  const fail = s.slice(s.indexOf('async function handleAnswerSubmit'), s.indexOf('async function handleNoIdea'));
  const catchPart = fail.slice(fail.indexOf('} catch (err) {'));
  assert.match(catchPart, /setFeedback\(pauseOr\(err, EVAL_FAILED_TEXT\)\);/);
  assert.match(catchPart, /setEvalFailed\(true\);/);
  assert.match(catchPart, /setIsGoodAnswer\(null\);/);
  assert.doesNotMatch(catchPart, /setIsGoodAnswer\(false\)/);
  assert.match(s, /const EVAL_FAILED_TEXT = 'Die Bewertung klappt gerade nicht\. Vergleiche selbst mit der Antwort\.';/);
  // kein Status-Banner („Noch nicht ganz“) und kein Verweis bei technischem Fehler
  assert.match(s, /\{!evalFailed && \(\n\s*<div style=\{\{\n\s*width: '100%',\n\s*borderRadius: '14px',/);
  assert.match(s, /const answerBox = answerBoxText\(\{ isGood: isGoodAnswer, evalFailed, card: currentCard \}\);/);
  assert.equal(answerBoxText({ isGood: null, evalFailed: true, card }), 'Ein Kanal öffnet sich.');
  assert.equal(answerBoxText({ isGood: false, evalFailed: false, card }), 'Ein Kanal öffnet sich.');
  assert.equal(answerBoxText({ isGood: true, evalFailed: false, card }), '');
  // zurückgesetzt wie die anderen Karten-Felder; Selbsteinschätzung bleibt sichtbar
  assert.ok((s.match(/setEvalFailed\(false\)/g) || []).length >= 3);
  assert.match(s, /Wie sicher warst du\?/);
  // FSRS liest nur die Selbsteinschätzung
  const rating = s.slice(s.indexOf('function handleRating'), s.indexOf('// ── Wiederholungs-Handlers'));
  assert.doesNotMatch(rating, /isGoodAnswer|evalFailed/);
});

it('EP-02 Wiederholung: Fehler ergibt kein „wrong“', () => {
  const s = read('src/screens/session/CardLearningPhase.jsx');
  const submit = s.slice(s.indexOf('async function handleRepeatSubmit'), s.indexOf('function handleRepeatNext'));
  assert.match(submit, /setRepeatFeedback\(pauseOr\(err, EVAL_FAILED_TEXT\)\);/);
  assert.match(submit, /setRepeatEvalFailed\(true\);/);
  assert.equal((s.match(/repeatEvalFailed \? null : repeatVerdict\(repeatIsGood, repeatUnknownTerms\)/g) || []).length, 2);
});

it('EP-03 Lernzettel bei Fehler', () => {
  for (const file of ['src/screens/session/LernzettelScreen.jsx', 'src/components/LernzettelInline.jsx']) {
    const s = read(file);
    assert.ok(s.includes('Den Lernzettel konnte ich gerade nicht erstellen.'), file);
    assert.match(s, /Nochmal versuchen/, file);
    assert.match(s, /const hasContent = Array\.isArray\(lernzettel\?\.points\) && lernzettel\.points\.length > 0;/, file);
    assert.doesNotMatch(s, /var\(--red/, file);
  }
  const screen = read('src/screens/session/LernzettelScreen.jsx');
  assert.match(screen, /\{hasContent && \(\n\s*<div style=\{\{ width: '100%', display: 'flex', gap: '10px' \}\}>/);
  assert.match(screen, /\{navigator\.share && hasContent && \(/);
});

it('EP-04 neutraler Ton für Pause, Guthaben, Überlastung', () => {
  assert.ok(notice.isCalmNotice, 'src/utils/calmNotice.js fehlt');
  for (const m of [BUDGET_ERROR, UNAVAILABLE_ERROR, OVERLOADED_ERROR]) assert.equal(notice.isCalmNotice(m), true, m);
  for (const m of [TIMEOUT_ERROR, FRIENDLY_ERROR, 'Du bist gerade offline. Lumo braucht eine Verbindung zum Lernen.', '', undefined]) {
    assert.equal(notice.isCalmNotice(m), false, String(m));
  }
  const banner = read('src/components/ErrorBanner.jsx');
  assert.match(banner, /className=\{isCalmNotice\(message\) \? 'error-banner error-banner--calm' : 'error-banner'\}/);
  const css = read('src/styles/app.css');
  const rule = css.slice(css.indexOf('.error-banner--calm {'), css.indexOf('}', css.indexOf('.error-banner--calm {')));
  assert.ok(rule.length > 10, 'Regel fehlt');
  assert.match(rule, /background: var\(--bg-card\);/);
  assert.match(rule, /border-color: var\(--border-gold\);/);
  assert.doesNotMatch(rule, /red/);
});

it('EP-05 Texte', () => {
  const files = ['src/screens/session/CardLearningPhase.jsx', 'src/screens/session/CheckUnderstandingPhase.jsx'];
  const all = files.map(read).join('\n');
  assert.doesNotMatch(all, /Fehlvorstellung erkannt/);
  assert.equal((all.match(/Ein Gedanke zum Nachschärfen/g) || []).length, 3); // Karte, Wiederholung, CHECK
  const map = read('src/screens/session/ConceptMapScreen.jsx');
  assert.ok(map.includes('Die Zusammenhänge konnte ich gerade nicht zeichnen.'));
  assert.doesNotMatch(map, /Concept Map konnte/);
});

let server, port;
before(async () => {
  process.env.ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY || 'test-key-error-paths';
  process.env.NODE_ENV = 'test';
  const { app, __setClientForTesting } = await import('../server/index.js');
  __setClientForTesting({ messages: { stream() { throw new Error('darf nicht aufgerufen werden'); } } });
  server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  port = server.address().port;
});
after(() => new Promise((r) => server.close(r)));

it('EP-05b Validierung: ruhige Meldung, Details nur im Log, ohne Nutzertext', async () => {
  const lines = [];
  const orig = { log: console.log, warn: console.warn, error: console.error };
  console.log = console.warn = console.error = (...a) => lines.push(a.join(' '));
  let json;
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/evaluate-understanding`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ blockTitle: 'T', blockContent: 'Inhalt', userExplanation: 'GEHEIM ' + 'x'.repeat(2100) }),
    });
    assert.equal(res.status, 400);
    json = await res.json();
  } finally { Object.assign(console, orig); }
  assert.equal(json.error, 'Das hat gerade nicht geklappt. Prüfe deine Eingabe und versuch es nochmal.');
  const log = lines.find((l) => l.startsWith('[Validation]'));
  assert.ok(log, 'kein [Validation]-Log');
  assert.match(log, /userExplanation/);
  assert.doesNotMatch(lines.join('\n'), /GEHEIM/);
  const v = read('server/validation.js');
  assert.doesNotMatch(v, /return \{ ok: false, error: `/, 'technische Meldung geht noch an den Client');
});

it('EP-06 Längenhilfe im Erklärfeld', () => {
  const s = read('src/screens/session/CheckUnderstandingPhase.jsx');
  assert.match(s, /const MAX_EXPLANATION_CHARS = 2000;/);
  assert.match(s, /const SHOW_COUNTER_FROM = 1800;/);
  assert.match(s, /maxLength=\{MAX_EXPLANATION_CHARS\}/);
  assert.match(s, /\{answer\.length >= SHOW_COUNTER_FROM && \(/);
  assert.match(s, /\.slice\(0, MAX_EXPLANATION_CHARS\)/, 'Spracheingabe kann das Limit nicht überschreiten');
  // gleiche Zahl wie der Server
  assert.match(read('server/validation.js'), /userExplanation: \{ type: 'string', required: true, nonEmpty: true, maxLength: 2000 \}/);
});
