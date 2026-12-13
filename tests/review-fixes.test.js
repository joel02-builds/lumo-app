/**
 * Befunde aus der externen Prüfung (Dez. 2026)
 *
 *   RF-01  Zeit und Kartennummer stehen als eigene Zeile unter dem Kopf, nicht fest über „Pause“
 *   RF-02  Zähler werden nicht per opacity abgedimmt, nicht vor Screenreadern versteckt; Farben ≥ 4,5:1
 *   RF-03  „Pause“ und „···“ haben mindestens 44 × 44 px Trefferfläche
 *   RF-04  Warum-Antwort: Die KI bekommt die Erklärung der Karte, nicht die Frage als Erklärung
 *   RF-05  iPhone-App vom Home-Bildschirm: kein toter Mikrofonknopf, sondern ein ruhiger Satz
 *   RF-06  „Serverdaten löschen“ nutzt das Icon-System
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { whyEvaluationPayload } from '../src/utils/whyEvaluation.js';

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const css = read('src/styles/app.css');
const tokens = read('src/styles/index.css');

const rule = (selector) => css.match(new RegExp(`(?:^|\\n)${selector.replace(/[.]/g, '\\.')} \\{([^}]*)\\}`))?.[1] ?? '';
const hex = (name) => tokens.match(new RegExp(`${name}:\\s*(#[0-9A-Fa-f]{6})`))[1];
const lum = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
  .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);

it('RF-01 Zeitzeile im Fluss, unter dem Kopf jeder Phase mit Timer', () => {
  assert.doesNotMatch(css, /\.session-timer\b/);
  assert.ok(rule('.session-time-row'), 'Regel fehlt');
  assert.doesNotMatch(rule('.session-time-row'), /position:\s*(fixed|absolute)/);
  const session = read('src/screens/session/SessionScreen.jsx');
  assert.equal(session.match(/timeRow=\{timeRow\}/g).length, 3, 'Karten, Erklär-Chat, Verständnis-Check');
  assert.equal(read('src/screens/session/CardLearningPhase.jsx').match(/\{timeRow\}/g).length, 3, 'Karte, Wiederholung, Gesamtblock');
  assert.match(read('src/screens/session/ExplainChatPhase.jsx'), /\{timeRow\}/);
  assert.equal(read('src/screens/session/CheckUnderstandingPhase.jsx').match(/\{timeRow\}/g).length, 2);
});

it('RF-02 lesbar: kein opacity, kein aria-hidden, Farb-Token mit mindestens 4,5:1', () => {
  const timer = read('src/components/SessionTimer.jsx').replace(/^\s*\/\/.*$/gm, '');
  assert.doesNotMatch(timer, /opacity|aria-hidden/);
  assert.doesNotMatch(rule('.session-time-row'), /opacity/);
  const card = read('src/screens/session/CardLearningPhase.jsx');
  for (const label of ['Halbzeit ✓', 'Fast fertig']) {
    const at = card.indexOf(label);
    assert.ok(at > 0, label);
    assert.doesNotMatch(card.slice(card.lastIndexOf('<span', at), at), /opacity/, label);
  }
  for (const bg of ['--bg', '--bg-elevated']) {
    assert.ok(contrast(hex('--text-secondary'), hex(bg)) >= 4.5, `--text-secondary auf ${bg}`);
    assert.ok(contrast(hex('--gold'), hex(bg)) >= 4.5, `--gold auf ${bg}`);
  }
});

it('RF-03 „Pause“ und „···“ sind mindestens 44 × 44 px', () => {
  const big = (source, needle, before = 700) => {
    const at = source.indexOf(needle);
    assert.ok(at > 0, needle);
    const chunk = source.slice(Math.max(0, at - before), at);
    const button = chunk.slice(chunk.lastIndexOf('<button'));
    assert.match(button, /minWidth: '44px'/);
    assert.match(button, /minHeight: '44px'/);
  };
  const card = read('src/screens/session/CardLearningPhase.jsx');
  const pauses = [...card.matchAll(/\n\s+Pause\n\s+<\/button>/g)];
  assert.equal(pauses.length, 2);
  for (const m of pauses) {
    const chunk = card.slice(card.lastIndexOf('<button', m.index), m.index);
    assert.match(chunk, /minWidth: '44px'[\s\S]*minHeight: '44px'/);
  }
  big(card, '···\n');
  const explain = read('src/screens/session/ExplainChatPhase.jsx');
  const m = explain.match(/\n\s+Pause\n\s+<\/button>/);
  assert.match(explain.slice(explain.lastIndexOf('<button', m.index), m.index), /minWidth: '44px'[\s\S]*minHeight: '44px'/);
});

describe('RF-04 Warum-Antwort: Anfrage-Nutzlast', () => {
  const card = { concept: 'Antikörper', explanation: 'B-Zellen bilden Antikörper, die Erreger markieren.', why_question: 'Warum markieren statt selbst zerstören?' };
  let server; let base; let seen;
  before(async () => {
    process.env.ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY || 'test-key-review-fixes';
    process.env.NODE_ENV = 'test';
    const { app, __setClientForTesting } = await import('../server/index.js');
    __setClientForTesting({ messages: { stream(params) {
      seen = params.messages[0].content;
      return { async finalMessage() { return { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ isGood: true, verdict: 'stimmt', feedback: 'Du hast das hergeleitet.', misconception: '', unknownTerms: [] }) }] }; } };
    } } });
    server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
    base = `http://127.0.0.1:${server.address().port}`;
  });
  after(() => new Promise((resolve) => server.close(resolve)));

  it('explanation = Erklärung der Karte, question = Warum-Frage', () => {
    assert.deepEqual(whyEvaluationPayload(card, 'Weil andere Zellen das übernehmen.'), {
      concept: 'Antikörper', explanation: card.explanation, question: card.why_question, userAnswer: 'Weil andere Zellen das übernehmen.',
    });
    assert.match(read('src/screens/session/CardLearningPhase.jsx'), /evaluateCardAnswer\(whyEvaluationPayload\(currentCard, whyAnswer\)\)/);
    assert.doesNotMatch(read('src/screens/session/CardLearningPhase.jsx'), /explanation: currentCard\.why_question/);
  });

  it('beim Modell kommt die Erklärung an, nicht die Frage als „Erklärung“', async () => {
    const res = await fetch(`${base}/api/evaluate-card-answer`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(whyEvaluationPayload(card, 'Weil andere Zellen das übernehmen.')) });
    assert.equal(res.status, 200);
    const text = typeof seen === 'string' ? seen : JSON.stringify(seen);
    assert.ok(text.includes(`Erklärung: Antikörper bedeutet: ${card.explanation}`), text);
    assert.ok(text.includes(`Frage: ${card.why_question}`), text);
  });
});

describe('RF-05 Spracheingabe', () => {
  const hook = read('src/hooks/useSpeechInput.js');
  it('in der iPhone-App vom Home-Bildschirm nicht angeboten, mit ruhigem Satz', async () => {
    assert.match(hook, /navigator\.standalone === true/);
    assert.match(hook, /const isSupported = Boolean\(SpeechRecognition\) && !iosApp && !blocked;/);
    assert.match(hook, /SPEECH_UNAVAILABLE_HINT = 'Spracheingabe geht hier gerade nicht\. Tipp einfach, oder diktiere über deine Tastatur\.'/);
    assert.match(hook, /installierte|Home-Bildschirm/);
    assert.doesNotMatch(hook, /Safari iOS 14\.5\+: ✅ \(webkit prefix\)/);
  });
  it('gesperrter Dienst oder Mikrofon: Satz statt stumm; beide Eingabe-Ansichten zeigen ihn', () => {
    assert.match(hook, /BLOCKING_ERRORS = \['service-not-allowed', 'not-allowed', 'audio-capture', 'language-not-supported'\]/);
    assert.match(hook, /if \(BLOCKING_ERRORS\.includes\(event\?\.error\)\) setBlocked\(true\);/);
    for (const p of ['src/screens/session/CheckUnderstandingPhase.jsx', 'src/screens/session/ExplainChatPhase.jsx']) {
      assert.match(read(p), /\{voiceHint && \(\s*<p role="status"/, p);
    }
  });
});

it('RF-06 „Serverdaten löschen“ mit Icon statt Emoji', () => {
  const settings = read('src/screens/SettingsScreen.jsx');
  assert.doesNotMatch(settings, /🗑/);
  assert.match(settings, /<Icon name="trash" size=\{20\} \/><\/span>\s*<div>\s*<p[^>]*>\s*Serverdaten löschen/);
});
