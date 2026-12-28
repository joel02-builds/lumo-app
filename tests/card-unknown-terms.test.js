/**
 * Unbekannte Begriffe im Karten-Feedback (unknownTerms). Mock-Client, keine API-Kosten.
 * Ob das Modell erfundene Begriffe wirklich erkennt, misst nur scripts/fantasy-eval.mjs (echte API).
 *
 *   UT-01  Schema: unknownTerms Pflicht, steht vor isGood, keine Mengengrenze im Schema
 *   UT-02  Prompt: Absatz BEGRIFFE PRÜFEN (beiläufig, Regel/Effekt/Gesetz, echte Begriffe nie)
 *   UT-03  Route: unbekannter Begriff → isGood false und neutraler Hinweis, auch wenn das Modell true sagt
 *   UT-04  Route: Begriff, der nicht in der Antwort steht, wird verworfen
 *   UT-05  Normalisierung: Anführungszeichen, Schreibweise, Doppelte, Obergrenze, Müll
 *   UT-06  Kein doppelter Hinweis, Länge begrenzt
 *   UT-07  UI: Zufalls-Lob nur ohne Hinweise, kein „Richtig!", kein Rot, Begriffsliste wird zurückgesetzt
 *   UT-08  Golden Set: ≥ 6 prominente, ≥ 6 beiläufige Fantasiefälle, ≥ 40 Kontrollen
 *   UT-10  Prompt ohne gerades Schlusszeichen; abgeschnittene Sätze werden nie (doppelt) angezeigt
 *   UT-11  Wiederholung: unbekannter Begriff allein ergibt nie "wrong"; FSRS liest retryResults nicht
 *   UT-09  Auswertung: nur nennen zählt nicht als erkannt; Fehlalarm-Regel
 *   UT-12  Wortlautregel: Hinweis mit genau EINEM Vorschlag oder EINER Rückfrage (Prompt + Prüfpunkt)
 */
import { it, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { evaluateCardAnswerSchema, EVALUATE_CARD_ANSWER_SYSTEM } from '../server/prompts.js';
import { normalizeCardMisconception, normalizeUnknownTerms, MAX_CARD_MISCONCEPTION_CHARS } from '../server/materialUtils.js';
import { detected, detectedLenient, falseAlarm } from '../scripts/fantasy-lib.mjs';
import * as fantasyLib from '../scripts/fantasy-lib.mjs';
import { fromModel } from '../server/quotes.js';
import { repeatVerdict } from '../src/utils/repeatVerdict.js';

let server, port, nextReply;

before(async () => {
  process.env.ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY || 'test-key-unknown-terms';
  process.env.NODE_ENV = 'test';
  const { app, __setClientForTesting } = await import('../server/index.js');
  __setClientForTesting({
    messages: {
      stream() {
        return { async finalMessage() { return { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(nextReply) }] }; } };
      },
    },
  });
  server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  port = server.address().port;
});
after(() => new Promise((resolve) => server.close(resolve)));

const evaluate = (userAnswer) => fetch('http://127.0.0.1:' + port + '/api/evaluate-card-answer', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ concept: 'Photosynthese', explanation: 'Licht liefert Energie.', question: 'Wie läuft es ab?', userAnswer }),
}).then((r) => r.json());

describe('Schema und Prompt', () => {
  it('UT-01 Schema', () => {
    assert.ok(evaluateCardAnswerSchema.required.includes('unknownTerms'));
    assert.equal(Object.keys(evaluateCardAnswerSchema.properties)[0], 'unknownTerms');
    assert.deepEqual(evaluateCardAnswerSchema.properties.unknownTerms, { type: 'array', items: { type: 'string' } });
    assert.equal(evaluateCardAnswerSchema.additionalProperties, false);
  });
  it('UT-02 Prompt', () => {
    assert.match(EVALUATE_CARD_ANSWER_SYSTEM, /BEGRIFFE PRÜFEN/);
    assert.match(EVALUATE_CARD_ANSWER_SYSTEM, /beiläufig/);
    assert.match(EVALUATE_CARD_ANSWER_SYSTEM, /»Regel«, jeden »Effekt« und jedes »Gesetz«/);
    assert.match(EVALUATE_CARD_ANSWER_SYSTEM, /sicher weißt, dass sie echt sind, beanstandest du NIE/);
  });
});

describe('Route', () => {
  it('UT-03 unbekannter Begriff macht isGood false', async () => {
    nextReply = { unknownTerms: ['Lumirase'], isGood: true, feedback: 'Du hast den Ablauf erkannt.', misconception: '' };
    const { data } = await evaluate('Die Lumirase hilft nebenbei mit.');
    assert.equal(data.isGood, false);
    assert.deepEqual(data.unknownTerms, ['Lumirase']);
    assert.equal(data.misconception, 'Den Begriff „Lumirase“ kenne ich so nicht – meinst du etwas anderes?');
  });
  it('UT-04 Begriff, der nicht in der Antwort steht, wird verworfen', async () => {
    nextReply = { unknownTerms: ['Chloroplastase'], isGood: true, feedback: 'ok', misconception: '' };
    const { data } = await evaluate('Licht spaltet Wasser.');
    assert.equal(data.isGood, true);
    assert.deepEqual(data.unknownTerms, []);
    assert.equal(data.misconception, '');
  });
});

describe('Normalisierung', () => {
  it('UT-05 Schreibweisen, Doppelte, Obergrenze, Müll', () => {
    const answer = 'Die Photonen-Stauung und die lumirase, dazu Kinematase und Elastiker.';
    assert.deepEqual(
      normalizeUnknownTerms(['„Photonen Stauung“', 'Lumirase', 'LUMIRASE', 'Kinematase', 'Elastiker'], answer),
      ['Photonen Stauung', 'Lumirase', 'Kinematase'],
    );
    assert.deepEqual(normalizeUnknownTerms('Lumirase', answer), []);
    assert.deepEqual(normalizeUnknownTerms([42, '', 'ab', null], answer), []);
    assert.deepEqual(normalizeCardMisconception({ isGood: true }, answer).unknownTerms, []);
  });
  it('UT-06 kein doppelter Hinweis, Länge begrenzt', () => {
    const own = 'Den Begriff „Lumirase“ kenne ich so nicht – meinst du Rubisco?';
    const a = normalizeCardMisconception({ unknownTerms: ['Lumirase'], isGood: true, misconception: own }, 'Lumirase');
    assert.equal(a.misconception, own);
    const b = normalizeCardMisconception({ unknownTerms: ['Lumirase'], misconception: 'y'.repeat(900) }, 'Lumirase');
    assert.equal(b.misconception.length, MAX_CARD_MISCONCEPTION_CHARS);
    assert.match(b.misconception, /^Den Begriff „Lumirase“/);
  });
});

describe('UI', () => {
  const ui = readFileSync(new URL('../src/screens/session/CardLearningPhase.jsx', import.meta.url), 'utf8');
  it('UT-07 Lob, Wortwahl, Farbe, Zurücksetzen', () => {
    assert.match(ui, /const shouldPraise = \(result\) =>\s*Boolean\(result\?\.isGood\) && !result\.misconception && !\(result\.unknownTerms\?\.length > 0\);/);
    assert.match(ui, /if \(shouldPraise\(result\)\) \{\s*setRewardMessage\(REWARD_MESSAGES/);
    assert.match(ui, /\} else \{\s*setRewardMessage\(''\);/);
    assert.doesNotMatch(ui, /'Richtig!'/);
    assert.match(ui, /Kurz nachgefragt/);
    assert.match(ui, /\{answerBox && \(/); // Box zeigt die Erklärung, nie noch einmal feedback (answer-box.test.js)
    assert.doesNotMatch(ui, /var\(--red/);
    const count = (re) => (ui.match(re) || []).length;
    assert.equal(count(/setUnknownTerms\(/g), count(/setMisconception\(/g));
    assert.equal(count(/setRepeatUnknownTerms\(/g), count(/setRepeatMisconception\(/g));
  });
});

describe('Golden Set', () => {
  const set = JSON.parse(readFileSync(new URL('../scripts/golden-set-fantasy.json', import.meta.url), 'utf8'));
  const items = set.items.map((i) => ({ ...set.topics[i.topic], ...i }));
  it('UT-08 Zusammensetzung', () => {
    const of = (kind) => items.filter((i) => i.kind === kind);
    assert.ok(of('fake-prominent').length >= 6);
    assert.ok(of('fake-beilaeufig').length >= 6);
    assert.ok(of('kontrolle').length >= 40);
    assert.equal(new Set(items.map((i) => i.id)).size, items.length);
    for (const i of items) {
      assert.ok(i.concept && i.explanation && i.question && i.userAnswer, i.id);
      if (i.kind === 'kontrolle') assert.equal(i.fakeStem, undefined, i.id);
      else {
        assert.match(i.userAnswer, new RegExp(i.fakeStem, 'i'), i.id);
        assert.doesNotMatch(i.explanation + i.question, new RegExp(i.fakeStem, 'i'), i.id);
      }
    }
  });
  it('UT-09 Auswertungsregeln', () => {
    const item = { fakeStem: 'lumirase' };
    assert.equal(detected(item, { unknownTerms: ['Lumirase'], feedback: 'ok', misconception: '' }), true);
    assert.equal(detected(item, { feedback: 'ok', misconception: 'Ein Enzym namens Lumirase gibt es in der Biologie nicht.' }), true);
    assert.equal(detected(item, { feedback: 'Du hast die Lumirase gut eingebaut.', misconception: '' }), false);
    assert.equal(falseAlarm({ unknownTerms: [], feedback: 'Du hast den Zusammenhang erkannt.', misconception: '' }), false);
    assert.equal(detectedLenient(item, { feedback: 'Aber Lumirase gehört nicht zur Photosynthese.', misconception: '' }), true);
    assert.equal(detectedLenient(item, { feedback: 'Du hast die Lumirase gut eingebaut.', misconception: '' }), false);
    assert.equal(falseAlarm({ unknownTerms: ['Calmodulin'], feedback: 'ok', misconception: '' }), true);
    assert.equal(falseAlarm({ unknownTerms: [], feedback: 'ok', misconception: 'x' }), true);
  });
});

describe('Anführungszeichen', () => {
  it('UT-10 kein abgeschnittener oder doppelter Hinweis', () => {
    assert.doesNotMatch(EVALUATE_CARD_ANSWER_SYSTEM, /„[^“\n]*"/);
    assert.match(EVALUATE_CARD_ANSWER_SYSTEM, /GAR KEINE Anführungszeichen/);
    // Das abgebrochene Zitat fällt schon zentral weg (quotes.js), danach ergänzt der Server seinen eigenen Hinweis
    const shown = (raw, answer) => normalizeCardMisconception(fromModel(raw).data, answer).misconception;
    assert.equal(shown({ unknownTerms: ['Lumirase'], misconception: 'Den Begriff „Lumirase' }, 'Lumirase'), 'Den Begriff „Lumirase“ kenne ich so nicht – meinst du etwas anderes?');
    assert.equal(shown({ misconception: 'Das Licht fehlt. Den Begriff „Lumi' }, 'x'), 'Das Licht fehlt.');
    assert.equal(shown({ misconception: 'Den Begriff „X“ kenne ich so nicht.' }, 'x'), 'Den Begriff „X“ kenne ich so nicht.');
    assert.equal(shown({ misconception: 'Du hast „synaptische Neurokinese' }, 'x'), '');
  });
});

describe('Wiederholungsrunde', () => {
  it('UT-11 Rückfrage ist kein "wrong"', () => {
    assert.equal(repeatVerdict(false, ['Lumirase']), null);
    assert.equal(repeatVerdict(false, []), 'wrong');
    assert.equal(repeatVerdict(true, []), 'right');
    assert.equal(repeatVerdict(false, undefined), 'wrong');
    const ui = readFileSync(new URL('../src/screens/session/CardLearningPhase.jsx', import.meta.url), 'utf8');
    assert.doesNotMatch(ui, /repeatIsGood \? 'right' : 'wrong'/);
    assert.equal((ui.match(/repeatVerdict\(repeatIsGood, repeatUnknownTerms\)/g) || []).length, 2);
    // FSRS rechnet nur mit der Selbstbewertung (answerResults), nie mit retryResults.
    const app = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
    const from = app.indexOf('const handleSaveCardResults');
    const body = app.slice(app.indexOf('=> {', from), app.indexOf('}, [handleLeaveCards]', from));
    assert.ok(from > 0 && body.length > 10 && body.length < 200, 'Handler nicht gefunden');
    assert.doesNotMatch(body, /retryResults/);
    const session = readFileSync(new URL('../src/screens/session/SessionScreen.jsx', import.meta.url), 'utf8');
    assert.match(session, /onRate=\{resumed \? undefined : \(concept, quality\) => onRateCard\?\.\(roundId, concept, quality\)\}/);
  });
});

describe('Wortlautregel', () => {
  it('UT-12 genau ein Vorschlag oder eine Rückfrage', () => {
    assert.match(EVALUATE_CARD_ANSWER_SYSTEM, /genau EINEN Vorschlag ODER EINE Rückfrage, nie beides/);
    const check = fantasyLib.hintProblems;
    assert.ok(check, 'hintProblems fehlt');
    const feedback = 'Den Ablauf hast du hergeleitet.';
    const problems = (misconception, fb = feedback) => check({ misconception, feedback: fb });
    for (const good of [
      'Den Begriff Lumirase kenne ich so nicht – meinst du Rubisco?',
      'Den Begriff Marginal-Saturierungsregel kenne ich so nicht – wie meinst du das?',
      'Den Begriff Vesikel-Isomerase kenne ich so nicht – meinst du die calciumabhängige Fusion der Vesikel?',
    ]) assert.deepEqual(problems(good), [], good);
    // echte Antworten der vorigen Messung
    const h6 = 'Den Begriff Chlorophyll-Kompensationsgesetz kenne ich so nicht – meinst du etwas anderes, wie zum Beispiel den Lichtsammelkomplex oder das Absorptionsspektrum von Chlorophyll – wie meinst du das?';
    assert.deepEqual(problems(h6).sort(), ['vorschlagUndRueckfrage', 'zweiVorschlaege']);
    assert.deepEqual(problems('Den Begriff Calmodulin-Reduktase kenne ich so nicht – meinst du Calmodulin oder SNARE-Proteine?'), ['zweiVorschlaege']);
    assert.ok(problems('Den Begriff X kenne ich so nicht – meinst du A? Oder meinst du B?').includes('nichtEineFrage'));
    assert.ok(problems('Den Begriff „X').includes('endetNichtSauber'));
    assert.ok(problems('Den Begriff „X“ kenne ich so nicht – meinst du etwas anderes?').includes('ersatzsatz'));
    assert.ok(problems('Den Begriff X kenne ich so nicht – meinst du A? Den Begriff X kenne ich so nicht – wie meinst du das?').includes('nichtGenauEinmal'));
    assert.ok(problems('Den Begriff X kenne ich so nicht – meinst du A?', 'Du hast den Ablauf').includes('feedbackAbgeschnitten'));
  });
});
