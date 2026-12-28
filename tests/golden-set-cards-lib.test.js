/**
 * Golden Set für /api/generate-cards (scripts/golden-set-cards*.mjs) – ohne KI, ohne Schlüssel, ohne Kosten
 *
 *   GC-01  zwölf Materialien, eindeutige IDs, der lange Block hält das Routenlimit ein, jedes besteht die Server-Validierung
 *   GC-02  Schema-Varianten: V0 = Produktionsschema (17 optionale Felder), V1 = 11; V1 bleibt ein Teil von V0
 *   GC-03  Prüfer: erkennt Abschneiden, falsche Kartenzahl, zu lange Erklärung, why_question trotz Verbot, Schemabruch
 *   GC-04  Prüfer: saubere Antwort ohne Verstöße; pretest_question-Formen werden erfasst
 *   GC-05  Der Runner läuft ohne --yes nur trocken
 */
import { it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { SET, materials, VARIANTS, countOptional, checkCards, sentenceCount, pretestForm, pct, MAX_BLOCK_CHARS } from '../scripts/golden-set-cards-lib.mjs';
import { validate, GENERATE_CARDS_REQ } from '../server/validation.js';
import { cardSchema } from '../server/prompts.js';

const std = SET.moods.find((m) => m.id === 'standard');
const tired = SET.moods.find((m) => m.id === 'muede');
const card = (o = {}) => ({ concept: 'Membran', explanation: 'Sie trennt innen und außen.', question_sources: [1], question: 'Was trennt sie?', model_answer: 'Sie trennt innen und außen.', visual_type: 'none', keywords: ['Membran'], ...o });
const res = (cards, stopReason = 'end_turn') => ({ stopReason, data: { cards } });

it('GC-01 Materialien', () => {
  const ms = materials();
  assert.equal(ms.length, 12);
  assert.equal(new Set(ms.map((m) => m.id)).size, 12);
  for (const m of ms) {
    assert.ok(m.content && m.content.length > 0, m.id);
    assert.ok(m.content.length <= MAX_BLOCK_CHARS, `${m.id} über dem Routenlimit`);
    const body = { blockTitle: m.title, blockContent: m.content, difficulty: m.difficulty, goalType: m.goalType, mood: 'good' };
    assert.equal(validate(GENERATE_CARDS_REQ, body).ok, true, m.id);
  }
  const longest = ms.reduce((a, b) => (b.content.length > a.content.length ? b : a));
  assert.equal(longest.id, 'M12');
  assert.ok(longest.content.length > 10000);
});

it('GC-02 Schema-Varianten', () => {
  assert.equal(VARIANTS.V0(), cardSchema);
  assert.equal(countOptional(VARIANTS.V0()), 17);
  assert.equal(countOptional(VARIANTS.V1()), 11);
  const v1 = VARIANTS.V1();
  assert.deepEqual(v1.properties.cards.items.required, cardSchema.properties.cards.items.required);
  assert.equal(v1.properties.cards.items.additionalProperties, false);
  assert.ok(!('markers' in v1.properties.cards.items.properties.visual_data.properties));
  // die Variante darf das Produktionsschema nicht verändert haben
  assert.ok('markers' in cardSchema.properties.cards.items.properties.visual_data.properties);
});

it('GC-03 Prüfer erkennt Verstöße', () => {
  const four = [card(), card(), card(), card()];
  assert.match(checkCards({ res: res(four, 'max_tokens'), mood: std, schema: cardSchema }).verstoesse.join(), /abgeschnitten/);
  assert.match(checkCards({ res: res([card()]), mood: std, schema: cardSchema }).verstoesse.join(), /Kartenzahl 1/, 'Überblick und ein Konzept gibt es immer');
  assert.deepEqual(checkCards({ res: res([card(), card()]), mood: std, schema: cardSchema }).verstoesse, [], 'weniger Stoff, weniger Karten: zwei sind in Ordnung');
  assert.match(checkCards({ res: res([card({ question_sources: ['1'] }), card()]), mood: std, schema: cardSchema }).verstoesse.join(), /keine ganze Zahl/);
  const longExpl = card({ explanation: 'Eins. Zwei. Drei.' });
  assert.match(checkCards({ res: res([longExpl, card()]), mood: tired, schema: cardSchema }).verstoesse.join(), /3 Sätzen/);
  assert.match(checkCards({ res: res([card({ why_question: 'Warum?' }), card()]), mood: tired, schema: cardSchema }).verstoesse.join(), /why_question/);
  assert.match(checkCards({ res: res([card({ pretest_question: 'Was glaubst du?' }), card()]), mood: tired, schema: cardSchema }).verstoesse.join(), /pretest_question/);
  const bad = checkCards({ res: res([{ ...card(), extra: 1 }, card()]), mood: tired, schema: cardSchema });
  assert.match(bad.verstoesse.join(), /Schema/);
  assert.equal(bad.gueltig, false);
  assert.match(checkCards({ res: { stopReason: 'end_turn', data: null, parseError: 'Parse' }, mood: std, schema: cardSchema }).verstoesse.join(), /kein gültiges JSON/);
});

it('GC-04 saubere Antwort und Formen', () => {
  const ok = checkCards({ res: res([card(), card(), card(), card()]), mood: std, schema: cardSchema });
  assert.deepEqual(ok.verstoesse, []);
  assert.equal(ok.gueltig, true);
  assert.equal(ok.info.karten, 4);
  const tiredOk = checkCards({ res: res([card({ pretest_question: '', why_question: '' }), card({ pretest_question: 'null' })]), mood: tired, schema: cardSchema });
  assert.deepEqual(tiredOk.verstoesse, [], 'leer und Text „null“ zählen nicht als Frage');
  assert.deepEqual(tiredOk.info.pretestFormen, { leer: 1, 'Text „null“': 1 });
  // echtes null (so verlangt es der Prompt) verletzt das Schema (Typ string) – bekanntes Problem 6 in CLAUDE.md
  assert.match(checkCards({ res: res([card({ pretest_question: null }), card()]), mood: tired, schema: cardSchema }).verstoesse.join(), /kein String/);
  assert.equal(pretestForm({}), 'fehlt');
  assert.equal(pretestForm({ pretest_question: '' }), 'leer');
  assert.equal(sentenceCount('Das ist z. B. ein Test. Und noch einer!'), 2);
  assert.equal(sentenceCount('Ein Satz ohne Punkt'), 1);
  assert.equal(pct([5, 1, 3, 2, 4], 50), 3);
  assert.equal(pct([], 50), null);
});

it('GC-05 Runner ohne --yes ist trocken', () => {
  const out = execFileSync(process.execPath, ['scripts/golden-set-cards.mjs'], { cwd: new URL('..', import.meta.url), encoding: 'utf8', env: { ...process.env, ANTHROPIC_API_KEY: '' } });
  assert.match(out, /Matrix 36 Aufrufe/);
  assert.match(out, /Optionale Felder: V0 17, V1 11/);
  assert.match(out, /Trockenlauf – nichts aufgerufen/);
});
