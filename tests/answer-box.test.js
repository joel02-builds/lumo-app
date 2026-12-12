/**
 * Karten-Rückmeldung: Die Box unter der Sprechblase zeigt die Antwort statt das Feedback zu wiederholen
 *
 *   AX-01  Nicht gute Antwort (auch „Kurz nachgefragt") → Box „Hier die Antwort" mit der Erklärung der Karte
 *   AX-02  Gute Antwort oder Karte ohne Erklärung → keine Box; technischer Fehler/Pause → Box zum Selbstvergleich
 *   AX-03  Die Box wiederholt feedback nicht; „Das hätte ich wissen müssen" ist weg
 *   AX-04  Verweis auf die Musterantwort nur, wenn die Box da ist
 */
import { it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BUDGET_PAUSE_MESSAGE } from '../src/utils/budgetPause.js';

const mod = await import('../src/utils/answerBox.js').catch(() => ({}));
const ui = readFileSync(new URL('../src/screens/session/CardLearningPhase.jsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const card = { explanation: 'Ein **Ionenkanal** öffnet sich.' };
const feedback = 'Die Antwort hat noch keinen Bezug zur Frage gefunden.';

it('AX-01 nicht gut → Erklärung der Karte', () => {
  assert.ok(mod.answerBoxText, 'src/utils/answerBox.js fehlt');
  assert.equal(mod.answerBoxText({ isGood: false, feedback, card }), 'Ein Ionenkanal öffnet sich.');
  // "Kurz nachgefragt" ist ebenfalls nicht gut
  assert.equal(mod.answerBoxText({ isGood: false, feedback: 'Du hast den Ablauf erkannt.', card }), 'Ein Ionenkanal öffnet sich.');
  assert.equal(mod.answerBoxText({ isGood: false, feedback: 'Bewertung gerade nicht möglich.', card }), 'Ein Ionenkanal öffnet sich.');
});

it('AX-02 sonst keine Box', () => {
  assert.ok(mod.answerBoxText, 'src/utils/answerBox.js fehlt');
  assert.equal(mod.answerBoxText({ isGood: true, feedback, card }), '');
  // Pause oder technischer Fehler: kein Urteil, aber die Antwort zum Selbstvergleich (error-paths EP-01)
  assert.equal(mod.answerBoxText({ isGood: null, evalFailed: true, feedback: BUDGET_PAUSE_MESSAGE, card }), 'Ein Ionenkanal öffnet sich.');
  for (const c of [undefined, {}, { explanation: '  ' }, { explanation: 7 }, { explanation: '****' }]) {
    assert.equal(mod.answerBoxText({ isGood: false, feedback, card: c }), '', JSON.stringify(c));
  }
});

it('AX-03 keine Wiederholung, altes Etikett weg', () => {
  assert.doesNotMatch(ui, /Das hätte ich wissen müssen/);
  assert.match(ui, /const answerBox = answerBoxText\(\{ isGood: isGoodAnswer, evalFailed, card: currentCard \}\);/);
  const box = ui.slice(ui.indexOf('{answerBox && ('), ui.indexOf('{isGoodAnswer && currentCard?.why_question'));
  assert.ok(box.length > 100, 'Box nicht gefunden');
  assert.match(box, /Hier die Antwort/);
  assert.match(box, /\{answerBox\}/);
  assert.doesNotMatch(box, /\{feedback\}/);
  assert.doesNotMatch(box, /var\(--red|#D4A843|rgba\(212/);
});

it('AX-04 Verweis nur mit Box', () => {
  assert.doesNotMatch(ui, /Schau dir die Musterantwort an/, 'bei guten Antworten gibt es keine Box');
  assert.equal(ui.match(/'Vergleiche mit der Musterantwort'/g)?.length, 1);
  assert.match(ui, /const answerHint = isGoodAnswer \? '' : unknownTerms\.length > 0 \? 'Ein Begriff ist mir neu' : answerBox \? 'Vergleiche mit der Musterantwort' : '';/);
  // Unter „Stimmt.“ steht stattdessen das Lob (rewardMessage); der Verweis selbst bleibt an die Box gebunden
  assert.match(ui, /\{\(answerHint \|\| \(isGoodAnswer \? rewardMessage : ''\)\) && \(/);
});
