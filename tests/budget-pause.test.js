/**
 * Tagesbudget erreicht → jeder KI-Weg zeigt die ruhige Meldung
 *
 *   BP-01  Erkennung: nur HTTP 503 mit genau der Meldung des Servers
 *   BP-02  Karten-Phase: Bewertung (Karte, Wiederholung, „Tiefer denken"), Hinweis,
 *          Begriffserklärung und „Nein, nochmal" zeigen die Meldung
 *   BP-03  Bei Pause kein Urteil über die Antwort („Noch nicht ganz"); die Antwort-Box zeigt die Karte zum Selbstvergleich
 *   BP-04  Lernzettel (Screen und aufklappbar), Konzeptkarte und Karteikarten zeigen die Meldung
 *   BP-05  Wege mit Fehleranzeige reichen den Servertext weiter
 *   BP-06  Kein KI-Aufruf ohne Entscheidung: neue lumoApi-Aufrufe müssen hier eingetragen werden
 */
import { it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { BUDGET_ERROR } from '../server/aiErrors.js';

const mod = await import('../src/utils/budgetPause.js').catch(() => ({}));
const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const count = (s, re) => (s.match(re) || []).length;
const cards = () => read('src/screens/session/CardLearningPhase.jsx');

it('BP-01 Erkennung', () => {
  assert.ok(mod.isBudgetPause, 'src/utils/budgetPause.js fehlt');
  assert.equal(mod.BUDGET_PAUSE_MESSAGE, BUDGET_ERROR, 'Server und App müssen denselben Satz nutzen');
  const err = (status, message) => Object.assign(new Error(message), { status });
  assert.equal(mod.isBudgetPause(err(503, BUDGET_ERROR)), true);
  for (const e of [err(500, BUDGET_ERROR), err(503, 'Hier ist gerade etwas schiefgelaufen.'), err(429, 'x'), new Error(BUDGET_ERROR), undefined]) {
    assert.equal(mod.isBudgetPause(e), false);
  }
  assert.equal(mod.pauseOr(err(503, BUDGET_ERROR), 'Ersatz'), BUDGET_ERROR);
  assert.equal(mod.pauseOr(new Error('x'), 'Ersatz'), 'Ersatz');
});

it('BP-02 Karten-Phase', () => {
  const s = cards();
  assert.match(s, /setFeedback\(pauseOr\(err, EVAL_FAILED_TEXT\)\)/);
  assert.match(s, /setRepeatFeedback\(pauseOr\(err, EVAL_FAILED_TEXT\)\)/);
  assert.match(s, /setWhyFeedback\(pauseOr\(err, 'Bewertung gerade nicht möglich\.'\)\)/);
  assert.match(s, /setHint\(pauseOr\(err, 'Ich geb dir einen Tipp:/);
  assert.match(s, /setTermExplanation\(pauseOr\(err, 'Ich kann diesen Begriff gerade nicht erklären\.'\)\)/);
  assert.match(s, /if \(isBudgetPause\(err\)\) setPauseNote\(BUDGET_PAUSE_MESSAGE\);/);
  assert.match(s, /\{pauseNote && \(/);
  assert.match(s, /function resetCardState\(\) \{[\s\S]*?setPauseNote\(''\);[\s\S]*?\n  \}/);
});

it('BP-03 kein Urteil bei Pause', () => {
  const s = cards();
  assert.match(s, /\{!evalFailed && \(\s*<div style=\{\{\s*width: '100%',\s*borderRadius: '14px',/);
  assert.match(s, /\{answerBox && \(/);
});

it('BP-04 Lernzettel, Konzeptkarte, Karteikarten', () => {
  for (const file of ['src/screens/session/LernzettelScreen.jsx', 'src/components/LernzettelInline.jsx', 'src/screens/session/ConceptMapScreen.jsx']) {
    const s = read(file);
    assert.match(s, /setPaused\(isBudgetPause\(err\)\)/, file);
    assert.match(s, /\{BUDGET_PAUSE_MESSAGE\}|\? BUDGET_PAUSE_MESSAGE :/, file);
    assert.doesNotMatch(s, /var\(--red/, file);
  }
  assert.match(read('src/screens/session/BlockCompletePhase.jsx'), /setFlashcardError\(pauseOr\(err, 'Karteikarten konnten nicht erstellt werden – Lücken sind oben gespeichert\.'\)\)/);
});

it('BP-05 Wege mit Fehleranzeige', () => {
  assert.ok(count(read('src/screens/session/CheckUnderstandingPhase.jsx'), /setError\(err\.message\)/g) >= 2);
  assert.ok(count(read('src/screens/session/ExplainChatPhase.jsx'), /setError\(err\.message\)/g) >= 2);
  assert.match(read('src/hooks/useBlockCards.js'), /setLoad\(\{ status: 'error', error: err\.message \}\);/);
  assert.match(read('src/screens/session/SessionScreen.jsx'), /error=\{cardLoad\.error\}/);
  assert.match(read('src/App.jsx'), /dispatch\(\{ type: 'ANALYSIS_ERROR', message: err\.message \}\)/);
  assert.match(read('src/App.jsx'), /error=\{state\.error\}/);
  assert.match(read('src/screens/onboarding/OnboardingScreen1.jsx'), /<ErrorBanner message=\{error\}/);
});

it('BP-06 alle KI-Aufrufe der App sind erfasst', () => {
  const walk = (dir) => readdirSync(new URL('../' + dir, import.meta.url)).flatMap((n) => {
    const p = dir + '/' + n;
    return statSync(new URL('../' + p, import.meta.url)).isDirectory() ? walk(p) : /\.jsx?$/.test(n) ? [p] : [];
  });
  const found = {};
  for (const f of walk('src')) {
    if (f === 'src/api/lumo.js') continue;
    for (const m of read(f).matchAll(/lumoApi\.(\w+)/g)) found[m[1]] = (found[m[1]] || 0) + 1;
  }
  // youtube: Der Server fängt die Pause selbst ab und sucht ohne KI weiter – keine Meldung nötig.
  assert.deepEqual(found, {
    getYoutubeVideos: 1, generateFlashcards: 1, generateCards: 1, evaluateCardAnswer: 3,
    getUnderstandingHint: 2, explainTerm: 1, reexplain: 1, evaluateUnderstanding: 1, generateConceptMap: 1,
    explainChat: 2, generateLernzettel: 1,
  });
  // Die Analyse läuft als Auftrag: Jede Meldung des Servers kommt als `error` mit seinem Text an (analysisJob.js → App.jsx, BP-05).
  assert.equal(count(read('src/App.jsx'), /followAnalysis\(\{/g), 1);
  assert.match(read('src/utils/analysisJob.js'), /if \(job\.error\) \{ endAnalysis\(jobId, api\); end\(onError, job\.error\); \}/);
});
